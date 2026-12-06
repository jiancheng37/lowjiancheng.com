import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPianoScene, FrameInfo, PartId, PART_IDS, PianoScene, ScreenPoint, SocialKind, SongTrack } from './scene';
import { developPhoto, STILL } from './dither';
import { GALLERY, Photo } from './gallery';
import { BookContext, dissolve, INDEX_ROOM, layoutNotebook, NotebookIndex, NotebookPageView, quadTransform, setDotMask } from './Notebook';
import { OFF_KEYS } from './offKeys';
import { ALBUM, createDeck, TRACKS } from './octane';
import { createPianoSound } from './pianoSound';
import { playSand, SandRun } from './sand';
import { counterDigits, useVisitor } from './visitor';
import { noteVisit, startVisit } from './visit';
import { THOUGHTS, type Thought } from './thoughts';
import { useContentVersion } from './liveContent';
import { hideSheet, revealSheet, SheetPage, slugOf } from './Sheet';

/* ──────────────────────────────────────────────────────────────────────────
   1-bit piano. Every part of the instrument is a page; the camera flies in,
   then the words for that part dither in beside it.
   ────────────────────────────────────────────────────────────────────────── */

/* file: what each part is, written the way a file is named (on its label); part: the piano part, named over the
   section's title */
type Section = { id: PartId; label: string; file: string; part: string };

const SECTIONS: Section[] = [
  { id: 'about', label: 'about me', file: 'keys.midi', part: 'the keys' },
  { id: 'name', label: 'the name', file: 'lid.sig', part: 'the lid' },
  { id: 'work', label: "where i've been", file: 'strings.log', part: 'the strings' },
  { id: 'thoughts', label: 'thoughts', file: 'desk.txt', part: 'the music desk' },
  { id: 'off', label: 'off the keys', file: 'bench.jpg', part: 'the bench' },
  { id: 'socials', label: 'socials', file: 'metronome.bpm', part: 'the metronome' },
];
/* the labels drawing themselves in, one after another in this order: the dot lands on the part, the leader runs out
   to where the box goes, the box is drawn out from that end, and its words come up through the dots */
const LABEL_ORDER: Record<string, number> = Object.fromEntries(SECTIONS.map((s, k) => [s.id, k]));
const LABEL_STAGGER = 120;
const LABEL_DRAW = 900; // one label, start to finish (ms)
const INTRO_PACE = 0.78; // after the intro the labels draw in quicker than that, over the end of the sand
const RETURN_PACE = 0.4; // back home from a part, they draw in again, but quickly: all six in about 0.6s
const along = (t: number, from: number, len: number) => Math.min(1, Math.max(0, (t - from) / len));
/* how far along a label's drawing-in is, t ms after it starts (pace below 1 hurries it): dot, leader, box, words */
type LabelDraw = { landed: boolean; reach: number; drawn: number; ink: number };
const DRAWN: LabelDraw = { landed: true, reach: 1, drawn: 1, ink: 16 };
const labelDraw = (t: number, pace = 1): LabelDraw => {
  const r = along(t, 60 * pace, 300 * pace);
  return {
    landed: t >= 0,
    reach: r * r * (3 - 2 * r),
    drawn: 1 - (1 - along(t, 340 * pace, 260 * pace)) ** 3,
    ink: Math.round(along(t, 560 * pace, 340 * pace) * 16),
  };
};
/* the bench close-up's two labels (the notebook's, then the camera's) draw in the same way, a little quicker, as
   soon as the camera has landed */
const CALLOUT_PACE = 0.7;
const CALLOUT_DELAY = 80;
const CALLOUT_STAGGER = 110;
/* the setlist. blue comes first and is what the button starts on; the rest open up once blue has been played.
   Each needs public/song/<id>.mp3 and its transcription public/song/<id>.json */
type Song = { id: string; title: string; by: string };
const SONGS: Song[] = [
  { id: 'blue', title: 'blue', by: 'yung kai' },
  { id: 'so-easy', title: 'so easy (to fall in love)', by: 'olivia dean' },
  { id: 'die-on-this-hill', title: 'die on this hill', by: 'sienna spiro' },
  { id: 'honeybee', title: 'honeybee', by: 'olivia rodrigo' },
  { id: 'die-with-a-smile', title: 'die with a smile', by: 'lady gaga & bruno mars' },
];
const songUrl = (id: string, ext: 'mp3' | 'json') => `${process.env.PUBLIC_URL}/song/${id}.${ext}`;
const songById = (id: string) => SONGS.find((s) => s.id === id) ?? SONGS[0];
const SETLIST_KEY = 'jc-setlist';
const SETLIST_DELAY = 4000; // how long blue plays before the rest of the setlist turns up

const PlayIcon: React.FC<{ paused?: boolean }> = ({ paused }) => (
  <svg className="play-icon" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    {paused ? (
      <>
        <rect x="1" y="1" width="3" height="8" />
        <rect x="6" y="1" width="3" height="8" />
      </>
    ) : (
      <path d="M2 1 L9 5 L2 9 Z" />
    )}
  </svg>
);

const byId = Object.fromEntries(SECTIONS.map((s) => [s.id, s])) as Record<PartId, Section>;

/* label placement around each anchor, in screen px (wide / narrow) */
const OFFSETS: Record<PartId, [number, number, number, number]> = {
  about: [120, 56, 70, 60],
  name: [120, -56, 40, -50],
  work: [170, -70, -30, -70],
  thoughts: [-150, -76, -10, -110],
  off: [110, 46, 50, 54],
  socials: [-126, -8, -30, -34],
};

/* a role, with the company's logo as a 1-bit stencil painted in the site's off-white */
/* each role is one of the piano's strings; pointing at a role makes its string shiver */
const StringsContext = React.createContext<(index: number | null) => void>(() => undefined);
/* the name page's dictionary rows write their character onto the lid */
/* the socials page's links bring their mark up on the metronome's weight */
const SocialContext = React.createContext<(kind: SocialKind | null) => void>(() => undefined);

/* a social link: opens in a new tab; pointing at it (or focusing it) shows its mark on the weight */
const SocialLink: React.FC<{ kind: SocialKind; href: string; children: React.ReactNode }> = ({ kind, href, children }) => {
  const show = useContext(SocialContext);
  useEffect(() => () => show(null), [show]);
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onPointerEnter={(e) => e.pointerType === 'mouse' && show(kind)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && show(null)}
      onFocus={() => show(kind)}
      onBlur={() => show(null)}
    >
      {children}
    </a>
  );
};

const Job: React.FC<{ index: number; logo: string; year: string; name: string; role: string; note?: string }> = ({
  index,
  logo,
  year,
  name,
  role,
  note,
}) => {
  const pluck = useContext(StringsContext);
  return (
  <li className="job" onPointerEnter={() => pluck(index)} onPointerLeave={() => pluck(null)}>
    <span
      className="logo"
      style={{ '--logo': `url(${process.env.PUBLIC_URL}/logos/${logo})` } as React.CSSProperties}
      aria-hidden="true"
    />
    <span className="row-v">
      <span className="job-top">
        <b>{name}</b>
        <span className="row-k">{year}</span>
      </span>
      <i>{role}</i>
      {note && <span className="row-note">{note}</span>}
    </span>
  </li>
  );
};

/* speaks 建成 with the device's Mandarin voice; hidden when there isn't one */
const SayIt: React.FC = () => {
  const [voice, setVoice] = useState<SpeechSynthesisVoice>();
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!('speechSynthesis' in window)) return undefined;
    const sync = () =>
      setVoice(window.speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase().startsWith('zh')));
    sync();
    window.speechSynthesis.addEventListener('voiceschanged', sync);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', sync);
      window.speechSynthesis.cancel();
    };
  }, []);
  if (!voice) return null;
  const speak = () => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance('建成');
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 0.8;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  };
  return (
    <button type="button" className={`say-it${speaking ? ' is-speaking' : ''}`} onClick={speak}>
      ▶ hear it
    </button>
  );
};

/* the thoughts: picking one reads it off the music desk (Sheet.tsx) */
const ThoughtsContext = React.createContext<(index: number) => void>(() => undefined);

/* a thought that can be opened: not a draft, and not one that's only announced as coming */
const readable = (t: Thought | undefined) => !!t && !t.hidden && !t.soon;
/* which thought an address like #thoughts/its-title means */
const thoughtAt = (slug: string) => THOUGHTS.findIndex((t) => readable(t) && slugOf(t) === slug);

const Thoughts: React.FC = () => {
  const open = useContext(ThoughtsContext);
  useContentVersion();
  return (
    <>
      <p>a glimpse into my mind. handwritten.</p>
      <ul className="folds toc">
        {THOUGHTS.map((t, i) =>
          t.hidden ? null : (
            <li key={`${i}-${t.title}`}>
              {/* one that's only announced: shown, but not written yet, so it can't be opened */}
              {t.soon ? (
                <button type="button" disabled aria-disabled="true">
                  <span className="row-k">{t.date}</span>
                  <b>{t.title}</b>
                  <span className="fold-mark">soon</span>
                </button>
              ) : (
                <button type="button" onClick={() => open(i)}>
                  <span className="row-k">{t.date}</span>
                  <b className={t.title.startsWith('[') ? 'ph' : undefined}>{t.title}</b>
                  <span className="fold-mark" aria-hidden="true">
                    →
                  </span>
                </button>
              )}
            </li>
          ),
        )}
      </ul>
    </>
  );
};

