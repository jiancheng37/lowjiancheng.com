/* ──────────────────────────────────────────────────────────────────────────
   GET /api/content → { thoughts, offKeys }: the site's writing as it is now
   (edited at /admin). Either is null when nothing's been saved yet, and the
   site keeps the defaults built into it.

   Anyone can read this, so what isn't out yet stays behind: thoughts marked
   hidden are left off, and ones marked soon come without their writing. The
   admin page reads the whole lists through api/admin.js instead.

   Held at Vercel's edge for a few seconds so a crowd of visitors costs the
   store one read every few seconds, not one each.
   ────────────────────────────────────────────────────────────────────────── */

const { redis, KINDS, contentKey, parse } = require('./_store');

const outNow = (thoughts) => thoughts && thoughts.filter((t) => !t.hidden).map((t) => (t.soon ? { ...t, body: '' } : t));

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'GET only' });
  }
  try {
    const [thoughts, offKeys] = (await redis('MGET', ...KINDS.map(contentKey))).map(parse);
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=300');
    return res.status(200).json({ thoughts: outNow(thoughts), offKeys });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(err.status || 502).json({ error: 'content unavailable' });
  }
};
