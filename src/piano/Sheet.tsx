/* ──────────────────────────────────────────────────────────────────────────
   A thought, read off the music desk. Picked from the list, the stage light closes in on the left-hand page of
   the étude on the desk and the camera comes square on to it; then that page becomes the thought. The page here
   is laid exactly over the 3D one (DitherPiano maps it on every frame), first showing the étude's staves, which
   spread apart onto the ruled lines the writing sits on while the words come up through the dots. Plainly set:
   the date and how long it takes to read, the name, the title, the writing.

   The writing keeps to the rules: every line, gap, heading, picture and tier list is a whole number of lines tall,
   and the rules are drawn behind the writing itself, so they scroll with it.
   ────────────────────────────────────────────────────────────────────────── */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { developPhoto } from './dither';
import { setDotMask } from './Notebook';
import type { Thought } from './thoughts';

/* the étude's staves on the 3D page (scene.ts, scoreFor), as fractions of the page from the top: eight staves of
   five lines, a little under a millimetre apart */
const STAVES = 8;
const STAFF_LINES = Array.from({ length: STAVES * 5 }, (_, i) => {
  const st = Math.floor(i / 5);
  const l = i % 5;
  return (0.05 + st * 0.0265 + l * 0.0028) / 0.27;
});

export const slugOf = (t: Thought) =>
  t.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'thought';

/* ── the writing: plain text with a few extras (see thoughts.ts) ── */
type Block =
  | { kind: 'h'; text: string }
  | { kind: 'p'; lines: string[] }
  | { kind: 'img'; src: string; caption: string }
  | { kind: 'tiers'; rows: { tier: string; items: string[] }[] };

const parseBody = (body: string): Block[] =>
  body
    .trim()
    .split(/\n[ \t]*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk): Block => {
      if (chunk.startsWith('## ')) return { kind: 'h', text: chunk.slice(3).trim() };
      const img = chunk.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      if (img) return { kind: 'img', caption: img[1], src: img[2] };
      if (chunk.startsWith(':::tiers')) {
        const rows = chunk
          .split('\n')
          .slice(1)
          .map((l) => l.trim())
          .filter((l) => l && l !== ':::')
          .map((l) => {
            const at = l.indexOf(':');
            return {
              tier: (at < 0 ? l : l.slice(0, at)).trim(),
              items: at < 0 ? [] : l.slice(at + 1).split(',').map((x) => x.trim()).filter(Boolean),
            };
          });
        return { kind: 'tiers', rows };
      }
      return { kind: 'p', lines: chunk.split('\n').map((l) => l.trim()) };
    });

/* links, bold and italic inside a line */
const inline = (text: string): React.ReactNode[] => {
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m = re.exec(text);
  while (m) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) {
      out.push(
        <a key={m.index} href={m[2]} target="_blank" rel="noopener noreferrer">
          {m[1]}
        </a>,
      );
    } else if (m[3]) out.push(<strong key={m.index}>{m[3]}</strong>);
    else out.push(<em key={m.index}>{m[4]}</em>);
    last = re.lastIndex;
    m = re.exec(text);
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
};