/* off the keys: the list is the contents page of the notebook on the bench. Pick one and the book opens to it */
const OffTheKeys: React.FC = () => {
  const { goTo, current, pageOf } = useContext(BookContext);
  useContentVersion();
  return (
    <ul className="folds toc">
      {OFF_KEYS.map((p, i) => {
        const page = pageOf(i);
        return (
          <li key={`${i}-${p.label}`} className={current === i ? 'is-open' : ''}>
            <button type="button" onClick={() => goTo(i)} aria-current={current === i ? 'page' : undefined}>
              <b>{p.label}</b>
              <span className="fold-mark" aria-hidden="true">
                {page ? `p. ${page}` : '→'}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

/* about me: the greeting names which visitor you are, counted up like a mechanical counter each time the page
   opens. Until the number arrives (or if it never does) it's just "hi" */
const VisitorHi: React.FC = () => {
  const n = useVisitor();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (n === null) return undefined;
    if (STILL) {
      setShown(n);
      return undefined;
    }
    const t0 = performance.now() + 500;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / 900));
      setShown(Math.round(n * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  if (n === null) return <>hey</>;
  return (
    <>
      hey visitor no. <span className="visitor-n">{counterDigits(shown)}</span>
    </>
  );
};

const PAGES: Record<PartId, { title: string; body: React.ReactNode }> = {
  about: {
    title: 'about me.',
    body: (
      <>
        <p>
          <VisitorHi />, i'm jian cheng (建成) — a final-year cs student at nus and an aspiring software engineer based in singapore.
        </p>
        <p>i write code the same way i like to play the piano: mostly improvising, heavily caffeinated, and praying i hit the right keys.</p>
        <p>also, in no particular order: a horrible pickleball player, an f1 fanatic, and a part-time police officer.</p>
        <p>currently, i'm trying to figure out how to do more with less using ai.</p>
      </>
    ),
  },
  name: {
    title: 'the name.',
    body: (
      <>
        <p>my parents named me 建成 — build, then succeed. that's quite a lot of responsibility for one newborn.</p>
        <ul className="glyphs">
          <li className="glyph-row">
            <span className="glyph" lang="zh-Hans">
              建
            </span>
            <span className="glyph-def">
              <b>jiàn</b>
              <i>verb</i>
              <span>to build; to construct. to establish; to found — a city, an institution, a habit.</span>
            </span>
          </li>
          <li className="glyph-row">
            <span className="glyph" lang="zh-Hans">
              成
            </span>
            <span className="glyph-def">
              <b>chéng</b>
              <i>verb · adj.</i>
              <span>to accomplish; to bring off. to succeed — to become the thing intended.</span>
            </span>
          </li>
        </ul>
        <p className="say">
          <span>
            jiàn chéng · <i>/t͡ɕi̯ɛn˥˩ ʈ͡ʂʰɤŋ˧˥/</i>
          </span>
          <SayIt />
        </p>
        <p className="aside">
          i've been focusing on the first character, and trusting that the second will take care of itself.
        </p>
      </>
    ),
  },
  work: {
    title: "where i've been.",
    body: (
      <>
        <p>a few rooms i've learned in.</p>
        <ul className="rows">
          <Job index={0} logo="stripe.svg" year="2027" name="stripe" role="software engineer · incoming" />
          <Job index={1} logo="autodesk.svg" year="2027" name="autodesk" role="software engineer intern · incoming" />
          <Job index={2} logo="cpf.png" year="2026" name="cpf board" role="ai developer intern" />
          <Job index={3} logo="privyr.png" year="2025" name="privyr" role="software engineer intern" />
          <Job index={4} logo="fintech-lab.png" year="2024" name="nus fintech lab" role="software engineer intern" />
        </ul>
      </>
    ),
  },
  thoughts: {
    title: 'thoughts.',
    body: <Thoughts />,
  },
  off: {
    title: 'off the keys.',
    body: (
      <>
        <p>small joys and side quests.</p>
        <OffTheKeys />
      </>
    ),
  },
  socials: {
    title: 'socials.',
    body: (
      <>
        <p>always up for a duet.</p>
        <ul className="read-links">
          <li>
            {/* a mail link can't open in a tab of its own, so this starts a message in Gmail; the address is
                printed below for anyone using something else */}
            <SocialLink kind="email" href="https://mail.google.com/mail/?view=cm&fs=1&to=lowjiancheng3773@gmail.com">
              → email
            </SocialLink>
          </li>
          <li>
            <SocialLink kind="linkedin" href="https://linkedin.com/in/lowjc">
              → linkedin
            </SocialLink>
          </li>
          <li>
            <SocialLink kind="github" href="https://github.com/jiancheng37">
              → github
            </SocialLink>
          </li>
        </ul>
        <p className="aside read-email">lowjiancheng3773@gmail.com</p>
      </>
    ),
  },
};

/* a page's words come up through the dither dots, sparse to solid, the way the labels' words do: each block a beat
   after the one above, the title a little slower. In colour they fade in instead. Call it before the first paint so
   nothing shows solid for a frame; it returns a stop that leaves everything shown */
const riseIn = (blocks: HTMLElement[], soft: boolean) => {
  const show = (el: HTMLElement, p: number) => {
    if (soft) el.style.opacity = p >= 1 ? '' : String(p * p * (3 - 2 * p));
    else setDotMask(el, Math.round(p * 16));
  };
  blocks.forEach((el) => show(el, 0));
  const t0 = performance.now();
  let raf = 0;
  const tick = (now: number) => {
    let done = true;
    blocks.forEach((el, i) => {
      const p = Math.min(1, Math.max(0, (now - t0 - 40 - i * 80) / (el.classList.contains('read-title') ? 420 : 320)));
      if (p < 1) done = false;
      show(el, p);
    });
    if (!done) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    blocks.forEach((el) => show(el, 1));
  };
};

/* ── the darkroom, behind the bench camera's lens ── */
const TILTS = [-1.6, 0.9, -0.6, 1.3, -1.1];

/* the aperture: a hexagonal hole whose edges run on past each corner, like overlapping blades */
const HEX = Array.from({ length: 6 }, (_, i) => [50 + Math.cos((i * Math.PI) / 3), 50 + Math.sin((i * Math.PI) / 3)]);
const HEX_POINTS = HEX.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(' ');
const BLADE_EDGES = HEX.map(([x, y], i) => {
  const [nx, ny] = HEX[(i + 1) % 6];
  return [x, y, x + (nx - x) * 3, y + (ny - y) * 3];
});

/* a print on the line, drawn in the site's own dots. When the room opens it develops out of the dark,
   brightest parts first; hover (or tap) and the photograph itself comes through, and stays */
const Print: React.FC<{
  photo: Photo;
  index: number;
  slot: number;
  develop: boolean;
  seen: boolean;
  dot: number;
  revealed: boolean;
  onReveal: (file: string) => void;
}> = ({ photo, index, slot, develop, seen, dot, revealed, onReveal }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const src = `${process.env.PUBLIC_URL}/gallery/${photo.file}`;

  useEffect(() => {
    const canvas = canvasRef.current;
    return canvas ? developPhoto(canvas, src, { dot, develop, delay: slot * 260 }) : undefined;
  }, [src, develop, dot, slot]);

  return (
    <li
      className={`print${revealed ? ' is-full' : ''}${seen ? ' is-seen' : ''}`}
      data-n={index}
      style={{ '--tilt': `${TILTS[index % TILTS.length]}deg`, '--n': slot, '--g': index } as React.CSSProperties}
    >
      <span className="peg" aria-hidden="true" />
      <button
        type="button"
        className="print-frame"
        onPointerEnter={() => onReveal(photo.file)}
        onClick={() => onReveal(photo.file)}
        aria-pressed={revealed}
        aria-label={photo.alt}
      >
        <canvas ref={canvasRef} className="print-dots" />
        <img className="print-full" src={src} alt="" />
      </button>
      <span className="print-cap">
        fig. g.{index + 1} — {photo.caption}
      </span>
    </li>
  );
};

/* which prints have been looked at, and whether the lights came on: kept while the page is open, so leaving the
   darkroom and coming back finds it as it was, but a reload starts over in the dark with every print undeveloped */
const looked = new Set<string>();
let lightsOn = false;

/* scroll back up to the top over a time that grows a little with the distance: a slow pull away, a rush through the
   middle and a slow settle at the top (a cubic ease in and out, not a gentle one, so the speeding up and slowing
   down are what you notice) */
const glideToTop = (el: HTMLElement) => {
  const from = el.scrollTop;
  const ms = Math.min(1400, 450 + from * 0.35);
  const t0 = performance.now();
  let raf = 0;
  const finished = new Promise<void>((resolve) => {
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const eased = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
      el.scrollTop = from * (1 - eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else resolve();
    };
    raf = requestAnimationFrame(tick);
  });
  return { finished, stop: () => cancelAnimationFrame(raf) };
};

/* one long line of prints; the wheel (or a sideways swipe) glides along it, and each print develops as it comes into view */
const Darkroom: React.FC<{ developing: boolean; colour: boolean; dot: number; narrow: boolean; onLeave: () => void }> = ({
  developing,
  colour,
  dot,
  narrow,
  onLeave,
}) => {
  const roomRef = useRef<HTMLElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const lampRef = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<Set<number>>(() => new Set());

  /* which photos have been looked at (so they stay revealed), and whether the lights have come on */
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set(looked));
  const [lights, setLights] = useState<'dark' | 'switching' | 'half' | 'light'>(() => (lightsOn ? 'light' : 'dark'));
  const reveal = useCallback(
    (file: string) =>
      setRevealed((had) => {
        looked.add(file);
        return had.has(file) ? had : new Set(had).add(file);
      }),
    [],
  );

  /* on a phone, the trip back up to the room's name before the lights come on */
  const [gliding, setGliding] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const stopGlide = useRef(() => {});
  useEffect(() => () => stopGlide.current(), []);

  /* the first half of the room's name, once the lights are on: "dark", then "light" */
  const [name, setName] = useState<'dark' | 'turning' | 'light'>(() => (lightsOn ? 'light' : 'dark'));

  /* the easter egg: every print looked at, and someone turns the lights on. A light floods in behind the line through
     the dots; halfway, the words and frames turn over to dark on light; then the whole room is lit, the photographs
     come up in their own colours one after another, and the darkroom is a lightroom: once the room is lit, just the
     word "dark" turns to "light", through the dots the same way.
     On a phone the prints are a column, and the last one is usually found a long way below the name, so first the
     room glides back up to the top by itself (the visitor can't hold it back), and the lights come on there */
  const switchedOn = useRef(lights !== 'dark');
  useEffect(() => {
    if (switchedOn.current || !developing || !GALLERY.every((p) => revealed.has(p.file))) return;
    switchedOn.current = true;
    const wait = (ms: number) => new Promise((r) => window.setTimeout(r, STILL ? 0 : ms));
    (async () => {
      await wait(700); // a beat to take in the last one
      const room = roomRef.current;
      const title = titleRef.current;
      if (!STILL && room && title && title.getBoundingClientRect().top < 0) {
        setGliding(true);
        const glide = glideToTop(room);
        stopGlide.current = glide.stop;
        await glide.finished;
        setGliding(false);
        await wait(180);
      }
      const lamp = lampRef.current;
      if (lamp) setDotMask(lamp, 0);
      setLights('switching');
      lightsOn = true;
      const flood = lamp ? dissolve([lamp], true, STILL ? 1 : 820) : Promise.resolve();
      await wait(410);
      setLights('half');
      await flood;
      setLights('light');
      await wait(200);
      setName(STILL ? 'light' : 'turning');
    })();
  }, [revealed, developing]);

  /* turn vertical wheel movement into travel along the line (a non-passive listener, so the page itself stays put) */
  useEffect(() => {
    const room = roomRef.current;
    const line = lineRef.current;
    if (!room || !line || narrow) return undefined;
    const onWheel = (e: WheelEvent) => {
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!d) return;
      e.preventDefault();
      line.scrollLeft += e.deltaMode === 1 ? d * 32 : d;
    };
    const onKey = (e: KeyboardEvent) => {
      const step = line.clientWidth / 3;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') line.scrollBy({ left: step, behavior: 'smooth' });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') line.scrollBy({ left: -step, behavior: 'smooth' });
    };
    room.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      room.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [narrow]);

  /* a print develops the first time enough of it is on screen */
  useEffect(() => {
    if (!developing) return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        const fresh = entries.filter((en) => en.isIntersecting).map((en) => Number((en.target as HTMLElement).dataset.n));
        if (fresh.length) setSeen((s) => (fresh.every((n) => s.has(n)) ? s : new Set([...Array.from(s), ...fresh])));
      },
      { threshold: 0.35 },
    );
    roomRef.current?.querySelectorAll('.print').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [developing]);

  /* the marking and the title come up the way a section's do once the room is lit by the enlarger */
  const headRef = useRef<HTMLElement>(null);
  const colourNow = useRef(colour);
  colourNow.current = colour;
  useLayoutEffect(() => {
    const head = headRef.current;
    if (!developing || STILL || !head) return undefined;
    return riseIn(Array.from(head.children) as HTMLElement[], colourNow.current);
  }, [developing]);

  /* "dark" goes out through the dots and "light" comes in through exactly the dots it leaves, at the pace the light
     came into the room (in colour, a crossfade). "room." stays put but for the few pixels the two words differ by,
     taken up as it goes */
  const nameRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = nameRef.current;
    if (name !== 'turning' || !box) return undefined;
    const [was, now] = Array.from(box.children) as HTMLElement[];
    const soft = colourNow.current;
    const from = was.offsetWidth;
    const to = now.offsetWidth;
    const show = (p: number) => {
      if (soft) {
        was.style.opacity = String(1 - p);
        now.style.opacity = String(p);
      } else {
        const level = Math.round(p * 16);
        setDotMask(now, level);
        setDotMask(was, level, true);
      }
      box.style.width = `${from + (to - from) * p}px`;
    };
    show(0);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 820);
      show(p);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setName('light');
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      was.style.opacity = '';
      now.style.opacity = '';
      setDotMask(was, 0, true);
      setDotMask(now, 16);
      box.style.width = '';
    };
  }, [name]);

  return (
    <section
      ref={roomRef}
      className={`darkroom${developing ? ' is-shown' : ''}${lights === 'switching' || lights === 'half' ? ' is-switching' : ''}${
        lights === 'half' ? ' is-half' : ''
      }${lights === 'light' ? ' is-light' : ''}${gliding ? ' is-glide' : ''}`}
      aria-labelledby="darkroom-title"
      onClick={(e) => {
        if (!gliding && !(e.target as Element).closest('.print, .darkroom-close')) onLeave();
      }}
    >
      <div className="lamp" ref={lampRef} aria-hidden="true" />
      <button
        type="button"
        className="darkroom-close"
        onClick={() => {
          if (!gliding) onLeave();
        }}
        aria-label="Back to the bench"
      >
        ×
      </button>
      <header ref={headRef}>
        <p className="read-fig">the camera</p>
        <h2 id="darkroom-title" className="read-title" ref={titleRef}>
          <span className={`room-name is-${name}`} ref={nameRef}>
            <span className="room-was">dark</span>
            <span className="room-now">light</span>
          </span>
          room.
        </h2>
      </header>
      <div className="prints-window" ref={lineRef}>
        <ul className="prints">
          {GALLERY.map((p, i) => (
            <Print
              key={p.file}
              photo={p}
              index={i}
              slot={i < 3 ? i : 0}
              develop={developing && seen.has(i)}
              seen={seen.has(i)}
              dot={dot}
              revealed={revealed.has(p.file)}
              onReveal={reveal}
            />
          ))}
        </ul>
      </div>
    </section>
  );
};

