/* ──────────────────────────────────────────────────────────────────────────
   The notebook on the bench: "off the keys", written up. The pages are real
   text laid exactly over the 3D pages (DitherPiano maps each one onto its
   page with a perspective transform every frame). Each entry opens on a
   left-hand page with its photo; the writing runs on across the pages after.
   On a phone, one page at a time, the writing starts under a smaller photo.

   A word in the writing can carry a picture: [pereira](@pereira.jpg | alex pereira.) in the body. Hover it (or
   tap it, on a phone) and the entry's photo goes back into the developer and comes up as that picture, caption
   and all; let go and your own comes back. Where the entry's photo isn't in view (the writing has run on over
   the page), the picture comes up as a small print laid on the page beside the word instead.
   ────────────────────────────────────────────────────────────────────────── */

import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { developPhoto } from './dither';
import { OFF_KEYS } from './offKeys';

/* ── words with pictures: [the words](@photo.jpg | a caption) ── */
const GLOSS = /\[([^\]]+)\]\(@\s*([^|)]+?)\s*(?:\|\s*([^)]*?)\s*)?\)/g;
export type GlossPart = string | { words: string; photo: string; caption: string };
export const glossParts = (text: string): GlossPart[] => {
  const parts: GlossPart[] = [];
  let at = 0;
  text.replace(GLOSS, (whole, words: string, photo: string, caption: string | undefined, i: number) => {
    if (i > at) parts.push(text.slice(at, i));
    parts.push({ words, photo, caption: caption ?? '' });
    at = i + whole.length;
    return whole;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
};
/* the writing as it reads, without the pictures' addresses */
export const plainOf = (text: string) => text.replace(GLOSS, '$1');
/* a photo from public/off/, or a full address for one uploaded at /admin */
export const offPhoto = (photo: string) => (/^(https?:)?\//.test(photo) ? photo : `${process.env.PUBLIC_URL}/off/${photo}`);
/* split a paragraph at its spaces, but never inside a [words](@picture) */
const wordsOf = (para: string) => {
  const open = (w: string) => {
    const i = w.lastIndexOf('[');
    if (i < 0) return false;
    const rest = w.slice(i);
    return !rest.includes(']') || (/\]\(@/.test(rest) && !/\]\(@[^)]*\)/.test(rest));
  };
  const out: string[] = [];
  para.split(' ').forEach((w) => {
    const last = out.length - 1;
    if (last >= 0 && open(out[last])) out[last] = `${out[last]} ${w}`;
    else out.push(w);
  });
  return out;
};

/* the picture being looked at, if any, and which entries have their photo in view right now */
type Peek = { entry: number; page: number; photo: string; caption: string; words: string; x: number; y: number; h: number };
type PeekState = { peek: Peek | null; photos: ReadonlySet<number> };
let peekState: PeekState = { peek: null, photos: new Set() };
const peekSubs = new Set<() => void>();
const setPeekState = (next: Partial<PeekState>) => {
  peekState = { ...peekState, ...next };
  peekSubs.forEach((f) => f());
};
const usePeek = () =>
  useSyncExternalStore(
    (f) => {
      peekSubs.add(f);
      return () => peekSubs.delete(f);
    },
    () => peekState,
  );
const samePeek = (a: Peek | null, b: Peek) => !!a && a.page === b.page && a.words === b.words && a.x === b.x && a.y === b.y;
let letGo = 0;
const showPeek = (p: Peek) => {
  window.clearTimeout(letGo);
  if (!samePeek(peekState.peek, p)) setPeekState({ peek: p });
};
/* a moment's grace, so going from one word to the next doesn't flash your own photo in between */
const hidePeek = (now = false) => {
  window.clearTimeout(letGo);
  if (now) setPeekState({ peek: null });
  else letGo = window.setTimeout(() => setPeekState({ peek: null }), 160);
};

/* where the word sits on its page, in the page's own (untransformed) pixels */
const spotOn = (el: HTMLElement) => {
  let x = 0;
  let y = 0;
  let at: HTMLElement | null = el;
  while (at && !at.classList.contains('nb-page')) {
    x += at.offsetLeft;
    y += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  return { x: x + el.offsetWidth / 2, y, h: el.offsetHeight };
};

const GlossWord: React.FC<{ part: Exclude<GlossPart, string>; entry: number; page: number; live: boolean }> = ({
  part,
  entry,
  page,
  live,
}) => {
  const ref = useRef<HTMLButtonElement>(null);
  const how = useRef<string>('mouse');
  const { peek } = usePeek();
  const on = !!peek && peek.page === page && peek.words === part.words;
  const make = (): Peek | null => {
    const el = ref.current;
    if (!el || !live) return null;
    return { entry, page, photo: part.photo, caption: part.caption, words: part.words, ...spotOn(el) };
  };
  const show = () => {
    const p = make();
    if (p) showPeek(p);
  };
  /* gone with its page (turned, closed): take the picture with it */
  useEffect(
    () => () => {
      if (peekState.peek && peekState.peek.page === page && peekState.peek.words === part.words) hidePeek(true);
    },
    [page, part.words],
  );
  /* tapped open on a phone: a tap anywhere else puts it away */
  useEffect(() => {
    if (!on || how.current === 'mouse') return undefined;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) hidePeek(true);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [on]);
  return (
    <button
      ref={ref}
      type="button"
      className={`nb-gloss${on ? ' is-on' : ''}`}
      tabIndex={live ? 0 : -1}
      aria-expanded={on}
      onPointerDown={(e) => {
        how.current = e.pointerType;
      }}
      onPointerEnter={(e) => {
        how.current = e.pointerType;
        if (e.pointerType === 'mouse') show();
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') hidePeek();
      }}
      onFocus={() => {
        if (how.current === 'mouse') show();
      }}
      onBlur={() => {
        if (how.current === 'mouse') hidePeek();
      }}
      onClick={() => {
        /* the mouse has it already by hovering; a tap, or Enter, turns it on and off */
        if (how.current === 'mouse' && on) return;
        if (on) hidePeek(true);
        else show();
      }}
    >
      {part.words}
    </button>
  );
};

/* a paragraph of the writing, its picture words live */
const Writing: React.FC<{ text: string; entry: number; page: number; live: boolean }> = ({ text, entry, page, live }) => (
  <>
    {glossParts(text).map((part, i) =>
      typeof part === 'string' ? (
        part
      ) : (
        // eslint-disable-next-line react/no-array-index-key
        <GlossWord key={i} part={part} entry={entry} page={page} live={live} />
      ),
    )}
  </>
);

/* a word's picture where the entry's own photo isn't in view: a little print laid on the page beside the word,
   above it when the word is low on the page, below it otherwise */
const Print: React.FC<{ peek: Peek; size: { w: number; h: number }; dot: number; colour: boolean }> = ({ peek, size, dot, colour }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const w = Math.round(size.w * 0.56);
  const ph = Math.round(w * 0.82);
  const below = peek.y + peek.h / 2 < size.h / 2;
  const left = Math.min(size.w - w - size.w * 0.06, Math.max(size.w * 0.06, peek.x - w / 2));
  const top = below ? peek.y + peek.h + 6 : undefined;
  const bottom = below ? undefined : size.h - peek.y + 6;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    return developPhoto(canvas, offPhoto(peek.photo), { dot, develop: true, duration: 750, paper: colour ? COLOUR_PAPER : undefined });
  }, [peek.photo, dot, colour]);
  return (
    <figure className={`nb-print${below ? '' : ' is-above'}`} style={{ left, top, bottom, width: w }} aria-hidden="true">
      <canvas ref={canvasRef} style={{ height: ph }} />
      {peek.caption && <figcaption>{peek.caption}</figcaption>}
    </figure>
  );
};

