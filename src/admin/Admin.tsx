/* ──────────────────────────────────────────────────────────────────────────
   /admin: write and edit the thoughts and the notebook's entries.
   Behind ADMIN_PASSWORD (api/admin.js). Publishing puts the whole list in
   the site's store, and the site shows it within about ten seconds; the
   last twenty published versions of each list are kept, to go back to.

   Until then, what's being written is a draft: kept in this browser as
   it's typed, and synced to the store a moment after each pause, so it
   survives a reload and follows you to another device.
   ────────────────────────────────────────────────────────────────────────── */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../styles/onebit.css';
import './admin.css';
import type { Thought } from '../piano/thoughts';
import type { Pastime } from '../piano/offKeys';
import { glossParts, plainOf } from '../piano/Notebook';
import { DEFAULTS, isPastime, isThought } from '../piano/liveContent';
import { minutesOf, SheetBody } from '../piano/Sheet';

type Kind = 'thoughts' | 'offKeys';
type Lists = { thoughts: Thought[]; offKeys: Pastime[] };
type Version = { at: string; items: unknown[] };

const TOKEN_KEY = 'jc-admin';
const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};
const keepToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private window: signed in for this visit only */
  }
};

/* a draft as the store keeps it (api/admin.js): items null once it's published or thrown away */
type Draft = { rev: number; at: string; base: string; items: unknown[] | null };
type Sync = { state: 'syncing' | 'synced' | 'offline' | 'conflict'; at?: string; theirs?: Draft | null };
const KINDS: Kind[] = ['thoughts', 'offKeys'];
/* what the store holds when there's no draft */
const NONE = '-';
const SYNC_AFTER = 1500;

/* a short fingerprint of a published list, to tell later if the site changed under a draft */
const hashOf = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i += 1) h = (h * 33 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const fits = (k: Kind, items: unknown): items is unknown[] =>
  Array.isArray(items) && (k === 'thoughts' ? items.every(isThought) : items.length > 0 && items.every(isPastime));

/* the same draft, kept in this browser too: it's there at once, offline, and before a sync has happened.
   rev is the store's revision it builds on, so it's known whether the store has moved on since */
type Kept = { at: string; base: string; rev: number; items: unknown[] };
const KEPT_KEY = (k: Kind) => `jc-admin-draft:${k}`;
const readKept = (k: Kind): Kept | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEPT_KEY(k)) ?? 'null');
    if (!v || !fits(k, v.items)) return null;
    return { at: String(v.at), base: typeof v.base === 'string' && v.base.length <= 40 ? v.base : '', rev: Number(v.rev) || 0, items: v.items };
  } catch {
    return null;
  }
};
/* false when this browser won't keep anything (a private window, storage full) */
const writeKept = (k: Kind, kept: Kept | null): boolean => {
  try {
    if (kept) localStorage.setItem(KEPT_KEY(k), JSON.stringify(kept));
    else localStorage.removeItem(KEPT_KEY(k));
    return true;
  } catch {
    return false;
  }
};

class SignedOut extends Error {}

const call = async (token: string | null, body: Record<string, unknown>) => {
  const r = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const json = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : {};
  if (r.status === 401 && body.action !== 'login') throw new SignedOut();
  if (!r.ok) throw Object.assign(new Error(json.error || `the server answered ${r.status}`), { status: r.status, body: json });
  return json;
};

/* a photo made small enough to send: at most 1800px along its long side, as a jpeg (gifs go as they are) */
const shrink = (file: File): Promise<{ type: string; data: string }> =>
  new Promise((resolve, reject) => {
    const asBase64 = (blob: Blob, type: string) => {
      const fr = new FileReader();
      fr.onload = () => resolve({ type, data: String(fr.result).split(',')[1] ?? '' });
      fr.onerror = () => reject(new Error('couldn’t read that file'));
      fr.readAsDataURL(blob);
    };
    if (file.type === 'image/gif') {
      asBase64(file, file.type);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * k);
      canvas.height = Math.round(img.naturalHeight * k);
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('couldn’t read that picture'));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((b) => (b ? asBase64(b, 'image/jpeg') : reject(new Error('couldn’t shrink that picture'))), 'image/jpeg', 0.86);
      return undefined;
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('that doesn’t look like a picture'));
    };
    img.src = url;
  });