const plainOf = (body: string) =>
  body.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\]\([^)]*\)/g, ' ').replace(/[#*:[\]]/g, ' ');
export const minutesOf = (t: Thought) => Math.max(1, Math.round(plainOf(t.body).split(/\s+/).filter(Boolean).length / 200));

const srcOf = (src: string) => (/^(https?:)?\//.test(src) ? src : `${process.env.PUBLIC_URL}/thoughts/${src}`);

/* a picture, through the dots on the stage and as it is in colour; padded out to a whole number of lines */
const SheetImage: React.FC<{ src: string; caption: string; colour: boolean; dot: number }> = ({ src, caption, colour, dot }) => {
  const figRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const url = srcOf(src);
  useEffect(() => {
    let gone = false;
    const img = new Image();
    img.onload = () => {
      if (!gone) setAspect(img.naturalWidth / Math.max(1, img.naturalHeight));
    };
    img.src = url;
    return () => {
      gone = true;
    };
  }, [url]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (colour || !aspect || !canvas) return undefined;
    return developPhoto(canvas, url, { dot, develop: true, duration: 1 });
  }, [colour, aspect, url, dot]);
  useLayoutEffect(() => {
    const fig = figRef.current;
    if (!fig) return undefined;
    const fit = () => {
      fig.style.paddingBottom = '0px';
      const line = parseFloat(getComputedStyle(fig).lineHeight) || 22;
      const h = fig.offsetHeight;
      fig.style.paddingBottom = `${Math.ceil(h / line - 0.001) * line - h}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(fig);
    return () => watch.disconnect();
  }, [aspect, colour]);
  return (
    <figure ref={figRef} className="sheet-fig">
      {colour ? (
        <img src={url} alt={caption} style={aspect ? { aspectRatio: String(aspect) } : undefined} />
      ) : (
        <canvas ref={canvasRef} role="img" aria-label={caption} style={{ aspectRatio: String(aspect ?? 1.5) }} />
      )}
      {caption && <figcaption>{inline(caption)}</figcaption>}
    </figure>
  );
};

export const SheetBody: React.FC<{ body: string; colour: boolean; dot: number }> = ({ body, colour, dot }) => (
  <div className="sheet-body">
    {parseBody(body).map((b, i) => {
      if (b.kind === 'h') return <h3 key={i}>{inline(b.text)}</h3>;
      if (b.kind === 'img') return <SheetImage key={i} src={b.src} caption={b.caption} colour={colour} dot={dot} />;
      if (b.kind === 'tiers') {
        return (
          <div key={i} className="sheet-tiers" role="table" aria-label="tier list">
            {b.rows.map((r) => (
              <div key={r.tier} className="sheet-tier" role="row">
                <b role="rowheader">{r.tier}</b>
                <span role="cell">
                  {r.items.map((it) => (
                    <i key={it}>{inline(it)}</i>
                  ))}
                </span>
              </div>
            ))}
          </div>
        );
      }
      const ph = b.lines[0]?.startsWith('[');
      return (
        <p key={i} className={ph ? 'ph-block' : undefined}>
          {b.lines.map((l, k) => (
            <React.Fragment key={k}>
              {k > 0 && <br />}
              {inline(l)}
            </React.Fragment>
          ))}
        </p>
      );
    })}
  </div>
);

type Props = { thought: Thought | null; shown: boolean; colour: boolean; dot: number };

export const SheetPage = React.forwardRef<HTMLDivElement, Props>(({ thought, shown, colour, dot }, ref) => {
  const mins = thought ? minutesOf(thought) : 1;
  return (
    <div ref={ref} className={`sheet${shown ? ' is-shown' : ''}`} aria-hidden={!shown} role="dialog" aria-label={thought?.title}>
      <div className="sheet-staves" aria-hidden="true">
        {STAFF_LINES.map((y, i) => (
          <i key={i} style={{ top: `${(y * 100).toFixed(3)}%` }} />
        ))}
      </div>
      {thought && (
        <div className="sheet-scroll" tabIndex={-1}>
          <header className="sheet-head">
            <span>
              {thought.date} · {mins} min read
            </span>
            <span>jian cheng</span>
          </header>
          <h2 className={`sheet-title${thought.title.startsWith('[') ? ' ph' : ''}`}>{thought.title}</h2>
          <SheetBody body={thought.body} colour={colour} dot={dot} />
        </div>
      )}
    </div>
  );
});
SheetPage.displayName = 'SheetPage';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/* a part of the page coming up (or going), through the dots on the stage or as a fade in colour (clearing
   whichever the other way left behind, in case the room's changed in between) */
const show = (el: HTMLElement, p: number, soft: boolean) => {
  if (soft) {
    setDotMask(el, 16);
    el.style.opacity = p >= 1 ? '' : String(p * p * (3 - 2 * p));
  } else {
    el.style.opacity = '';
    setDotMask(el, Math.round(p * 16));
  }
};

/* the page arriving: the paper over the 3D page, still showing the étude's staves, which then spread apart onto
   the ruled lines under the writing and hand over to them as the words come up. Resolves once it's all there */
export const revealSheet = (page: HTMLElement, soft: boolean, still: boolean) =>
  new Promise<void>((resolve) => {
    const lines = Array.from(page.querySelectorAll<HTMLElement>('.sheet-staves i'));
    const text = page.querySelector<HTMLElement>('.sheet-scroll');
    const body = page.querySelector<HTMLElement>('.sheet-body');
    const h = page.clientHeight;
    const lh = body ? parseFloat(getComputedStyle(body).lineHeight) || 22 : 22;
    const top = body ? body.offsetTop : h * 0.3;
    if (text) text.scrollTop = 0;
    const from = lines.map((el) => el.offsetTop);
    /* each lands on a rule: the bottom of a line of the writing */
    const to = lines.map((_, i) => top + (i + 1) * lh - 2);
    const set = (t: number) => {
      show(page, clamp01(t / 300), soft);
      const e = easeInOut(clamp01((t - 260) / 680));
      const fade = 1 - clamp01((t - 900) / 260);
      lines.forEach((el, i) => {
        el.style.transform = `translateY(${Math.round((to[i] - from[i]) * e)}px)`;
        /* lines with no writing to sit under go before they reach the foot of the page */
        el.style.opacity = String(Math.min(fade, to[i] > h - 12 ? 1 - e : 1));
      });
      if (text) show(text, clamp01((t - 620) / 460), soft);
    };
    if (still) {
      set(10000);
      resolve();
      return;
    }
    set(0);
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = now - t0;
      set(t);
      if (t < 1160) requestAnimationFrame(tick);
      else {
        set(10000); // all the way: no stave left hanging over the rules
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });

/* the page going: the opening run backwards. The words go first, the rules under them gather back up into the
   étude's staves, and then the paper goes into the dots (or fades, in colour), leaving the 3D page under it, its
   notes there on the very same staves */
export const hideSheet = (page: HTMLElement, soft: boolean, still: boolean) =>
  new Promise<void>((resolve) => {
    if (still) {
      show(page, 0, soft);
      resolve();
      return;
    }
    const lines = Array.from(page.querySelectorAll<HTMLElement>('.sheet-staves i'));
    const text = page.querySelector<HTMLElement>('.sheet-scroll');
    const body = page.querySelector<HTMLElement>('.sheet-body');
    const h = page.clientHeight;
    const lh = body ? parseFloat(getComputedStyle(body).lineHeight) || 22 : 22;
    /* where the rules are now, with the writing scrolled however far it's been read */
    const top = (body ? body.offsetTop : h * 0.3) - (text ? text.scrollTop : 0);
    const home = lines.map((el) => el.offsetTop);
    const rule = lines.map((_, i) => top + (i + 1) * lh - 2);
    const set = (t: number) => {
      if (text) show(text, 1 - clamp01(t / 360), soft);
      const e = easeInOut(clamp01((t - 220) / 680));
      const come = clamp01((t - 200) / 240);
      lines.forEach((el, i) => {
        el.style.transform = `translateY(${Math.round((rule[i] - home[i]) * (1 - e))}px)`;
        /* a rule off the page comes back in as it nears it */
        const onPage = rule[i] > -4 && rule[i] < h - 12;
        el.style.opacity = String(onPage ? come : Math.min(come, e));
      });
      show(page, 1 - clamp01((t - 960) / 300), soft);
    };
    set(0);
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = now - t0;
      set(t);
      if (t < 1260) requestAnimationFrame(tick);
      else {
        set(10000);
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });
