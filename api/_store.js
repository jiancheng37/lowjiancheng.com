/* ──────────────────────────────────────────────────────────────────────────
   Shared by the API routes (the underscore keeps Vercel from serving this
   file as a route of its own).

   The Upstash Redis store connected to this project in Vercel (Storage →
   Upstash for Redis) adds its REST address and token as environment
   variables; any of the usual names work, with or without a custom prefix.

   What's kept there for the site's writing:
     content:thoughts            the thoughts, as JSON (see src/piano/thoughts.ts)
     content:offKeys             the notebook's entries, as JSON (src/piano/offKeys.ts)
     content:history:<kind>      the last 20 saved versions of each, newest first, to go back to
     content:draft:<kind>        unpublished changes in /admin, synced as they're typed:
                                 { rev, at, base, items }, items null once published or thrown away

   And for the daily visits email (api/visit.js, api/digest.js):
     visits:<date>               that day's visits (Singapore time), one hash field per visit, kept 60 days
     visits:day:<id>             which day a visit started on, for its later reports
     visits:sent:<date>          set once that day's email has gone out
   ────────────────────────────────────────────────────────────────────────── */

const fromEnv = (suffixes) => {
  const key = Object.keys(process.env).find((k) => suffixes.some((s) => k === s || k.endsWith(`_${s}`)));
  return key ? process.env[key] : undefined;
};

const storeAddress = () => ({
  url: fromEnv(['KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL']),
  token: fromEnv(['KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN']),
});

/* one Redis command, e.g. redis('GET', 'key'); throws if the store isn't connected or says no */
const redis = async (...command) => {
  const { url, token } = storeAddress();
  if (!url || !token) throw Object.assign(new Error('store not connected'), { status: 503 });
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!r.ok) throw new Error(`store answered ${r.status}`);
  const body = await r.json();
  if (body.error) throw new Error(body.error);
  return body.result;
};

/* several commands in one trip, e.g. pipeline([['HLEN', 'a'], ['HLEN', 'b']]) → their results in order */
const pipeline = async (commands) => {
  const { url, token } = storeAddress();
  if (!url || !token) throw Object.assign(new Error('store not connected'), { status: 503 });
  const r = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error(`store answered ${r.status}`);
  return (await r.json()).map((x) => {
    if (x.error) throw new Error(x.error);
    return x.result;
  });
};

const KINDS = ['thoughts', 'offKeys'];
const contentKey = (kind) => `content:${kind}`;
const historyKey = (kind) => `content:history:${kind}`;
const draftKey = (kind) => `content:draft:${kind}`;

/* the date in Singapore, e.g. 2026-12-06 */
const dayOf = (ms) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
const visitsKey = (day) => `visits:${day}`;

const parse = (raw) => {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

module.exports = { fromEnv, redis, pipeline, KINDS, contentKey, historyKey, draftKey, parse, dayOf, visitsKey };
