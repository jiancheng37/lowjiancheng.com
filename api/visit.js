/* ──────────────────────────────────────────────────────────────────────────
   POST /api/visit — the page reporting a visit (src/piano/visit.ts), kept
   for the daily email (api/digest.js).

     { id, kind: 'start', from, landing, before, lang, tz, screen }
     { id, kind: 'leave', secs, did: [...] }      sent again each time the tab is hidden

   Each day's visits (by Singapore time) are one Redis hash, visits:<date>,
   kept 60 days. On 'start' this adds what only the server can see: the
   place (Vercel's geolocation headers), the browser and device (from the
   user agent) and the network the visit came from (ipinfo.io: usually a
   phone or home provider, sometimes a company or university). The network
   address itself is never stored.

   Set IPINFO_TOKEN (free at ipinfo.io) for more than ipinfo's anonymous
   allowance; without it the network is looked up while that lasts.
   ────────────────────────────────────────────────────────────────────────── */

const crypto = require('crypto');
const { redis, parse, dayOf, visitsKey } = require('./_store');

const KEEP_DAYS = 60;
const MOST_A_DAY = 3000;
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pagespeed|ptst|vercel|prerender|monitor|uptime/i;

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

const decode = (v) => {
  try {
    return decodeURIComponent(String(v || ''));
  } catch {
    return String(v || '');
  }
};

/* "iPhone · Safari", "Mac · Chrome", from the user agent */
const deviceOf = (ua) => {
  const device = /iPad/.test(ua)
    ? 'iPad'
    : /iPhone/.test(ua)
      ? 'iPhone'
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? 'Android phone'
          : 'Android tablet'
        : /Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /CrOS/.test(ua)
              ? 'Chromebook'
              : /Linux/.test(ua)
                ? 'Linux'
                : 'unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /LinkedInApp/.test(ua)
          ? 'LinkedIn app'
          : /Instagram/.test(ua)
            ? 'Instagram app'
            : /FBAN|FBAV/.test(ua)
              ? 'Facebook app'
              : /Firefox\/|FxiOS/.test(ua)
                ? 'Firefox'
                : /Chrome\/|CriOS/.test(ua)
                  ? 'Chrome'
                  : /Safari\//.test(ua)
                    ? 'Safari'
                    : 'unknown browser';
  return `${device} · ${browser}`;
};

/* who runs the network, e.g. "Singapore Telecommunications Ltd"; '' if it can't be found quickly */
const networkOf = async (ip) => {
  if (!ip || /^(127\.|10\.|192\.168\.|::1$)/.test(ip)) return '';
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 1500);
  try {
    const token = process.env.IPINFO_TOKEN;
    const r = await fetch(`https://ipinfo.io/${encodeURIComponent(ip)}/json${token ? `?token=${token}` : ''}`, {
      signal: ctl.signal,
    });
    if (!r.ok) return '';
    const body = await r.json();
    return clip(String(body.org || body.as_name || '').replace(/^AS\d+\s+/, ''), 120);
  } catch {
    return '';
  } finally {
    clearTimeout(t);
  }
};

const readBody = (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return parse(req.body) || {};
  return {};
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'POST only' });
  }
  const body = readBody(req);
  const id = String(body.id || '');
  if (!/^[a-z0-9]{8,24}$/.test(id)) return res.status(400).json({ error: 'no visit id' });
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOTS.test(ua)) return res.status(204).end();

  try {
    if (body.kind === 'start') {
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      /* a page reloading itself over and over shouldn't fill the day: 30 visits per address every 10 minutes */
      const limitKey = `visits:recent:${crypto.createHash('sha256').update(`visit:${ip}`).digest('hex').slice(0, 24)}`;
      const recent = Number(await redis('INCR', limitKey));
      if (recent === 1) await redis('EXPIRE', limitKey, '600');
      if (recent > 30) return res.status(204).end();

      const now = Date.now();
      const day = dayOf(now);
      const key = visitsKey(day);
      if (Number(await redis('HLEN', key)) >= MOST_A_DAY) return res.status(204).end();
      const visit = {
        at: now,
        city: decode(req.headers['x-vercel-ip-city']),
        region: decode(req.headers['x-vercel-ip-country-region']),
        country: String(req.headers['x-vercel-ip-country'] || ''),
        network: '',
        device: deviceOf(ua),
        from: clip(body.from, 300),
        landing: clip(body.landing, 200),
        before: Math.max(0, Math.min(9999, Number(body.before) || 0)),
        lang: clip(body.lang, 20),
        tz: clip(body.tz, 60),
        screen: clip(body.screen, 20),
        secs: 0,
        did: [],
      };
      await redis('HSET', key, id, JSON.stringify(visit));
      await redis('EXPIRE', key, String(KEEP_DAYS * 86400));
      await redis('SET', `visits:day:${id}`, day, 'EX', '172800');
      /* the network last, since looking it up can take a while and a quick visitor may have reported leaving by then:
         it's added to whatever's there now */
      const network = await networkOf(ip);
      if (network) await redis('HSET', key, id, JSON.stringify({ ...(parse(await redis('HGET', key, id)) || visit), network }));
      return res.status(204).end();
    }

    if (body.kind === 'leave') {
      const day = await redis('GET', `visits:day:${id}`);
      if (!day) return res.status(204).end();
      const key = visitsKey(day);
      const visit = parse(await redis('HGET', key, id));
      if (!visit) return res.status(204).end();
      const did = Array.isArray(body.did) ? body.did.filter((d) => typeof d === 'string').slice(0, 60) : [];
      visit.did = [...new Set([...(visit.did || []), ...did.map((d) => d.slice(0, 120))])].slice(0, 60);
      visit.secs = Math.max(visit.secs || 0, Math.min(86400, Number(body.secs) || 0));
      await redis('HSET', key, id, JSON.stringify(visit));
      return res.status(204).end();
    }

    return res.status(400).json({ error: 'kind must be start or leave' });
  } catch {
    return res.status(502).json({ error: 'store unavailable' });
  }
};
