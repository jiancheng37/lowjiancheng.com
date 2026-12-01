/* ──────────────────────────────────────────────────────────────────────────
   GET /api/content → { thoughts, offKeys }: the site's writing as it is now
   (edited at /admin). Either is null when nothing's been saved yet, and the
   site keeps the defaults built into it.

   Held at Vercel's edge for a few seconds so a crowd of visitors costs the
   store one read every few seconds, not one each; ?fresh skips that (the
   admin page asks this way, to see what it just saved).
   ────────────────────────────────────────────────────────────────────────── */

const { redis, KINDS, contentKey, parse } = require('./_store');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'GET only' });
  }
  const fresh = req.query && req.query.fresh !== undefined;
  try {
    const [thoughts, offKeys] = (await redis('MGET', ...KINDS.map(contentKey))).map(parse);
    res.setHeader('Cache-Control', fresh ? 'no-store' : 'public, s-maxage=10, stale-while-revalidate=300');
    return res.status(200).json({ thoughts, offKeys });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(err.status || 502).json({ error: 'content unavailable' });
  }
};
