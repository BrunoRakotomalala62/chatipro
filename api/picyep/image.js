/**
 * GET/POST /api/picyep/image — Génération / modification d'image (picyep.com)
 *
 * Mode automatique :
 *   - Sans `image`   → génération texte→image (create)
 *   - Avec `image`   → modification image (edit, image-to-image)
 *
 * Paramètres : prompt, image, mime_type, aspect_ratio, resolution,
 *              uid, fast_mode, poll_timeout, url_only
 *
 * Exemples :
 *   GET  /api/picyep/image?prompt=un%20chat%20sur%20un%20banc,%20style%20réaliste
 *   GET  /api/picyep/image?prompt=changer%20le%20fond%20en%20plage&image=https://exemple.com/photo.jpg
 *   POST /api/picyep/image { "prompt": "...", "image": "data:image/jpeg;base64,..." }
 */
const { createImageHandler } = require("../../lib/picyep-http");

module.exports = createImageHandler({ mode: "auto" });
