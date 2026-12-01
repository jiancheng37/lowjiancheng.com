/* ──────────────────────────────────────────────────────────────────────────
   Development only (react-scripts start picks this file up; builds ignore
   it): answers /api/<name> with api/<name>.js, the way Vercel does when the
   site's deployed, so /admin and the live content work on localhost too.
   They need the same environment variables as on Vercel: put them in
   .env.local (`vercel env pull .env.local` fetches them).
   ────────────────────────────────────────────────────────────────────────── */

const path = require('path');

const readJson = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve({});
      }
    });
  });

module.exports = (app) => {
  app.use('/api/:name', async (req, res) => {
    const name = String(req.params.name || '');
    if (!/^[a-z]+$/.test(name)) return res.status(404).end();
    let handler;
    try {
      handler = require(path.join(__dirname, '..', 'api', `${name}.js`));
    } catch {
      return res.status(404).json({ error: 'no such route' });
    }
    if ((req.headers['content-type'] || '').includes('application/json')) req.body = await readJson(req);
    return handler(req, res);
  });
};
