/* ──────────────────────────────────────────────────────────────────────────
   What a visit was like, for the daily email (see api/visit.js and
   api/digest.js). The page reports twice: once when it opens (where they
   came from, their screen and language; the server adds the place and
   network), and again each time the tab is hidden or closed, with what
   they've done so far and how long they've had the page in front of them.

   Only on the live site and its previews, and never for you: opening /admin
   on a browser marks it as yours, and so does visiting the site with ?me
   once (?me=off undoes it).
   ────────────────────────────────────────────────────────────────────────── */

const ME_KEY = 'jc-me';
const SEEN_KEY = 'jc-visits'; // how many times this browser has opened the site before

const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) window.localStorage.removeItem(k);
      else window.localStorage.setItem(k, v);
    } catch {
      /* private mode: fine */
    }
  },
};

const live = () => /(^|\.)lowjiancheng\.com$|\.vercel\.app$/.test(window.location.hostname);

const isMe = () => {
  const me = new URLSearchParams(window.location.search).get('me');
  if (me !== null) store.set(ME_KEY, me === 'off' ? null : '1');
  return store.get(ME_KEY) === '1' || store.get('jc-admin') !== null;
};

let id: string | null = null;
const did: string[] = [];
let shownFor = 0; // ms the page has been visible
let shownSince: number | null = null;
let sentDid = -1;
let sentSecs = -1;

const send = (body: object) => {
  const data = JSON.stringify(body);
  try {
    if (navigator.sendBeacon?.(`/api/visit`, new Blob([data], { type: 'application/json' }))) return;
  } catch {
    /* fall through */
  }
  fetch('/api/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: data, keepalive: true }).catch(
    () => undefined,
  );
};

const report = () => {
  if (!id) return;
  const secs = Math.round((shownFor + (shownSince === null ? 0 : performance.now() - shownSince)) / 1000);
  if (did.length === sentDid && secs === sentSecs) return;
  sentDid = did.length;
  sentSecs = secs;
  send({ id, kind: 'leave', secs, did });
};

/* call once when the page opens */
export const startVisit = () => {
  if (id || !live() || isMe()) return;
  id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const before = Number(store.get(SEEN_KEY)) || 0;
  store.set(SEEN_KEY, String(before + 1));
  if (document.visibilityState === 'visible') shownSince = performance.now();
  let from = '';
  try {
    from = document.referrer && new URL(document.referrer).host !== window.location.host ? document.referrer : '';
  } catch {
    /* no referrer */
  }
  send({
    id,
    kind: 'start',
    from: from.slice(0, 300),
    landing: (window.location.pathname + window.location.hash).slice(0, 200),
    before,
    lang: navigator.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${window.screen.width}x${window.screen.height}`,
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (shownSince !== null) shownFor += performance.now() - shownSince;
      shownSince = null;
      report();
    } else if (shownSince === null) {
      shownSince = performance.now();
    }
  });
  window.addEventListener('pagehide', report);
  /* links out: which of the socials (or anything else) they followed */
  document.addEventListener(
    'click',
    (e) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a) return;
      try {
        const u = new URL(a.href, window.location.href);
        if (u.protocol === 'mailto:') noteVisit('opened email');
        else if (u.host !== window.location.host) noteVisit(`followed ${u.host.replace(/^www\./, '')}`);
      } catch {
        /* not a link we can read */
      }
    },
    true,
  );
};

/* something they did, e.g. noteVisit('darkroom'); each is kept once, in the order it first happened */
export const noteVisit = (what: string) => {
  if (!id || did.includes(what) || did.length >= 60) return;
  did.push(what.slice(0, 120));
};
