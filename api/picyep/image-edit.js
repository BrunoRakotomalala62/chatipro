/**
 * GET/POST /api/picyep/image/edit — Modification d'image (image-to-image)
 *
 * Route explicite d'édition : `image` est requis. Identique à
 * /api/picyep/image mais force le mode édition.
 *
 * Paramètres : prompt, image, mime_type, aspect_ratio, resolution,
 *              uid, fast_mode, poll_timeout, url_only
 *
 * Exemples :
 *   GET  /api/picyep/image/edit?prompt=changer%20le%20fond%20en%20plage&image=https://exemple.com/photo.jpg
 *   POST /api/picyep/image/edit { "prompt": "...", "image": "data:image/jpeg;base64,..." }
 */
const { createImageHandler } = require("../../lib/picyep-http");

module.exports = createImageHandler({ mode: "edit" });
