/**
 * Vision (images) — chati.pro n'accepte aucune image dans son API de chat.
 * Les requêtes qui contiennent des images sont donc transmises à l'API
 * chat-free-gpt (modèle gpt-5.6-luna, testé avec plusieurs images).
 *
 * Variables d'environnement (optionnelles) :
 *   VISION_BASE_URL  (défaut https://chat-free-gpt.vercel.app)
 *   VISION_MODEL     (défaut gpt-5.6-luna)
 */
const VISION_BASE_URL = (process.env.VISION_BASE_URL || "https://chat-free-gpt.vercel.app").replace(/\/+$/, "");
const VISION_MODEL = process.env.VISION_MODEL || "gpt-5.6-luna";
const MAX_IMAGES = 4; // limite de l'API chat-free-gpt

/**
 * Normalise la liste d'images (data URL ou URL http(s)).
 * Retourne { images } ou lève une erreur 400-like.
 */
function normalizeImages(value) {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  const images = list.map((v) => String(v).trim()).filter(Boolean);
  for (const img of images) {
    if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(img) && !/^https?:\/\//i.test(img)) {
      throw new Error("Chaque image doit être une data URL (data:image/...;base64,...) ou une URL http(s).");
    }
  }
  if (images.length > MAX_IMAGES) {
    throw new Error(`Maximum ${MAX_IMAGES} images par message.`);
  }
  return images;
}

/**
 * Envoie prompt + images à l'API vision. Retourne { reply, model, uid, tokens }.
 */
async function callVision({ prompt, images, uid }) {
  const res = await fetch(`${VISION_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      prompt: String(prompt),
      model: VISION_MODEL,
      uid: uid || undefined,
      images,
    }),
    signal: AbortSignal.timeout(90000),
  });
  let data = null;
  try { data = await res.json(); } catch { /* non JSON */ }
  if (!res.ok || !data || data.success === false) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    const err = new Error(`Service vision indisponible : ${msg}`);
    err.status = res.status >= 400 && res.status < 600 ? res.status : 502;
    throw err;
  }
  return {
    reply: data.reply || "",
    model: data.model || VISION_MODEL,
    uid: data.uid ?? uid ?? "",
    tokens: data.tokens ?? null,
  };
}

module.exports = { VISION_BASE_URL, VISION_MODEL, MAX_IMAGES, normalizeImages, callVision };
