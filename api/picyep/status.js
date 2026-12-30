/**
 * GET /api/picyep/status — État du pool d'identités PicYep (rotation)
 *
 * Retourne le nombre d'identités, le quota local par identité et l'identité
 * courante. Utile pour surveiller la rotation et le quota.
 */
const { applyCors } = require("../../lib/chati");
const { getClient } = require("../../lib/picyep");

module.exports = async function handler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ error: "Méthode non autorisée. Utilisez GET." }));
  }
  const client = getClient();
  return res.end(JSON.stringify({
    provider: "picyep",
    daily_limit: client.dailyLimit,
    pool_size: client.identities.length,
    current_index: client._index,
    identities: client.identitiesInfo(),
  }, null, 2));
};