type Phase = 'home' | 'flying' | 'open' | 'closing';
type Room = 'closed' | 'entering' | 'open' | 'leaving' | 'returning';
type DandSpot = 'below' | 'above' | 'right' | 'left'; // where the dandelion's label sits, round its head
type BookState = 'closed' | 'opening' | 'open' | 'turning' | 'closing';
type Box = { x: number; y: number; w: number; h: number };

/* the intro plays on every arrival at the overview (not on a link straight into a section), and never for people
   who've asked for less motion */
const wantsIntro = () => !STILL;

const fromHash = (): PartId | null => {
  const h = window.location.hash.replace('#', '').split('/')[0] as PartId;
  return PART_IDS.includes(h) ? h : null;
};
const introAtStart = () => window.location.hash !== '#gallery' && !fromHash() && wantsIntro();

const DitherPiano: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<PianoScene | null>(null);
  const labelRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lineRefs = useRef<Record<string, SVGLineElement | null>>({});
  const dotRefs = useRef<Record<string, SVGRectElement | null>>({});
  /* when the labels started drawing themselves in (null: they're simply there), how quickly (1 is the usual pace,
     less is quicker), and each one's words' dot level */
  const labelsIn = useRef<number | null>(null);
  const labelsPace = useRef(1);
  const labelInk = useRef<Record<string, number>>({});
  /* the same for the bench close-up's two labels (null while they're off) */
  const calloutsIn = useRef<number | null>(null);
  const calloutInk = useRef<Record<string, number>>({});

  /* plain Redaction, upright and italic, is only used once everything switches to colour; fetch it now so the
     meadow's words don't flash past in the fallback serif */
  useEffect(() => {
    ['48px "Redaction"', 'italic 48px "Redaction"'].forEach((font) => {
      document.fonts?.load(font).catch(() => undefined);
    });
  }, []);
  const bodyRef = useRef<HTMLDivElement>(null);
  const points = useRef<Record<PartId, ScreenPoint> | null>(null);
  const lastMidi = useRef<number | null>(null);
  /* the piano's voice: keys sound as the pointer runs over them, unless a song is playing or it's muted */
  const sound = useMemo(() => createPianoSound(), []);
  /* the rig (rig.ts): the lead's plug pushed into the stage box brings up the backline and plays Octane through it
     (octane.ts); pulling it out, or Esc, puts it all away */
  const [rig, setRig] = useState(false);
  const rigRef = useRef(false);
  rigRef.current = rig;
  const [trackAt, setTrackAt] = useState<number | null>(null);
  const deck = useMemo(() => createDeck(setTrackAt), []);
  useEffect(() => () => deck.stop(), [deck]);
  const plugDrag = useRef(false);
  const [plugHover, setPlugHover] = useState(false);
  const [muted, setMuted] = useState(() => {
    try {
      return window.localStorage.getItem('jc-muted') === '1';
    } catch {
      return false;
    }
  });
  const lastMove = useRef<{ x: number; y: number; t: number; v: number } | null>(null);

  const [narrow, setNarrow] = useState(() => window.innerWidth / window.innerHeight < 0.85);
  const [phase, setPhase] = useState<Phase>('home');
  /* bumps when the live thoughts and notebook entries arrive from the store (liveContent.ts) */
  const contentVersion = useContentVersion();
  const [active, setActive] = useState<PartId | null>(null);
  const [hover, setHover] = useState<PartId | null>(null);
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(false); // once pressed, the note pointing at the button goes away
  /* concert mode: while a song plays, the camera settles on the keys and everything else gets out of the way */
  const [concert, setConcert] = useState(false);
  const playingRef = useRef(false);
  playingRef.current = playing;
  useEffect(() => {
    sound.setMuted(muted);
    deck.setMuted(muted);
    try {
      window.localStorage.setItem('jc-muted', muted ? '1' : '0');
    } catch {
      /* fine: it just won't be remembered */
    }
  }, [muted, sound, deck]);
  /* audio may only start from a click, tap or key press */
  useEffect(() => {
    const wake = () => sound.unlock();
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
    return () => {
      window.removeEventListener('pointerdown', wake, true);
      window.removeEventListener('keydown', wake, true);
    };
  }, [sound]);
  /* the first-visit intro: playing, then a moment where the labels switch on, then gone. It's decided before the
     first paint, so the sand's dark plate covers the piano from the very first frame */
  const [intro, setIntro] = useState<'off' | 'playing' | 'lit'>(() => (introAtStart() ? 'playing' : 'off'));
  const introFirst = useRef(intro === 'playing');
  /* the sand stays on screen until its last grain is home, a little after the labels have started */
  const [sanding, setSanding] = useState(intro === 'playing');
  const sandRef = useRef<HTMLCanvasElement>(null);
  const skipIntro = useRef<() => void>(() => {});
  /* asked for on arrival, so every visit is counted and the number's ready by the time about me opens */
  useVisitor();
  const [room, setRoom] = useState<Room>('closed');
  const [developing, setDeveloping] = useState(false);
  const [camHover, setCamHover] = useState(false);
  /* the dandelion, out of shot until the camera backs off: hovering it, and whether it's been blown (the page in
     colour, out in the meadow) */
  const [dandelionHover, setDandelionHover] = useState(false);
  /* its label, like the camera's: up once it's grown on the stage (the frame loop says when), drawn in from then */
  const [dandUp, setDandUp] = useState(false);
  const dandUpRef = useRef(false);
  const dandIn = useRef<number | null>(null);
  const dandSpot = useRef<DandSpot | null>(null);
  const dandTagRef = useRef<HTMLButtonElement>(null);
  const dandLineRef = useRef<SVGLineElement>(null);
  const dandDotRef = useRef<SVGRectElement>(null);
  /* the carved pig: picked up close (no label, it's there to be found). While it's up, a drag turns it and a click
     anywhere else puts it back */
  const [pig, setPig] = useState(false);
  const pigRef = useRef(pig);
  pigRef.current = pig;
  const [pigHover, setPigHover] = useState(false);
  const pigBusy = useRef(false);
  const openPig = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || pigRef.current || pigBusy.current) return;
    pigBusy.current = true;
    setPig(true);
    setPigHover(false);
    scene.openPig(() => {
      pigBusy.current = false;
    });
  }, []);
  const closePig = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || !pigRef.current || pigBusy.current) return;
    pigBusy.current = true;
    scene.closePig(() => {
      pigBusy.current = false;
      setPig(false);
    });
  }, []);
  const [colour, setColour] = useState(false);
  const [turning, setTurning] = useState(false);
  const roomRef = useRef(room);
  roomRef.current = room;
  const activeRef = useRef(active);
  activeRef.current = active;
  const pushedRoom = useRef(false);
  const camTagRef = useRef<HTMLButtonElement>(null);
  const camLineRef = useRef<SVGLineElement>(null);
  const camDotRef = useRef<SVGRectElement>(null);
  const [bookState, setBookState] = useState<BookState>('closed');
  const [view, setView] = useState(0);
  const [pageSize, setPageSize] = useState<{ w: number; h: number } | null>(null);
  const [bookHover, setBookHover] = useState(false);
  const bookStateRef = useRef(bookState);
  bookStateRef.current = bookState;
  const viewRef = useRef(view);
  viewRef.current = view;
  const pageSizeRef = useRef(pageSize);
  pageSizeRef.current = pageSize;
  const [pendingEntry, setPendingEntry] = useState<number | null>(null);
  const leftPageRef = useRef<HTMLDivElement>(null);
  const rightPageRef = useRef<HTMLDivElement>(null);
  const leafPageRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef<HTMLElement>(null); // on a phone, the row of entries above the page
  /* a page turn in progress: where it started and will end, how many of its flicks have landed, which face
     of the sheet in the air is showing; and whether the pages are still dissolving in after opening */
  const [turn, setTurn] = useState<{ from: number; to: number; dir: 1 | -1; n: number } | null>(null);
  const [landed, setLanded] = useState(0);
  const [leafSide, setLeafSide] = useState<'front' | 'back' | null>(null);
  const [revealing, setRevealing] = useState(false);
  /* a thought being read off the music desk: which, and how far along. opening: the camera's on its way;
     revealing: the page is coming up over the desk's; swapping: the page is going, for another; closing: going
     back to the desk */
  type SheetState = 'opening' | 'revealing' | 'open' | 'swapping' | 'closing';
  const [sheet, setSheet] = useState<{ index: number; state: SheetState } | null>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const sheetPageRef = useRef<HTMLDivElement>(null);
  const readingRef = useRef<HTMLElement>(null);
  const landedRef = useRef(0);
  const leafSideRef = useRef<'front' | 'back' | null>(null);
  const bookTagRef = useRef<HTMLButtonElement>(null);
  const bookLineRef = useRef<SVGLineElement>(null);
  const bookDotRef = useRef<SVGRectElement>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const audios = useRef(new Map<string, HTMLAudioElement>());
  /* mute covers the songs too */
  useEffect(() => {
    audios.current.forEach((a) => (a.muted = muted));
  }, [muted]);
  const tracks = useRef(new Map<string, SongTrack>());
  const [songId, setSongId] = useState(SONGS[0].id);
  const songIdRef = useRef(songId);
  const playToken = useRef(0); // bumped on every play/pause/switch, so a slow start can't land on the wrong song
  /* the setlist: unlocked a few seconds into the first play of blue (remembered per browser); "fresh" while the
     note pointing at it is still up, until it's first opened */
  const [unlocked, setUnlocked] = useState(() => {
    try {
      return !!window.localStorage.getItem(SETLIST_KEY);
    } catch {
      return false;
    }
  });
  const [fresh, setFresh] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  /* for the daily visits email: what this visitor got up to */
  useEffect(() => startVisit(), []);
  useEffect(() => {
    if (active) noteVisit(active === 'off' ? 'off the keys' : active);
  }, [active]);
  useEffect(() => {
    if (room === 'open') noteVisit('darkroom');
  }, [room]);
  useEffect(() => {
    if (bookState === 'open') noteVisit('notebook');
  }, [bookState]);
  useEffect(() => {
    if (colour) noteVisit('colour mode');
  }, [colour]);
  useEffect(() => {
    if (pig) noteVisit('pig');
  }, [pig]);
  useEffect(() => {
    if (concert) noteVisit('concert mode');
  }, [concert]);
  useEffect(() => {
    if (sheet) noteVisit(`read “${THOUGHTS[sheet.index]?.title ?? sheet.index}”`);
  }, [sheet?.index]); // eslint-disable-line react-hooks/exhaustive-deps
  const listOpenRef = useRef(listOpen);
  listOpenRef.current = listOpen;
  const unlockTimer = useRef<number | null>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;

  /* scene lifecycle */
  useEffect(() => {
    const canvas = canvasRef.current!;
    /* the labels' sizes, measured once and kept until they change. Reading offsetWidth every frame, after the
       frame's moves, makes the browser lay the whole page out again on the spot, which a phone can't afford */
    const sizes = new WeakMap<Element, { w: number; h: number }>();
    const resized = new ResizeObserver((entries) => entries.forEach((e) => sizes.delete(e.target)));
    const sizeOf = (el: HTMLElement | null | undefined) => {
      if (!el) return { w: 0, h: 0 };
      let got = sizes.get(el);
      if (!got) {
        got = { w: el.offsetWidth, h: el.offsetHeight };
        sizes.set(el, got);
        resized.observe(el);
      }
      return got;
    };
    const scene = createPianoScene(canvas, (pts: Record<PartId, ScreenPoint>, info: FrameInfo) => {
      points.current = pts;
      const n = narrowRef.current;
      const snap = (v: number) => Math.round(v / (n ? 2 : 3)) * (n ? 2 : 3);
      /* 1. place each label: hand-placed offsets for the default view; once the piano is
         turned or zoomed, push labels straight out from its centre so they stay clear */
      const placed = PART_IDS.map((id) => {
        const p = pts[id];
        const [wx, wy, nx, ny] = OFFSETS[id];
        const rx = p.x - info.centre.x;
        const ry = p.y - info.centre.y;
        const rl = Math.hypot(rx, ry) || 1;
        const reach = n ? 70 : 130;
        const t = info.moved;
        const dx = (n ? nx : wx) * (1 - t) + (rx / rl) * reach * t;
        const dy = (n ? ny : wy) * (1 - t) + (ry / rl) * reach * 0.6 * t;
        const label = labelRefs.current[id];
        const { w: lw, h: lh } = sizeOf(label);
        const rawX = p.x + dx;
        const lx = dx < 0 ? Math.max(lw + 12, rawX) : Math.min(window.innerWidth - lw - 12, rawX);
        const ly = Math.min(window.innerHeight - 70, Math.max(30, p.y + dy));
        return { id, p, dx, lx, ly, lw, lh, left: dx < 0 ? lx - lw : lx };
      });
      /* 2. nudge apart any labels that overlap, top to bottom */
      const visible = placed.filter((l) => l.p.visible).sort((a, b) => a.ly - b.ly);
      for (let pass = 0; pass < 2; pass += 1) {
        for (let i = 0; i < visible.length; i += 1) {
          for (let j = i + 1; j < visible.length; j += 1) {
            const a = visible[i];
            const b = visible[j];
            const xOverlap = a.left < b.left + b.lw && b.left < a.left + a.lw;
            const gap = (a.lh + b.lh) / 2 + 6;
            if (xOverlap && b.ly - a.ly < gap) b.ly = a.ly + gap;
          }
        }
      }
      const now = performance.now();
      const drawing = labelsIn.current;
      const pace = labelsPace.current;
      if (drawing !== null && now - drawing > (LABEL_DRAW + (SECTIONS.length - 1) * LABEL_STAGGER) * pace) {
        labelsIn.current = null;
        labelsPace.current = 1;
      }
      placed.forEach(({ id, p, dx, lx: rawLx, ly: rawLy, lw }) => {
        const lx = snap(rawLx);
        const ly = snap(rawLy);
        /* how far along this label's drawing is: dot, then leader, then box, then words */
        const { landed, reach, drawn, ink } =
          labelsIn.current === null
            ? DRAWN
            : labelDraw(now - labelsIn.current - (LABEL_ORDER[id] ?? 0) * LABEL_STAGGER * pace, pace);
        const label = labelRefs.current[id];
        if (label) {
          label.style.transform = `translate(${lx}px, ${ly}px) translate(${dx < 0 ? '-100%' : '0'}, -50%)`;
          label.style.visibility = p.visible ? 'visible' : 'hidden';
          label.classList.toggle('is-behind', info.behind[id]);
          /* drawn out from the end the leader meets, a dot at a time */
          const hide = drawn <= 0 ? '100%' : `${Math.min(lw, snap((1 - drawn) * lw))}px`;
          label.style.clipPath = drawn >= 1 ? '' : dx < 0 ? `inset(0 0 0 ${hide})` : `inset(0 ${hide} 0 0)`;
          if (labelInk.current[id] !== ink) {
            labelInk.current[id] = ink;
            Array.from(label.children).forEach((c) => setDotMask(c as HTMLElement, ink));
          }
        }
        const line = lineRefs.current[id];
        line?.parentElement?.classList.toggle('is-behind', info.behind[id]);
        if (line) {
          const x1 = snap(p.x);
          const y1 = snap(p.y);
          line.setAttribute('x1', String(x1));
          line.setAttribute('y1', String(y1));
          line.setAttribute('x2', String(snap(x1 + (lx - x1) * reach)));
          line.setAttribute('y2', String(snap(y1 + (ly - y1) * reach)));
          line.style.visibility = reach > 0 ? '' : 'hidden';
        }
        const dot = dotRefs.current[id];
        if (dot) {
          dot.setAttribute('x', String(snap(p.x) - 3));
          dot.setAttribute('y', String(snap(p.y) - 3));
          dot.style.visibility = landed ? '' : 'hidden';
        }
      });
      /* the bench close-up's labels: undrawn while they're off, then drawn in from the moment they come on */
      const benchUp = !!bookTagRef.current?.parentElement?.classList.contains('is-on');
      if (!benchUp) calloutsIn.current = null;
      else if (calloutsIn.current === null) calloutsIn.current = STILL ? -Infinity : now + CALLOUT_DELAY;
      const calloutAt = (k: number) =>
        calloutsIn.current === null ? labelDraw(-1) : labelDraw(now - calloutsIn.current - k * CALLOUT_STAGGER, CALLOUT_PACE);
      /* a callout's box drawn out from where its leader meets it (its middle on a phone, near its right end
         otherwise, unless it says), its leader run out from the dot toward that point, and its words inked to the
         level given */
      const drawCallout = (
        key: string,
        d: LabelDraw,
        tag: HTMLElement,
        tw: number,
        line: SVGLineElement | null,
        dot: SVGRectElement | null,
        from: { x: number; y: number },
        to: { x: number; y: number },
        meets: 'middle' | 'left' | 'right' = n ? 'middle' : 'right',
      ) => {
        const hide = d.drawn <= 0 ? tw : Math.min(tw, snap((1 - d.drawn) * tw));
        tag.style.clipPath =
          d.drawn >= 1
            ? ''
            : meets === 'middle'
              ? `inset(0 ${hide / 2}px 0 ${hide / 2}px)`
              : meets === 'right'
                ? `inset(0 0 0 ${hide}px)`
                : `inset(0 ${hide}px 0 0)`;
        if (calloutInk.current[key] !== d.ink) {
          calloutInk.current[key] = d.ink;
          Array.from(tag.children).forEach((el) => setDotMask(el as HTMLElement, d.ink));
        }
        const x1 = snap(from.x);
        const y1 = snap(from.y);
        line?.setAttribute('x1', String(x1));
        line?.setAttribute('y1', String(y1));
        line?.setAttribute('x2', String(snap(x1 + (to.x - x1) * d.reach)));
        line?.setAttribute('y2', String(snap(y1 + (to.y - y1) * d.reach)));
        if (line) line.style.visibility = d.reach > 0 ? '' : 'hidden';
        dot?.setAttribute('x', String(x1 - 3));
        dot?.setAttribute('y', String(y1 - 3));
        if (dot) dot.style.visibility = d.landed ? '' : 'hidden';
      };
      /* 3. the camera's own label, which only shows on the bench close-up */
      const c = info.camera;
      const camTag = camTagRef.current;
      let camBox: Box | null = null;
      if (camTag) {
        const { w: tw, h: th } = sizeOf(camTag);
        const tx = snap(Math.min(window.innerWidth - tw - 12, Math.max(12, c.x + (n ? -tw / 2 : -tw - 36))));
        const ty = snap(Math.max(16, c.y - th - (n ? 44 : 78)));
        camTag.style.transform = `translate(${tx}px, ${ty}px)`;
        camBox = { x: tx, y: ty, w: tw, h: th };
        const ex = n ? tx + tw / 2 : tx + tw - 14;
        drawCallout('camera', calloutAt(1), camTag, tw, camLineRef.current, camDotRef.current, c, { x: ex, y: ty + th });
      }
      /* 4. the notebook's label, kept clear of the camera's */
      const b = info.notebook;
      const bookTag = bookTagRef.current;
      if (bookTag) {
        const { w: tw, h: th } = sizeOf(bookTag);
        const tx = snap(Math.min(window.innerWidth - tw - 12, Math.max(12, b.x + (n ? -tw / 2 : -tw - 30))));
        let ty = snap(Math.max(16, b.y - th - (n ? 40 : 66)));
        const cb = camBox as Box | null;
        if (cb && tx < cb.x + cb.w + 8 && cb.x < tx + tw + 8 && ty < cb.y + cb.h + 8 && cb.y < ty + th + 8) {
          ty = snap(Math.max(16, cb.y - th - 10));
        }
        bookTag.style.transform = `translate(${tx}px, ${ty}px)`;
        const ex = n ? tx + tw / 2 : tx + tw - 14;
        drawCallout('notebook', calloutAt(0), bookTag, tw, bookLineRef.current, bookDotRef.current, b, { x: ex, y: ty + th });
      }
      /* 5. the dandelion's label, once it's grown on the stage: what blowing it does is left to find out */
      const dv = info.dandelion;
      /* only while its head is on screen: from the usual distance it can stand just out of shot */
      const inView = dv.visible && dv.x > 8 && dv.x < window.innerWidth - 8 && dv.y > 8 && dv.y < window.innerHeight - 24;
      const grown = inView && dv.grown > (dandUpRef.current ? 0.5 : 0.9);
      if (grown !== dandUpRef.current) {
        dandUpRef.current = grown;
        setDandUp(grown);
      }
      const dandTag = dandTagRef.current;
      if (dandTag) {
        if (!dandTag.parentElement?.classList.contains('is-on')) dandIn.current = null;
        else if (dandIn.current === null) dandIn.current = STILL ? -Infinity : now;
        /* out on the open stage: the first spot round the flower that's on screen and clear of the other labels and
           the song buttons (where it was last frame, if that still is, so it doesn't hop about as the camera moves) */
        const { w: tw, h: th } = sizeOf(dandTag);
        const W = window.innerWidth;
        const H = window.innerHeight;
        const gap = n ? 40 : 52;
        const side = n ? 30 : 56;
        const spots: Record<DandSpot, { x: number; y: number; end: { x: number; y: number }; meets: 'middle' | 'left' | 'right' }> = {
          below: { x: dv.x - tw / 2, y: dv.y + gap, end: { x: dv.x, y: dv.y + gap }, meets: 'middle' },
          above: { x: dv.x - tw / 2, y: dv.y - gap - th, end: { x: dv.x, y: dv.y - gap }, meets: 'middle' },
          right: { x: dv.x + side, y: dv.y - th / 2 + 8, end: { x: dv.x + side, y: dv.y + 8 }, meets: 'left' },
          left: { x: dv.x - side - tw, y: dv.y - th / 2 + 8, end: { x: dv.x - side, y: dv.y + 8 }, meets: 'right' },
        };
        const order: DandSpot[] = n ? ['below', 'left', 'right', 'above'] : ['right', 'left', 'below', 'above'];
        const onScreen = (k: DandSpot) => {
          const s = spots[k];
          return s.x >= 12 && s.x + tw <= W - 12 && s.y >= 16 && s.y + th <= H - 16;
        };
        const deck = dandUpRef.current ? deckRef.current?.getBoundingClientRect() : undefined;
        const taken = visible.map((l) => ({ x: l.left, y: l.ly - l.lh / 2, w: l.lw, h: l.lh }));
        if (deck) taken.push({ x: deck.left, y: deck.top, w: deck.width, h: deck.height });
        const clear = (k: DandSpot) =>
          onScreen(k) &&
          !taken.some((b) => spots[k].x < b.x + b.w + 8 && b.x < spots[k].x + tw + 8 && spots[k].y < b.y + b.h + 8 && b.y < spots[k].y + th + 8);
        const was = dandSpot.current;
        const pick = was && clear(was) ? was : (order.find(clear) ?? order.find(onScreen) ?? order[0]);
        dandSpot.current = pick;
        const spot = spots[pick];
        const tx = snap(Math.min(W - tw - 12, Math.max(12, spot.x)));
        const ty = snap(Math.min(H - th - 16, Math.max(16, spot.y)));
        dandTag.style.transform = `translate(${tx}px, ${ty}px)`;
        const end = spot.meets === 'middle' ? { x: tx + tw / 2, y: spot.end.y } : spot.end;
        const d = dandIn.current === null ? labelDraw(-1) : labelDraw(now - dandIn.current, CALLOUT_PACE);
        drawCallout('dandelion', d, dandTag, tw, dandLineRef.current, dandDotRef.current, dv, end, spot.meets);
      }
      /* 6. the open notebook: lay each page of text exactly over its page in the scene */
      if (info.book) {
        const r = info.book.right;
        const w = Math.round((Math.hypot(r[2] - r[0], r[3] - r[1]) + Math.hypot(r[4] - r[6], r[5] - r[7])) / 2);
        const h = Math.round((Math.hypot(r[6] - r[0], r[7] - r[1]) + Math.hypot(r[4] - r[2], r[5] - r[3])) / 2);
        const was = pageSizeRef.current;
        if (!was || Math.abs(was.w - w) > 3 || Math.abs(was.h - h) > 3) {
          pageSizeRef.current = { w, h };
          setPageSize({ w, h });
        }
        const size = pageSizeRef.current!;
        if (leftPageRef.current) leftPageRef.current.style.transform = quadTransform(size.w, size.h, info.book.left);
        if (rightPageRef.current) rightPageRef.current.style.transform = quadTransform(size.w, size.h, info.book.right);
        if (indexRef.current) {
          indexRef.current.style.transform = `${quadTransform(size.w, size.h, info.book.right)} translateY(-${INDEX_ROOM}px)`;
        }
        /* the sheet being turned: real page text riding the 3D page's corners, front face then back */
        const lf = info.leaf;
        const leafEl = leafPageRef.current;
        if (leafEl) {
          if (lf) leafEl.style.transform = quadTransform(size.w, size.h, lf.showBack ? lf.back : lf.front);
          leafEl.style.visibility = lf ? 'visible' : 'hidden';
        }
        const side = lf ? (lf.showBack ? 'back' : 'front') : null;
        if (side !== leafSideRef.current) {
          leafSideRef.current = side;
          setLeafSide(side);
        }
        if (info.flicks !== landedRef.current) {
          landedRef.current = info.flicks;
          setLanded(info.flicks);
        }
      }
      /* 6. a thought's page: as big as the desk's page will be once the camera's come to rest on it, and mapped
         onto it until then (scaled, so the writing doesn't reflow on the way). At rest it's simply put in place,
         on whole pixels, so the type stays sharp */
      const sp = sheetPageRef.current;
      if (sp && info.sheet) {
        const { quad, w, h } = info.sheet;
        const rw = Math.round(w);
        const rh = Math.round(h);
        /* checked against the element itself, which may be a new one since last time */
        if (sp.style.width !== `${rw}px` || sp.style.height !== `${rh}px`) {
          sp.style.width = `${rw}px`;
          sp.style.height = `${rh}px`;
        }
        const square =
          Math.abs(quad[1] - quad[3]) < 0.5 &&
          Math.abs(quad[0] - quad[6]) < 0.5 &&
          Math.abs(quad[2] - quad[0] - rw) < 1 &&
          Math.abs(quad[7] - quad[1] - rh) < 1;
        sp.style.transform = square ? `translate(${Math.round(quad[0])}px, ${Math.round(quad[1])}px)` : quadTransform(rw, rh, quad);
      }
    });
    sceneRef.current = scene;
    const onResize = () => {
      const isNarrow = window.innerWidth / window.innerHeight < 0.85;
      setNarrow(isNarrow);
      scene.resize(window.innerWidth, window.innerHeight, isNarrow);
    };
    onResize();
    window.addEventListener('resize', onResize);
    const startInRoom = window.location.hash === '#gallery';
    const initial = startInRoom ? 'off' : fromHash();
    if (initial) {
      setActive(initial);
      setPhase('flying');
      scene.flyTo(initial, () => {
        setPhase('open');
        if (startInRoom) {
          scene.setHidden(true);
          setRoom('open');
        }
      });
    } else if (introFirst.current) {
      /* sand on a plate (sand.ts), settling dot for dot into the scene's first frame. Skip ends it where it is */
      let run: SandRun | null = null;
      let lit = false;
      let ended = false;
      /* the labels start drawing in, quickly, while the last grains are still sliding home */
      const light = () => {
        if (lit) return;
        lit = true;
        labelsIn.current = performance.now();
        labelsPace.current = INTRO_PACE;
        setIntro('lit');
        window.setTimeout(() => setIntro('off'), 1560);
      };
      const finish = () => {
        if (ended) return;
        ended = true;
        light();
        scene.endIntro();
        setSanding(false);
      };
      skipIntro.current = () => (run ? run.skip() : finish());
      scene.playIntro((dots) => {
        const plate = sandRef.current;
        if (ended) return;
        if (!dots || !plate) finish();
        else run = playSand(plate, dots, finish, light);
      });
    }
    return () => {
      window.removeEventListener('resize', onResize);
      resized.disconnect();
      scene.dispose();
    };
  }, []);

  /* the one sound on the site: a recording from the setlist, with the piano playing along from its transcription.
     pause keeps the place; play carries on from it. at the end it rewinds for next time, and nothing plays on after */
  const pauseSong = useCallback(() => {
    playToken.current += 1;
    audios.current.get(songIdRef.current)?.pause();
    sceneRef.current?.setSong(null);
    setPlaying(false);
  }, []);

  const endSong = useCallback((id: string) => {
    const a = audios.current.get(id);
    if (a) a.currentTime = 0;
    if (id !== songIdRef.current) return;
    sceneRef.current?.setSong(null);
    setPlaying(false);
  }, []);

  const startSong = (song: Song) => {
    const token = ++playToken.current;
    let a = audios.current.get(song.id);
    if (!a) {
      a = new Audio(songUrl(song.id, 'mp3'));
      a.preload = 'auto';
      a.muted = muted;
      a.addEventListener('ended', () => endSong(song.id));
      audios.current.set(song.id, a);
    }
    const audio = a;
    noteVisit(`played ${song.title}`);
    setPlaying(true);
    setPlayed(true);
    if (!unlocked && unlockTimer.current === null) {
      unlockTimer.current = window.setTimeout(() => {
        setUnlocked(true);
        setFresh(true);
        try {
          window.localStorage.setItem(SETLIST_KEY, '1');
        } catch {
          /* fine: blue unlocks it again next time */
        }
      }, SETLIST_DELAY);
    }
    const cached = tracks.current.get(song.id);
    const track = cached
      ? Promise.resolve(cached)
      : fetch(songUrl(song.id, 'json'))
          .then((r) => r.json() as Promise<SongTrack>)
          .then((t) => {
            tracks.current.set(song.id, t);
            return t;
          });
    Promise.all([audio.play(), track])
      .then(([, t]) => {
        if (token !== playToken.current || audio.paused) return; // paused or switched before it got going
        sceneRef.current?.setSong({ track: t, time: () => audio.currentTime });
      })
      .catch(() => {
        if (token === playToken.current) pauseSong();
      });
  };

  const playSong = () => startSong(songById(songIdRef.current));

  /* picking from the setlist: the old song stops and rewinds, the button takes the new one's name and it starts */
  const chooseSong = (id: string) => {
    setListOpen(false);
    if (id !== songIdRef.current) {
      const prev = audios.current.get(songIdRef.current);
      if (prev) {
        prev.pause();
        prev.currentTime = 0;
      }
      sceneRef.current?.setSong(null);
      songIdRef.current = id;
      setSongId(id);
    }
    startSong(songById(id));
  };

  const toggleList = () => {
    setFresh(false);
    setListOpen((o) => !o);
  };

  const enterConcert = () => {
    setListOpen(false);
    hoverPart(null);
    setConcert(true);
    sceneRef.current?.setConcert(true);
  };

  const leaveConcert = useCallback(() => {
    if (!STILL) {
      labelsIn.current = performance.now() + 700; // once the camera is most of the way home
      labelsPace.current = 1;
    }
    setConcert(false);
    sceneRef.current?.setConcert(false);
  }, []);

  /* any key leaves (the veil over the screen takes care of clicks, taps, drags and scrolls), and so does the music
     stopping, after a beat */
  useEffect(() => {
    if (!concert) return undefined;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      leaveConcert();
    };
    window.addEventListener('keydown', onKey);
    const t = playing ? 0 : window.setTimeout(leaveConcert, 1400);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
    };
  }, [concert, playing, leaveConcert]);

  /* the setlist folds away on a click anywhere else */
  useEffect(() => {
    if (!listOpen) return undefined;
    const away = (e: PointerEvent) => {
      if (!deckRef.current?.contains(e.target as Node)) setListOpen(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [listOpen]);

  useEffect(() => {
    const all = audios.current;
    return () => {
      all.forEach((a) => a.pause());
      if (unlockTimer.current !== null) window.clearTimeout(unlockTimer.current);
    };
  }, []);

  /* the darkroom: into the lens, the aperture shuts, opens on the prints and they develop.
     Leaving runs it backwards, out onto the bench */
  const openRoom = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene || roomRef.current !== 'closed') return;
    setCamHover(false);
    if (window.location.hash !== '#gallery') {
      window.history.pushState(null, '', '#gallery');
      pushedRoom.current = true;
    }
    setRoom('entering');
    scene.flyIntoLens(() => {
      scene.setHidden(true);
      setRoom('open');
    });
  }, []);

  const leaveRoom = useCallback(() => {
    if (roomRef.current !== 'open') return;
    pushedRoom.current = false;
    setRoom('leaving');
    window.setTimeout(
      () => {
        sceneRef.current?.leaveLens();
        sceneRef.current?.setHidden(false);
        setRoom('returning');
        window.setTimeout(() => setRoom('closed'), STILL ? 0 : 640);
      },
      STILL ? 0 : 460,
    );
  }, []);

  /* stepping out goes back through history when we came in through it, so the back button stays honest */
  const requestLeaveRoom = useCallback(() => {
    if (roomRef.current !== 'open') return;
    if (pushedRoom.current && window.location.hash === '#gallery') window.history.back();
    else {
      window.history.replaceState(null, '', '#off');
      leaveRoom();
    }
  }, [leaveRoom]);

  useEffect(() => {
    if (room === 'closed') setDeveloping(false);
    if (room !== 'open') return undefined;
    const id = window.setTimeout(() => setDeveloping(true), STILL ? 0 : 900);
    return () => window.clearTimeout(id);
  }, [room]);

  /* the notebook: open it at an entry, turn its pages, close it */
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the notebook's entries change in place when the live ones arrive
  const layout = useMemo(() => (pageSize ? layoutNotebook(pageSize, narrow) : null), [pageSize, narrow, contentVersion]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const perView = narrow ? 1 : 2;
  const perViewRef = useRef(perView);
  perViewRef.current = perView;
  const viewCount = layout ? Math.ceil(layout.pages.length / perView) : 0;

  const turnTo = useCallback((target: number) => {
    const scene = sceneRef.current;
    const lay = layoutRef.current;
    if (!scene || !lay || bookStateRef.current !== 'open') return;
    const last = Math.ceil(lay.pages.length / perViewRef.current) - 1;
    const to = Math.max(0, Math.min(last, target));
    const from = viewRef.current;
    if (to === from) return;
    const dir = to > from ? 1 : -1;
    landedRef.current = 0;
    setLanded(0);
    setTurn({ from, to, dir, n: Math.min(3, Math.abs(to - from)) });
    setBookState('turning');
    scene.turnPage(dir, Math.abs(to - from), () => {
      setView(to);
      setTurn(null);
      leafSideRef.current = null;
      setLeafSide(null);
      setBookState('open');
    });
  }, []);

  const goTo = useCallback(
    (entry: number) => {
      const scene = sceneRef.current;
      if (!scene) return;
      if (bookStateRef.current === 'closed') {
        setView(0);
        setPendingEntry(entry);
        setCamHover(false);
        setBookHover(false);
        setBookState('opening');
        scene.openBook(() => {
          setBookState('open');
          setRevealing(true);
        });
        return;
      }
      const lay = layoutRef.current;
      if (lay) turnTo(Math.floor(lay.starts[entry] / perViewRef.current));
    },
    [turnTo],
  );

  /* closing: the pages go back into the dots first, then the cover comes down */
  const closeBook = useCallback(() => {
    if (bookStateRef.current !== 'open') return;
    setBookState('closing');
    const els = [leftPageRef.current, rightPageRef.current, indexRef.current].filter(Boolean) as HTMLElement[];
    dissolve(els, false, STILL ? 1 : 300).then(() => sceneRef.current?.closeBook(() => setBookState('closed')));
  }, []);

  /* Choose the requested spread before revealing any pages, once opening has established the page size. */
  useLayoutEffect(() => {
    if (bookState !== 'open' || !layout || pendingEntry === null) return;
    setView(Math.floor(layout.starts[pendingEntry] / perView));
    setPendingEntry(null);
  }, [bookState, layout, perView, pendingEntry]);

  /* opening: once the cover lands, the pages come up out of the dots, the same grain as the book beneath them */
  useLayoutEffect(() => {
    if (!revealing || !layout || !pageSize || pendingEntry !== null) return undefined;
    const els = [leftPageRef.current, rightPageRef.current, indexRef.current].filter(Boolean) as HTMLElement[];
    els.forEach((el) => setDotMask(el, 0));
    let gone = false;
    dissolve(els, true, STILL ? 1 : 380).then(() => {
      if (!gone) setRevealing(false);
    });
    return () => {
      gone = true;
    };
  }, [revealing, layout, pageSize, pendingEntry]);

  const currentEntry = layout && bookState !== 'closed' ? layout.pages[view * perView]?.entry ?? null : null;
  const bookCtx = useMemo(
    () => ({ goTo, current: currentEntry, pageOf: (i: number) => (layout ? layout.starts[i] + 1 : null) }),
    [goTo, currentEntry, layout],
  );

  useEffect(() => {
    if (intro !== 'playing') return undefined;
    const skip = () => skipIntro.current();
    const events = ['pointerdown', 'wheel', 'keydown'] as const;
    events.forEach((ev) => window.addEventListener(ev, skip, { passive: true }));
    return () => events.forEach((ev) => window.removeEventListener(ev, skip));
  }, [intro]);

  /* the bench camera and the notebook light up while pointed at (or their labels are), until they're opened */
  useEffect(() => {
    const idle = active === 'off' && room === 'closed' && bookState === 'closed';
    sceneRef.current?.lightThing(idle && camHover, idle && bookHover);
  }, [active, room, bookState, camHover, bookHover]);

  const pluckRole = useCallback((index: number | null) => sceneRef.current?.setRole(index), []);
  const showSocial = useCallback((kind: SocialKind | null) => sceneRef.current?.setSocial(kind), []);

  const hoverPart = useCallback((id: PartId | null) => {
    setHover(id);
    sceneRef.current?.setHover(id);
  }, []);

  const open = useCallback(
    (id: PartId) => {
      hoverPart(null);
      setActive(id);
      setPhase('flying');
      const h = window.location.hash;
      if (h !== `#${id}` && !h.startsWith(`#${id}/`)) window.history.pushState(null, '', `#${id}`);
      sceneRef.current?.flyTo(id, () => setPhase('open'));
    },
    [hoverPart],
  );

  const close = useCallback(() => {
    if (!active) return;
    sceneRef.current?.setRole(null);
    if (sheetRef.current) {
      sceneRef.current?.resetSheet();
      setSheet(null);
    }
    if (bookStateRef.current !== 'closed') {
      sceneRef.current?.resetBook();
      setPendingEntry(null);
      setBookState('closed');
    }
    setPhase('closing');
    if (window.location.hash) window.history.pushState(null, '', window.location.pathname);
    sceneRef.current?.flyTo(null, () => {
      if (!STILL) {
        labelsIn.current = performance.now();
        labelsPace.current = RETURN_PACE;
      }
      setPhase('home');
      setActive(null);
    });
  }, [active]);

  /* once the arrival has settled (the intro done and the labels drawn), the meadow starts building in idle moments,
     so it's ready long before anyone finds the dandelion */
  useEffect(() => {
    if (intro !== 'off') return undefined;
    const t = window.setTimeout(() => sceneRef.current?.prepareColour(), 1200);
    return () => window.clearTimeout(t);
  }, [intro]);
  /* a section's words come up through the dither dots (riseIn): the marking, the title, then each paragraph or row */
  const colourNow = useRef(colour);
  colourNow.current = colour;
  useLayoutEffect(() => {
    if (phase !== 'open' || STILL) return undefined;
    const inner = bodyRef.current?.parentElement;
    if (!inner) return undefined;
    const all = [
      inner.querySelector<HTMLElement>(':scope > .read-fig'),
      inner.querySelector<HTMLElement>(':scope > .read-title'),
      ...Array.from(
        inner.querySelectorAll<HTMLElement>(':scope > .read-body > p, :scope > .read-body > figure, :scope > .read-body > ul > li'),
      ),
    ].filter((el): el is HTMLElement => !!el);
    /* only what's in view comes up through the dots; anything further down the column is simply there. (Masking
       rows out of sight trips iPhone browsers: they can keep a row's first, empty frame and never draw it again) */
    const box = inner.closest('.reading')?.getBoundingClientRect();
    const bottom = Math.min(window.innerHeight, box ? box.bottom : window.innerHeight);
    const blocks = all.filter((el) => el.getBoundingClientRect().top < bottom);
    return riseIn(blocks, colourNow.current);
  }, [phase, active]);

  /* on a phone the open section's text is as tall as it needs to be, so the scene is told where it begins and
     frames the part above it; text that still runs over is faded at the bottom until it's scrolled to the end */
  useEffect(() => {
    const el = readingRef.current;
    const scene = sceneRef.current;
    if (!el || !scene) return undefined;
    if (!narrow) {
      scene.setSplit(0.5);
      return undefined;
    }
    const measure = () => {
      if (!el.offsetHeight) return;
      /* the part is framed to end a little above the text, so the two don't touch */
      scene.setSplit((el.getBoundingClientRect().top - 18) / window.innerHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const inner = el.querySelector('.read-inner');
    if (inner) ro.observe(inner);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [narrow, active]);

  /* ── a thought, read off the music desk ── */
  /* the list, going while the page has the screen to itself, and coming back */
  const fadeList = useCallback((into: boolean) => {
    const el = readingRef.current?.querySelector<HTMLElement>('.read-inner');
    if (!el) return;
    if (colourNow.current) {
      setDotMask(el, 16);
      el.style.transition = 'opacity 320ms ease';
      el.style.opacity = into ? '' : '0';
    } else {
      el.style.transition = '';
      el.style.opacity = '';
      dissolve([el], into, STILL ? 1 : 300);
    }
  }, []);
  /* on a phone the open notebook fills the screen, so the list goes back into the dots while it's open, and only
     comes back once the book is shut and the camera is back on the bench, not over the pages on their way out */
  const listAway = useRef(false);
  useEffect(() => {
    const away = narrow && active === 'off' && bookState !== 'closed';
    if (away === listAway.current) return;
    listAway.current = away;
    fadeList(!away);
  }, [narrow, active, bookState, fadeList]);
  const openThought = useCallback(
    (index: number) => {
      const scene = sceneRef.current;
      const cur = sheetRef.current;
      if (!scene || !readable(THOUGHTS[index])) return;
      const address = `#thoughts/${slugOf(THOUGHTS[index])}`;
      if (cur) {
        /* another one (by its address, going back and forward): this page goes back into the dots, the next comes up */
        if (cur.state !== 'open' || cur.index === index) return;
        if (window.location.hash !== address) window.history.replaceState(null, '', address);
        setSheet({ index: cur.index, state: 'swapping' });
        const page = sheetPageRef.current;
        if (!page) return;
        hideSheet(page, colourNow.current, STILL).then(() => setSheet({ index, state: 'revealing' }));
        return;
      }
      if (window.location.hash !== address) window.history.pushState(null, '', address);
      setSheet({ index, state: 'opening' });
      fadeList(false);
      scene.openSheet(() => setSheet((s) => (s && s.state === 'opening' ? { ...s, state: 'revealing' } : s)));
    },
    [fadeList],
  );
  const closeThought = useCallback(() => {
    const cur = sheetRef.current;
    const page = sheetPageRef.current;
    if (!cur || cur.state !== 'open' || !page) return;
    setSheet({ ...cur, state: 'closing' });
    if (window.location.hash.startsWith('#thoughts/')) window.history.pushState(null, '', '#thoughts');
    hideSheet(page, colourNow.current, STILL).then(() => {
      fadeList(true);
      sceneRef.current?.closeSheet(() => setSheet((s) => (s && s.state === 'closing' ? null : s)));
    });
  }, [fadeList]);
  /* the page comes up once the camera's on it (or once the last one's gone, swapping) */
  useLayoutEffect(() => {
    if (!sheet || sheet.state !== 'revealing') return undefined;
    const page = sheetPageRef.current;
    if (!page) return undefined;
    let gone = false;
    revealSheet(page, colourNow.current, STILL).then(() => {
      if (gone) return;
      setSheet((s) => (s && s.state === 'revealing' ? { ...s, state: 'open' } : s));
      page.querySelector<HTMLElement>('.sheet-scroll')?.focus({ preventScroll: true });
    });
    return () => {
      gone = true;
    };
  }, [sheet]);
  /* arriving at a thought's own address: once the section's open, read it */
  useEffect(() => {
    if (phase !== 'open' || active !== 'thoughts' || sheetRef.current) return;
    const m = window.location.hash.match(/^#thoughts\/(.+)$/);
    if (!m) return;
    const i = thoughtAt(decodeURIComponent(m[1]));
    if (i >= 0) openThought(i);
  }, [phase, active, openThought, contentVersion]);

  useEffect(() => {
    const onPop = () => {
      if (window.location.hash === '#gallery') {
        if (roomRef.current === 'closed' && activeRef.current === 'off') openRoom();
        return;
      }
      if (roomRef.current !== 'closed') {
        leaveRoom();
        return;
      }
      const thought = window.location.hash.match(/^#thoughts\/(.+)$/);
      if (thought && activeRef.current === 'thoughts') {
        const i = thoughtAt(decodeURIComponent(thought[1]));
        if (i >= 0) openThought(i);
        return;
      }
      if (sheetRef.current && window.location.hash === '#thoughts') {
        closeThought();
        return;
      }
      const id = fromHash();
      if (id) open(id);
      else close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && listOpenRef.current) {
        setListOpen(false);
        return;
      }
      if (sheetRef.current) {
        /* reading: Esc puts it back on the desk; everything else is left to the page (arrows scroll it) */
        if (e.key === 'Escape') closeThought();
        return;
      }
      if (pigRef.current) {
        if (e.key === 'Escape') closePig();
        else if (e.key === 'ArrowLeft') sceneRef.current?.spinPig(-0.25);
        else if (e.key === 'ArrowRight') sceneRef.current?.spinPig(0.25);
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        if (roomRef.current === 'open') requestLeaveRoom();
        else if (bookStateRef.current === 'open') closeBook();
        else if (roomRef.current === 'closed' && bookStateRef.current === 'closed') close();
      }
      if (bookStateRef.current === 'open' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        turnTo(viewRef.current + (e.key === 'ArrowRight' ? 1 : -1));
        e.preventDefault();
        return;
      }
      const scene = sceneRef.current;
      if (!scene || (e.target as HTMLElement)?.closest?.('input, textarea')) return;
      if (e.key === 'ArrowLeft') scene.orbitBy(0.18, 0);
      else if (e.key === 'ArrowRight') scene.orbitBy(-0.18, 0);
      else if (e.key === 'ArrowUp') scene.orbitBy(0, -0.1);
      else if (e.key === 'ArrowDown') scene.orbitBy(0, 0.1);
      else if (e.key === '+' || e.key === '=') scene.zoomBy(0.88);
      else if (e.key === '-' || e.key === '_') scene.zoomBy(1.14);
      else return;
      e.preventDefault();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close, openRoom, leaveRoom, requestLeaveRoom, closeBook, turnTo, openThought, closeThought, closePig]);

  /* wheel and trackpad-pinch zoom; needs a non-passive listener so the browser doesn't zoom the page */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      sceneRef.current?.zoomBy(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.0025)));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  /* the plug's gone into the stage box: whatever's playing stops, and the album comes up with the rig */
  const plugIn = () => {
    if (playingRef.current) pauseSong();
    setListOpen(false);
    hoverPart(null);
    deck.start();
    setRig(true);
    sceneRef.current?.setRig(true, deck.levels);
    noteVisit('plugged in the rig');
  };

  const unplug = useCallback(() => {
    if (!rigRef.current) return;
    deck.stop();
    if (!STILL) {
      labelsIn.current = performance.now() + 1300; // once the rig's under and the camera's most of the way home
      labelsPace.current = 1;
    }
    setRig(false);
    setPlugHover(false);
    sceneRef.current?.setRig(false);
  }, [deck]);

  useEffect(() => {
    if (!rig) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') unplug();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rig, unplug]);

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (phase !== 'home') return;
    /* the plug: picked up, it follows the pointer over the floor instead of the view turning */
    if (!pig && pointers.current.size === 1 && sceneRef.current?.pickPlug(e.clientX, e.clientY)) {
      (e.target as Element).setPointerCapture?.(e.pointerId);
      plugDrag.current = true;
      drag.current = { x: e.clientX, y: e.clientY, moved: false };
      return;
    }
    if (rig) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (plugDrag.current && pointers.current.size === 0) {
      plugDrag.current = false;
      const home = sceneRef.current?.dropPlug() ?? false;
      if (home && !rigRef.current) plugIn();
      else if (!home && rigRef.current) unplug();
    }
    if (pointers.current.size === 0 && drag.current) {
      suppressClick.current = drag.current.moved;
      drag.current = null;
      setDragging(false);
    }
  };

  /* a key under the pointer: it dips, and sounds as hard as the pointer was moving. While a song plays the keys are
     the song's, so nothing else sounds */
  const strike = (midi: number) => {
    sceneRef.current?.pressKey(midi);
    if (playingRef.current) return;
    noteVisit('played the keys');
    const m = lastMove.current;
    const speed = m ? m.v : 0;
    sound.play(midi, Math.min(0.95, 0.32 + speed * 0.22));
  };
  const hoverKeys = (midi: number | null) => {
    if (midi !== null && midi !== lastMidi.current) strike(midi);
    lastMidi.current = midi;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const scene = sceneRef.current;
    if (!scene) return;
    const t = performance.now();
    const lm = lastMove.current;
    const v = lm ? Math.hypot(e.clientX - lm.x, e.clientY - lm.y) / Math.max(8, t - lm.t) : 0;
    lastMove.current = { x: e.clientX, y: e.clientY, t, v: lm ? lm.v * 0.5 + v * 0.5 : v };
    const prev = pointers.current.get(e.pointerId);
    if (prev) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (plugDrag.current && drag.current) {
      if (!drag.current.moved && Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 3) {
        drag.current.moved = true;
        setDragging(true);
        hoverPart(null);
      }
      if (drag.current.moved) scene.dragPlug(e.clientX, e.clientY);
      return;
    }
    /* with the rig up, the plug's the only thing on the stage to take hold of */
    if (rig) {
      const over = scene.pickPlug(e.clientX, e.clientY);
      if (over !== plugHover) setPlugHover(over);
      return;
    }
    /* the about page sits over the keyboard: run a finger along it */
    if (phase === 'open' && active === 'about' && e.pointerType === 'mouse') {
      hoverKeys(scene.pick(e.clientX, e.clientY).midi);
      return;
    }
    if (phase !== 'home') {
      if (phase === 'open' && active === 'off' && room === 'closed' && bookState === 'closed') {
        const hit = scene.pick(e.clientX, e.clientY);
        if (hit.camera !== camHover) setCamHover(hit.camera);
        if (hit.book !== bookHover) setBookHover(hit.book);
      }
      return;
    }
    if (pinch.current !== null && pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) scene.zoomBy(pinch.current / d);
      pinch.current = d;
      if (drag.current) drag.current.moved = true;
      return;
    }
    if (drag.current && prev) {
      const total = Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y);
      if (!drag.current.moved && total > 5) {
        drag.current.moved = true;
        setDragging(true);
        hoverPart(null);
      }
      if (drag.current.moved) {
        if (pig) scene.spinPig((e.clientX - prev.x) * 0.012);
        else scene.orbitBy(-(e.clientX - prev.x) * 0.00208, -(e.clientY - prev.y) * 0.0016);
        return;
      }
    }
    if (pig) return;
    const { part, midi, dandelion, pig: onPig } = scene.pick(e.clientX, e.clientY);
    const overPlug = phase === 'home' && scene.pickPlug(e.clientX, e.clientY);
    if (overPlug !== plugHover) setPlugHover(overPlug);
    if (dandelion !== dandelionHover) setDandelionHover(dandelion);
    if (onPig !== pigHover) setPigHover(onPig);
    if (part !== hover) hoverPart(part);
    hoverKeys(midi);
  };

  /* the seeds go off on a gust and everything turns over to colour (or, out in the meadow, back) */
  const blowDandelion = () => {
    sceneRef.current?.blowDandelion((on) => {
      setTurning(true);
      setColour(on);
      window.setTimeout(() => setTurning(false), 1200);
    });
  };

  const onCanvasClick = (e: React.MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (rig) return;
    if (phase === 'open') {
      if (room !== 'closed') return;
      /* reading a thought: clicking anywhere off the page puts it back */
      if (sheet) {
        closeThought();
        return;
      }
      if (active === 'off' && bookState !== 'closed') {
        if (bookState === 'open' && !sceneRef.current?.pick(e.clientX, e.clientY).book) closeBook();
        return;
      }
      const hit = sceneRef.current?.pick(e.clientX, e.clientY);
      if (active === 'off' && hit?.camera) openRoom();
      else if (active === 'off' && hit?.book) goTo(0);
      else close();
      return;
    }
    if (phase !== 'home') return;
    if (pig) {
      closePig();
      return;
    }
    const { part, dandelion, pig: onPig } = sceneRef.current!.pick(e.clientX, e.clientY);
    if (onPig) {
      openPig();
      return;
    }
    if (dandelion) {
      blowDandelion();
      return;
    }
    if (part) open(part);
  };

  const shown = phase === 'open';
  const benchOn = active === 'off' && phase === 'open' && room === 'closed' && bookState === 'closed';
  const camOn = benchOn;
  const dandOn = dandUp && phase === 'home' && !pig && !rig && !colour && !turning && intro === 'off';
  const pagesShown = (bookState === 'open' || bookState === 'turning' || bookState === 'closing') && !!layout && pendingEntry === null;

  /* what each page shows. Mid-turn: the page underneath is already the destination, and the sheet in the air
     carries the page being left on its front and the page arriving on its back */
  type Face = { page: ReturnType<typeof pageAt>; number: number } | undefined;
  const pageAt = (i: number) => layout?.pages[i];
  const leftOf = (v: number): Face => (narrow ? undefined : { page: pageAt(v * 2), number: v * 2 + 1 });
  const rightOf = (v: number): Face => (narrow ? { page: pageAt(v), number: v + 1 } : { page: pageAt(v * 2 + 1), number: v * 2 + 2 });
  let leftFace = leftOf(view);
  let rightFace = rightOf(view);
  let leafFace: Face;
  if (turn) {
    const step = (k: number) => (k >= turn.n ? turn.to : turn.from + turn.dir * k);
    const a = step(landed);
    const b = step(landed + 1);
    leftFace = leftOf(a);
    rightFace = rightOf(a);
    if (leafSide && turn.dir > 0) {
      rightFace = rightOf(b);
      leafFace = leafSide === 'front' ? rightOf(a) : leftOf(b);
    } else if (leafSide) {
      leftFace = leftOf(b);
      leafFace = leafSide === 'back' ? leftOf(a) : rightOf(b);
    }
  }
  const section = active ? byId[active] : null;
  const song = songById(songId);

  return (
    <BookContext.Provider value={bookCtx}>
    <StringsContext.Provider value={pluckRole}>
    <SocialContext.Provider value={showSocial}>
    <ThoughtsContext.Provider value={openThought}>
    <div
      className={`onebit phase-${phase}${narrow ? ' is-narrow' : ''}${hover ? ' has-hover' : ''}${
        intro === 'playing' ? ' is-intro' : intro === 'lit' ? ' is-lit' : ''
      }${concert ? ' is-concert' : ''}${rig ? ' is-rig' : ''}${colour ? ' is-colour' : ''}${turning ? ' is-turning' : ''}${sheet ? ' has-sheet' : ''}${pig ? ' is-pig' : ''}${
        narrow && bookState !== 'closed' ? ' has-book' : ''
      }`}
    >
      <canvas
        ref={canvasRef}
        className="screen"
        style={{
          cursor: dragging
            ? 'grabbing'
            : rig
              ? plugHover
                ? 'grab'
                : 'default'
              : plugHover
                ? 'grab'
                : pig
              ? 'grab'
              : hover || camHover || bookHover || ((dandelionHover || pigHover) && phase === 'home')
                ? 'pointer'
                : phase === 'home'
                  ? 'grab'
                  : 'default',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={() => {
          if (!drag.current) hoverPart(null);
          lastMidi.current = null;
        }}
        onClick={onCanvasClick}
        aria-label="A grand piano under a stage light. Drag to turn it, scroll to zoom. Each part of the piano opens a page."
        role="img"
      />
      {sanding && <canvas ref={sandRef} className="sand" aria-hidden="true" />}

      <svg className="leaders" aria-hidden="true">
        {SECTIONS.map((s) => (
          <g key={s.id} className={hover === s.id ? 'is-hot' : ''}>
            <line ref={(el) => (lineRefs.current[s.id] = el)} />
            <rect ref={(el) => (dotRefs.current[s.id] = el)} width="6" height="6" />
          </g>
        ))}
      </svg>

      <div className="tags">
        {SECTIONS.map((s, k) => (
          <button
            key={s.id}
            ref={(el) => (labelRefs.current[s.id] = el)}
            type="button"
            className={`tag${hover === s.id ? ' is-hot' : ''}`}
            style={{ '--k': k } as React.CSSProperties}
            onClick={() => open(s.id)}
            onPointerEnter={() => hoverPart(s.id)}
            onPointerLeave={() => hoverPart(null)}
            onFocus={() => hoverPart(s.id)}
            onBlur={() => hoverPart(null)}
            tabIndex={phase === 'home' ? 0 : -1}
          >
            <span className="tag-fig">{s.file}</span>
            <span className="tag-label">{s.label}</span>
          </button>
        ))}
      </div>

      <div className={`cam-callout${camOn ? ' is-on' : ''}`} aria-hidden={!camOn}>
        <svg className="cam-leader" aria-hidden="true">
          <line ref={camLineRef} />
          <rect ref={camDotRef} width="6" height="6" />
        </svg>
        <button
          ref={camTagRef}
          type="button"
          className={`tag cam-tag${camHover ? ' is-hot' : ''}`}
          onClick={openRoom}
          onPointerEnter={() => setCamHover(true)}
          onPointerLeave={() => setCamHover(false)}
          tabIndex={camOn ? 0 : -1}
        >
          <span className="tag-fig">camera.raw</span>
          <span className="tag-label">look inside</span>
        </button>
      </div>

      <div className={`cam-callout dand-callout${dandOn ? ' is-on' : ''}`} aria-hidden={!dandOn}>
        <svg className="cam-leader" aria-hidden="true">
          <line ref={dandLineRef} />
          <rect ref={dandDotRef} width="6" height="6" />
        </svg>
        <button
          ref={dandTagRef}
          type="button"
          className={`tag cam-tag${dandelionHover ? ' is-hot' : ''}`}
          onClick={blowDandelion}
          onPointerEnter={() => setDandelionHover(true)}
          onPointerLeave={() => setDandelionHover(false)}
          tabIndex={dandOn ? 0 : -1}
        >
          <span className="tag-fig">dandelion.wsh</span>
          <span className="tag-label">make a wish</span>
        </button>
      </div>

      <div className={`cam-callout${benchOn ? ' is-on' : ''}`} aria-hidden={!benchOn}>
        <svg className="cam-leader" aria-hidden="true">
          <line ref={bookLineRef} />
          <rect ref={bookDotRef} width="6" height="6" />
        </svg>
        <button
          ref={bookTagRef}
          type="button"
          className={`tag cam-tag${bookHover ? ' is-hot' : ''}`}
          onClick={() => goTo(0)}
          onPointerEnter={() => setBookHover(true)}
          onPointerLeave={() => setBookHover(false)}
          tabIndex={benchOn ? 0 : -1}
        >
          <span className="tag-fig">notebook.md</span>
          <span className="tag-label">open it</span>
        </button>
      </div>

      {narrow && active === 'off' && (bookState === 'open' || bookState === 'turning') && (
        <button type="button" className="book-close" onClick={closeBook} aria-label="Close the notebook">
          ×
        </button>
      )}

      {active === 'off' && bookState !== 'closed' && pageSize && layout && (
        <div className="notebook">
          {!narrow && (
            <NotebookPageView
              ref={leftPageRef}
              side="left"
              page={leftFace?.page}
              number={leftFace?.number ?? 0}
              size={pageSize}
              shown={pagesShown}
              back={view > 0}
              next={false}
              dot={narrow ? 1.5 : 1.75}
              colour={colour}
              onTurn={(d) => turnTo(view + d)}
            />
          )}
          <NotebookPageView
            ref={rightPageRef}
            side="right"
            page={rightFace?.page}
            number={rightFace?.number ?? 0}
            size={pageSize}
            shown={pagesShown}
            back={narrow && view > 0}
            next={view < viewCount - 1}
            dot={narrow ? 1.5 : 1.75}
            colour={colour}
            onTurn={(d) => turnTo(view + d)}
          />
          {narrow && (
            <NotebookIndex ref={indexRef} width={pageSize.w} shown={pagesShown} current={currentEntry} onPick={goTo} />
          )}
          <NotebookPageView
            ref={leafPageRef}
            side="leaf"
            page={leafFace?.page}
            number={leafFace?.number ?? 0}
            size={pageSize}
            shown={pagesShown}
            back={false}
            next={false}
            dot={narrow ? 1.5 : 1.75}
            colour={colour}
            onTurn={() => undefined}
          />
        </div>
      )}

      {(room === 'open' || room === 'leaving') && <Darkroom developing={developing} colour={colour} dot={narrow ? 1.5 : 1.75} narrow={narrow} onLeave={requestLeaveRoom} />}

      {room !== 'closed' && (
        <div className={`iris is-${room}`} aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
            <defs>
              <pattern id="iris-grain" patternUnits="userSpaceOnUse" width="0.75" height="0.75">
                <rect width="0.75" height="0.75" style={{ fill: 'var(--ink)' }} />
                <rect width="0.25" height="0.25" style={{ fill: 'var(--paper)' }} />
              </pattern>
              <mask id="iris-hole" maskUnits="userSpaceOnUse" x="-100" y="-100" width="300" height="300">
                <rect x="-100" y="-100" width="300" height="300" fill="#fff" />
                <polygon className="iris-move" points={HEX_POINTS} fill="#000" />
              </mask>
            </defs>
            <rect className="iris-blades" x="-100" y="-100" width="300" height="300" mask="url(#iris-hole)" />
            <g className="iris-move iris-edges">
              {BLADE_EDGES.map(([x1, y1, x2, y2]) => (
                <line key={`${x1.toFixed(2)}-${y1.toFixed(2)}`} x1={x1} y1={y1} x2={x2} y2={y2} />
              ))}
            </g>
          </svg>
        </div>
      )}

      {/* whose piano this is, in the corner of the overview (the hidden page above already says it for screen readers) */}
      <div
        className={`nameplate${phase === 'home' && intro !== 'playing' && !concert && !rig && !pig && room === 'closed' ? ' is-shown' : ''}`}
        aria-hidden="true"
      >
        <span className="nameplate-name">
          jian cheng <span className="nameplate-han">建成</span>
        </span>
        <span className="nameplate-role">final-year cs @ nus</span>
      </div>

      <div className={`play-note${phase === 'home' && !played && !rig && intro === 'off' ? ' is-shown' : ''}`} aria-hidden="true">
        <span>curr fav</span>
        <svg width="44" height="40" viewBox="0 0 44 40">
          <path className="play-note-line" d="M1 8 C 22 6, 34 14, 34 33" />
          <path d="M29 28 L34 35 L39 28" />
        </svg>
      </div>

      {concert && (
        <div
          className="concert-veil"
          onPointerDown={leaveConcert}
          onWheel={leaveConcert}
          aria-label="Leave concert mode"
          role="button"
          tabIndex={-1}
        />
      )}

      {rig && (
        <div className="rig-deck" role="group" aria-label={`${ALBUM.title} by ${ALBUM.by}`}>
          <span className="rig-fig">
            {ALBUM.title} · {ALBUM.by}
          </span>
          <span className="rig-row">
            <button type="button" onClick={() => deck.skip(-1)} aria-label="Previous track">
              ‹
            </button>
            <span className="rig-track" aria-live="polite">
              {trackAt === null
                ? '—'
                : `${String(trackAt + 1).padStart(2, '0')} ${TRACKS[trackAt].title}${TRACKS[trackAt].with ? ` w/ ${TRACKS[trackAt].with}` : ''}`}
            </span>
            <button type="button" onClick={() => deck.skip(1)} aria-label="Next track">
              ›
            </button>
          </span>
          <button type="button" className="rig-out" onClick={unplug}>
            pull the plug
          </button>
        </div>
      )}

      {/* bottom right: concert mode (while a song plays), then the setlist's tab, then the song button; the setlist stacks up from them */}
      <div className="deck" ref={deckRef}>
        {playing && phase === 'home' && room === 'closed' && (
          <button type="button" className="concert-on" onClick={enterConcert}>
            concert mode
          </button>
        )}

        {unlocked && (
          <span className="setlist-anchor">
            <button
              type="button"
              className={`setlist-toggle${fresh ? ' is-fresh' : ''}${listOpen ? ' is-open' : ''}`}
              onClick={toggleList}
              aria-expanded={listOpen}
              aria-controls="setlist"
              aria-label={listOpen ? 'Close the setlist' : 'Choose another song'}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d={listOpen ? 'M1 3 L9 3 L5 8 Z' : 'M1 7 L9 7 L5 2 Z'} />
              </svg>
            </button>
            <span
              className={`request-note${fresh && !listOpen && phase === 'home' && intro === 'off' ? ' is-shown' : ''}`}
              aria-hidden="true"
            >
              <span>taking requests</span>
              <svg width="44" height="40" viewBox="0 0 44 40">
                <path className="play-note-line" d="M1 8 C 22 6, 34 14, 34 33" />
                <path d="M29 28 L34 35 L39 28" />
              </svg>
            </span>
          </span>
        )}

        {unlocked && listOpen && (
          <ul className="setlist" id="setlist">
            {SONGS.filter((s) => s.id !== songId).map((s, k) => (
              <li key={s.id} style={{ '--k': k } as React.CSSProperties}>
                <button
                  type="button"
                  onClick={() => chooseSong(s.id)}
                  aria-label={`Play “${s.title}” by ${s.by} on the piano`}
                >
                  <PlayIcon />
                  <span className="song-label">
                    {s.title} · {s.by}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <button
          type="button"
          className={`play${playing ? ' is-on' : ''}`}
          onClick={playing ? pauseSong : playSong}
          aria-label={playing ? `Pause “${song.title}”` : `Play “${song.title}” by ${song.by} on the piano`}
        >
          <PlayIcon paused={playing} />
          <span className="song-label">
            {song.title} · {song.by}
          </span>
        </button>
        <button
          type="button"
          className={`mute${muted ? ' is-muted' : ''}`}
          onClick={() => setMuted((m) => !m)}
          aria-pressed={muted}
          aria-label={muted ? 'Turn the sound on' : 'Mute the sound'}
          title={muted ? 'sound off' : 'sound on'}
        >
          <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
            <path d="M1 4 H4 L8 1 V11 L4 8 H1 Z" />
            {muted ? <path className="mute-x" d="M10 4 L13 7 M13 4 L10 7" /> : <path className="mute-wave" d="M10 3.5 Q12 6 10 8.5 M11.5 2 Q14.5 6 11.5 10" />}
          </svg>
        </button>
      </div>

      {/* reading a thought: the way back to the list, in the corner (the section's own button is under the page) */}
      {sheet?.state === 'open' && (
        <button type="button" className="read-back is-corner" onClick={closeThought}>
          ← back
        </button>
      )}

      {active === 'thoughts' && (
        <SheetPage
          dot={narrow ? 1.5 : 1.75}
          ref={sheetPageRef}
          thought={sheet ? THOUGHTS[sheet.index] : null}
          shown={!!sheet && sheet.state !== 'opening'}
          colour={colour}
        />
      )}

      <article
        ref={readingRef}
        className={`reading${shown ? ' is-shown' : ''}`}
        aria-hidden={!shown || !!sheet}
        aria-labelledby="read-title"
      >
        {active && section && (
          <div className="read-inner" key={active}>
            <button type="button" className="read-back" onClick={close}>
              ← back
            </button>
            <p className="read-fig">
              {section.part}
            </p>
            <h2 id="read-title" className="read-title">
              {PAGES[active].title}
            </h2>
            <div className="read-body" ref={bodyRef}>
              {PAGES[active].body}
            </div>
          </div>
        )}
      </article>
    </div>
    </ThoughtsContext.Provider>
    </SocialContext.Provider>
    </StringsContext.Provider>
    </BookContext.Provider>
  );
};

export default DitherPiano;