const thisMonth = () => new Date().toLocaleString('en', { month: 'short', year: 'numeric' }).toLowerCase();
const BLANK = {
  thoughts: (): Thought => ({ date: thisMonth(), title: 'untitled', body: '', hidden: true }),
  offKeys: (): Pastime => ({ label: 'new entry', photo: '', alt: '', caption: '', body: '' }),
};
const NAMES: Record<Kind, string> = { thoughts: 'thoughts', offKeys: 'epfl notebook' };
const words = (s: string) => plainOf(s).split(/\s+/).filter(Boolean).length;
const photoSrc = (p: string) => (/^(https?:)?\//.test(p) ? p : p ? `${process.env.PUBLIC_URL}/off/${p}` : '');
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).toLowerCase();

/* ── signing in ── */
const Login: React.FC<{ onIn: (token: string) => void }> = ({ onIn }) => {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const { token } = await call(null, { action: 'login', password: pw });
      keepToken(token);
      onIn(token);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="adm-login" onSubmit={submit}>
      <h1>admin</h1>
      <label className="adm-field">
        <span className="adm-label">password</span>
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" />
      </label>
      <button type="submit" className="adm-btn is-main" disabled={busy || !pw}>
        {busy ? 'signing in…' : 'sign in'}
      </button>
      {err && <p className="adm-err">{err}</p>}
    </form>
  );
};

/* ── a field ── */
const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="adm-field">
    <span className="adm-label">
      {label}
      {hint && <em>{hint}</em>}
    </span>
    {children}
  </label>
);

/* ── who's visited: a day at a time, newest first, as the daily email tells it (api/_visits.js) ── */
type VisitDay = { day: string; label: string; n: number };
type VisitRow = { head: string; meta: string; did: string; at: number };
type VisitsAnswer = { days: VisitDay[]; day: string; summary: [string, string][]; visits: VisitRow[] };

