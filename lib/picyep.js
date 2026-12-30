/**
 * picyep.com connector — modification / génération d'image (mode visiteur anonyme)
 * ----------------------------------------------------------------------------
 * Reverse-engineered depuis https://picyep.com (2026-12-30).
 *
 * PicYep n'a pas d'API officielle. Le flux **visiteur (anonyme)** utilise :
 *   POST /api/guest/generate   (JSON)  -> { token, status, dailyUsed, dailyLimit }
 *   GET  /api/guest/status/{token}       -> { status, previewUrl }
 *   GET  /api/guest/image/{token}?preview=1  -> image générée (WebP 512 px)
 *
 * Les références sont transmises en **data URL base64** dans `images` (pas
 * d'endpoint d'upload : /api/image/reference-stage demande une authentification).
 *
 * TECHNIQUE DE ROTATION D'IDENTITÉS (pour dépasser le quota de 5/jour) :
 * Le quota visiteur est lié à la **session/cookie** (chaque session recommence
 * à dailyUsed=1). Ce connecteur gère un **pool d'identités** (proxy + session
 * propre). Quand le quota local est atteint ou que le serveur signale un
 * quota épuisé (authentication_required / preview_unavailable /
 * GUEST_INSUFFICIENT_CREDITS), il **tourne automatiquement** sur la prochaine
 * identité et recrée sa session. Avec N identités, le quota théorique = N × 5
 * par jour.
 *
 * Ce module est totalement indépendant : il ne touche AUCUNE logique existante
 * (chati.pro / ai-chatpro.com). Les routes sont montées sous /api/picyep/*.
 */

const http = require("http");
const https = require("https");

const PICYYEP_BASE_URL = (process.env.PICYYEP_BASE_URL || "https://picyep.com").replace(/\/+$/, "");
const PICYYEP_USER_AGENT =
  process.env.PICYYEP_USER_AGENT ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// Limite de taille des références (data URL) — sécurité côté client (serveur : ~4 Mo)
const MAX_REFERENCE_BYTES = 3_500_000;

// Erreurs serveur = quota/éligibilité épuisé sur une identité → rotation.
// NB : on ne classe PAS "API_ERROR" comme quota — c'est un fourre-tout qui
// déclencherait une rotation inutile (et masquerait la vraie erreur, ex. image
// non décodable) sur un pool à une seule identité. Seules les raisons explicites
// de quota/éligibilité déclenchent la rotation ; une erreur API générique remonte.
const QUOTA_ERROR_REASONS = new Set([
  "authentication_required",
  "preview_unavailable",
  "GUEST_INSUFFICIENT_CREDITS",
  "QUOTA_EXHAUSTED",
]);

const DEFAULT_RESOLUTION = "0.5K";
const DEFAULT_ASPECT_RATIO = "1:1";

/* -------------------------------------------------------------------------- */
/*  Erreur typée                                                              */
/* -------------------------------------------------------------------------- */

class PicYepError extends Error {
  constructor(message, { status = 502, code = null, payload = null, reason = null } = {}) {
    super(message);
    this.name = "PicYepError";
    this.status = status;
    this.code = code;
    this.payload = payload;
    this.reason = reason;
  }
}

/* -------------------------------------------------------------------------- */
/*  Session / identité (cookie jar + proxy)                                   */
/* -------------------------------------------------------------------------- */

