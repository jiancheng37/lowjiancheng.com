/* ──────────────────────────────────────────────────────────────────────────
   Reading the visits api/visit.js keeps, and putting them into words, the
   same way for the daily email (api/digest.js) and /admin's visitors tab
   (api/admin.js).
   ────────────────────────────────────────────────────────────────────────── */

const { redis, parse, visitsKey } = require('./_store');

/* a day's visits, earliest first */
const visitsOn = async (day) => {
  const flat = (await redis('HGETALL', visitsKey(day))) || [];
  const visits = [];
  for (let i = 1; i < flat.length; i += 2) {
    const v = parse(flat[i]);
    if (v && v.at) visits.push(v);
  }
  return visits.sort((a, b) => a.at - b.at);
};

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

/* a day in a few lines: [label, words] pairs */
const summaryOf = (visits) => {
  const n = visits.length;
  const fresh = visits.filter((v) => !v.before).length;
  const times = visits.map((v) => v.secs || 0).sort((a, b) => a - b);
  const median = times[Math.floor((times.length - 1) / 2)];
  return [
    ['Visits', `${n} (${fresh} new, ${n - fresh} returning) · typical stay ${lengthOf(median)}`],
    ['From', tally(visits.map((v) => sourceOf(v.from)))],
    ['Where', tally(visits.map((v) => countryName(v.country) || 'unknown'))],
    ['Opened', tally(visits.flatMap((v) => (v.did || []).filter((d) => !/^(read|played|followed) /.test(d)))) || 'nothing'],
  ];
};

/* one visit in three lines: who and where, how they came and stayed, what they did */
const linesOf = (v) => ({
  head: [timeOf(v.at), placeOf(v), v.network, v.device].filter(Boolean).join(' · '),
  meta: [
    `from ${sourceOf(v.from)}`,
    `stayed ${lengthOf(v.secs)}`,
    v.before ? `${ordinal(v.before + 1)} visit` : 'first visit',
    v.landing && v.landing !== '/' ? `landed on ${v.landing}` : '',
  ]
    .filter(Boolean)
    .join(' · '),
  did: (v.did || []).length ? v.did.join(', ') : 'just looked',
});

module.exports = { visitsOn, summaryOf, linesOf, dateLabel, sourceOf };
