/* ──────────────────────────────────────────────────────────────────────────
   The thoughts and the notebook's entries, as they are now: edited at /admin
   and kept in the site's store (api/content.js). The lists in thoughts.ts
   and offKeys.ts are the defaults, shown until the store answers (or if it
   never does); when it does, they're swapped for its copy in place, so
   everything that reads THOUGHTS and OFF_KEYS sees the new ones, and
   whatever's drawing them is told to draw again.
   ────────────────────────────────────────────────────────────────────────── */

import { useSyncExternalStore } from 'react';
import { THOUGHTS, type Thought } from './thoughts';
import { OFF_KEYS, type Pastime } from './offKeys';

export type SiteContent = { thoughts: Thought[] | null; offKeys: Pastime[] | null };

const str = (v: unknown) => typeof v === 'string';
const opt = (v: unknown) => v === undefined || typeof v === 'boolean';

export const isThought = (t: unknown): t is Thought => {
  const o = t as Record<string, unknown>;
  return !!o && str(o.date) && str(o.title) && str(o.body) && opt(o.soon) && opt(o.hidden);
};

export const isPastime = (p: unknown): p is Pastime => {
  const o = p as Record<string, unknown>;
  return !!o && str(o.label) && str(o.photo) && str(o.alt) && str(o.caption) && str(o.body);
};

const listOf = <T>(v: unknown, ok: (x: unknown) => x is T): T[] | null =>
  Array.isArray(v) && v.every(ok) ? (v as T[]) : null;

/* the defaults, kept aside before anything replaces them, for the admin page to start from */
export const DEFAULTS = { thoughts: THOUGHTS.map((t) => ({ ...t })), offKeys: OFF_KEYS.map((p) => ({ ...p })) };

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const applyContent = (c: Partial<SiteContent>) => {
  const thoughts = listOf(c.thoughts, isThought);
  const offKeys = listOf(c.offKeys, isPastime);
  /* an empty notebook would leave the book with no pages: keep the defaults rather than that */
  if (thoughts) THOUGHTS.splice(0, THOUGHTS.length, ...thoughts);
  if (offKeys && offKeys.length) OFF_KEYS.splice(0, OFF_KEYS.length, ...offKeys);
  if (!thoughts && !offKeys) return;
  version += 1;
  listeners.forEach((fn) => fn());
};

/* re-render when the live content arrives */
export const useContentVersion = () => useSyncExternalStore(subscribe, () => version);

/* fetch it once, as early as possible (index.tsx starts it before the first render) */
let loading: Promise<void> | null = null;
export const loadContent = () => {
  loading ??= fetch('/api/content')
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : null))
    .then((c) => {
      if (c) applyContent(c);
    })
    .catch(() => undefined);
  return loading;
};
