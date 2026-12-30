/**
 * Local dev server (zero dependencies, Node >= 18).
 * Mounts the same handlers as Vercel at /api/chat and /api/models.
 *
 *   node server.js
 *   curl "http://localhost:3000/api/chat?prompt=bonjour&model=claude&uid=123"
 */
const http = require("http");

const chatHandler = require("./api/chat");
const modelsHandler = require("./api/models");
const imageHandler = require("./api/image");
const imageEditHandler = require("./api/image-edit");
// --- ai-chatpro.com (module indépendant, ajouté sans toucher l'existant) ---
const aichatproModelsHandler = require("./api/aichatpro/models");
const aichatproImageHandler = require("./api/aichatpro/image");
const aichatproImageEditHandler = require("./api/aichatpro/image-edit");
// --- picyep.com (module indépendant, ajouté sans toucher l'existant) ---
const picyepImageHandler = require("./api/picyep/image");
const picyepImageEditHandler = require("./api/picyep/image-edit");
const picyepStatusHandler = require("./api/picyep/status");

const PORT = process.env.PORT || 3000;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname === "/api/chat" || url.pathname === "/api/chat/") {
      return await chatHandler(req, res);
    }
    if (url.pathname === "/api/models" || url.pathname === "/api/models/") {
      return await modelsHandler(req, res);
    }
    if (url.pathname === "/api/image/edit" || url.pathname === "/api/image/edit/") {
      return await imageEditHandler(req, res);
    }
    if (url.pathname === "/api/image" || url.pathname === "/api/image/") {
      return await imageHandler(req, res);
    }
    // --- routes ai-chatpro.com (ajout additif) ---
    if (url.pathname === "/api/aichatpro/models" || url.pathname === "/api/aichatpro/models/") {
      return await aichatproModelsHandler(req, res);
    }
    if (url.pathname === "/api/aichatpro/image/edit" || url.pathname === "/api/aichatpro/image/edit/") {
      return await aichatproImageEditHandler(req, res);
    }
    if (url.pathname === "/api/aichatpro/image" || url.pathname === "/api/aichatpro/image/") {
      return await aichatproImageHandler(req, res);
    }
    // --- routes picyep.com (ajout additif) ---
    if (url.pathname === "/api/picyep/image/edit" || url.pathname === "/api/picyep/image/edit/") {
      return await picyepImageEditHandler(req, res);
    }
    if (url.pathname === "/api/picyep/image" || url.pathname === "/api/picyep/image/") {
      return await picyepImageHandler(req, res);
    }
    if (url.pathname === "/api/picyep/status" || url.pathname === "/api/picyep/status/") {
      return await picyepStatusHandler(req, res);
    }
    if (url.pathname === "/" || url.pathname === "/api") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(JSON.stringify({
        name: "chatipro API",
        endpoints: [
          "/api/chat", "/api/models", "/api/image", "/api/image/edit",
          "/api/aichatpro/models", "/api/aichatpro/image", "/api/aichatpro/image/edit",
          "/api/picyep/image", "/api/picyep/image/edit", "/api/picyep/status",
        ],
        example: "/api/chat?prompt=bonjour&model=gpt-6-luna&uid=123",
      }, null, 2));
    }
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Route inconnue. Utilisez /api/chat." }));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Erreur interne", detail: String(err && err.message || err) }));
  }
});

server.listen(PORT, () => {
  console.log(`chatipro API démarrée sur http://localhost:${PORT}`);
  console.log(`Exemple : curl "http://localhost:${PORT}/api/chat?prompt=bonjour&uid=123"`);
});
