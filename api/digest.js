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

const { redis, dayOf } = require('./_store');
const { visitsOn, summaryOf, linesOf, dateLabel } = require('./_visits');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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
  const summary = summaryOf(visits);
  const rows = visits.map(linesOf);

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
    const visits = await visitsOn(day);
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