const Visitors: React.FC<{ token: string; onSignedOut: () => void }> = ({ token, onSignedOut }) => {
  const [day, setDay] = useState<string | null>(null);
  const [got, setGot] = useState<VisitsAnswer | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (d: string | null) => {
      setLoading(true);
      try {
        setGot(await call(token, { action: 'visits', ...(d ? { day: d } : {}) }));
        setErr('');
      } catch (x) {
        if (x instanceof SignedOut) onSignedOut();
        else setErr((x as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [token, onSignedOut],
  );
  useEffect(() => {
    load(day);
  }, [day, load]);

  const shown = got ? got.days.filter((d) => d.n > 0 || d.label === 'today' || d.day === got.day) : [];
  const label = got?.days.find((d) => d.day === got.day)?.label ?? '';
  return (
    <div className="adm-main is-visits">
      <aside className="adm-list">
        <button type="button" className="adm-btn" onClick={() => load(day)} disabled={loading}>
          {loading ? 'loading…' : 'refresh'}
        </button>
        <ol>
          {shown.map((d) => (
            <li key={d.day}>
              <button type="button" className={got?.day === d.day ? 'is-on' : ''} onClick={() => setDay(d.day)}>
                <b>{d.label}</b>
                <span>
                  {d.n} visit{d.n === 1 ? '' : 's'}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="adm-note">by singapore time · kept 60 days · your own browsers aren’t counted</p>
      </aside>
      <section className="adm-visits">
        {err && <p className="adm-status is-bad">{err}</p>}
        {got && (
          <>
            <h2>{label}</h2>
            {got.summary.length ? (
              <dl className="adm-summary">
                {got.summary.map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt>{k.toLowerCase()}</dt>
                    <dd>{v}</dd>
                  </React.Fragment>
                ))}
              </dl>
            ) : (
              <p className="adm-note">{label === 'today' ? 'no visitors yet today' : 'no visitors that day'}</p>
            )}
            <ol className="adm-visit-list">
              {got.visits.map((v) => (
                <li key={`${v.at}${v.head}`}>
                  <p>{v.head}</p>
                  <p className="adm-note">{v.meta}</p>
                  <p>{v.did}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
};

/* ── the page ── */
const Admin: React.FC = () => {
  const [token, setToken] = useState<string | null>(readToken);
  const [kind, setKind] = useState<Kind>('thoughts');
  const [visits, setVisits] = useState(false); // the visitors tab, instead of writing
  const [saved, setSaved] = useState<Lists | null>(null);
  const [draft, setDraft] = useState<Lists | null>(null);
  const [pick, setPick] = useState<Record<Kind, number>>({ thoughts: 0, offKeys: 0 });
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Version[] | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [keeps, setKeeps] = useState(true);
  const [sync, setSync] = useState<Record<Kind, Sync | null>>({ thoughts: null, offKeys: null });
  /* the store's draft revision each list builds on, and what the store holds (NONE, or the items as JSON) */
  const rev = useRef<Record<Kind, number>>({ thoughts: 0, offKeys: 0 });
  const sent = useRef<Record<Kind, string>>({ thoughts: NONE, offKeys: NONE });
  /* the published version each draft started from (its fingerprint) */
  const base = useRef<Record<Kind, string>>({ thoughts: '', offKeys: '' });
  const conflicted = useRef<Record<Kind, boolean>>({ thoughts: false, offKeys: false });
  const timers = useRef<Record<Kind, number | undefined>>({ thoughts: undefined, offKeys: undefined });
  const flight = useRef<Record<Kind, Promise<void> | null>>({ thoughts: null, offKeys: null });

  useEffect(() => {
    document.title = 'admin · jian cheng';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const signOut = useCallback(() => {
    keepToken(null);
    setToken(null);
  }, []);

  const fetchLive = useCallback(async (): Promise<Lists> => {
    const r = await fetch('/api/content?fresh');
    const c = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : {};
    if (!r.ok) throw new Error(c.error || `the server answered ${r.status}`);
    return {
      thoughts: fits('thoughts', c.thoughts) ? (c.thoughts as Thought[]) : DEFAULTS.thoughts,
      offKeys: fits('offKeys', c.offKeys) ? (c.offKeys as Pastime[]) : DEFAULTS.offKeys,
    };
  }, []);

  /* what's live now (or the defaults built into the site, for a list that's never been published),
     and the drafts: the store's, or this browser's if it's ahead */
  useEffect(() => {
    if (!token) return;
    let gone = false;
    Promise.all([
      fetchLive(),
      call(token, { action: 'drafts' }).catch((x) => {
        if (x instanceof SignedOut) throw x;
        return null;
      }) as Promise<Record<Kind, Draft | null> | null>,
    ])
      .then(([lists, drafts]) => {
        if (gone) return;
        const back: Lists = { ...lists };
        const notes: string[] = [];
        const syncs: Record<Kind, Sync | null> = { thoughts: null, offKeys: null };
        KINDS.forEach((k) => {
          const live = JSON.stringify(lists[k]);
          const theirs = drafts?.[k] ?? null;
          const theirItems = theirs && fits(k, theirs.items) ? theirs.items : null;
          rev.current[k] = theirs ? Number(theirs.rev) || 0 : 0;
          sent.current[k] = theirItems ? JSON.stringify(theirItems) : NONE;
          base.current[k] = hashOf(live);
          if (!drafts) syncs[k] = { state: 'offline' };

          let use: { at: string; base: string; items: unknown[] } | null = theirItems && theirs ? { at: theirs.at, base: theirs.base, items: theirItems } : null;
          const kept = readKept(k);
          if (kept && JSON.stringify(kept.items) !== sent.current[k]) {
            use = kept;
            /* this browser wrote on top of a revision the store has since moved past: another device was here */
            if (drafts && kept.rev !== rev.current[k]) {
              conflicted.current[k] = true;
              syncs[k] = { state: 'conflict', theirs };
            }
          }
          if (!use || JSON.stringify(use.items) === live) return;
          (back as Record<Kind, unknown[]>)[k] = use.items;
          if (use.base) base.current[k] = use.base;
          notes.push(`${NAMES[k]} from ${when(use.at)}${use.base && use.base !== hashOf(live) ? ' (the site’s been published since it began: check before publishing)' : ''}`);
        });
        setSaved(lists);
        setDraft(back);
        setSync(syncs);
        if (notes.length) setStatus({ text: `brought back your draft of ${notes.join(', and ')}` });
      })
      .catch((x) => {
        if (gone) return;
        if (x instanceof SignedOut) signOut();
        else setStatus({ text: `couldn’t load what’s live: ${(x as Error).message}`, bad: true });
      });
    return () => {
      gone = true;
    };
  }, [token, fetchLive, signOut]);

  const dirty = useMemo(
    () => ({
      thoughts: !!draft && !!saved && JSON.stringify(draft.thoughts) !== JSON.stringify(saved.thoughts),
      offKeys: !!draft && !!saved && JSON.stringify(draft.offKeys) !== JSON.stringify(saved.offKeys),
    }),
    [draft, saved],
  );

  /* the newest of everything, for syncs that run after a pause */
  const latest = useRef({ draft, saved, dirty, token });
  latest.current = { draft, saved, dirty, token };

  /* keep the draft in this browser as it's made; forget it once it's published or thrown away */
  useEffect(() => {
    if (!draft || !saved) return;
    let ok = true;
    KINDS.forEach((k) => {
      if (!dirty[k]) base.current[k] = hashOf(JSON.stringify(saved[k]));
      ok = writeKept(k, dirty[k] ? { at: new Date().toISOString(), base: base.current[k], rev: rev.current[k], items: draft[k] } : null) && ok;
    });
    setKeeps(ok);
  }, [draft, saved, dirty]);

  /* send a list's draft to the store (or clear it there), one send at a time */
  const push = useCallback(
    async (k: Kind): Promise<void> => {
      if (flight.current[k]) await flight.current[k];
      const { draft: d, saved: s, dirty: dt, token: tk } = latest.current;
      if (!d || !s || !tk || conflicted.current[k]) return;
      const want = dt[k] ? JSON.stringify(d[k]) : NONE;
      if (want === sent.current[k]) return;
      const run = (async () => {
        setSync((o) => ({ ...o, [k]: { state: 'syncing', at: o[k]?.at } }));
        try {
          const r = await call(tk, { action: 'draft', kind: k, rev: rev.current[k], base: base.current[k], items: dt[k] ? d[k] : null });
          rev.current[k] = Math.max(rev.current[k], Number(r.rev) || 0);
          sent.current[k] = want;
          /* this browser's copy now builds on the new revision */
          const now = latest.current;
          if (now.draft && now.dirty[k]) {
            writeKept(k, { at: new Date().toISOString(), base: base.current[k], rev: rev.current[k], items: now.draft[k] });
          }
          setSync((o) => ({ ...o, [k]: { state: 'synced', at: r.at } }));
        } catch (x) {
          const e = x as Error & { status?: number; body?: { draft?: Draft | null } };
          if (x instanceof SignedOut) {
            setStatus({ text: 'signed out, sign in again (your draft is still here)', bad: true });
            signOut();
          } else if (e.status === 409) {
            conflicted.current[k] = true;
            setSync((o) => ({ ...o, [k]: { state: 'conflict', theirs: e.body?.draft ?? null } }));
          } else if (e.status === 400) {
            setSync((o) => ({ ...o, [k]: null }));
            setStatus({ text: `couldn’t sync the draft: ${e.message}`, bad: true });
          } else {
            setSync((o) => ({ ...o, [k]: { state: 'offline' } }));
            window.clearTimeout(timers.current[k]);
            timers.current[k] = window.setTimeout(() => push(k), 8000);
          }
        }
      })();
      flight.current[k] = run;
      await run;
      if (flight.current[k] === run) flight.current[k] = null;
    },
    [signOut],
  );

  /* a moment after each pause in the writing, sync it */
  useEffect(() => {
    if (!draft || !saved || !token) return;
    KINDS.forEach((k) => {
      if (conflicted.current[k]) return;
      const want = dirty[k] ? JSON.stringify(draft[k]) : NONE;
      window.clearTimeout(timers.current[k]);
      if (want !== sent.current[k]) timers.current[k] = window.setTimeout(() => push(k), SYNC_AFTER);
    });
  }, [draft, saved, dirty, token, push]);

  useEffect(() => {
    const t = timers.current;
    return () => KINDS.forEach((k) => window.clearTimeout(t[k]));
  }, []);

  /* if this browser can't keep the draft, at least ask before a closed tab loses what hasn't synced */
  useEffect(() => {
    if (keeps || (!dirty.thoughts && !dirty.offKeys)) return undefined;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, keeps]);

  const guard = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    try {
      return await work();
    } catch (x) {
      if (x instanceof SignedOut) {
        setStatus({ text: 'signed out, sign in again (your draft is still here)', bad: true });
        signOut();
      } else setStatus({ text: (x as Error).message, bad: true });
      return undefined;
    } finally {
      setBusy(false);
    }
  };

  if (!token) return <Login onIn={setToken} />;
  if (!draft || !saved) {
    return (
      <div className="adm">
        <p className={`adm-status${status?.bad ? ' is-bad' : ''}`}>{status?.text ?? 'loading…'}</p>
      </div>
    );
  }

  const list = draft[kind] as (Thought | Pastime)[];
  const at = Math.min(pick[kind], list.length - 1);
  const setList = (next: (Thought | Pastime)[]) => setDraft({ ...draft, [kind]: next });
  const setItem = (patch: Partial<Thought & Pastime>) => setList(list.map((it, i) => (i === at ? { ...it, ...patch } : it)));
  const select = (i: number) => setPick({ ...pick, [kind]: i });

  const add = () => {
    setList([BLANK[kind](), ...list]);
    select(0);
  };
  const remove = () => {
    if (kind === 'offKeys' && list.length <= 1) return;
    if (!window.confirm(`delete “${'title' in list[at] ? (list[at] as Thought).title : (list[at] as Pastime).label}”? (it’s gone from the site once you publish)`)) return;
    setList(list.filter((_, i) => i !== at));
    select(Math.max(0, at - 1));
  };
  const move = (d: -1 | 1) => {
    const j = at + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[at], next[j]] = [next[j], next[at]];
    setList(next);
    select(j);
  };

  const save = () =>
    guard(async () => {
      window.clearTimeout(timers.current[kind]);
      if (flight.current[kind]) await flight.current[kind];
      const { at: savedAt, rev: r } = await call(token, { action: 'save', kind, items: draft[kind] });
      rev.current[kind] = Math.max(rev.current[kind], Number(r) || 0);
      sent.current[kind] = NONE;
      conflicted.current[kind] = false;
      setSync({ ...sync, [kind]: null });
      setSaved({ ...saved, [kind]: draft[kind] });
      setStatus({ text: `published ${when(savedAt)}. live on the site within about ten seconds` });
    });
  const discard = () => {
    if (!window.confirm(`throw away your draft of ${NAMES[kind]} and go back to what’s on the site?`)) return;
    setDraft({ ...draft, [kind]: saved[kind] });
  };

  /* another device changed this draft: take theirs, or keep this one and write over it */
  const takeTheirs = () =>
    guard(async () => {
      const theirs = sync[kind]?.theirs ?? null;
      const live = await fetchLive();
      const items = theirs && fits(kind, theirs.items) ? theirs.items : live[kind];
      rev.current[kind] = theirs ? Number(theirs.rev) || 0 : 0;
      sent.current[kind] = theirs && fits(kind, theirs.items) ? JSON.stringify(theirs.items) : NONE;
      base.current[kind] = theirs?.base || hashOf(JSON.stringify(live[kind]));
      conflicted.current[kind] = false;
      setSync({ ...sync, [kind]: theirs ? { state: 'synced', at: theirs.at } : null });
      setSaved({ ...saved, [kind]: live[kind] });
      setDraft({ ...draft, [kind]: items });
      setStatus({ text: theirs?.items ? `loaded the draft from the other device (${when(theirs.at)})` : 'the other device published or threw away the draft: this is what’s on the site now' });
    });
  const keepMine = () => {
    const theirs = sync[kind]?.theirs ?? null;
    rev.current[kind] = theirs ? Number(theirs.rev) || 0 : 0;
    sent.current[kind] = '';
    conflicted.current[kind] = false;
    setStatus(null);
    push(kind);
  };
  const openHistory = () =>
    guard(async () => {
      const { versions } = await call(token, { action: 'history', kind });
      setHistory(versions);
    });
  const restore = (v: Version) => {
    const ok = kind === 'thoughts' ? v.items.every(isThought) : v.items.every(isPastime);
    if (!ok) return;
    setDraft({ ...draft, [kind]: v.items });
    setHistory(null);
    setStatus({ text: `loaded the version from ${when(v.at)}. publish to put it back on the site` });
  };

  const upload = (file: File) =>
    guard(async () => {
      setStatus({ text: 'uploading…' });
      const pic = await shrink(file);
      const { url } = await call(token, { action: 'upload', name: file.name, ...pic });
      setStatus({ text: 'uploaded' });
      return url as string;
    });

  /* a picture in a thought: uploaded, then written in where the cursor is, on a line of its own */
  const insertPicture = async (file: File) => {
    const url = await upload(file);
    if (!url) return;
    const t = list[at] as Thought;
    const el = bodyRef.current;
    const pos = el ? el.selectionStart : t.body.length;
    const before = t.body.slice(0, pos).replace(/\s*$/, '');
    const after = t.body.slice(pos).replace(/^\s*/, '');
    const tag = `![a caption](${url})`;
    setItem({ body: `${before}${before ? '\n\n' : ''}${tag}${after ? '\n\n' : '\n'}${after}` });
  };

  const item = list[at];
  const syncing = sync[kind];
  const syncNote = !syncing
    ? ''
    : syncing.state === 'syncing'
      ? 'syncing draft…'
      : syncing.state === 'offline'
        ? dirty[kind] ? (keeps ? 'offline: draft kept on this device' : 'offline') : ''
        : syncing.state === 'synced' && dirty[kind] && syncing.at
          ? `draft synced ${when(syncing.at)}`
          : '';

  return (
    <div className="adm">
      <header className="adm-top">
        <h1>admin</h1>
        <nav className="adm-tabs">
          {(['thoughts', 'offKeys'] as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              className={`adm-tab${kind === k && !visits ? ' is-on' : ''}`}
              onClick={() => {
                setKind(k);
                setVisits(false);
                setHistory(null);
              }}
            >
              {NAMES[k]}
              {dirty[k] && <i className="adm-dot" title="not published yet" />}
            </button>
          ))}
          <button type="button" className={`adm-tab${visits ? ' is-on' : ''}`} onClick={() => setVisits(true)}>
            visitors
          </button>
        </nav>
        <span className="adm-grow" />
        <a className="adm-link" href="/" target="_blank" rel="noreferrer">
          view site ↗
        </a>
        <button type="button" className="adm-link" onClick={signOut}>
          sign out
        </button>
      </header>

      {visits && <Visitors token={token} onSignedOut={signOut} />}
      <div className="adm-main" hidden={visits}>
        {/* the list */}
        <aside className="adm-list">
          <button type="button" className="adm-btn" onClick={add}>
            + new {kind === 'thoughts' ? 'thought' : 'entry'}
          </button>
          <ol>
            {list.map((it, i) => {
              const t = it as Thought;
              return (
                // eslint-disable-next-line react/no-array-index-key -- entries have no ids, and can share a title
                <li key={i}>
                  <button type="button" className={i === at ? 'is-on' : ''} onClick={() => select(i)}>
                    <b>{kind === 'thoughts' ? t.title || 'untitled' : (it as Pastime).label || 'untitled'}</b>
                    {kind === 'thoughts' && (
                      <span>
                        {t.date}
                        {t.hidden && <em>draft</em>}
                        {t.soon && <em>soon</em>}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="adm-note">{kind === 'thoughts' ? 'top of the list is shown first' : 'in the order they’re in the notebook'}</p>
        </aside>

        {/* the editor */}
        {item ? (
          <section className="adm-edit">
            <div className="adm-row">
              <button type="button" className="adm-btn" onClick={() => move(-1)} disabled={at === 0} aria-label="move up">
                ↑
              </button>
              <button type="button" className="adm-btn" onClick={() => move(1)} disabled={at === list.length - 1} aria-label="move down">
                ↓
              </button>
              <span className="adm-grow" />
              <button type="button" className="adm-btn is-bad" onClick={remove} disabled={kind === 'offKeys' && list.length <= 1}>
                delete
              </button>
            </div>

            {kind === 'thoughts' ? (
              <>
                <div className="adm-pair">
                  <Field label="title">
                    <input value={(item as Thought).title} onChange={(e) => setItem({ title: e.target.value })} />
                  </Field>
                  <Field label="date" hint="shown as written">
                    <input value={(item as Thought).date} onChange={(e) => setItem({ date: e.target.value })} />
                  </Field>
                </div>
                <div className="adm-checks">
                  <label>
                    <input type="checkbox" checked={!!(item as Thought).hidden} onChange={(e) => setItem({ hidden: e.target.checked || undefined })} />
                    draft <em>not on the site</em>
                  </label>
                  <label>
                    <input type="checkbox" checked={!!(item as Thought).soon} onChange={(e) => setItem({ soon: e.target.checked || undefined })} />
                    coming soon <em>listed, can’t be opened</em>
                  </label>
                </div>
                <Field label="writing" hint={`${words((item as Thought).body)} words · ${minutesOf(item as Thought)} min read`}>
                  <textarea
                    ref={bodyRef}
                    className="adm-body"
                    value={(item as Thought).body}
                    onChange={(e) => setItem({ body: e.target.value })}
                    spellCheck
                  />
                </Field>
                <div className="adm-row">
                  <label className="adm-btn adm-file">
                    + picture at the cursor
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) insertPicture(f);
                      }}
                    />
                  </label>
                </div>
                <details className="adm-help">
                  <summary>formatting</summary>
                  <pre>{`a blank line          a new paragraph
## words              a heading
*words*  **words**    italic, bold
[words](https://…)    a link
![caption](address)   a picture, on its own line
:::tiers              a tier list, one tier a line
s: one, another
a: something else
:::`}</pre>
                </details>
              </>
            ) : (
              <>
                <div className="adm-pair">
                  <Field label="name" hint="the title and the list">
                    <input value={(item as Pastime).label} onChange={(e) => setItem({ label: e.target.value })} />
                  </Field>
                  <Field label="caption" hint="under the photo">
                    <input value={(item as Pastime).caption} onChange={(e) => setItem({ caption: e.target.value })} />
                  </Field>
                </div>
                <div className="adm-photo">
                  {(item as Pastime).photo ? <img src={photoSrc((item as Pastime).photo)} alt="" /> : <div className="adm-nophoto">no photo</div>}
                  <div>
                    <label className="adm-btn adm-file">
                      {(item as Pastime).photo ? 'replace photo' : '+ photo'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          const url = await upload(f);
                          if (url) setItem({ photo: url });
                        }}
                      />
                    </label>
                    <Field label="describe the photo" hint="for screen readers">
                      <input value={(item as Pastime).alt} onChange={(e) => setItem({ alt: e.target.value })} />
                    </Field>
                  </div>
                </div>
                <Field label="writing" hint={`${words((item as Pastime).body)} words · about 90 fit on a page, more scrolls`}>
                  <textarea className="adm-body is-short" value={(item as Pastime).body} onChange={(e) => setItem({ body: e.target.value })} spellCheck />
                </Field>
                <p className="adm-note">
                  a blank line starts a new paragraph. longer writing scrolls down on its page. to show a picture when a word is hovered or
                  tapped: [pereira](@pereira.jpg | a caption)
                </p>
              </>
            )}
          </section>
        ) : (
          <section className="adm-edit">
            <p className="adm-note">nothing here yet</p>
          </section>
        )}

        {/* how it'll look */}
        <section className="adm-preview" aria-label="preview">
          <p className="adm-label">preview</p>
          {item && kind === 'thoughts' && (
            <div className="adm-sheet">
              <header className="sheet-head">
                <span>
                  {(item as Thought).date} · {minutesOf(item as Thought)} min read
                </span>
                <span>jian cheng</span>
              </header>
              <h2 className="sheet-title">{(item as Thought).title}</h2>
              <SheetBody body={(item as Thought).body} colour dot={1} />
            </div>
          )}
          {item && kind === 'offKeys' && (
            <div className="adm-nb">
              <h3>{(item as Pastime).label}.</h3>
              {(item as Pastime).photo && <img src={photoSrc((item as Pastime).photo)} alt={(item as Pastime).alt} />}
              <p className="adm-nb-cap">
                fig. d.{at + 1} — {(item as Pastime).caption}
              </p>
              {(item as Pastime).body
                .split(/\n\s*\n/)
                .filter((p) => p.trim())
                .map((p, i) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <p key={i}>
                    {glossParts(p.trim()).map((part, j) =>
                      typeof part === 'string' ? (
                        part
                      ) : (
                        // eslint-disable-next-line react/no-array-index-key
                        <u key={j} className="adm-gloss" title={`${part.photo}${part.caption ? ` — ${part.caption}` : ''}`}>
                          {part.words}
                        </u>
                      ),
                    )}
                  </p>
                ))}
            </div>
          )}
        </section>
      </div>


      {/* publishing */}
      <footer className="adm-bar" hidden={visits}>
        {sync[kind]?.state === 'conflict' ? (
          <>
            <p className="adm-status is-bad">this draft was changed on another device{sync[kind]?.theirs ? ` (${when(sync[kind]?.theirs?.at ?? '')})` : ''}</p>
            <button type="button" className="adm-btn" onClick={takeTheirs} disabled={busy}>
              load theirs
            </button>
            <button type="button" className="adm-btn" onClick={keepMine} disabled={busy}>
              keep mine
            </button>
          </>
        ) : (
          <>
            <p className={`adm-status${status?.bad ? ' is-bad' : ''}`}>
              {status?.text ?? (dirty[kind] ? 'not published yet' : 'nothing unpublished')}
            </p>
            {syncNote && <span className="adm-sync">{syncNote}</span>}
            <button type="button" className="adm-btn" onClick={openHistory} disabled={busy}>
              earlier versions
            </button>
            <button type="button" className="adm-btn" onClick={discard} disabled={busy || !dirty[kind]}>
              discard draft
            </button>
            <button type="button" className="adm-btn is-main" onClick={save} disabled={busy || !dirty[kind]}>
              {busy ? 'working…' : `publish ${NAMES[kind]}`}
            </button>
          </>
        )}
      </footer>

      {history && (
        <div className="adm-modal" role="dialog" aria-label="earlier saves" onClick={() => setHistory(null)}>
          <div onClick={(e) => e.stopPropagation()} role="presentation">
            <h2>published versions of {NAMES[kind]}</h2>
            {history.length ? (
              <ul>
                {history.map((v) => (
                  <li key={v.at}>
                    <span>{when(v.at)}</span>
                    <span>{v.items.length} items</span>
                    <button type="button" className="adm-btn" onClick={() => restore(v)}>
                      load this
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="adm-note">nothing published from here yet</p>
            )}
            <button type="button" className="adm-btn" onClick={() => setHistory(null)}>
              close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Admin;
