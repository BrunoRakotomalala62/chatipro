/**
 * Handlers HTTP partagés pour les routes /api/picyep/*
 * (ne modifie AUCUNE logique existante ; réutilise seulement applyCors et
 * resolveImageInput de lib/chati.js, sans les altérer.)
 */
const { applyCors, resolveImageInput } = require("./chati");
const {
  getClient,
  PicYepError,
  DEFAULT_RESOLUTION,
  DEFAULT_ASPECT_RATIO,
} = require("./picyep");

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj, null, 2));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try { resolve(data ? JSON.parse(data) : {}); }
      catch { reject(new Error("Corps JSON invalide.")); }
    });
    req.on("error", reject);
  });
}

function parseBool(value) {
  return value === "true" || value === "1" || value === true;
}

function parseNum(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Construit un handler pour /api/picyep/image (create / edit / auto).
 * @param {{ mode: "create"|"edit"|"auto" }} opts
 *
 * Paramètres : prompt, image, mime_type, aspect_ratio, resolution,
 *              uid, url_only, fast_mode, poll_timeout
 */
function createImageHandler({ mode }) {
  return async function handler(req, res) {
    if (applyCors(req, res)) return;
    const url = new URL(req.url, "http://localhost");
    const q = url.searchParams;

    let prompt = q.get("prompt");
    let imageParam = q.get("image");
    let mimeParam = q.get("mime_type") || q.get("mime");
    let aspectRatio = q.get("aspect_ratio") || q.get("aspectRatio");
    let resolution = q.get("resolution");
    let uid = q.get("uid") || "";
    let fastMode = parseBool(q.get("fast_mode") || q.get("fastMode"));
    let pollTimeout = parseNum(q.get("poll_timeout"), 600000);
    const urlOnly = parseBool(q.get("url_only")) || parseBool(q.get("raw"));

    if (req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        prompt = body.prompt ?? prompt;
        imageParam = body.image ?? imageParam;
        mimeParam = body.mime_type ?? body.mime ?? mimeParam;
        aspectRatio = body.aspect_ratio ?? body.aspectRatio ?? aspectRatio;
        resolution = body.resolution ?? resolution;
        uid = body.uid ?? uid;
        fastMode = body.fast_mode ?? body.fastMode ?? fastMode;
        pollTimeout = body.poll_timeout ?? pollTimeout;

        if (body.image && typeof body.image === "object" && body.image.data) {
          imageParam = body.image.data;
          mimeParam = body.image.mime_type || body.image.mimeType || mimeParam;
        }
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    const effectiveMode = mode; // create | edit | auto

    if (!prompt || !String(prompt).trim()) {
      return sendJson(res, 400, {
        error: "Le paramètre 'prompt' est requis.",
        usage: `/api/picyep/image${effectiveMode === "edit" ? "/edit" : ""}?prompt=...${effectiveMode === "edit" ? "&image=<URL|dataURL|base64>" : ""}`,
      });
    }

    let resolved = null;
    const wantsEdit = effectiveMode === "edit" || (effectiveMode === "auto" && !!imageParam);
    if (wantsEdit) {
      try {
        resolved = await resolveImageInput(imageParam, mimeParam);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
      if (!resolved) {
        return sendJson(res, 400, {
          error: "Le paramètre 'image' est requis pour l'édition (data URL, URL http(s) ou base64).",
          usage: "/api/picyep/image/edit?prompt=...&image=https://exemple.com/photo.jpg",
        });
      }
    }

    const client = getClient();

    try {
      const result = await client.modifyImage({
        prompt: String(prompt).trim(),
        imageBase64: resolved ? resolved.data : null,
        mimeType: resolved ? resolved.mimeType : null,
        aspectRatio: aspectRatio || DEFAULT_ASPECT_RATIO,
        resolution: resolution || DEFAULT_RESOLUTION,
        pollTimeout,
      });

      const payload = {
        prompt: String(prompt).trim(),
        mode: resolved ? "edit" : "create",
        provider: "picyep",
        uid,
        token: result.token,
        status: result.status,
        daily_used: result.dailyUsed,
        daily_limit: result.dailyLimit,
        identity: result.identity,
        source_url: result.url,
      };

      if (urlOnly) return sendJson(res, 200, payload);

      if (result.image) {
        payload.image = { mime_type: result.image.mime_type, data: result.image.data };
        payload.dataUrl = result.dataUrl;
        payload.size = result.size;
      } else {
        payload.image_error = result.image_error || "Image non récupérée.";
      }
      return sendJson(res, 200, payload);
    } catch (err) {
      if (err instanceof PicYepError) {
        return sendJson(res, err.status || 502, {
          error: err.message,
          code: err.code || undefined,
          reason: err.reason || undefined,
          detail: err.payload || undefined,
        });
      }
      return sendJson(res, 500, { error: "Erreur interne", detail: String(err && err.message || err) });
    }
  };
}

module.exports = { createImageHandler, sendJson, readJsonBody };
