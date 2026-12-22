/* ──────────────────────────────────────────────────────────────────────────
   POST /api/admin — what the /admin page does, behind a password.

   Set ADMIN_PASSWORD in Vercel (Settings → Environment Variables). Logging
   in trades it for a token good for 30 days, signed with the password, so
   changing the password signs every device out. A network address gets
   eight tries every fifteen minutes.

     { action: 'login', password }            → { token }
   and with the header  Authorization: Bearer <token>:
     { action: 'content' }                    → { thoughts, offKeys }: what's published, hidden thoughts and all
     { action: 'save', kind, items }          → { ok, at, rev }   kind: 'thoughts' | 'offKeys'
     { action: 'drafts' }                     → { thoughts, offKeys }: each { rev, at, base, items } or null
     { action: 'draft', kind, rev, base, items }  → { rev, at }, or 409 { draft } if another device got there first
     { action: 'history', kind }              → { versions: [{ at, items }] }, newest first
     { action: 'upload', name, type, data }   → { url }      data: the image, base64
     { action: 'visits', day? }               → { days: [{ day, label, n }], day, summary, visits }
                                                the last 60 days newest first, and one day's visits
                                                (today's if none is asked for), put into words as the
                                                daily email does (api/_visits.js)

   A draft is what's being written in /admin and isn't on the site yet,
   synced a moment after each pause in typing so any device can pick it up.
   Each write says which revision it builds on; if another device has
   written since, it's turned away with theirs, so neither is lost quietly.
   Publishing (save) clears the draft, as items: null.

   Uploads go to the Vercel Blob store connected to the project (Storage →
   Blob, which adds BLOB_READ_WRITE_TOKEN). The page shrinks a photo before
   sending it, so it fits well under the 4.5 MB a request can carry.
   ────────────────────────────────────────────────────────────────────────── */

const crypto = require('crypto');
const { redis, pipeline, KINDS, contentKey, historyKey, draftKey, parse, dayOf, visitsKey } = require('./_store');
const { visitsOn, summaryOf, linesOf, dateLabel } = require('./_visits');

const DAY = 24 * 60 * 60 * 1000;
const sha = (s) => crypto.createHash('sha256').update(s).digest();

const password = () => process.env.ADMIN_PASSWORD || '';
const sign = (exp) => crypto.createHmac('sha256', password()).update(`admin.${exp}`).digest('base64url');
const tokenFor = () => {
  const exp = Date.now() + 30 * DAY;
  return `${exp}.${sign(exp)}`;
};
const tokenOk = (token) => {
  const [exp, mac] = String(token || '').split('.');
  if (!exp || !mac || !(Number(exp) > Date.now())) return false;
  const want = Buffer.from(sign(exp));
  const got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
};

/* ── what's allowed in: the shapes the site draws, with room to spare ── */
const text = (v, max) => typeof v === 'string' && v.length <= max;
const flag = (v) => v === undefined || typeof v === 'boolean';
const CHECKS = {
  thoughts: {
    most: 200,
    ok: (t) => t && text(t.date, 40) && text(t.title, 200) && text(t.body, 100000) && flag(t.soon) && flag(t.hidden),
    keep: (t) => ({
      date: t.date,
      title: t.title,
      body: t.body,
      ...(t.soon ? { soon: true } : {}),
      ...(t.hidden ? { hidden: true } : {}),
    }),
  },
  offKeys: {
    most: 40,
    ok: (p) => p && text(p.label, 60) && text(p.photo, 600) && text(p.alt, 300) && text(p.caption, 200) && text(p.body, 8000),
    keep: (p) => ({ label: p.label, photo: p.photo, alt: p.alt, caption: p.caption, body: p.body }),
  },
};

const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