export type NotebookPage =
  | { kind: 'photo'; entry: number; paras?: string[] }
  | { kind: 'text'; entry: number; paras: string[] }
  | { kind: 'blank'; entry: number };

export type NotebookLayout = { pages: NotebookPage[]; starts: number[] };

/* table of contents for the list beside the book: which entry is open, where each starts, and how to get there */
export const BookContext = React.createContext<{
  goTo: (entry: number) => void;
  current: number | null;
  pageOf: (entry: number) => number | null;
}>({ goTo: () => undefined, current: null, pageOf: () => null });

/* Lay every entry out on pages of the given size, measuring real text in a hidden page so nothing overflows.
   On a two-page spread each entry starts on a left-hand page with its photo, and the writing runs on across the
   pages after; a blank page is slipped in where needed so the next starts on the left again. One page at a time
   (a phone), the writing starts under a smaller photo and runs on over pages of its own if it has to. The hidden
   pages sit inside the site's root, so they're styled exactly as the real ones */
export const layoutNotebook = (size: { w: number; h: number }, single: boolean): NotebookLayout => {
  const host = document.querySelector('.onebit') ?? document.body;
  const measure = (body: string) => {
    const sheet = document.createElement('div');
    sheet.className = 'nb-page nb-measure';
    sheet.style.width = `${size.w}px`;
    sheet.style.height = `${size.h}px`;
    sheet.innerHTML = `<div class="nb-inner"><header class="nb-head"><span>off the keys</span></header>${body}<footer class="nb-foot"><span class="nb-num">00</span></footer></div>`;
    host.appendChild(sheet);
    return { sheet, text: sheet.querySelector('.nb-text') as HTMLElement };
  };
  const plain = measure('<div class="nb-text"></div>');
  const opening = measure(
    '<div class="nb-opening has-text"><h3 class="nb-title">x</h3><figure class="nb-photo"><canvas></canvas><figcaption>fig. d.0 — a caption</figcaption></figure><div class="nb-text"></div></div>',
  );

  /* fill one page from the front of the queue: whole paragraphs while they fit, then as many words of the next as
     fit, the rest left at the front of the queue for the page after */
  const fill = (text: HTMLElement, queue: string[], mayBeEmpty: boolean) => {
    const fits = () => text.scrollHeight <= text.clientHeight + 1;
    const render = (paras: string[]) =>
      text.replaceChildren(
        ...paras.map((t) => {
          const p = document.createElement('p');
          p.textContent = plainOf(t);
          return p;
        }),
      );
    const cur: string[] = [];
    while (queue.length) {
      const para = queue.shift()!;
      render([...cur, para]);
      if (fits()) {
        cur.push(para);
        continue;
      }
      const words = wordsOf(para);
      let lo = 0;
      let hi = words.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        render([...cur, words.slice(0, mid).join(' ')]);
        if (fits()) lo = mid;
        else hi = mid - 1;
      }
      if (lo > 0) {
        cur.push(words.slice(0, lo).join(' '));
        queue.unshift(words.slice(lo).join(' '));
      } else if (!cur.length && !mayBeEmpty) cur.push(para); // a page too small for even a line: let it run, rather than loop
      else queue.unshift(para);
      break;
    }
    return cur;
  };

  const pages: NotebookPage[] = [];
  const starts: number[] = [];
  OFF_KEYS.forEach((entry, i) => {
    if (!single && pages.length % 2 === 1) pages.push({ kind: 'blank', entry: i - 1 });
    starts.push(pages.length);
    const queue = entry.body.split(/\n\n+/);
    pages.push(single ? { kind: 'photo', entry: i, paras: fill(opening.text, queue, true) } : { kind: 'photo', entry: i });
    while (queue.length) pages.push({ kind: 'text', entry: i, paras: fill(plain.text, queue, false) });
  });
  if (!single && pages.length % 2 === 1) pages.push({ kind: 'blank', entry: OFF_KEYS.length - 1 });
  plain.sheet.remove();
  opening.sheet.remove();
  return { pages, starts };
};

