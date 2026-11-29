import { engrave } from './engrave';
import { Glyph, GLYPHS } from './hanzi';

/* ──────────────────────────────────────────────────────────────────────────
   The lettering on the lid, in square dots. It shows the name, or 建 or 成 written in stroke order: each
   character's dots switch on stroke by stroke, along the line a brush would follow; the name, coming back, is
   cut in as if by a burin, a bright point running along each letter and flicking off curls of metal. Whatever
   was there before crumbles away, its dots dropping one by one.
   With the house lights on, the same writing also goes onto a second, finer canvas, not in dots but as smooth
   lettering cut into the lid (engrave.ts), uncovered dot by dot on the same timing.
   ────────────────────────────────────────────────────────────────────────── */

export type GlyphKey = keyof typeof GLYPHS;
type LayerKey = 'name' | GlyphKey;

/* at/until: when the dot appears and disappears; order: how far along the writing it comes; size: its square */
/* cut: part of the signature, so it glints as the burin passes */
type Dot = { x: number; y: number; vx: number; vy: number; hx: number; hy: number; at: number; until: number; order: number; size: number; cut: boolean };
/* a curl of metal thrown off by the burin */
type Chip = { x: number; y: number; vx: number; vy: number; until: number };
type Layer = { dots: Dot[]; state: 'in' | 'out' | 'gone' };

const STROKE_MS = 170; // how long each stroke of a character takes to write
const NAME_MS = 1800; // how long the engraving takes: steadier than a pen
const NAME_DOT = 4; // dot size and grid step, in canvas px: neighbours touch, so the shape reads solid
const NAME_RIM = 3; // a dark border round every dot, so the lettering stays clear of the lid
const PEN = 10; // a character is written as one even line down each stroke, this wide, to match the signature's hand
const GLINT = 70; // a freshly cut dot swells this long (ms), so the burin's tip reads as a bright point
const CHIP_ODDS = 0.05; // the chance each cut dot throws off a chip
const CHIP_MS = 520; // how long a chip flies
const FINE = 2; // the engraved lettering is drawn this many times finer than the dots
const FINE_PAD = 4; // each uncovered dot shows this much more round it (fine px), so the cut's soft edge comes too
const NAME_BACK = 160; // leaving a character waits this long before the name returns, so moving straight on to
// the other character goes from one to the other without the name flashing up in between
/* the signature's hand */
export const SIGNATURE = 'Mrs Saint Delafield';
const FONT = (size: number) => `${size}px "${SIGNATURE}", cursive`;
/* whether the signature font itself is loaded (document.fonts.check says yes to a family it has never heard of) */
const handReady = () => {
  let ok = false;
  document.fonts?.forEach((f) => {
    if (f.family.replace(/["']/g, '') === SIGNATURE && f.status === 'loaded') ok = true;
  });
  return ok;
};

export type NameDots = {
  /* re-sample the name (once the web font has loaded) */
  resample: () => void;
  /* show a character instead of the name, or the name again */
  setGlyph: (key: GlyphKey | null) => void;
  /* the lid is blank until asked: write the name in (at once, with instant), or let whatever is there crumble */
  setName: (on: boolean, instant?: boolean) => void;
  /* also draw the engraved lettering, onto the fine canvas (only while the room is in colour) */
  setFine: (on: boolean) => void;
  /* advance and redraw; true if the canvas changed (and the fine one, if it's on) */
  step: (now: number) => boolean;
};

export const createNameDots = (canvas: HTMLCanvasElement, still: boolean, fine?: HTMLCanvasElement): NameDots => {
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d')!;
  const scratch = document.createElement('canvas');
  scratch.width = W;
  scratch.height = H;
  const sg = scratch.getContext('2d', { willReadFrequently: true })!;

  const dot = (x: number, y: number, order = 0, cut = false): Dot => ({ x, y, vx: 0, vy: 0, hx: x, hy: y, at: 0, until: Infinity, order, size: NAME_DOT, cut });

  /* the signature, in fine dots, each timed by how far along the strokes it lies from where the cut begins. The cut
     sets down at the left of the word, at the height of the small letters (so a j starts from its top, not the tip
     of its tail), and runs along every stroke at once: a branch (the stem of an h, the loop of a j) grows out as the
     cut passes its root, rather than waiting for the end of the word. A small break in a hairline is jumped at a
     cost; a separate piece (the next word, the dot of an i) starts once the one before is done, after a lift. Each
     dot's order is that distance */
  let inHand = false; // sampled from the signature font itself, not a fallback
  let nameSize = 260;
  const namePoints = () => {
    inHand = handReady();
    sg.clearRect(0, 0, W, H);
    sg.fillStyle = '#fff';
    let size = 260;
    sg.font = FONT(size);
    const w = sg.measureText('jian cheng').width;
    if (w > 900) {
      size = Math.floor((size * 900) / w);
      sg.font = FONT(size);
    }
    nameSize = size;
    sg.textAlign = 'center';
    sg.textBaseline = 'middle';
    sg.fillText('jian cheng', W / 2, H / 2);
    const px = sg.getImageData(0, 0, W, H).data;
    const dots: Dot[] = [];
    for (let y = NAME_DOT / 2; y < H; y += NAME_DOT) {
      for (let x = NAME_DOT / 2; x < W; x += NAME_DOT) {
        if (px[(Math.floor(y) * W + Math.floor(x)) * 4 + 3] > 110) dots.push(dot(x, y, 0, true));
      }
    }
    if (!dots.length) return dots;
    const JUMP = 3; // a hairline's break up to this many dots across is jumped,
    const JUMP_COST = 3; // costing this many times the distance
    const LIFT = NAME_DOT * 20; // lifting between pieces costs as much time as this much cut
    const cell = (d: Dot) => [Math.round(d.hx / NAME_DOT), Math.round(d.hy / NAME_DOT)];
    const grid = new Map<number, number>();
    dots.forEach((d, i) => {
      const [x, y] = cell(d);
      grid.set(x * 4096 + y, i);
    });
    const t = new Float64Array(dots.length).fill(Infinity);
    /* a binary heap of [time, dot], for the cut's front */
    const hv: number[] = [];
    const hi: number[] = [];
    const push = (v: number, i: number) => {
      hv.push(v);
      hi.push(i);
      for (let k = hv.length - 1; k > 0; ) {
        const p = (k - 1) >> 1;
        if (hv[p] <= hv[k]) break;
        [hv[p], hv[k]] = [hv[k], hv[p]];
        [hi[p], hi[k]] = [hi[k], hi[p]];
        k = p;
      }
    };
    const pop = (): [number, number] => {
      const top: [number, number] = [hv[0], hi[0]];
      const lv = hv.pop()!;
      const li = hi.pop()!;
      if (hv.length) {
        hv[0] = lv;
        hi[0] = li;
        for (let k = 0; ; ) {
          const a = 2 * k + 1;
          let m = k;
          if (a < hv.length && hv[a] < hv[m]) m = a;
          if (a + 1 < hv.length && hv[a + 1] < hv[m]) m = a + 1;
          if (m === k) break;
          [hv[m], hv[k]] = [hv[k], hv[m]];
          [hi[m], hi[k]] = [hi[k], hi[m]];
          k = m;
        }
      }
      return top;
    };
    let endAt = 0;
    let left = dots.length;
    while (left > 0) {
      /* where the next piece starts: its leftmost dot in the band of the small letters, or failing that its leftmost */
      let first = -1;
      let firstX = Infinity;
      dots.forEach((d, i) => {
        if (t[i] < Infinity) return;
        const x = d.hx + (Math.abs(d.hy - H / 2) < size * 0.16 ? 0 : W * 4);
        if (x < firstX) {
          firstX = x;
          first = i;
        }
      });
      if (first < 0) break;
      const t0 = endAt === 0 ? 0 : endAt + LIFT;
      t[first] = t0;
      push(t0, first);
      while (hv.length) {
        const [v, i] = pop();
        if (v > t[i]) continue;
        left -= 1;
        endAt = Math.max(endAt, v);
        const [x, y] = cell(dots[i]);
        for (let a = -JUMP; a <= JUMP; a += 1) {
          for (let b = -JUMP; b <= JUMP; b += 1) {
            const j = grid.get((x + a) * 4096 + y + b);
            if (j === undefined || t[j] <= v) continue;
            const dist = Math.hypot(a, b);
            const c = v + dist * NAME_DOT * (dist > 1.5 ? JUMP_COST : 1);
            if (c < t[j]) {
              t[j] = c;
              push(c, j);
            }
          }
        }
      }
    }
    dots.forEach((d, i) => {
      d.order = t[i] / Math.max(1, endAt);
    });
    return dots;
  };

  /* a character, with each dot timed by its stroke and how far along that stroke's median it sits */
  const GS = H * 0.94; // a character's em, in canvas px
  const gs = GS / 1024;
  const gx = W / 2 - GS / 2;
  const gy = H / 2 - GS / 2 - 6;
  /* its strokes placed on the lid, scaled by k (1 for the dots, FINE for the engraving): not the brush's outlines,
     which are far heavier than the signature, but the line the brush follows down each, drawn PEN wide */
  const glyphPaths = (glyph: Glyph, k: number) =>
    glyph.medians.map((line) => {
      const p = new Path2D();
      line.forEach(([x, y], i) => {
        const px = (gx + x * gs) * k;
        const py = (gy + (900 - y) * gs) * k;
        if (i) p.lineTo(px, py);
        else p.moveTo(px, py);
      });
      return p;
    });
  const pen = (c: CanvasRenderingContext2D, k: number) => {
    c.lineWidth = PEN * k;
    c.lineCap = 'round';
    c.lineJoin = 'round';
  };
  const glyphDots = (glyph: Glyph) => {
    const s = gs;
    const ox = gx;
    const oy = gy;
    const paths = glyphPaths(glyph, 1);
    const medians = glyph.medians.map((line) => line.map(([x, y]) => [ox + x * s, oy + (900 - y) * s] as [number, number]));
    const dots: Dot[] = [];
    pen(sg, 1);
    for (let y = NAME_DOT / 2; y < H; y += NAME_DOT) {
      for (let x = NAME_DOT / 2; x < W; x += NAME_DOT) {
        const k = paths.findIndex((p) => sg.isPointInStroke(p, x, y));
        if (k < 0) continue;
        /* nearest point along the median, as a fraction of its length */
        const line = medians[k];
        let walked = 0;
        let best = Infinity;
        let along = 0;
        for (let i = 1; i < line.length; i += 1) {
          const [ax, ay] = line[i - 1];
          const [bx, by] = line[i];
          const len = Math.hypot(bx - ax, by - ay) || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len)));
          const d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
          if (d < best) {
            best = d;
            along = walked + len * t;
          }
          walked += len;
        }
        dots.push(dot(x, y, k + (walked ? along / walked : 0) * 0.85));
      }
    }
    return dots;
  };

  const layers: Record<LayerKey, Layer> = {
    name: { dots: namePoints(), state: 'gone' },
    jian: { dots: [], state: 'gone' },
    cheng: { dots: [], state: 'gone' },
  };
  let chips: Chip[] = [];
  let cutUntil = 0; // the last glint of the engraving
  let shown: LayerKey | null = null;
  let nameOn = false;
  let nameBackAt: number | null = null;
  let busy = true; // something is moving or waiting to; once it's all still, step() does nothing

  /* ── the engraving, for the room in colour ── */
  const fg = fine?.getContext('2d') ?? null;
  const FW = fine?.width ?? 0;
  const FH = fine?.height ?? 0;
  const uncover = document.createElement('canvas');
  uncover.width = FW;
  uncover.height = FH;
  const ug = uncover.getContext('2d')!;
  let fineOn = false;
  const arts: Partial<Record<LayerKey, HTMLCanvasElement>> = {};
  const artOf = (key: LayerKey) => {
    if (!arts[key]) {
      const shape = document.createElement('canvas');
      shape.width = FW;
      shape.height = FH;
      const shg = shape.getContext('2d', { willReadFrequently: true })!;
      shg.fillStyle = '#fff';
      if (key === 'name') {
        shg.font = FONT(nameSize * FINE);
        shg.textAlign = 'center';
        shg.textBaseline = 'middle';
        shg.fillText('jian cheng', FW / 2, FH / 2);
      } else {
        shg.strokeStyle = '#fff';
        pen(shg, FINE);
        glyphPaths(GLYPHS[key], FINE).forEach((p) => shg.stroke(p));
      }
      arts[key] = engrave(shape);
    }
    return arts[key]!;
  };
  /* the burin's point: a small soft spark */
  const spark = document.createElement('canvas');
  spark.width = 28;
  spark.height = 28;
  {
    const kg = spark.getContext('2d')!;
    const grad = kg.createRadialGradient(14, 14, 0, 14, 14, 14);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    kg.fillStyle = grad;
    kg.fillRect(0, 0, 28, 28);
  }

  const drawFine = (now: number) => {
    if (!fg) return;
    fg.clearRect(0, 0, FW, FH);
    (Object.keys(layers) as LayerKey[]).forEach((key) => {
      const l = layers[key];
      if (l.state === 'gone' || !l.dots.length) return;
      const art = artOf(key);
      if (l.state === 'in') {
        if (!l.dots.some((d) => now < d.at)) {
          fg.drawImage(art, 0, 0);
          return;
        }
        /* only what's been cut so far: the lettering, through a mask of the dots uncovered */
        ug.globalCompositeOperation = 'source-over';
        ug.clearRect(0, 0, FW, FH);
        ug.fillStyle = '#fff';
        l.dots.forEach((d) => {
          if (now < d.at) return;
          const r = (d.size * FINE) / 2 + FINE_PAD;
          ug.fillRect(d.hx * FINE - r, d.hy * FINE - r, r * 2, r * 2);
        });
        ug.globalCompositeOperation = 'source-in';
        ug.drawImage(art, 0, 0);
        ug.globalCompositeOperation = 'source-over';
        fg.drawImage(uncover, 0, 0);
        l.dots.forEach((d) => {
          if (d.cut && now >= d.at && now - d.at < GLINT) fg.drawImage(spark, d.hx * FINE - 14, d.hy * FINE - 14);
        });
      } else {
        /* crumbling: each dot carries its own piece of the lettering down with it */
        l.dots.forEach((d) => {
          if (now < d.at || now >= d.until) return;
          const c = d.size * FINE;
          fg.drawImage(art, d.hx * FINE - c / 2, d.hy * FINE - c / 2, c, c, d.x * FINE - c / 2, d.y * FINE - c / 2, c, c);
        });
      }
    });
    fg.fillStyle = '#fff';
    chips.forEach((c) => fg.fillRect(c.x * FINE - 3, c.y * FINE - 3, 6, 6));
  };

  /* first: the name as the page loads, already there; after that, it's written back in each time */
  const putIn = (key: LayerKey, now: number, first = false) => {
    const layer = layers[key];
    if (key !== 'name' && !layer.dots.length) layer.dots = glyphDots(GLYPHS[key]);
    layer.state = 'in';
    layer.dots.forEach((d) => {
      d.x = d.hx;
      d.y = d.hy;
      d.vx = 0;
      d.vy = 0;
      d.until = Infinity;
      if (still || first) d.at = 0;
      else d.at = now + (key === 'name' ? 60 + d.order * NAME_MS : 120 + d.order * STROKE_MS);
    });
    if (key === 'name') cutUntil = still || first ? 0 : now + 60 + NAME_MS + GLINT;
    shown = key;
    busy = true;
  };

  const dropOut = (key: LayerKey | null, now: number) => {
    if (key === null) return;
    const layer = layers[key];
    if (layer.state === 'gone') return;
    layer.state = 'out';
    layer.dots.forEach((d) => {
      d.until = still ? 0 : now + Math.random() * 380;
      d.vx = (Math.random() - 0.5) * 3;
      d.vy = 1 + Math.random() * 3;
    });
    busy = true;
  };

  const draw = (now: number) => {
    g.clearRect(0, 0, W, H);
    const visible: Dot[] = [];
    (Object.values(layers) as Layer[]).forEach((l) => {
      if (l.state === 'gone') return;
      l.dots.forEach((d) => {
        if (now >= d.at && now < d.until) visible.push(d);
      });
    });
    const CHIP = 3;
    /* a dot just cut swells: the burin's point */
    const size = (d: Dot) => (d.cut && now - d.at < GLINT ? d.size + 4 : d.size);
    g.fillStyle = '#000';
    visible.forEach((d) => {
      const sz = size(d);
      g.fillRect(Math.round(d.x - sz / 2 - NAME_RIM), Math.round(d.y - sz / 2 - NAME_RIM), sz + NAME_RIM * 2, sz + NAME_RIM * 2);
    });
    chips.forEach((c) => g.fillRect(Math.round(c.x - CHIP / 2 - 2), Math.round(c.y - CHIP / 2 - 2), CHIP + 4, CHIP + 4));
    g.fillStyle = '#fff';
    visible.forEach((d) => {
      const sz = size(d);
      g.fillRect(Math.round(d.x - sz / 2), Math.round(d.y - sz / 2), sz, sz);
    });
    chips.forEach((c) => g.fillRect(Math.round(c.x - CHIP / 2), Math.round(c.y - CHIP / 2), CHIP, CHIP));
    if (fineOn) drawFine(now);
  };

  let last = performance.now();

  /* nothing else on the page uses the signature font, so the browser won't fetch it unless asked; ask once the
     stylesheet declaring it is in, and write the name again in the real hand if it was already going */
  const fetchHand = () => {
    document.fonts
      ?.load(`200px "${SIGNATURE}"`)
      .then(() => {
        if (inHand || !handReady()) return;
        layers.name.dots = namePoints();
        delete arts.name;
        if (shown === 'name') putIn('name', performance.now());
        else layers.name.state = 'gone';
      })
      .catch(() => undefined);
  };
  document.fonts?.ready.then(fetchHand).catch(() => undefined);

  const api: NameDots = {
    resample() {
      layers.name.dots = namePoints();
      delete arts.name;
      if (shown === 'name') putIn('name', performance.now(), true);
      else layers.name.state = 'gone';
      busy = true;
    },
    setGlyph(want) {
      const now = performance.now();
      /* the characters are only written in dots: in colour the lid keeps its engraved name */
      const key = fineOn ? null : want;
      if (key === null) {
        if (!nameOn) {
          /* outside the name section a character just crumbles; there's no name to come back */
          dropOut(shown, now);
          shown = null;
        } else if (shown !== 'name' && nameBackAt === null) nameBackAt = still ? now : now + NAME_BACK;
        busy = true;
        return;
      }
      nameBackAt = null;
      if (key === shown) return;
      dropOut(shown, now);
      putIn(key, now);
    },
    setName(on, instant = false) {
      const now = performance.now();
      nameOn = on;
      nameBackAt = null;
      if (on) {
        if (shown === 'name') return;
        /* the font may have arrived since the name was last sampled */
        if (!inHand && handReady()) {
          layers.name.dots = namePoints();
          delete arts.name;
        } else if (!inHand) fetchHand();
        dropOut(shown, now);
        putIn('name', now, instant);
      } else {
        dropOut(shown, now);
        shown = null;
      }
      busy = true;
    },
    setFine(on) {
      if (!fg || on === fineOn) return;
      fineOn = on;
      if (on && shown !== null && shown !== 'name') api.setGlyph(null);
      busy = true;
    },
    step(now) {
      const dt = Math.min(3, (now - last) / 16.7);
      const prev = last;
      last = now;
      if (nameBackAt !== null && now >= nameBackAt) {
        nameBackAt = null;
        dropOut(shown, now);
        putIn('name', now);
      }
      if (!busy) return false;
      let moving = nameBackAt !== null || now < cutUntil;
      /* now and then the burin throws off a curl of metal as it cuts, flicked up and away behind it */
      if (layers.name.state === 'in' && now < cutUntil) {
        layers.name.dots.forEach((d) => {
          if (d.at > prev && d.at <= now && Math.random() < CHIP_ODDS) {
            const until = now + CHIP_MS * (0.6 + Math.random() * 0.4);
            chips.push({ x: d.hx, y: d.hy, vx: (Math.random() - 0.65) * 3, vy: -1.2 - Math.random() * 2.2, until });
          }
        });
      }
      if (chips.length) {
        chips = chips.filter((c) => now < c.until);
        chips.forEach((c) => {
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.vy += 0.35 * dt;
        });
        moving = true;
      }
      (Object.values(layers) as Layer[]).forEach((l) => {
        if (l.state === 'gone') return;
        let alive = false;
        l.dots.forEach((d) => {
          if (now >= d.until) return;
          alive = true;
          if (now < d.at) {
            moving = true;
            return;
          }
          if (l.state === 'out') {
            /* crumbling: each dot drops a little before it goes */
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.vy += 0.6 * dt;
            moving = true;
          }
        });
        if (l.state === 'out' && !alive) l.state = 'gone';
      });
      draw(now);
      busy = moving;
      return true;
    },
  };
  draw(last);
  return api;
};