function parseCookieString(str) {
  const jar = {};
  for (const part of String(str || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) jar[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return jar;
}

class Identity {
  /**
   * @param {object} [opts]
   * @param {string} [opts.proxy]  proxy résidentiel (empreinte IP distincte)
   * @param {string} [opts.cookie] cookie initial (réutilisation de session)
   */
  constructor({ proxy, cookie } = {}) {
    this.proxy = proxy || null;
    this.cookies = cookie ? parseCookieString(cookie) : {};
    this.explicitCookie = !!cookie; // cookie fourni → ne pas renouveler la session
    this.callsToday = 0;
    this.callDate = new Date().toISOString().slice(0, 10);
  }

  cookieHeader() {
    return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  }

  resetCounter() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.callDate) {
      this.callDate = today;
      this.callsToday = 0;
    }
  }

  absorb(headers) {
    const list =
      typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
    for (const line of list) {
      const pair = line.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Appel upstream avec gestion cookie + proxy                                */
/* -------------------------------------------------------------------------- */

/**
 * Effectue une requête HTTP(S) via un proxy HTTP (tunnel CONNECT), zéro
 * dépendance. Retourne un objet réponse normalisé { ok, status, headers,
 * text(), arrayBuffer() } compatible avec l'absorption de cookies.
 */
function proxyRequest(targetUrl, { method, headers, body, proxy, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(targetUrl); } catch (e) { return reject(e); }
    const isHttps = u.protocol === "https:";
    let proxyUrl;
    try { proxyUrl = new URL(proxy); } catch (e) {
      return reject(new Error(`Proxy invalide : ${proxy}`));
    }
    const target = `${u.hostname}:${u.port}`;

    const connectReq = http.request({
      host: proxyUrl.hostname,
      port: proxyUrl.port || 80,
      method: "CONNECT",
      path: target,
      headers: { Host: target },
      timeout: timeoutMs,
    });

    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Proxy CONNECT refusé (HTTP ${res.statusCode})`));
        return;
      }
      const req2 = isHttps
        ? https.request({ host: u.hostname, port: u.port, method, path: u.pathname + u.search, headers, socket, agent: false, timeout: timeoutMs })
        : http.request({ host: u.hostname, port: u.port, method, path: u.pathname + u.search, headers, socket, agent: false, timeout: timeoutMs });
      req2.on("response", (resp) => {
        const chunks = [];
        resp.on("data", (c) => chunks.push(c));
        resp.on("end", () => {
          const buf = Buffer.concat(chunks);
          const normHeaders = {
            get: (k) => resp.headers[k.toLowerCase()],
            getSetCookie: () => resp.headers["set-cookie"] || [],
          };
          resolve({
            ok: resp.statusCode >= 200 && resp.statusCode < 400,
            status: resp.statusCode,
            headers: normHeaders,
            text: async () => buf.toString("utf8"),
            arrayBuffer: async () => buf,
          });
        });
      });
      req2.on("error", reject);
      req2.on("timeout", () => req2.destroy(new Error("timeout")));
      if (body) req2.write(body);
      req2.end();
    });

    connectReq.on("error", reject);
    connectReq.on("timeout", () => connectReq.destroy(new Error("timeout")));
    connectReq.end();
  });
}

async function upstream(path, { method = "GET", body, identity, timeoutMs = 120000, raw = false } = {}) {
  const headers = {
    "User-Agent": PICYYEP_USER_AGENT,
    Accept: "application/json, text/plain, */*",
    Origin: PICYYEP_BASE_URL,
    Referer: `${PICYYEP_BASE_URL}/`,
  };

  let payload = body;
  if (body !== undefined && body !== null && typeof body !== "string") {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  if (identity) {
    const ck = identity.cookieHeader();
    if (ck) headers.Cookie = ck;
  }

  let res;
  try {
    if (identity && identity.proxy) {
      res = await proxyRequest(`${PICYYEP_BASE_URL}${path}`, {
        method, headers, body: payload, proxy: identity.proxy, timeoutMs,
      });
    } else {
      res = await fetch(`${PICYYEP_BASE_URL}${path}`, {
        method,
        headers,
        body: payload,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
  } catch (err) {
    throw new PicYepError(`Impossible de joindre picyep.com : ${err.message}`, { status: 502, reason: "NETWORK" });
  }

  identity?.absorb(res.headers);
  if (raw) return res;

  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }

  if (!res.ok || (data && data.code !== undefined && data.code !== 0)) {
    const msg = data.message || data.error || `Erreur picyep.com (HTTP ${res.status})`;
    throw new PicYepError(msg, {
      status: res.status || 502,
      code: data.code ?? null,
      payload: data,
      reason: QUOTA_ERROR_REASONS.has(data.message) ? data.message : "API_ERROR",
    });
  }
  return data;
}

/* -------------------------------------------------------------------------- */
/*  Flux visiteur                                                             */
/* -------------------------------------------------------------------------- */

/** Établit la session visiteur (cookie) sur une identité. */
async function warmup(identity) {
  try {
    await upstream("/", { method: "GET", identity, timeoutMs: 30000 });
  } catch (err) {
    if (!(err instanceof PicYepError)) throw err;
  }
  try {
    await upstream("/api/visit", {
      method: "POST",
      identity,
      timeoutMs: 15000,
      body: { kind: "script", analytics: true, path: "/", referrer: "", utm: null, automated: false },
    });
  } catch { /* non critique */ }
}

/**
 * Lance une modification/génération en visiteur (avec rotation automatique).
 * @returns {Promise<object>} { token, status, dailyUsed, dailyLimit, identity }
 */
async function editImage(opts) {
  const { prompt, references, aspectRatio, resolution, museVersion, fastMode, useHdVoucher, client } = opts;
  const payload = {
    prompt,
    aspectRatio: aspectRatio || DEFAULT_ASPECT_RATIO,
    resolution: resolution || DEFAULT_RESOLUTION,
    fastMode: !!fastMode,
    useHdVoucher: !!useHdVoucher,
    turnstileToken: null,
  };
  if (references && references.length) payload.images = references;
  if (museVersion) payload.museVersion = museVersion;

  const pool = client.identities;
  let lastErr = null;
  for (let attempt = 0; attempt < pool.length; attempt++) {
    const ident = client.currentIdentity;
    ident.resetCounter();
    if (ident.callsToday >= client.dailyLimit) {
      client.rotate();
    }
    try {
      const data = await upstream("/api/guest/generate", {
        method: "POST",
        identity: client.currentIdentity,
        timeoutMs: 90000,
        body: payload,
      });
      const d = data && data.data ? data.data : {};
      const token = d.token;
      if (!token) {
        throw new PicYepError("picyep.com n'a pas renvoyé de token.", { status: 502, payload: d, reason: "NO_TOKEN" });
      }
      client.currentIdentity.callsToday += 1;
      return {
        token,
        status: d.status || "running",
        dailyUsed: d.dailyUsed ?? null,
        dailyLimit: d.dailyLimit ?? null,
        eligibleAt: d.eligibleAt ?? null,
        identity: client.currentIdentity.proxy || "(direct/IP)",
      };
    } catch (err) {
      lastErr = err;
      if (err instanceof PicYepError && QUOTA_ERROR_REASONS.has(err.reason)) {
        client.rotate(); // quota épuisé sur cette identité → rotation
        continue;
      }
      throw err; // autre erreur → on remonte
    }
  }
  throw new PicYepError("Quota épuisé sur toutes les identités du pool.", {
    status: 429,
    reason: lastErr && lastErr.reason,
    payload: lastErr && lastErr.payload,
  });
}

/** Récupère le statut de la tâche. */
async function status(token, identity) {
  const data = await upstream(`/api/guest/status/${encodeURIComponent(token)}`, {
    method: "GET", identity, timeoutMs: 30000,
  });
  return data && data.data ? data.data : {};
}

/** Poll jusqu'à la terminaison. */
async function waitForResult(token, { identity, pollInterval = 4000, pollTimeout = 600000 } = {}) {
  const deadline = Date.now() + pollTimeout;
  let last = {};
  while (Date.now() < deadline) {
    last = await status(token, identity);
    if (["completed", "failed", "expired"].includes(last.status)) return last;
    await new Promise((r) => setTimeout(r, pollInterval));
  }
  throw new PicYepError("Délai d'attente dépassé pour la tâche.", { status: 504, reason: "TIMEOUT", payload: last });
}

/** Télécharge l'image générée → { mimeType, base64, buffer }. */
async function downloadAsBase64(url) {
  const full = url.startsWith("http") ? url : `${PICYYEP_BASE_URL}${url}`;
  let res;
  try {
    res = await fetch(full, { redirect: "follow", signal: AbortSignal.timeout(120000) });
  } catch (err) {
    throw new PicYepError(`Impossible de télécharger l'image : ${err.message}`, { status: 502, reason: "NETWORK" });
  }
  if (!res.ok) {
    throw new PicYepError(`Impossible de télécharger l'image (HTTP ${res.status}).`, { status: 502 });
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const mimeType = (res.headers.get("content-type") || "image/webp").split(";")[0];
  return { mimeType, base64: buf.toString("base64"), buffer: buf };
}

/* -------------------------------------------------------------------------- */
/*  Client avec pool d'identités (rotation)                                  */
/* -------------------------------------------------------------------------- */

class PicYepClient {
  /**
   * @param {object} [opts]
   * @param {string[]} [opts.proxies]   liste de proxies résidentiels
   * @param {string[]} [opts.cookies]   liste de cookies (sessions préexistantes)
   * @param {number} [opts.dailyLimit]  quota local par identité
   */
  constructor({ proxies, cookies, dailyLimit = 5 } = {}) {
    this.dailyLimit = dailyLimit;
    this.identities = [];
    const proxyList = (proxies && proxies.length) ? proxies : [null];
    const cookieList = (cookies && cookies.length) ? cookies : [null];
    for (const proxy of proxyList) {
      for (const cookie of cookieList) {
        this.identities.push(new Identity({ proxy, cookie }));
      }
    }
    if (!this.identities.length) this.identities.push(new Identity({}));
    this._index = 0;
  }

  get currentIdentity() { return this.identities[this._index]; }

  rotate() {
    this._index = (this._index + 1) % this.identities.length;
    const ident = this.currentIdentity;
    ident.resetCounter();
    // Renouvelle la session (nouveau cookie) pour réinitialiser le quota
    // serveur, sauf si un cookie explicite (multi-comptes) a été fourni.
    if (!ident.explicitCookie) {
      ident.cookies = {};
    }
    return ident;
  }

  identitiesInfo() {
    return this.identities.map((idn) => ({
      proxy: idn.proxy || "(direct/IP)",
      calls_today: idn.callsToday,
      cookies: Object.keys(idn.cookies),
    }));
  }

  /**
   * Flux complet : référence base64 → génération → polling → résultat.
   * @param {object} opts
   * @param {string} opts.prompt
   * @param {string} [opts.imageBase64]  référence (édition) en base64
   * @param {string} [opts.mimeType]      type MIME de la référence
   * @param {string} [opts.aspectRatio]
   * @param {string} [opts.resolution]
   * @param {number} [opts.pollInterval]
   * @param {number} [opts.pollTimeout]
   * @returns {Promise<object>} { url, token, status, dailyUsed, dailyLimit, identity, image, dataUrl, size }
   */
  async modifyImage(opts) {
    const {
      prompt, imageBase64, mimeType,
      aspectRatio = DEFAULT_ASPECT_RATIO, resolution = DEFAULT_RESOLUTION,
      pollInterval, pollTimeout,
    } = opts;

    const ident = this.currentIdentity;
    await warmup(ident);

    // Construire la data URL de la référence (édition).
    const references = [];
    if (imageBase64) {
      const mime = mimeType || "image/jpeg";
      const dataUrl = `data:${mime};base64,${imageBase64}`;
      if (Buffer.byteLength(dataUrl, "utf8") > MAX_REFERENCE_BYTES) {
        throw new PicYepError("Image de référence trop volumineuse (max ~3.5 Mo).", { status: 400, reason: "FILE_TOO_LARGE" });
      }
      references.push(dataUrl);
    }

    const task = await editImage({
      prompt, references, aspectRatio, resolution, client: this,
    });

    // Le token est pollé sur la même identité qui a généré.
    const pollIdent = this._findIdentity(task.identity);
    const final = await waitForResult(task.token, {
      identity: pollIdent,
      pollInterval: pollInterval ?? 4000,
      pollTimeout: pollTimeout ?? 600000,
    });

    const url = final.previewUrl || `/api/guest/image/${task.token}?preview=1`;

    const result = {
      token: task.token,
      status: final.status,
      dailyUsed: task.dailyUsed,
      dailyLimit: task.dailyLimit,
      url,
      identity: task.identity,
    };

    // Télécharge l'image générée.
    try {
      const img = await downloadAsBase64(url);
      result.image = { mime_type: img.mimeType, data: img.base64 };
      result.dataUrl = `data:${img.mimeType};base64,${img.base64}`;
      result.size = img.buffer.length;
    } catch (err) {
      result.image_error = String((err && err.message) || err);
    }
    return result;
  }

  _findIdentity(proxyLabel) {
    const label = proxyLabel || "(direct/IP)";
    const found = this.identities.find((idn) => (idn.proxy || "(direct/IP)") === label);
    return found || this.currentIdentity;
  }
}

/* -------------------------------------------------------------------------- */
/*  Client singleton (pool configuré par env, rotation inter-requêtes)        */
/* -------------------------------------------------------------------------- */

function parseProxies(env) {
  if (!env) return [];
  return env.split(",").map((s) => s.trim()).filter(Boolean);
}

let _client = null;
function getClient() {
  if (_client) return _client;
  const proxies = parseProxies(process.env.PICYYEP_PROXIES);
  const cookies = parseProxies(process.env.PICYYEP_COOKIES);
  const dailyLimit = Number(process.env.PICYYEP_DAILY_LIMIT || 5);
  _client = new PicYepClient({ proxies, cookies, dailyLimit });
  return _client;
}

module.exports = {
  PICYYEP_BASE_URL,
  PicYepError,
  Identity,
  PicYepClient,
  getClient,
  warmup,
  editImage,
  status,
  waitForResult,
  downloadAsBase64,
  DEFAULT_RESOLUTION,
  DEFAULT_ASPECT_RATIO,
  MAX_REFERENCE_BYTES,
};