/* an entry's opening page: its name, and its photo developing onto the paper. A photo develops
   once; met again (say, after riding over on a turning page) it's simply there */
const developed = new Set<number>();
/* in colour the pages are the cards' near-white rather than the 1-bit cream, and the photos' paper dots with them
   (.is-colour .nb-page in onebit.css) */
const COLOUR_PAPER = [250, 248, 244];
const PhotoPage: React.FC<{ entry: number; page: number; shown: boolean; live: boolean; dot: number; colour: boolean; paras?: string[] }> = ({
  entry,
  page,
  shown,
  live,
  dot,
  colour,
  paras,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const e = OFF_KEYS[entry];
  const { peek } = usePeek();
  /* a word of this entry being looked at: its picture takes the photo's place for now */
  const swap = live && peek && peek.entry === entry ? peek : null;
  const src = offPhoto(swap ? swap.photo : e.photo);
  const caption = swap ? swap.caption : e.caption;
  /* while this photo is in view, the entry's words bring their pictures up here rather than as prints */
  useLayoutEffect(() => {
    if (!live) return undefined;
    const photos = new Set(peekState.photos);
    photos.add(entry);
    setPeekState({ photos });
    return () => {
      const still = new Set(peekState.photos);
      still.delete(entry);
      setPeekState({ photos: still });
    };
  }, [live, entry]);
  const lastSrc = useRef(src);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const swapped = lastSrc.current !== src;
    lastSrc.current = src;
    const first = shown && !developed.has(entry);
    if (shown) developed.add(entry);
    const paper = colour ? COLOUR_PAPER : undefined;
    return developPhoto(canvas, src, {
      dot,
      develop: shown,
      delay: first ? 200 : 0,
      duration: first ? 1300 : swapped ? 650 : 1,
      paper,
    });
  }, [src, shown, dot, entry, colour]);
  return (
    <div className={`nb-opening${paras ? ' has-text' : ''}`}>
      <h3 className="nb-title">{e.label}.</h3>
      <figure className={`nb-photo${swap ? ' is-peek' : ''}`}>
        <canvas ref={canvasRef} role="img" aria-label={swap ? swap.words : e.alt} />
        <figcaption>
          fig. d.{entry + 1}
          {swap ? `′ — ${caption}` : ` — ${caption}`}
        </figcaption>
      </figure>
      {paras && (
        <div className="nb-text">
          {paras.map((t) => (
            <p key={t.slice(0, 24)}>
              <Writing text={t} entry={entry} page={page} live={live} />
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

type PageProps = {
  page: NotebookPage | undefined;
  number: number;
  size: { w: number; h: number };
  shown: boolean;
  back: boolean;
  next: boolean;
  dot: number;
  colour: boolean;
  onTurn: (dir: 1 | -1) => void;
  side: 'left' | 'right' | 'leaf';
};

/* one page of the open book; swipe across it, or use the corner arrows, to turn */
export const NotebookPageView = React.forwardRef<HTMLDivElement, PageProps>(
  ({ page, number, size, shown, back, next, dot, colour, onTurn, side }, ref) => {
    const swipe = useRef<number | null>(null);
    const entry = page ? OFF_KEYS[page.entry] : null;
    const live = shown && side !== 'leaf';
    const { peek, photos } = usePeek();
    const print = live && peek && peek.page === number && !photos.has(peek.entry) ? peek : null;
    return (
      <div
        ref={ref}
        className={`nb-page is-${side}${shown ? ' is-shown' : ''}`}
        style={{ width: size.w, height: size.h }}
        aria-hidden={!shown || side === 'leaf'}
        onPointerDown={(e) => {
          swipe.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (swipe.current === null) return;
          const dx = e.clientX - swipe.current;
          swipe.current = null;
          if (dx < -40 && next) onTurn(1);
          else if (dx > 40 && back) onTurn(-1);
        }}
      >
        <div className="nb-inner" key={number}>
          <header className="nb-head">
            <span>off the keys</span>
            <span>{page && page.kind !== 'blank' ? entry?.label : ''}</span>
          </header>
          {page?.kind === 'photo' && (
            <PhotoPage entry={page.entry} page={number} shown={shown} live={live} dot={dot} colour={colour} paras={page.paras} />
          )}
          {page?.kind === 'text' && (
            <div className="nb-text">
              {page.paras.map((t, i) => (
                <p key={`${number}-${t.slice(0, 24)}`} style={{ '--i': i } as React.CSSProperties}>
                  <Writing text={t} entry={page.entry} page={number} live={live} />
                </p>
              ))}
            </div>
          )}
          {(!page || page.kind === 'blank') && <div className="nb-text" />}
          <footer className="nb-foot">
            {back ? (
              <button type="button" className="nb-turn" onClick={() => onTurn(-1)} aria-label="Previous page" tabIndex={shown ? 0 : -1}>
                ←
              </button>
            ) : (
              <span />
            )}
            <span className="nb-num">{number}</span>
            {next ? (
              <button type="button" className="nb-turn" onClick={() => onTurn(1)} aria-label="Next page" tabIndex={shown ? 0 : -1}>
                →
              </button>
            ) : (
              <span />
            )}
          </footer>
        </div>
        {print && <Print key={`${print.page}-${print.words}`} peek={print} size={size} dot={dot} colour={colour} />}
      </div>
    );
  },
);
NotebookPageView.displayName = 'NotebookPageView';

/* on a phone, the open notebook's contents: the entries in a row just above the page, the one you're in marked;
   tap one and the pages flick through to it. Laid over the scene the way the page is (its corners, then lifted
   clear of its top edge), so it sits on the page wherever the camera has it */
export const INDEX_ROOM = 56; // px above the page's top edge, enough for the row to wrap once on a small phone
type IndexProps = { width: number; shown: boolean; current: number | null; onPick: (entry: number) => void };
export const NotebookIndex = React.forwardRef<HTMLElement, IndexProps>(({ width, shown, current, onPick }, ref) => (
  <nav
    ref={ref}
    className={`nb-index${shown ? ' is-shown' : ''}`}
    style={{ width, height: INDEX_ROOM }}
    aria-label="Entries"
    aria-hidden={!shown}
  >
    {OFF_KEYS.map((e, i) => (
      <button
        key={e.label}
        type="button"
        className={i === current ? 'is-current' : undefined}
        aria-current={i === current ? 'true' : undefined}
        tabIndex={shown ? 0 : -1}
        onClick={() => onPick(i)}
      >
        {e.label}
      </button>
    ))}
  </nav>
));
NotebookIndex.displayName = 'NotebookIndex';

/* the CSS transform that lays a w×h box exactly onto a quad on screen (corners TL, TR, BR, BL as x,y pairs) */
export const quadTransform = (w: number, h: number, q: number[]) => {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const k = (dx1 * dy3 - dx3 * dy1) / det;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + k * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + k * y3;
  return `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
};

/* the pages arrive and leave through the dots: a 4×4 ordered pattern, three CSS pixels a cell like the scene's own
   dither, filling in (or emptying out) one level at a time */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dotTile = (shown: (v: number) => boolean) => {
  const cells = BAYER4.map((v, i) => (shown(v) ? `<rect x='${(i % 4) * 3}' y='${Math.floor(i / 4) * 3}' width='3' height='3'/>` : '')).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' shape-rendering='crispEdges'>${cells}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};
const DOT_MASKS = Array.from({ length: 17 }, (_, level) => dotTile((v) => v < level));
/* the same turned inside out: just the dots a level leaves empty, so one thing can go out through exactly the dots
   another comes in by */
const DOT_HOLES = Array.from({ length: 17 }, (_, level) => dotTile((v) => v >= level));

export const setDotMask = (el: HTMLElement, level: number, holes = false) => {
  const style = el.style as CSSStyleDeclaration & { webkitMaskImage: string; webkitMaskSize: string };
  if (holes ? level <= 0 : level >= 16) {
    style.maskImage = '';
    style.webkitMaskImage = '';
    style.maskSize = '';
    style.webkitMaskSize = '';
    return;
  }
  const mask = (holes ? DOT_HOLES : DOT_MASKS)[Math.min(16, Math.max(0, level))];
  style.maskImage = mask;
  style.webkitMaskImage = mask;
  style.maskSize = '12px 12px';
  style.webkitMaskSize = '12px 12px';
};

export const dissolve = (els: HTMLElement[], into: boolean, ms = 360) =>
  new Promise<void>((resolve) => {
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const level = Math.round((into ? p : 1 - p) * 16);
      els.forEach((el) => setDotMask(el, level));
      if (p < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
