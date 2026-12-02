/* ──────────────────────────────────────────────────────────────────────────
   /admin: write and edit the thoughts and the notebook's entries.
   Behind ADMIN_PASSWORD (api/admin.js). Saving puts the whole list in the
   site's store, and the site shows it within about ten seconds; the last
   twenty saves of each list are kept, to go back to.
   ────────────────────────────────────────────────────────────────────────── */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../styles/onebit.css';
import './admin.css';
import type { Thought } from '../piano/thoughts';
import type { Pastime } from '../piano/offKeys';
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

/* unsaved writing, kept on this device as it's typed, so a reload or a closed tab doesn't lose it.
   Each list keeps the live version it started from, to tell if the site changed underneath it */
type Kept = { at: string; base: string; items: unknown[] };
const KEPT_KEY = (k: Kind) => `jc-admin-draft:${k}`;
const readKept = (k: Kind): Kept | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEPT_KEY(k)) ?? 'null');
    return v && Array.isArray(v.items) && typeof v.base === 'string' ? v : null;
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
  if (!r.ok) throw new Error(json.error || `the server answered ${r.status}`);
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
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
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

/* ── the page ── */
const Admin: React.FC = () => {
  const [token, setToken] = useState<string | null>(readToken);
  const [kind, setKind] = useState<Kind>('thoughts');
  const [saved, setSaved] = useState<Lists | null>(null);
  const [draft, setDraft] = useState<Lists | null>(null);
  const [pick, setPick] = useState<Record<Kind, number>>({ thoughts: 0, offKeys: 0 });
  const [status, setStatus] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<Version[] | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [keeps, setKeeps] = useState(true);
  /* the live version each list's unsaved changes started from */
  const base = useRef<Record<Kind, string>>({ thoughts: '', offKeys: '' });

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

  /* what's live now (or the defaults built into the site, for a list that's never been saved) */
  useEffect(() => {
    if (!token) return;
    let gone = false;
    fetch('/api/content?fresh')
      .then(async (r) => {
        const c = (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : {};
        if (!r.ok) throw new Error(c.error || `the server answered ${r.status}`);
        return c;
      })
      .then((c) => {
        if (gone) return;
        const lists: Lists = {
          thoughts: Array.isArray(c.thoughts) && c.thoughts.every(isThought) ? c.thoughts : DEFAULTS.thoughts,
          offKeys: Array.isArray(c.offKeys) && c.offKeys.length && c.offKeys.every(isPastime) ? c.offKeys : DEFAULTS.offKeys,
        };
        /* bring back writing that wasn't saved last time */
        const back: Lists = { ...lists };
        const notes: string[] = [];
        (['thoughts', 'offKeys'] as Kind[]).forEach((k) => {
          const live = JSON.stringify(lists[k]);
          base.current[k] = live;
          const kept = readKept(k);
          const fits = kept && (k === 'thoughts' ? kept.items.every(isThought) : kept.items.length && kept.items.every(isPastime));
          if (!kept || !fits || JSON.stringify(kept.items) === live) return;
          (back as Record<Kind, unknown[]>)[k] = kept.items;
          base.current[k] = kept.base;
          notes.push(
            `${NAMES[k]} from ${when(kept.at)}${kept.base !== live ? ' (the site’s been saved since, from somewhere else: check before saving)' : ''}`,
          );
        });
        setSaved(lists);
        setDraft(back);
        if (notes.length) setStatus({ text: `brought back your unsaved changes to ${notes.join(', and ')}` });
      })
      .catch((x) => !gone && setStatus({ text: `couldn’t load what’s live: ${(x as Error).message}`, bad: true }));
    return () => {
      gone = true;
    };
  }, [token]);

  const dirty = useMemo(
    () => ({
      thoughts: !!draft && !!saved && JSON.stringify(draft.thoughts) !== JSON.stringify(saved.thoughts),
      offKeys: !!draft && !!saved && JSON.stringify(draft.offKeys) !== JSON.stringify(saved.offKeys),
    }),
    [draft, saved],
  );

  /* keep unsaved changes on this device as they're made; forget them once they're saved or thrown away */
  useEffect(() => {
    if (!draft || !saved) return;
    let ok = true;
    (['thoughts', 'offKeys'] as Kind[]).forEach((k) => {
      if (!dirty[k]) base.current[k] = JSON.stringify(saved[k]);
      ok = writeKept(k, dirty[k] ? { at: new Date().toISOString(), base: base.current[k], items: draft[k] } : null) && ok;
    });
    setKeeps(ok);
  }, [draft, saved, dirty]);

  /* if this browser can't keep them, at least ask before a closed tab loses them */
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
        setStatus({ text: 'signed out, sign in again (your changes are still here)', bad: true });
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
    if (!window.confirm(`delete “${'title' in list[at] ? (list[at] as Thought).title : (list[at] as Pastime).label}”? (it’s gone once you save)`)) return;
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
      const { at: savedAt } = await call(token, { action: 'save', kind, items: draft[kind] });
      setSaved({ ...saved, [kind]: draft[kind] });
      setStatus({ text: `saved ${when(savedAt)}. live on the site within about ten seconds` });
    });
  const discard = () => {
    if (!window.confirm(`throw away your unsaved changes to ${NAMES[kind]}?`)) return;
    setDraft({ ...draft, [kind]: saved[kind] });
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
    setStatus({ text: `loaded the version from ${when(v.at)}. save to put it back on the site` });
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

  return (
    <div className="adm">
      <header className="adm-top">
        <h1>admin</h1>
        <nav className="adm-tabs">
          {(['thoughts', 'offKeys'] as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              className={`adm-tab${kind === k ? ' is-on' : ''}`}
              onClick={() => {
                setKind(k);
                setHistory(null);
              }}
            >
              {NAMES[k]}
              {dirty[k] && <i className="adm-dot" title="unsaved changes" />}
            </button>
          ))}
        </nav>
        <span className="adm-grow" />
        <a className="adm-link" href="/" target="_blank" rel="noreferrer">
          view site ↗
        </a>
        <button type="button" className="adm-link" onClick={signOut}>
          sign out
        </button>
      </header>

      <div className="adm-main">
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
                <Field label="writing" hint={`${words((item as Pastime).body)} words · about 90 fit on a page`}>
                  <textarea className="adm-body is-short" value={(item as Pastime).body} onChange={(e) => setItem({ body: e.target.value })} spellCheck />
                </Field>
                <p className="adm-note">a blank line starts a new paragraph. longer writing runs on over the next pages</p>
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
                  <p key={i}>{p.trim()}</p>
                ))}
            </div>
          )}
        </section>
      </div>

      {/* saving */}
      <footer className="adm-bar">
        <p className={`adm-status${status?.bad ? ' is-bad' : ''}`}>
          {status?.text ??
            (dirty[kind] ? (keeps ? 'unsaved changes, kept on this device till you save' : 'unsaved changes') : 'no unsaved changes')}
        </p>
        <button type="button" className="adm-btn" onClick={openHistory} disabled={busy}>
          earlier saves
        </button>
        <button type="button" className="adm-btn" onClick={discard} disabled={busy || !dirty[kind]}>
          discard
        </button>
        <button type="button" className="adm-btn is-main" onClick={save} disabled={busy || !dirty[kind]}>
          {busy ? 'working…' : `save ${NAMES[kind]}`}
        </button>
      </footer>

      {history && (
        <div className="adm-modal" role="dialog" aria-label="earlier saves" onClick={() => setHistory(null)}>
          <div onClick={(e) => e.stopPropagation()} role="presentation">
            <h2>earlier saves of {NAMES[kind]}</h2>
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
              <p className="adm-note">nothing saved yet</p>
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