const ipKey = (req) => {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '')
    .split(',')[0]
    .trim();
  return `admin:tries:${crypto.createHash('sha256').update(`piano-admin:${ip}`).digest('hex').slice(0, 24)}`;
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'POST only' });
  }
  if (!password()) return res.status(503).json({ error: 'ADMIN_PASSWORD is not set in Vercel' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  try {
    if (body.action === 'login') {
      const key = ipKey(req);
      const tries = Number(await redis('INCR', key));
      if (tries === 1) await redis('EXPIRE', key, '900');
      if (tries > 8) return res.status(429).json({ error: 'too many tries, wait fifteen minutes' });
      const ok = crypto.timingSafeEqual(sha(String(body.password || '')), sha(password()));
      if (!ok) return res.status(401).json({ error: 'wrong password' });
      await redis('DEL', key);
      return res.status(200).json({ token: tokenFor() });
    }

    const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tokenOk(auth)) return res.status(401).json({ error: 'signed out' });

    if (body.action === 'visits') {
      const today = dayOf(Date.now());
      const days = Array.from({ length: 60 }, (_, i) => dayOf(Date.now() - i * DAY));
      const counts = await pipeline(days.map((d) => ['HLEN', visitsKey(d)]));
      const day = days.includes(body.day) ? body.day : today;
      const visits = await visitsOn(day);
      return res.status(200).json({
        days: days.map((d, i) => ({ day: d, label: d === today ? 'today' : dateLabel(d), n: Number(counts[i]) || 0 })),
        day,
        summary: visits.length ? summaryOf(visits) : [],
        visits: visits.map((v) => ({ ...linesOf(v), at: v.at, before: v.before || 0 })).reverse(),
      });
    }

    if (body.action === 'content') {
      const raw = await redis('MGET', ...KINDS.map(contentKey));
      return res.status(200).json(Object.fromEntries(KINDS.map((k, i) => [k, parse(raw[i])])));
    }

    if (body.action === 'drafts') {
      const raw = await redis('MGET', ...KINDS.map(draftKey));
      return res.status(200).json(Object.fromEntries(KINDS.map((k, i) => [k, parse(raw[i])])));
    }

    /* the draft after this one: a revision past whatever's there */
    const nextDraft = async (kind, items, base) => {
      const now = parse(await redis('GET', draftKey(kind)));
      const draft = { rev: ((now && Number(now.rev)) || 0) + 1, at: new Date().toISOString(), base: items ? String(base || '') : '', items };
      await redis('SET', draftKey(kind), JSON.stringify(draft));
      return draft;
    };

    if (body.action === 'draft') {
      if (!KINDS.includes(body.kind)) return res.status(400).json({ error: 'unknown kind' });
      const check = CHECKS[body.kind];
      const items = body.items === null ? null : body.items;
      if (items !== null && (!Array.isArray(items) || items.length > check.most || !items.every(check.ok))) {
        return res.status(400).json({ error: 'that doesn’t look right: a field is missing or too long' });
      }
      const now = parse(await redis('GET', draftKey(body.kind)));
      if (((now && Number(now.rev)) || 0) !== Number(body.rev || 0)) return res.status(409).json({ draft: now });
      const { rev, at } = await nextDraft(body.kind, items && items.map(check.keep), String(body.base || '').slice(0, 40));
      return res.status(200).json({ rev, at });
    }

    if (body.action === 'save' || body.action === 'history') {
      if (!KINDS.includes(body.kind)) return res.status(400).json({ error: 'unknown kind' });
      const check = CHECKS[body.kind];

      if (body.action === 'history') {
        const versions = (await redis('LRANGE', historyKey(body.kind), '0', '19')).map(parse).filter(Boolean);
        return res.status(200).json({ versions });
      }

      const items = body.items;
      if (!Array.isArray(items) || items.length > check.most || !items.every(check.ok)) {
        return res.status(400).json({ error: 'that doesn’t look right: a field is missing or too long' });
      }
      if (body.kind === 'offKeys' && !items.length) return res.status(400).json({ error: 'the notebook needs at least one entry' });
      const clean = items.map(check.keep);
      const at = new Date().toISOString();
      const json = JSON.stringify(clean);
      await redis('SET', contentKey(body.kind), json);
      await redis('LPUSH', historyKey(body.kind), JSON.stringify({ at, items: clean }));
      await redis('LTRIM', historyKey(body.kind), '0', '19');
      const { rev } = await nextDraft(body.kind, null);
      return res.status(200).json({ ok: true, at, rev });
    }

    if (body.action === 'upload') {
      const ext = IMAGE_TYPES[body.type];
      if (!ext || typeof body.data !== 'string') return res.status(400).json({ error: 'a jpeg, png, webp or gif, please' });
      const bytes = Buffer.from(body.data, 'base64');
      if (!bytes.length || bytes.length > 3.5 * 1024 * 1024) return res.status(413).json({ error: 'that picture is too big' });
      if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({ error: 'no Blob store connected in Vercel' });
      const stem =
        String(body.name || 'photo')
          .toLowerCase()
          .replace(/\.[a-z0-9]+$/, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'photo';
      const { put } = await import('@vercel/blob');
      const blob = await put(`uploads/${stem}.${ext}`, bytes, { access: 'public', contentType: body.type, addRandomSuffix: true });
      return res.status(200).json({ url: blob.url });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (err) {
    return res.status(err.status || 502).json({ error: err.status === 503 ? 'store not connected' : 'something went wrong, try again' });
  }
};
