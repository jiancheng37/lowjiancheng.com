/* ──────────────────────────────────────────────────────────────────────────
   GET /api/digest — the daily email of who visited, run by Vercel's cron
   (vercel.json) each morning for the day before, by Singapore time.

   Needs, in Vercel → Settings → Environment Variables:
     RESEND_API_KEY   from resend.com (free: 100 emails a day)
     DIGEST_TO        where the email goes. Until you verify a domain with
                      Resend it can only be the address you signed up with
     CRON_SECRET      any long random string; Vercel's cron sends it, and
                      nothing else can set the email off without it
     DIGEST_FROM      optional, e.g. "Site visits <visits@lowjiancheng.com>"
                      once that domain is verified with Resend

   To send one by hand (e.g. to try it, or today's so far):
     curl -H "Authorization: Bearer $CRON_SECRET" "https://www.lowjiancheng.com/api/digest?day=today"
   ?day=YYYY-MM-DD sends that day's again.
   ────────────────────────────────────────────────────────────────────────── */

const { redis, parse, dayOf, visitsKey } = require('./_store');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const countryName = (code) => {
  if (!code) return '';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
};

const placeOf = (v) => {
  const country = countryName(v.country);
  if (!country) return 'somewhere unknown';
  return v.city && v.city !== country ? `${v.city}, ${country}` : country;
};

/* where they came from, by name: "LinkedIn", "google.com", or "direct" for a typed or app-opened link */
const sourceOf = (from) => {
  if (!from) return 'direct';
  let host = from;
  try {
    host = new URL(from).host || from;
  } catch {
    /* keep it as is */
  }
  host = host.replace(/^www\./, '');
  if (/linkedin\.com$|lnkd\.in$|com\.linkedin/.test(host)) return 'LinkedIn';
  if (/(^|\.)google\./.test(host)) return 'Google';
  if (/github\.com$/.test(host)) return 'GitHub';
  if (/(^|\.)(t\.co|twitter\.com|x\.com)$/.test(host)) return 'X';
  if (/instagram\.com$/.test(host)) return 'Instagram';
  if (/facebook\.com$/.test(host)) return 'Facebook';
  if (/bing\.com$/.test(host)) return 'Bing';
  return host;
};

const timeOf = (ms) =>
  new Date(ms).toLocaleTimeString('en-SG', { timeZone: 'Asia/Singapore', hour: 'numeric', minute: '2-digit' }).toLowerCase();

const lengthOf = (secs) => {
  if (!secs) return 'under 1s';
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  if (m < 60) return `${m}m ${String(secs % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

/* "LinkedIn 3 · direct 2 · Google 1" */
const tally = (list) => {
  const counts = new Map();
  list.filter(Boolean).forEach((x) => counts.set(x, (counts.get(x) || 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(' · ');
};

const dateLabel = (day) =>
  new Date(`${day}T12:00:00+08:00`).toLocaleDateString('en-SG', {
    timeZone: 'Asia/Singapore',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

const compose = (day, visits) => {
  const label = dateLabel(day);
  const n = visits.length;
  if (!n) {
    return {
      subject: `No visitors on ${label}`,
      text: `No one visited lowjiancheng.com on ${label}.`,
      html: `<p style="font-family:Georgia,serif">No one visited lowjiancheng.com on ${esc(label)}.</p>`,
    };
  }
  const fresh = visits.filter((v) => !v.before).length;
  const times = visits.map((v) => v.secs || 0).sort((a, b) => a - b);
  const median = times[Math.floor((times.length - 1) / 2)];
  const summary = [
    ['Visits', `${n} (${fresh} new, ${n - fresh} returning) · typical stay ${lengthOf(median)}`],
    ['From', tally(visits.map((v) => sourceOf(v.from)))],
    ['Where', tally(visits.map((v) => countryName(v.country) || 'unknown'))],
    ['Opened', tally(visits.flatMap((v) => (v.did || []).filter((d) => !/^(read|played|followed) /.test(d)))) || 'nothing'],
  ];
  const rows = visits.map((v) => {
    const head = [timeOf(v.at), placeOf(v), v.network, v.device].filter(Boolean).join(' · ');
    const meta = [
      `from ${sourceOf(v.from)}`,
      `stayed ${lengthOf(v.secs)}`,
      v.before ? `${ordinal(v.before + 1)} visit` : 'first visit',
      v.landing && v.landing !== '/' ? `landed on ${v.landing}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const did = (v.did || []).length ? v.did.join(', ') : 'just looked';
    return { head, meta, did };
  });

  const text = [
    `${n} visitor${n === 1 ? '' : 's'} on ${label}`,
    '',
    ...summary.map(([k, v]) => `${k}: ${v}`),
    '',
    ...rows.map((r) => `${r.head}\n  ${r.meta}\n  ${r.did}`),
  ].join('\n');

  const cell = 'padding:2px 12px 2px 0;vertical-align:top';
  const html = `<div style="font-family:Georgia,serif;font-size:15px;line-height:1.45;color:#111;max-width:640px">
<h2 style="font-weight:normal;margin:0 0 12px">${n} visitor${n === 1 ? '' : 's'} on ${esc(label)}</h2>
<table style="border-collapse:collapse;margin-bottom:20px">${summary
    .map(([k, v]) => `<tr><td style="${cell};color:#777">${esc(k)}</td><td style="${cell}">${esc(v)}</td></tr>`)
    .join('')}</table>
${rows
  .map(
    (r) => `<div style="border-top:1px solid #ddd;padding:10px 0">
<div>${esc(r.head)}</div>
<div style="color:#777;font-size:13px">${esc(r.meta)}</div>
<div style="font-size:13px;margin-top:2px">${esc(r.did)}</div>
</div>`,
  )
  .join('\n')}
</div>`;

  return { subject: `${n} visitor${n === 1 ? '' : 's'} on ${label}`, text, html };
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'not allowed' });
  const key = process.env.RESEND_API_KEY;
  const to = process.env.DIGEST_TO;
  if (!key || !to) return res.status(503).json({ error: 'set RESEND_API_KEY and DIGEST_TO' });

  const asked = String((req.query && req.query.day) || '');
  const scheduled = !asked;
  const day = asked === 'today' ? dayOf(Date.now()) : /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : dayOf(Date.now() - 86400000);
  const sentKey = `visits:sent:${day}`;

  try {
    /* the cron can fire twice; only the first sends */
    if (scheduled && (await redis('SET', sentKey, '1', 'NX', 'EX', '604800')) !== 'OK') {
      return res.status(200).json({ ok: true, skipped: 'already sent' });
    }
    const flat = (await redis('HGETALL', visitsKey(day))) || [];
    const visits = [];
    for (let i = 1; i < flat.length; i += 2) {
      const v = parse(flat[i]);
      if (v && v.at) visits.push(v);
    }
    visits.sort((a, b) => a.at - b.at);
    const mail = compose(day, visits);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.DIGEST_FROM || 'Site visits <onboarding@resend.dev>',
        to: to.split(',').map((s) => s.trim()),
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      }),
    });
    if (!r.ok) {
      if (scheduled) await redis('DEL', sentKey).catch(() => undefined);
      return res.status(502).json({ error: `email service answered ${r.status}`, detail: (await r.text()).slice(0, 300) });
    }
    return res.status(200).json({ ok: true, day, visits: visits.length });
  } catch (err) {
    if (scheduled) await redis('DEL', sentKey).catch(() => undefined);
    return res.status(502).json({ error: String(err.message || err) });
  }
};

module.exports.compose = compose;
