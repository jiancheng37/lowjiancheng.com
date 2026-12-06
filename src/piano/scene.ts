import * as THREE from 'three';
import { buildColourWorld, ColourWorld } from './colourRoom';
import { cushionGeometry, CushionShape, pipingGeometry, pipingPath } from './cushion';
import { CARRIERS, createDandelion, FLIGHT_BACK, FLIGHT_END } from './dandelion';
import { createNameDots, GlyphKey, SIGNATURE } from './nameDots';
import { createRig, Levels, RIG_MID, RIG_TURN } from './rig';
import type { IntroDots } from './sand';

/* ──────────────────────────────────────────────────────────────────────────
   A grand piano under one stage light, rendered at low resolution and then
   ordered-dithered down to two colours. Units are metres.
   ────────────────────────────────────────────────────────────────────────── */

export type PartId = 'about' | 'name' | 'work' | 'thoughts' | 'off' | 'socials';
/* the links on the socials page, each with a mark that can come up on the metronome's weight */
export type SocialKind = 'email' | 'linkedin' | 'github';
export const PART_IDS: PartId[] = ['about', 'name', 'work', 'thoughts', 'off', 'socials'];

export type ScreenPoint = { x: number; y: number; visible: boolean };
/* the open notebook's two pages on screen: corners top-left, top-right, bottom-right, bottom-left as x,y pairs */
export type BookQuads = { left: number[]; right: number[] };
/* a page mid-turn: both of its faces on screen (front = lying on the right, back = lying on the left), which one
   is showing, and how many page turns of the current flip have already landed */
export type LeafQuads = { front: number[]; back: number[]; showBack: boolean };
/* the page on screen (corners TL, TR, BR, BL), and its size once the camera has come to rest on it */
export type SheetQuad = { quad: number[]; w: number; h: number };
export type FrameInfo = {
  sheet: SheetQuad | null;
  centre: ScreenPoint;
  moved: number;
  behind: Record<PartId, boolean>;
  camera: ScreenPoint;
  notebook: ScreenPoint;
  /* the dandelion's head on screen, and how far it's grown on the stage (0 while it's away, or in the meadow) */
  dandelion: ScreenPoint & { grown: number };
  book: BookQuads | null;
  leaf: LeafQuads | null;
  flicks: number;
};
export type Pick = { part: PartId | null; midi: number | null; camera: boolean; book: boolean; dandelion: boolean; pig: boolean };

/* a transcribed performance: notes as [onset s, offset s, midi, velocity], sustain pedal as [down s, up s],
   and the beat, as the times the metronome should land on */
export type SongTrack = { notes: [number, number, number, number][]; pedal: [number, number][]; beats?: number[] };

export type PianoScene = {
  resize: (w: number, h: number, narrow: boolean) => void;
  /* on a phone: where the open section's text begins, as a fraction of the screen's height from the top. The
     part is framed in the space above it */
  setSplit: (top: number) => void;
  pick: (clientX: number, clientY: number) => Pick;
  setHover: (part: PartId | null) => void;
  orbitBy: (dAzimuth: number, dPolar: number) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  pressKey: (midi: number) => void;
  /* hand the piano a transcription and a clock (seconds into the recording); null stops it */
  setSong: (song: { track: SongTrack; time: () => number } | null) => void;
  /* concert mode: the camera glides down to a low three-quarter view of the keys and drifts there; off flies home */
  setConcert: (on: boolean) => void;
  /* the lettering on the lid: write a character in place of the name, or bring the name back */
  nameGlyph: (key: GlyphKey | null) => void;
  /* in "off the keys": light the bench camera or the notebook under the pointer, as hovering a part does at home */
  lightThing: (camera: boolean, book: boolean) => void;
  /* the darkroom: glide into the bench camera's lens, come back out to the bench, and stop drawing while covered */
  /* the first visit: hold still on the overview and hand over its first frame as dots (null if it can't), for the
     sand to settle into (sand.ts). endIntro lets the piano move again */
  playIntro: (onDots: (dots: IntroDots | null) => void) => void;
  endIntro: () => void;
  /* start building the colour world in idle moments (call once the page has settled after arriving) */
  prepareColour: () => void;
  /* a role on the work page is being pointed at: its string shivers (null lets it ring out) */
  setRole: (index: number | null) => void;
  /* a link on the socials page is being pointed at: the pendulum settles and the link's mark comes up on its
     weight (null lets it tick again) */
  setSocial: (kind: SocialKind | null) => void;
  flyIntoLens: (onDone: () => void) => void;
  leaveLens: () => void;
  setHidden: (hidden: boolean) => void;
  /* blow the dandelion: its seeds go off on a gust and the meadow in colour blooms open round them (or, blowing
     the bare stalk, the seeds fly home and the blooms shrink back into them).
     onTurn fires when the page around the piano should turn over too */
  blowDandelion: (onTurn: (colour: boolean) => void) => void;
  /* the notebook on the bench: lean in and open it, turn its pages, close it again */
  openBook: (onOpen: () => void) => void;
  /* the carved pig on the treble end of the case: come in close to it, turn it by `turn` radians (it carries on a
     little when let go), and go back out to where the camera was */
  openPig: (onDone?: () => void) => void;
  closePig: (onDone?: () => void) => void;
  spinPig: (turn: number) => void;
  closeBook: (onClosed?: () => void) => void;
  turnPage: (dir: 1 | -1, flicks: number, onDone?: () => void) => void;
  resetBook: () => void;
  /* a thought, read off the music desk's left-hand page: the stage light closes in on the page and the camera comes
     square on to it, the page filling the screen; closeSheet goes back to the desk (the light opening up again),
     resetSheet just forgets it (when the section's left altogether) */
  openSheet: (onOpen: () => void) => void;
  closeSheet: (onClosed?: () => void) => void;
  resetSheet: () => void;
  flyTo: (part: PartId | null, onDone?: () => void) => void;
  /* the lead by the bass leg (rig.ts): is its plug under the pointer; hold it up over the floor under the pointer;
     let go of it (true: it's in the stage box's socket) */
  pickPlug: (clientX: number, clientY: number) => boolean;
  dragPlug: (clientX: number, clientY: number) => void;
  dropPlug: () => boolean;
  /* the backline: the house light drops and it comes up out of the floor with the camera turning to it, its
     speakers going with `levels`; off pops the plug out if it's still in, sinks it, and flies home */
  setRig: (on: boolean, levels?: () => Levels) => void;
  dispose: () => void;
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/* the notebook's measurements: cover w×d, pages pw×pd, cover and half-block thickness c and t */
const BOOK = { w: 0.2, d: 0.27, pw: 0.19, pd: 0.26, c: 0.004, t: 0.008 };
const SPINE = -BOOK.w / 2;
const PAGE_Y = BOOK.c + BOOK.t;

/* where each label points, and where the camera goes for each close-up */
export const ANCHORS: Record<PartId, THREE.Vector3> = {
  about: V(0.3, 0.72, 0.14),
  work: V(0.05, 0.86, -0.95),
  thoughts: V(-0.12, 1.22, -0.24),
  off: V(0.2, 0.58, 0.8),
  socials: V(-0.58, 1.17, -0.12),
  name: V(0.2, 1.62, -1.2),
};

const CLOSE: Record<PartId, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  about: { pos: V(0.62, 1.12, 0.92), target: V(-0.02, 0.71, 0.06) },
  work: { pos: V(2.35, 2.05, -0.35), target: V(-0.05, 1.0, -0.95) },
  thoughts: { pos: V(0.32, 1.28, 0.62), target: V(0.0, 1.09, -0.21) },
  off: { pos: V(0.95, 1.12, 1.6), target: V(0.04, 0.52, 0.64) },
  socials: { pos: V(-0.18, 1.22, 0.42), target: V(-0.58, 1.06, -0.12) },
  name: { pos: V(2.5, 1.75, 0.6), target: V(-0.05, 1.45, -0.95) },
};

const HOME = {
  wide: { pos: V(2.25, 2.85, 2.8), target: V(-0.1, 0.9, -0.42), fov: 33 },
  narrow: { pos: V(2.1, 3.6, 3.75), target: V(-0.1, 0.82, -0.4), fov: 40 },
};

/* ── piano outline, seen from above: u across, v from the keyboard to the tail ── */
const CURVE: [number, number][] = [
  [-0.728, 1.733], [-0.596, 1.8], [-0.441, 1.779], [-0.265, 1.651], [-0.11, 1.43], [0.066, 1.162],
  [0.243, 0.982], [0.463, 0.833], [0.662, 0.674], [0.75, 0.468],
];

const outline = (frontV = 0) => {
  const s = new THREE.Shape();
  s.moveTo(-0.75, frontV);
  s.lineTo(-0.75, 1.599);
  s.splineThru(CURVE.map(([u, v]) => new THREE.Vector2(u, v)));
  s.lineTo(0.75, frontV);
  s.lineTo(-0.75, frontV);
  return s;
};

const OUTER_PTS = (() => {
  const pts = outline().getPoints(10);
  if (pts[0].equals(pts[pts.length - 1])) pts.pop();
  return pts;
})();

const inset = (d: number) => {
  const pts = OUTER_PTS;
  const cw = THREE.ShapeUtils.isClockWise(pts);
  const n = pts.length;
  return pts.map((p, i) => {
    const t = new THREE.Vector2().subVectors(pts[(i + 1) % n], pts[(i - 1 + n) % n]).normalize();
    const nrm = cw ? new THREE.Vector2(t.y, -t.x) : new THREE.Vector2(-t.y, t.x);
    return p.clone().addScaledVector(nrm, d);
  });
};

/* the bentside as v(u), for string lengths */
const BENT = OUTER_PTS.filter((p) => p.y > 0.45 && p.x > -0.745).sort((a, b) => a.x - b.x);
const vEdge = (u: number) => {
  for (let i = 0; i < BENT.length - 1; i += 1) {
    const a = BENT[i];
    const b = BENT[i + 1];
    if (u >= a.x && u <= b.x) return a.y + ((b.y - a.y) * (u - a.x)) / (b.x - a.x || 1);
  }
  return u < BENT[0].x ? BENT[0].y : BENT[BENT.length - 1].y;
};

/* the same with its edges rounded over, for the room in colour */
const extrudeSoft = (shape: THREE.Shape, depth: number, r: number) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * r, bevelEnabled: true, bevelThickness: r, bevelSize: r * 0.7, bevelOffset: -r * 0.7, bevelSegments: 4, curveSegments: 16 });
  g.translate(0, 0, r);
  g.rotateX(-Math.PI / 2);
  return g;
};

const extrude = (shape: THREE.Shape, depth: number) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); // (u, v, w) → (x = u, y = w, z = -v)
  return g;
};

/* ── keys: a full 88, A0 → C8 ── */
const WHITE_W = 0.0235;
const NAMES = 'ABCDEFG';
const STEP: Record<string, number> = { A: 2, B: 1, C: 2, D: 2, E: 1, F: 2, G: 2 };
type KeyInfo = { midi: number; x: number; black: boolean };
const KEYS: KeyInfo[] = (() => {
  const keys: KeyInfo[] = [];
  let midi = 21;
  const x0 = -WHITE_W * 26;
  for (let i = 0; i < 52; i += 1) {
    const name = NAMES[i % 7];
    keys.push({ midi, x: x0 + (i + 0.5) * WHITE_W, black: false });
    if (STEP[name] === 2 && i < 51) keys.push({ midi: midi + 1, x: x0 + (i + 1) * WHITE_W, black: true });
    midi += STEP[name];
  }
  return keys;
})();
const WHITE_KEYS = KEYS.filter((k) => !k.black);
const BLACK_KEYS = KEYS.filter((k) => k.black);

/* a page of music: the paper and its title, as a texture. The score itself is drawn as geometry on top (see the
   music desk), because painted lines this fine blur away to nothing in the dither */
const sheetTexture = (title: string, paper = '#ece8de') => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 352;
  const g = c.getContext('2d')!;
  g.fillStyle = paper; // the site's paper (in colour, the cards' near-white)
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111';
  g.font = 'italic 22px Georgia, serif';
  g.fillText(title, 18, 30);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

/* the metronome's tempo scale, 40 at the top down to 208, for the back of its hollow. TEMPO_AT is how far down the
   strip a marking sits (0..1), so the pendulum's weight can be set against it */
const TEMPI = [40, 50, 60, 72, 84, 96, 108, 120, 132, 144, 160, 176, 192, 208];
const TEMPO_AT = (bpm: number) => (40 + TEMPI.indexOf(bpm) * 32) / 512;
const scaleTexture = () => {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ece8de';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#2a2420';
  g.font = '500 15px Georgia, serif';
  g.textAlign = 'right';
  TEMPI.forEach((m) => {
    const y = TEMPO_AT(m) * 512;
    g.fillRect(86, y - 1, 26, 2);
    g.fillText(String(m), 78, y + 5);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

/* the marks for the socials links, stamped dark on the face of the metronome's weight: square, 24 units across
   (the paths are the usual GitHub and LinkedIn marks). They're solid shapes with their details cut out, since on
   the weight they're only a dozen dots across */
const SOCIAL_MARKS: Record<SocialKind, (g: CanvasRenderingContext2D) => void> = {
  email: (g) => g.fill(new Path2D('M21 3.5H3a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2v-13a2 2 0 0 0-2-2zm0 4.6-9 5.6-9-5.6V5.9l9 5.6 9-5.6z'), 'evenodd'),
  linkedin: (g) =>
    g.fill(
      new Path2D(
        'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.85 1.637-1.748 3.37-1.748 3.601 0 4.267 2.37 4.267 4.892v6.293zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
      ),
    ),
  github: (g) =>
    g.fill(
      new Path2D(
        'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
      ),
    ),
};
const socialTexture = (kind: SocialKind) => {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.scale(128 / 24, 128 / 24);
  g.fillStyle = '#fff';
  SOCIAL_MARKS[kind](g);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
};

/* the score on a page (0.2 × 0.27, centred on its origin), as geometry. Staff lines, bar lines and stems are lines,
   which always come out exactly one dither dot wide, so the staves read as rows of music from across the room
   and as clean engraving up close. Note heads are small dark ovals on the lines and spaces */
const INK_LINE = new THREE.LineBasicMaterial({ color: 0x1a191c });
/* engraving is black up close; from across the room fine staves should read as grey, the way small print does,
   so the lines lighten as they get smaller on screen (see the frame loop) */
const INK_NEAR = new THREE.Color(0x1a191c);
const INK_FAR = new THREE.Color(0x86817a);
const INK_FILL = new THREE.MeshBasicMaterial({ color: 0x1a191c });
const HEAD_GEO = new THREE.CircleGeometry(0.0017, 8);
const scoreFor = (seed0: number) => {
  let seed = seed0;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const Z = 0.0012;
  const LINE = 0.0028; // between staff lines: real proportions, a staff about a fortieth of the page
  const x0 = -0.086;
  const x1 = 0.086;
  const pts: number[] = [];
  const heads: [number, number][] = [];
  for (let st = 0; st < 8; st += 1) {
    const top = 0.135 - 0.05 - st * 0.0265;
    for (let l = 0; l < 5; l += 1) pts.push(x0, top - l * LINE, Z, x1, top - l * LINE, Z);
    for (let b = 0; b <= 3; b += 1) {
      const bx = x0 + (b * (x1 - x0)) / 3;
      pts.push(bx, top, Z, bx, top - 4 * LINE, Z);
    }
    for (let n = 0; n < 12; n += 1) {
      const hx = x0 + 0.01 + n * 0.0138 + rnd() * 0.002;
      const step = Math.floor(rnd() * 11) - 1; // which line or space, a little above and below the staff too
      const hy = top + LINE - step * (LINE / 2);
      heads.push([hx, hy]);
      const up = hy < top - 2 * LINE; // low notes carry their stems up, high ones down
      const sx = up ? hx + 0.0021 : hx - 0.0021;
      pts.push(sx, hy, Z, sx, hy + (up ? 0.0098 : -0.0098), Z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const group = new THREE.Group();
  group.add(new THREE.LineSegments(geo, INK_LINE));
  const dots = new THREE.InstancedMesh(HEAD_GEO, INK_FILL, heads.length);
  const m = new THREE.Matrix4();
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.38);
  const stretch = new THREE.Vector3(1.35, 1, 1);
  heads.forEach(([hx, hy], i) => dots.setMatrixAt(i, m.compose(new THREE.Vector3(hx, hy, Z + 0.0002), tilt, stretch)));
  group.add(dots);
  return group;
};

/* ── the two-colour pass ── */
const DITHER_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DITHER_FRAG = `
uniform sampler2D tScene;
uniform vec3 dark;
uniform vec3 light;
uniform float exposure;
uniform vec2 focus;
uniform float focusRadius;
uniform float focusStrength;
uniform float aspect;
uniform float quiet;
uniform float quietAxis;
uniform float quietEdge;
uniform float spot;
uniform vec2 spotQuad[4];
uniform float flick;
uniform sampler2D tColour;
uniform float wave;
uniform vec3 bloomHead[24];
uniform vec4 bloomTail[24];
uniform float bloomTime;
uniform vec2 lowRes;
uniform vec2 outRes;
uniform float grainSeed;
uniform float colourExposure;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// how far inside the edge from a to b p is, going clockwise round a shape (negative: outside)
float inside(vec2 p, vec2 a, vec2 b) {
  vec2 e = b - a;
  return dot(p - a, normalize(vec2(e.y, -e.x)));
}
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
}
void main() {
  // one dot per cell of the low-res stage, however many screen pixels the canvas has right now
  vec2 cell = floor(gl_FragCoord.xy * lowRes / outRes);
  vec2 uv = (cell + 0.5) / lowRes;
  vec3 c = texture2D(tScene, uv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  l = pow(max(l, 0.0), 1.0 / 2.2);
  // let the frame fall away to black at its edges
  vec2 q = (uv - 0.5) * 2.0;
  float vignette = 1.0 - smoothstep(0.62, 1.3, length(q * vec2(1.0, 0.92)));
  // keep full detail around whatever matters right now, quieter elsewhere
  vec2 d = (uv - focus) * vec2(aspect, 1.0);
  float inFocus = 1.0 - smoothstep(focusRadius, focusRadius * 2.4, length(d));
  // and keep the reading side calm while a panel is open
  float panelSide = quietAxis < 0.5 ? smoothstep(0.47, 0.57, uv.x) : smoothstep(quietEdge + 0.06, quietEdge - 0.02, uv.y);
  l *= vignette * mix(1.0 - focusStrength, 1.0, inFocus) * (1.0 - quiet * panelSide);
  // the stage light closing in on one thing (a thought's page on the music desk), cut to its shape as it is on
  // screen, so everything round it falls dark (the next page over included). It stops a couple of dots inside the
  // edge: a dot straddling the edge would otherwise peek out from under the written page laid over it
  vec2 sp = uv * vec2(aspect, 1.0);
  float inPage = min(
    min(inside(sp, spotQuad[0], spotQuad[1]), inside(sp, spotQuad[1], spotQuad[2])),
    min(inside(sp, spotQuad[2], spotQuad[3]), inside(sp, spotQuad[3], spotQuad[0]))
  );
  float inSpot = smoothstep(0.003, 0.006, inPage);
  l *= mix(1.0, inSpot, spot);
  l = smoothstep(0.13, 0.9, l) * exposure * flick;
  float t = bayer8(cell) + 0.5 / 64.0;
  // the meadow comes in behind the seeds: each one blown off the dandelion paints a slim, ragged streak of colour
  // along the way it's just flown, and the colour seeps out from the streaks into the dark a dot at a time, like
  // ink spreading through water, until it's reached every corner. Called home, it seeps back into the streaks and
  // they shrink back into the seeds
  float inside = 0.0;
  if (wave > 0.0) {
    vec2 asp = vec2(aspect, 1.0);
    vec2 a = uv * asp;
    float n = 0.65 * vnoise(a * 7.0 + vec2(bloomTime * 0.35, 0.0)) + 0.35 * vnoise(a * 17.0 - vec2(0.0, bloomTime * 0.25));
    float glow = 0.0;
    float near = 9.0; // how far it is to the nearest streak's edge
    for (int i = 0; i < 24; i++) {
      vec3 b = bloomHead[i];
      if (b.z <= 0.0) continue;
      vec4 tl = bloomTail[i];
      float dist = min(seg(a, b.xy * asp, tl.xy * asp), seg(a, tl.xy * asp, tl.zw * asp));
      float edge = b.z * (0.75 + 0.5 * n);
      near = min(near, dist - edge);
      inside = max(inside, clamp((edge - dist) / (0.012 + 0.08 * b.z), 0.0, 1.0));
      glow = max(glow, 1.0 - smoothstep(0.0, 0.012 + 0.12 * b.z, dist - edge));
    }
    // the seeping: a soft band of colour dots spreading out from the streaks, ragged with the noise, that keeps on
    // travelling (slowing as it goes) until it's pushed the dark right out of the far corners. Nothing's left to
    // dissolve at the end, so it never snaps; the last line only makes sure of the very last dots
    float front = 0.8 * pow(wave, 1.7) * (0.85 + 0.3 * n);
    inside = max(inside, clamp((front - near) / (0.06 + 0.28 * wave), 0.0, 1.0));
    inside = max(inside, smoothstep(0.995, 1.0, wave));
    if (wave < 1.0) l += 0.35 * glow * (1.0 - inside);
  }
  vec3 stage = l > t ? light : dark;
  if (inside > t) {
    // filmic: highlights roll off instead of clipping, the way a photograph of a lit room would
    vec3 col = aces(max(texture2D(tColour, vUv).rgb, 0.0) * colourExposure);
    col = pow(col, vec3(1.0 / 2.2));
    float vig = 1.0 - smoothstep(0.55, 1.45, length((vUv - 0.5) * 2.0 * vec2(1.0, 0.9)));
    col *= mix(0.78, 1.0, vig);
    col *= mix(1.0, 0.1 + 0.9 * inSpot, spot);
    // and a whisper of film grain, moving
    col += (hash(gl_FragCoord.xy + grainSeed) - 0.5) * 0.028;
    gl_FragColor = vec4(col, 1.0);
  } else {
    gl_FragColor = vec4(stage, 1.0);
  }
}
`;

export const createPianoScene = (
  canvas: HTMLCanvasElement,
  onFrame: (points: Record<PartId, ScreenPoint>, info: FrameInfo) => void,
): PianoScene => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.Fog(0x000000, 4.5, 9);

  const camera = new THREE.PerspectiveCamera(31, 1, 0.05, 40);

  const target = new THREE.WebGLRenderTarget(4, 4, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });

  const ditherMat = new THREE.ShaderMaterial({
    vertexShader: DITHER_VERT,
    fragmentShader: DITHER_FRAG,
    uniforms: {
      tScene: { value: target.texture },
      dark: { value: new THREE.Vector3(0.106, 0.102, 0.114) },
      light: { value: new THREE.Vector3(0.925, 0.91, 0.871) },
      exposure: { value: 1.0 },
      focus: { value: new THREE.Vector2(0.5, 0.5) },
      focusRadius: { value: 0.46 },
      focusStrength: { value: 0.3 },
      aspect: { value: 1 },
      quiet: { value: 0 },
      quietAxis: { value: 0 },
      quietEdge: { value: 0.5 },
      spot: { value: 0 },
      spotQuad: { value: [new THREE.Vector2(-9, 9), new THREE.Vector2(9, 9), new THREE.Vector2(9, -9), new THREE.Vector2(-9, -9)] },
      flick: { value: 1 },
      tColour: { value: null },
      wave: { value: 0 },
      bloomHead: { value: Array.from({ length: CARRIERS }, () => new THREE.Vector3()) },
      bloomTail: { value: Array.from({ length: CARRIERS }, () => new THREE.Vector4()) },
      bloomTime: { value: 0 },
      lowRes: { value: new THREE.Vector2(4, 4) },
      outRes: { value: new THREE.Vector2(4, 4) },
      grainSeed: { value: 0 },
      colourExposure: { value: 1.25 },
    },
    depthTest: false,
    depthWrite: false,
  });
  /* the room in colour, rendered sharp, for once the house lights are on */
  const colourTarget = new THREE.WebGLRenderTarget(4, 4, { samples: 4 });
  ditherMat.uniforms.tColour.value = colourTarget.texture;
  const post = new THREE.Scene();
  post.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ditherMat));
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  /* ── lights ── */
  const spot = new THREE.SpotLight(0xfff4e6, 170, 0, 0.44, 0.32, 2);
  spot.position.set(1.3, 4.7, 2.1);
  spot.target.position.set(0, 0.5, -0.45);
  spot.castShadow = true;
  /* a phone has the fill rate for a quarter of the shadow map, redrawn every other frame (see frame()) */
  const lightShadows = window.matchMedia('(pointer: coarse)').matches;
  spot.shadow.mapSize.setScalar(lightShadows ? 1024 : 2048);
  if (lightShadows) renderer.shadowMap.autoUpdate = false;
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.02;
  scene.add(spot, spot.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 0.1);
  scene.add(hemi);
  const house = new THREE.AmbientLight(0xfff1de, 0); // only on in colour
  scene.add(house);
  const rim = new THREE.DirectionalLight(0xffffff, 1.4);
  rim.position.set(-2.6, 2.4, -3.4);
  scene.add(rim);
  const bounce = new THREE.PointLight(0xffffff, 5, 2.8, 2);
  bounce.position.set(0.35, 1.05, -0.95);
  scene.add(bounce);

  /* ── materials (each part gets its own copies, so hover can light just that part) ── */
  const lacquer = new THREE.MeshPhongMaterial({ color: 0x19191b, specular: 0x9a9a9a, shininess: 90 });
  const ivory = new THREE.MeshPhongMaterial({ color: 0xf1eee6, specular: 0x222222, shininess: 25 });
  const ebony = new THREE.MeshPhongMaterial({ color: 0x0c0c0d, specular: 0x777777, shininess: 80 });
  const plateMat = new THREE.MeshPhongMaterial({ color: 0x4a3f2c, specular: 0x554422, shininess: 25 });
  const boardMat = new THREE.MeshLambertMaterial({ color: 0x3a3023 });
  const brass = new THREE.MeshPhongMaterial({ color: 0xcbb37b, specular: 0xffffff, shininess: 70 });
  /* the metronome's case: drawn light, so its dark hollow and the scale inside read against it */
  const walnut = new THREE.MeshPhongMaterial({ color: 0xa08262, specular: 0x333333, shininess: 30 });
  const paper = new THREE.MeshLambertMaterial({ color: 0xf2efe6 });
  const silver = new THREE.MeshPhongMaterial({ color: 0xc8c8c8, specular: 0xffffff, shininess: 60 });
  const lightLine = new THREE.LineBasicMaterial({ color: 0xd9d5cc });
  const darkLine = new THREE.LineBasicMaterial({ color: 0x1a1a1a });
  [lacquer, ivory, ebony, plateMat, boardMat, brass, walnut, paper, silver].forEach((m) => {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 1;
    m.polygonOffsetUnits = 1;
  });

  const owned = new Map<string, THREE.Material>();
  const partMeshes: Record<PartId, THREE.Mesh[]> = { about: [], name: [], work: [], thoughts: [], off: [], socials: [] };
  const pickables: THREE.Object3D[] = [];

  const mesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    opts: { part?: PartId; edges?: 'light' | 'dark'; threshold?: number; shadow?: boolean } = {},
  ) => {
    let material = mat;
    if (opts.part) {
      const key = `${mat.uuid}:${opts.part}`;
      if (!owned.has(key)) owned.set(key, mat.clone());
      material = owned.get(key)!;
    }
    const m = new THREE.Mesh(geo, material);
    m.userData.baseMat = mat;
    m.castShadow = opts.shadow !== false;
    m.receiveShadow = true;
    if (opts.edges) {
      m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, opts.threshold ?? 30), opts.edges === 'light' ? lightLine : darkLine));
    }
    if (opts.part) {
      m.userData.part = opts.part;
      partMeshes[opts.part].push(m);
      pickables.push(m);
    }
    return m;
  };

  const piano = new THREE.Group();
  scene.add(piano);

  /* case: a hollow shell, with a floor */
  const shell = outline();
  /* a hole has to run the other way round from its outline: ExtrudeGeometry only sorts that out when it flips the
     outline itself, and this one's already clockwise. Wound the same way, the inner walls face into the wood and
     vanish from inside the case */
  shell.holes.push(new THREE.Path(inset(0.035).reverse()));
  const caseMesh = mesh(extrude(shell, 0.3), lacquer, { edges: 'light', threshold: 40 });
  caseMesh.position.y = 0.645;
  caseMesh.userData.colourGeo = extrudeSoft(shell, 0.3, 0.008);
  piano.add(caseMesh);
  const caseFloor = mesh(extrude(outline(), 0.02), lacquer);
  caseFloor.position.y = 0.625;
  piano.add(caseFloor);

  /* soundboard, cast-iron plate (with its holes), then the strings — the "work" part */
  const board = mesh(extrude(new THREE.Shape(inset(0.035)), 0.01), boardMat, { part: 'work' });
  board.position.y = 0.76;
  piano.add(board);
  const plateShape = new THREE.Shape(inset(0.075));
  ([
    [-0.5, 1.22, 0.09],
    [-0.22, 0.78, 0.11],
    [0.14, 0.62, 0.1],
    [0.44, 0.5, 0.075],
    [-0.56, 0.62, 0.07],
    [-0.32, 1.45, 0.06],
  ] as [number, number, number][]).forEach(([u, v, r]) => {
    const hole = new THREE.Path();
    hole.absarc(u, v, r, 0, Math.PI * 2, false); // anticlockwise, against the outline (see the case)
    plateShape.holes.push(hole);
  });
  const plate = mesh(extrude(plateShape, 0.025), plateMat, { part: 'work', edges: 'dark', threshold: 50 });
  plate.position.y = 0.79;
  piano.add(plate);

  const stringPts: number[] = [];
  for (let i = 0; i < 34; i += 1) {
    const u = -0.4 + (i / 33) * 1.04;
    const ue = u - 0.03;
    stringPts.push(u, 0.842, -0.34, ue, 0.838, -(vEdge(ue) - 0.1));
  }
  for (let i = 0; i < 12; i += 1) {
    const u = -0.68 + i * 0.019;
    const ue = u + 0.26 + i * 0.024;
    stringPts.push(u, 0.858, -0.36, ue, 0.855, -(vEdge(ue) - 0.12));
  }
  const stringGeo = new THREE.BufferGeometry();
  stringGeo.setAttribute('position', new THREE.Float32BufferAttribute(stringPts, 3));
  const stringMat = new THREE.LineBasicMaterial({ color: 0xeeeae0 });
  const strings = new THREE.LineSegments(stringGeo, stringMat);
  piano.add(strings);

  /* five of those strings belong to the five roles on the work page, newest first: a touch heavier, and the two
     still to come drawn dashed, not yet strung. Each is a run of short bars, so it can shiver when its role is pointed at */
  const ROLE_STRINGS = [
    { i: 29, dashed: true },
    { i: 23, dashed: true },
    { i: 17, dashed: false },
    { i: 11, dashed: false },
    { i: 5, dashed: false },
  ];
  const BEADS = 48;
  const roleBars = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    ROLE_STRINGS.length * BEADS,
  );
  roleBars.castShadow = false;
  roleBars.userData.colourGeo = roleBars.geometry;
  roleBars.receiveShadow = false;
  const roles = ROLE_STRINGS.map(({ i, dashed }) => {
    const u = -0.4 + (i / 33) * 1.04;
    const ue = u - 0.03;
    const a = V(u, 0.846, -0.34);
    const b = V(ue, 0.842, -(vEdge(ue) - 0.1));
    const dir = b.clone().sub(a);
    const len = dir.length();
    dir.normalize();
    return { a, dir, len, dashed, q: new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir), energy: 0, glow: 1 };
  });
  const roleMtx = new THREE.Matrix4();
  const rolePos = new THREE.Vector3();
  const roleScale = new THREE.Vector3();
  const placeRole = (n: number, t: number) => {
    const r = roles[n];
    const seg = (r.len / BEADS) * (r.dashed ? 0.5 : 1.04);
    for (let k = 0; k < BEADS; k += 1) {
      const sAt = (k + 0.5) / BEADS;
      /* the fundamental plus a little of the second harmonic, so it reads as a plucked string rather than a wave */
      const lift =
        r.energy * 0.04 * (Math.sin(Math.PI * sAt) * Math.sin(t * 44) + 0.35 * Math.sin(2 * Math.PI * sAt) * Math.sin(t * 88 + 0.6));
      rolePos.copy(r.a).addScaledVector(r.dir, sAt * r.len);
      rolePos.y += lift;
      roleMtx.compose(rolePos, r.q, roleScale.set(0.011 + 0.013 * r.energy, 0.005 + 0.004 * r.energy, seg));
      roleBars.setMatrixAt(n * BEADS + k, roleMtx);
    }
  };
  const roleTint = new THREE.Color();
  const tintRole = (n: number) => {
    roleTint.lerpColors(ROLE_DIM, ROLE_LIT, roles[n].glow);
    for (let k = 0; k < BEADS; k += 1) roleBars.setColorAt(n * BEADS + k, roleTint);
  };
  const ROLE_LIT = new THREE.Color(0xffffff);
  const ROLE_DIM = new THREE.Color(0x67635d);
  roles.forEach((_, n) => {
    placeRole(n, 0);
    tintRole(n);
  });
  piano.add(roleBars);
  let roleHot: number | null = null;
  /* while a role is pointed at, the light drops on the soundboard and plate so its one lit string stands clear */
  const benchDim = [board, plate].map((m) => {
    const mat = m.material as THREE.MeshPhongMaterial; // the plate shines; the soundboard (Lambert) doesn't
    return { mat, base: mat.color.clone(), spec: mat.specular ? mat.specular.clone() : null };
  });
  let boardDim = 0;
  const STRING_LIT = new THREE.Color(0xeeeae0);
  const STRING_DIM = new THREE.Color(0x67635d);

  const damperGeo = new THREE.BoxGeometry(0.016, 0.03, 0.04);
  const dampers = new THREE.InstancedMesh(damperGeo, ebony, 44);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < 44; i += 1) {
    mtx.makeTranslation(-0.38 + i * 0.0232, 0.875, -0.37);
    dampers.setMatrixAt(i, mtx);
  }
  dampers.castShadow = true;
  piano.add(dampers);

  /* music shelf and desk, with two pages of an étude — "projects" */
  const shelf = mesh(new THREE.BoxGeometry(1.43, 0.02, 0.3), lacquer, { edges: 'light' });
  shelf.position.set(0, 0.935, -0.15);
  piano.add(shelf);
  const desk = new THREE.Group();
  desk.position.set(0, 0.945, -0.21);
  desk.rotation.x = -0.24;
  const deskBoard = mesh(new THREE.BoxGeometry(0.86, 0.3, 0.016), lacquer, { part: 'thoughts', edges: 'light' });
  deskBoard.position.y = 0.15;
  desk.add(deskBoard);
  const ledge = mesh(new THREE.BoxGeometry(0.86, 0.02, 0.05), lacquer, { part: 'thoughts', edges: 'light' });
  ledge.position.set(0, 0.01, 0.02);
  desk.add(ledge);
  const pageTop = V(-0.105, 0.16 + 0.135, 0.01);
  const pageFoot = V(-0.105, 0.16 - 0.135, 0.01);
  let pageEndsReady = false;
  [-0.105, 0.105].forEach((x, i) => {
    const page = mesh(
      new THREE.PlaneGeometry(0.2, 0.27),
      new THREE.MeshLambertMaterial({ map: sheetTexture(i ? 'op. 2' : 'étude no. 1') }),
      { part: 'thoughts', shadow: false },
    );
    page.position.set(x, 0.16, 0.01);
    /* in colour the page is shown as it is, the cards' near-white, rather than tinted blue by the meadow's sky, so it
       matches the page of writing that opens over it */
    page.userData.colourMat = new THREE.MeshBasicMaterial({ map: sheetTexture(i ? 'op. 2' : 'étude no. 1', '#faf8f4'), toneMapped: false });
    page.add(scoreFor(11 + i * 7));
    desk.add(page);
  });

  piano.add(desk);

  /* keyboard — "me" */
  const keybed = mesh(new THREE.BoxGeometry(1.42, 0.06, 0.19), lacquer, { part: 'about', edges: 'light' });
  keybed.position.set(0, 0.665, 0.085);
  piano.add(keybed);
  [-1, 1].forEach((side) => {
    const cheek = mesh(new THREE.BoxGeometry(0.095, 0.1, 0.19), lacquer, { part: 'about', edges: 'light' });
    cheek.position.set(side * 0.66, 0.72, 0.085);
    piano.add(cheek);
  });
  const whiteGeo = new THREE.BoxGeometry(0.022, 0.022, 0.148);
  const blackGeo = new THREE.BoxGeometry(0.0125, 0.02, 0.092);
  const whiteKeys = new THREE.InstancedMesh(whiteGeo, ivory.clone(), WHITE_KEYS.length);
  const blackKeys = new THREE.InstancedMesh(blackGeo, ebony.clone(), BLACK_KEYS.length);
  const keyBase = (black: boolean, x: number) => (black ? V(x, 0.722, 0.046) : V(x, 0.704, 0.076));
  WHITE_KEYS.forEach((k, i) => whiteKeys.setMatrixAt(i, mtx.makeTranslation(keyBase(false, k.x))));
  BLACK_KEYS.forEach((k, i) => blackKeys.setMatrixAt(i, mtx.makeTranslation(keyBase(true, k.x))));

  /* each white key carries its own colour, so a sounding one can sink from ivory into a dark grey: most of its dots go
     dark but not all, so it reads as a key pressed into shadow rather than a gap in the keyboard (black keys only dip) */
  const IVORY = new THREE.Color(0xf1eee6);
  const PRESSED_WHITE = new THREE.Color(0x45433f);
  (whiteKeys.material as THREE.MeshPhongMaterial).color.set(0xffffff);
  WHITE_KEYS.forEach((_, i) => whiteKeys.setColorAt(i, IVORY));

  /* the seams between white keys: real gaps are far thinner than a dither dot, so they're drawn as lines,
     which always come out exactly one dot wide however far away the camera is */
  const seamPts: number[] = [];
  for (let i = 1; i < WHITE_KEYS.length; i += 1) {
    const x = -WHITE_W * 26 + i * WHITE_W;
    seamPts.push(x, 0.7156, 0.149, x, 0.7156, 0.004);
  }
  const seamGeo = new THREE.BufferGeometry();
  seamGeo.setAttribute('position', new THREE.Float32BufferAttribute(seamPts, 3));
  const seams = new THREE.LineSegments(seamGeo, darkLine);
  piano.add(seams);
  [whiteKeys, blackKeys].forEach((k) => {
    k.castShadow = true;
    k.receiveShadow = true;
    k.userData.part = 'about';
    partMeshes.about.push(k);
    pickables.push(k);
    piano.add(k);
  });

  /* legs and pedal lyre */
  const legGeo = new THREE.CylinderGeometry(0.05, 0.032, 0.625, 14);
  ([
    [-0.64, -0.1],
    [0.64, -0.1],
    [-0.42, -1.58],
  ] as [number, number][]).forEach(([x, z]) => {
    const leg = mesh(legGeo, lacquer, { edges: 'light', threshold: 60 });
    leg.position.set(x, 0.3125, z);
    piano.add(leg);
  });
  [-0.055, 0.055].forEach((x) => {
    const post = mesh(new THREE.BoxGeometry(0.025, 0.54, 0.025), lacquer);
    post.position.set(x, 0.36, -0.36);
    piano.add(post);
  });
  const lyreBase = mesh(new THREE.BoxGeometry(0.26, 0.07, 0.11), lacquer, { edges: 'light' });
  lyreBase.position.set(0, 0.065, -0.34);
  piano.add(lyreBase);
  [-0.07, 0, 0.07].forEach((x) => {
    const pedal = mesh(new THREE.BoxGeometry(0.03, 0.012, 0.11), brass);
    pedal.position.set(x, 0.075, -0.24);
    piano.add(pedal);
  });

  /* the lid, propped open on the stick — "say hi" */
  const lid = new THREE.Group();
  lid.position.set(-0.75, 0.945, 0);
  const lidGeo = extrude(outline(0.42), 0.022);
  lidGeo.translate(0.75, 0, 0);
  const lidMat = new THREE.MeshPhongMaterial({ color: 0x3c3c40, specular: 0xbbbbbb, shininess: 60 });
  const lidPanel = mesh(lidGeo, lidMat, { part: 'name', edges: 'light', threshold: 40 });
  {
    const soft = extrudeSoft(outline(0.42), 0.022, 0.005);
    soft.translate(0.75, 0, 0);
    lidPanel.userData.colourGeo = soft;
  }
  lidPanel.castShadow = false;
  lid.add(lidPanel);
  /* the owner's name, lettered on the lid like a maker's mark (underside and top) */
  /* drawn in dots (see nameDots), so the name can give way to 建 or 成 written stroke by stroke. The canvas is
     tall enough for a character */
  const nameCanvas = document.createElement('canvas');
  nameCanvas.width = 1024;
  nameCanvas.height = 512;
  const nameTex = new THREE.CanvasTexture(nameCanvas);
  nameTex.colorSpace = THREE.SRGBColorSpace;
  nameTex.anisotropy = 4;
  /* and, for the room in colour, the same name as smooth lettering cut into the lid, twice as fine */
  const nameFine = document.createElement('canvas');
  nameFine.width = nameCanvas.width * 2;
  nameFine.height = nameCanvas.height * 2;
  const nameFineTex = new THREE.CanvasTexture(nameFine);
  nameFineTex.colorSpace = THREE.SRGBColorSpace;
  nameFineTex.anisotropy = 8;
  const nameDots = createNameDots(nameCanvas, window.matchMedia('(prefers-reduced-motion: reduce)').matches, nameFine);
  nameTex.needsUpdate = true;
  document.fonts
    ?.load(`200px "${SIGNATURE}"`)
    .then(() => nameDots.resample())
    .catch(() => undefined);
  const nameMat = new THREE.MeshBasicMaterial({
    map: nameTex,
    transparent: true,
    alphaTest: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  nameMat.userData.colourMap = nameFineTex; // the colour room letters the name from this instead
  const NAME_SPOT = { x: 0.52, z: -0.9 };
  ([
    [-0.003, Math.PI / 2, Math.PI / 2],
    [0.025, -Math.PI / 2, -Math.PI / 2],
  ] as [number, number, number][]).forEach(([y, flip, turn]) => {
    const g = new THREE.PlaneGeometry(0.96, 0.48);
    g.rotateX(flip);
    g.rotateY(turn);
    const decal = new THREE.Mesh(g, nameMat);
    decal.position.set(NAME_SPOT.x, y, NAME_SPOT.z);
    decal.userData.part = 'name';
    lid.add(decal);
  });
  const LID_OPEN = 0.84;
  lid.rotation.z = LID_OPEN;
  piano.add(lid);
  lid.updateMatrixWorld(true);
  ANCHORS.name.copy(lid.localToWorld(V(1.05, 0.03, -1.2)));
  const propBottom = V(-0.1, 0.945, -1.42);
  const propLen = lid.localToWorld(V(0.58, 0, -1.42)).distanceTo(propBottom);
  const prop = mesh(new THREE.CylinderGeometry(0.011, 0.011, propLen, 8), lacquer, { part: 'name' });
  prop.castShadow = false;
  piano.add(prop);
  /* set the lid to an angle and keep the prop stick reaching from the case up to its socket under the lid */
  const setLid = (angle: number) => {
    lid.rotation.z = angle;
    lid.updateMatrixWorld(true);
    const top = lid.localToWorld(V(0.58, 0, -1.42));
    prop.position.copy(top).add(propBottom).multiplyScalar(0.5);
    prop.quaternion.setFromUnitVectors(V(0, 1, 0), top.clone().sub(propBottom).normalize());
    prop.scale.set(1, Math.max(0.01, top.distanceTo(propBottom) / propLen), 1);
  };
  setLid(LID_OPEN);

  /* the metronome, ticking at 96 — "what's next". A wooden pyramid with its front cover off: hollowed out between a
     solid foot and the cap, a tempo scale down the back of the hollow, and the pendulum swinging just proud of the
     opening with its weight set at 96. A winding key on the right */
  const metronome = new THREE.Group();
  metronome.position.set(-0.58, 0.945, -0.13);
  metronome.rotation.y = 0.3; // turned a little toward the room, so the open front shows
  /* the case from y0 to y1, half-widths wb→wt and half-depths db→dt; the hollow runs from yo to yt, walls t thick */
  const MET = { y0: 0.014, y1: 0.232, wb: 0.05, wt: 0.017, db: 0.046, dt: 0.015, yo: 0.062, yt: 0.205, t: 0.0065 };
  const metW = (y: number) => MET.wb + ((MET.wt - MET.wb) * (y - MET.y0)) / (MET.y1 - MET.y0);
  const metD = (y: number) => MET.db + ((MET.dt - MET.db) * (y - MET.y0)) / (MET.y1 - MET.y0);
  const lean = Math.atan2(MET.db - MET.dt, MET.y1 - MET.y0); // how far the front and back faces lean in
  /* a point on the case: side sx and face sz (±1), drawn in from the sides by `inX` and from front/back by `inZ` */
  const metPt = (sx: number, y: number, inX: number, sz: number, inZ = 0) => V(sx * (metW(y) - inX), y, sz * (metD(y) - inZ));
  /* flat-shaded convex polygons, each wound to face along `out`; wood grain runs up every face */
  const faceted = (faces: [THREE.Vector3[], THREE.Vector3][]) => {
    const pos: number[] = [];
    const uv: number[] = [];
    faces.forEach(([pts, out]) => {
      const n = new THREE.Vector3();
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        n.x += (a.y - b.y) * (a.z + b.z);
        n.y += (a.z - b.z) * (a.x + b.x);
        n.z += (a.x - b.x) * (a.y + b.y);
      });
      const p = n.dot(out) < 0 ? [...pts].reverse() : pts;
      const sideways = Math.abs(out.x) > Math.abs(out.z);
      for (let i = 1; i < p.length - 1; i += 1) {
        [p[0], p[i], p[i + 1]].forEach((v) => {
          pos.push(v.x, v.y, v.z);
          uv.push((sideways ? v.z : v.x) / 0.1 + 0.5, v.y / 0.24);
        });
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  };
  {
    const { y0, y1, yo, yt, t } = MET;
    const [up, down, front, back] = [V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)];
    const caseFaces: [THREE.Vector3[], THREE.Vector3][] = [
      [[metPt(-1, y0, 0, -1), metPt(1, y0, 0, -1), metPt(1, y0, 0, 1), metPt(-1, y0, 0, 1)], down],
      [[metPt(-1, y1, 0, -1), metPt(1, y1, 0, -1), metPt(1, y1, 0, 1), metPt(-1, y1, 0, 1)], up],
      [[metPt(-1, y0, 0, -1), metPt(1, y0, 0, -1), metPt(1, y1, 0, -1), metPt(-1, y1, 0, -1)], back],
      ...[-1, 1].map((s): [THREE.Vector3[], THREE.Vector3] => [
        [metPt(s, y0, 0, -1), metPt(s, y0, 0, 1), metPt(s, y1, 0, 1), metPt(s, y1, 0, -1)],
        V(s, 0, 0),
      ]),
      /* the front: the foot below the opening, the head above it, and the two side walls' edges between */
      [[metPt(-1, y0, 0, 1), metPt(1, y0, 0, 1), metPt(1, yo, 0, 1), metPt(1, yo, t, 1), metPt(-1, yo, t, 1), metPt(-1, yo, 0, 1)], front],
      [[metPt(-1, y1, 0, 1), metPt(-1, yt, 0, 1), metPt(-1, yt, t, 1), metPt(1, yt, t, 1), metPt(1, yt, 0, 1), metPt(1, y1, 0, 1)], front],
      ...[-1, 1].map((s): [THREE.Vector3[], THREE.Vector3] => [
        [metPt(s, yo, 0, 1), metPt(s, yo, t, 1), metPt(s, yt, t, 1), metPt(s, yt, 0, 1)],
        front,
      ]),
    ];
    /* the hollow's faces look inward */
    const hollowFaces: [THREE.Vector3[], THREE.Vector3][] = [
      [[metPt(-1, yo, t, -1, t), metPt(1, yo, t, -1, t), metPt(1, yo, t, 1), metPt(-1, yo, t, 1)], up],
      [[metPt(-1, yt, t, -1, t), metPt(1, yt, t, -1, t), metPt(1, yt, t, 1), metPt(-1, yt, t, 1)], down],
      [[metPt(-1, yo, t, -1, t), metPt(1, yo, t, -1, t), metPt(1, yt, t, -1, t), metPt(-1, yt, t, -1, t)], front],
      ...[-1, 1].map((s): [THREE.Vector3[], THREE.Vector3] => [
        [metPt(s, yo, t, -1, t), metPt(s, yo, t, 1), metPt(s, yt, t, 1), metPt(s, yt, t, -1, t)],
        V(-s, 0, 0),
      ]),
    ];
    const hollowWood = new THREE.MeshPhongMaterial({ color: 0x241a13, specular: 0x111111, shininess: 10 });
    hollowWood.polygonOffset = true;
    hollowWood.polygonOffsetFactor = 1;
    hollowWood.polygonOffsetUnits = 1;
    const metCase = mesh(faceted(caseFaces), walnut, { part: 'socials', edges: 'dark', threshold: 20 });
    const hollow = mesh(faceted(hollowFaces), hollowWood, { part: 'socials' });
    const foot = mesh(new THREE.BoxGeometry(0.114, y0, 0.108), walnut, { part: 'socials', edges: 'dark' });
    foot.position.y = y0 / 2;
    const cap = mesh(new THREE.BoxGeometry(0.042, 0.006, 0.038), walnut, { part: 'socials', edges: 'dark' });
    cap.position.y = y1 + 0.003;
    metronome.add(metCase, hollow, foot, cap);
    /* the scale, flat on the back wall of the hollow */
    const sTop = yt - 0.01;
    const sBottom = yo + 0.012;
    const sMid = (sTop + sBottom) / 2;
    const scale = mesh(
      new THREE.PlaneGeometry(0.02, (sTop - sBottom) / Math.cos(lean)),
      new THREE.MeshLambertMaterial({ map: scaleTexture() }),
      { part: 'socials', shadow: false },
    );
    scale.position.set(0, sMid, -(metD(sMid) - t) + 0.0006);
    scale.rotation.x = lean;
    metronome.add(scale);
    /* the winding key */
    const keyY = 0.036;
    const keyShaft = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.01, 10), brass, { part: 'socials' });
    keyShaft.rotation.z = Math.PI / 2;
    keyShaft.position.set(metW(keyY) + 0.004, keyY, 0);
    const keyWing = mesh(new THREE.BoxGeometry(0.0025, 0.014, 0.02), brass, { part: 'socials', edges: 'dark' });
    keyWing.position.set(metW(keyY) + 0.0095, keyY, 0);
    metronome.add(keyShaft, keyWing);
  }
  /* the pendulum pivots just above the foot, a few millimetres in front of the opening and leaning back with the
     case, so at the ends of its swing the rod passes over the side walls rather than through them */
  const PIVOT_Y = MET.yo + 0.008;
  const rodTilt = new THREE.Group();
  rodTilt.position.set(0, PIVOT_Y, metD(PIVOT_Y) + 0.004);
  rodTilt.rotation.x = -lean;
  const swing = new THREE.Group();
  rodTilt.add(swing);
  const rod = mesh(new THREE.BoxGeometry(0.0035, 0.154, 0.0025), brass, { part: 'socials' });
  rod.position.y = 0.073;
  /* a dark band just behind the rod, a little wider than it, so where the rod crosses the light scale it keeps a dark
     edge either side instead of melting into it (over the dark hollow it simply disappears). Stage only */
  const rodShade = new THREE.Mesh(new THREE.BoxGeometry(0.0085, 0.154, 0.0006), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  rodShade.position.set(0, 0.073, -0.0018);
  rodShade.userData.stageOnly = true;
  swing.add(rodShade);
  /* a squat brass weight, its top edge against 96 on the scale behind: a square frustum, `top` and `bottom` to its
     corners, `h` tall, half as deep as it is wide, standing a little proud of the rod */
  const WEIGHT = { top: 0.0128, bottom: 0.018, h: 0.02, z: 0.0045 };
  const weightGeo = new THREE.CylinderGeometry(WEIGHT.top, WEIGHT.bottom, WEIGHT.h, 4).rotateY(Math.PI / 4).scale(1, 1, 0.5);
  const weight = mesh(weightGeo, brass, { part: 'socials', edges: 'dark', threshold: 20 });
  const at96 = MET.yt - 0.01 - TEMPO_AT(96) * (MET.yt - MET.yo - 0.022);
  weight.position.set(0, (at96 - PIVOT_Y) / Math.cos(lean) - WEIGHT.h / 2, WEIGHT.z);
  swing.add(rod, weight);
  /* the socials' marks on the weight's front face, which leans back a little as the weight narrows upward; each
     waits unseen until its link is pointed at, then comes up through the dots */
  const faceZ = (y: number) =>
    ((WEIGHT.bottom + ((WEIGHT.top - WEIGHT.bottom) * (y + WEIGHT.h / 2)) / WEIGHT.h) / Math.SQRT2) * 0.5;
  const MARK = WEIGHT.h * 0.8;
  const marks = (['email', 'linkedin', 'github'] as SocialKind[]).map((kind) => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1a191c,
      alphaMap: socialTexture(kind),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(MARK, MARK), mat);
    m.position.set(0, 0, faceZ(0) + 0.0003);
    m.rotation.x = -Math.atan2(faceZ(-WEIGHT.h / 2) - faceZ(WEIGHT.h / 2), WEIGHT.h);
    m.castShadow = false;
    m.visible = false;
    m.userData.colourToo = true;
    weight.add(m);
    return { kind, m, mat, amt: 0 };
  });
  let socialHot: SocialKind | null = null;
  let pendulumRest = 0; // 0 = ticking, 1 = settled at the centre while a mark is up
  const hub = mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 14), brass, { part: 'socials' });
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.003;
  rodTilt.add(hub);
  metronome.add(rodTilt);
  piano.add(metronome);

  /* a little carved wooden pig on the treble end of the case, hugging an orange, sitting on a slice of log: knife
     cuts everywhere, so it's all flat facets, painted pink at the ears, snout, paws and feet. No label: it's there to
     be found. Pointed at, it can be picked up close and turned round */
  const pig = new THREE.Group();
  pig.position.set(0.58, 0.945, -0.13);
  pig.rotation.y = -0.35;
  /* the pig itself, which turns; the log it sits on stays put */
  const pigBody = new THREE.Group();
  pig.add(pigBody);
  /* each colour as itself on the stage (the dots take its brightness) and carved-flat in colour */
  const carved = (hex: number) => {
    const m = new THREE.MeshLambertMaterial({ color: hex, flatShading: true });
    m.userData.colourMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, flatShading: true });
    return m;
  };
  const pigWood = carved(0xf2ad94); // the pig itself: a warm peachy pink, like the real thing
  const pigPink = carved(0xe27a86); // ears, snout, paws and soles, a deeper pink
  const pigBlack = carved(0x161414);
  const orangeSkin = carved(0xf0782a);
  const leafGreen = carved(0x4ba83d);
  /* the log slice: a sawn face with its growth rings, a darker ring of sapwood and a crack or two, and rough bark
     round the edge, both painted once into textures */
  const seeded = (seed: number) => {
    let t = seed;
    return () => {
      t = (t * 16807) % 2147483647;
      return (t - 1) / 2147483646;
    };
  };
  const sawnFace = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    const r = seeded(41);
    const grad = g.createRadialGradient(128, 128, 4, 128, 128, 128);
    grad.addColorStop(0, '#e8cfa6');
    grad.addColorStop(0.75, '#d9b88a');
    grad.addColorStop(0.92, '#c79c6c');
    grad.addColorStop(1, '#7a5233');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    /* growth rings, a little wobbly and uneven */
    for (let k = 4; k < 118; k += 3 + r() * 4) {
      g.strokeStyle = `rgba(120, 80, 45, ${0.18 + r() * 0.25})`;
      g.lineWidth = 0.6 + r() * 1.2;
      g.beginPath();
      const wob = r() * Math.PI * 2;
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.06) {
        const rr = k * (1 + 0.035 * Math.sin(a * 3 + wob) + 0.02 * Math.sin(a * 7 + wob * 2));
        const x = 128 + Math.cos(a) * rr;
        const y = 128 + Math.sin(a) * rr;
        if (a === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    /* the pith, and a few drying cracks out from it */
    g.fillStyle = '#8a5a35';
    g.beginPath();
    g.arc(128, 128, 3, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(70, 42, 22, 0.7)';
    for (let i = 0; i < 3; i += 1) {
      const a = r() * Math.PI * 2;
      g.lineWidth = 1 + r();
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 6, 128 + Math.sin(a) * 6);
      g.lineTo(128 + Math.cos(a + (r() - 0.5) * 0.2) * (40 + r() * 50), 128 + Math.sin(a + (r() - 0.5) * 0.2) * (40 + r() * 50));
      g.stroke();
    }
    /* saw marks: faint straight scratches across the face */
    g.strokeStyle = 'rgba(255, 240, 215, 0.12)';
    g.lineWidth = 1;
    for (let y = 6; y < 256; y += 5 + r() * 4) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y + (r() - 0.5) * 6);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  })();
  const barkSkin = (() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    const r = seeded(42);
    g.fillStyle = '#4e3220';
    g.fillRect(0, 0, 256, 64);
    /* ridges and fissures running up the bark */
    for (let x = 0; x < 256; x += 2 + r() * 5) {
      const light = r() < 0.5;
      g.strokeStyle = light ? `rgba(130, 95, 65, ${0.4 + r() * 0.4})` : `rgba(25, 15, 8, ${0.5 + r() * 0.4})`;
      g.lineWidth = 1 + r() * 2.5;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + (r() - 0.5) * 8, 64);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    return tex;
  })();
  const textured = (map: THREE.Texture) => {
    const m = new THREE.MeshLambertMaterial({ map });
    m.userData.colourMat = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
    return m;
  };
  const logTop = textured(sawnFace);
  const logBark = textured(barkSkin);
  const pigBit = (geo: THREE.BufferGeometry, mat: THREE.MeshLambertMaterial, x: number, y: number, z: number, on: THREE.Group = pigBody) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.colourMat = mat.userData.colourMat;
    m.userData.pig = true;
    pickables.push(m);
    on.add(m);
    return m;
  };
  const lump = (r: number, sx = 1, sy = 1, sz = 1) => new THREE.DodecahedronGeometry(r, 0).scale(sx, sy, sz);
  /* the log: bark round the side, pale rings on top */
  pigBit(new THREE.CylinderGeometry(0.05, 0.053, 0.018, 22), logBark, 0, 0.009, 0, pig);
  pigBit(new THREE.CircleGeometry(0.049, 22).rotateX(-Math.PI / 2), logTop, 0, 0.0182, 0, pig);
  const sit = 0.018; // the log's top: the pig stands on it
  /* body and head, a squat block each */
  pigBit(lump(0.031, 1, 0.95, 0.85), pigWood, 0, sit + 0.029, 0);
  pigBit(lump(0.029, 1.1, 0.88, 0.9), pigWood, 0, sit + 0.067, 0.002);
  /* ears, pink inside */
  [-1, 1].forEach((s) => {
    const ear = pigBit(new THREE.ConeGeometry(0.0095, 0.014, 4), pigWood, s * 0.022, sit + 0.093, -0.002);
    ear.rotation.set(0, Math.PI / 4, -s * 0.45);
    const inner = pigBit(new THREE.BoxGeometry(0.008, 0.008, 0.002), pigPink, s * 0.022, sit + 0.091, 0.0045);
    inner.rotation.z = -s * 0.45;
  });
  /* the snout, nostrils and eyes */
  pigBit(new THREE.CylinderGeometry(0.0115, 0.0125, 0.009, 8).rotateX(Math.PI / 2), pigPink, 0, sit + 0.061, 0.026);
  [-1, 1].forEach((s) => {
    pigBit(new THREE.BoxGeometry(0.002, 0.003, 0.002), pigBlack, s * 0.0038, sit + 0.061, 0.031);
    pigBit(new THREE.BoxGeometry(0.003, 0.0035, 0.003), pigBlack, s * 0.0115, sit + 0.074, 0.0245);
  });
  /* the orange, hugged to its middle, a leaf on top, the paws either side of it */
  const orange = pigBit(new THREE.IcosahedronGeometry(0.0135, 1).scale(1, 1, 0.82), orangeSkin, 0, sit + 0.033, 0.025);
  orange.rotation.y = 0.2;
  pigBit(new THREE.BoxGeometry(0.009, 0.0022, 0.0015), leafGreen, 0, sit + 0.039, 0.036);
  pigBit(new THREE.BoxGeometry(0.0022, 0.009, 0.0015), leafGreen, 0, sit + 0.039, 0.036);
  [-1, 1].forEach((s) => {
    pigBit(lump(0.0085, 0.9, 1.1, 0.9), pigPink, s * 0.0185, sit + 0.034, 0.023);
    /* feet, stuck out in front, pink on the soles */
    pigBit(lump(0.0095, 1, 0.65, 1.25), pigWood, s * 0.017, sit + 0.006, 0.02);
    pigBit(new THREE.BoxGeometry(0.011, 0.007, 0.002), pigPink, s * 0.017, sit + 0.006, 0.0318);
  });
  piano.add(pig);
  let pigVel = 0; // radians a frame, still turning after a spin is let go
  let pigSpunAt = 0;

  /* the bench, a camera, a stack of music — "off the keys". An adjustable concert bench: a thick stitched cushion,
     the height mechanism in the shadow under it, a winding knob at each end, and a lacquered frame on tapered legs.
     The cushion's top stays at 0.535 so the camera and the notebook still sit on it */
  const bench = new THREE.Group();
  bench.position.set(0, 0, 0.66);
  /* a soft sheen, so the light rolls round the cushion's edges and shows how plump it is */
  const upholstery = new THREE.MeshPhongMaterial({ color: 0x222125, specular: 0x5c5c5c, shininess: 14 });
  /* a plump box cushion: rolled edges, sides bowed out a little, the top puffing up to a flat middle where the
     camera and the notebook rest, and piping along the top and bottom seams */
  const CUSHION: CushionShape = {
    w: 0.78,
    h: 0.085,
    d: 0.36,
    corner: 0.035,
    rollTop: 0.024,
    rollBottom: 0.008,
    bulge: 0.004,
    crown: 0.007,
    puff: 0.05,
    piping: 0.0038,
  };
  const seat = mesh(cushionGeometry(CUSHION), upholstery, { part: 'off' });
  seat.position.y = 0.4925;
  (['top', 'bottom'] as const).forEach((edge) => {
    seat.add(mesh(pipingGeometry(CUSHION, edge), upholstery, { part: 'off' }));
    /* on stage, a light line along the outside of each cord stands in for the box's old edges */
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pipingPath(CUSHION, edge, 0.0006)), lightLine);
    line.position.y = edge === 'top' ? 0.0004 : -0.0004;
    seat.add(line);
  });
  bench.add(seat);
  const mechanism = mesh(new THREE.BoxGeometry(0.58, 0.04, 0.22), ebony, { part: 'off' });
  mechanism.position.y = 0.43;
  bench.add(mechanism);
  const benchFrame = mesh(new THREE.BoxGeometry(0.7, 0.07, 0.3), lacquer, { part: 'off', edges: 'light' });
  benchFrame.position.y = 0.375;
  bench.add(benchFrame);
  [-1, 1].forEach((side) => {
    const shaft = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.016, 10), silver, { part: 'off' });
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(side * 0.358, 0.375, 0);
    const knob = mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.022, 20), ebony, { part: 'off', edges: 'light', threshold: 40 });
    knob.rotation.z = Math.PI / 2;
    knob.position.set(side * 0.377, 0.375, 0);
    bench.add(shaft, knob);
  });
  /* square legs that narrow toward the floor; the colour room keeps the taper rather than rounding a plain box */
  const benchLegGeo = new THREE.BoxGeometry(0.048, 0.34, 0.048);
  const benchLegPos = benchLegGeo.attributes.position;
  for (let i = 0; i < benchLegPos.count; i += 1) {
    if (benchLegPos.getY(i) < 0) benchLegPos.setXYZ(i, benchLegPos.getX(i) * 0.75, benchLegPos.getY(i), benchLegPos.getZ(i) * 0.75);
  }
  benchLegGeo.computeVertexNormals();
  ([
    [-0.32, -0.12],
    [0.32, -0.12],
    [-0.32, 0.12],
    [0.32, 0.12],
  ] as [number, number][]).forEach(([x, z]) => {
    const leg = mesh(benchLegGeo, lacquer, { part: 'off', edges: 'light' });
    leg.position.set(x, 0.17, z);
    leg.userData.colourGeo = benchLegGeo;
    bench.add(leg);
  });
  const cam = new THREE.Group();
  cam.position.set(0.2, 0.573, -0.04);
  cam.rotation.y = 0.45;
  /* a rangefinder, built to the same plan as the colour room's: a leatherette body between chrome top and bottom
     plates, the finder windows, a stepped lens with knurled rings and a hood over the glass, and the dials, release
     and lever on top. In two colours the detail comes from bright chrome against black and from edge lines; the
     knurling is the lines drawn between the facets of a ring */
  const camParts: THREE.Mesh[] = [];
  const rf = new THREE.Group();
  rf.position.y = 0.004;
  cam.add(rf);
  const camAdd = (m: THREE.Mesh, x: number, y: number, z: number, parent: THREE.Object3D = rf) => {
    m.position.set(x, y, z);
    parent.add(m);
    camParts.push(m);
    return m;
  };
  const leatherette = new THREE.MeshPhongMaterial({ color: 0x141416, specular: 0x262626, shininess: 10 });
  const camGlass = new THREE.MeshPhongMaterial({ color: 0x06080a, specular: 0xffffff, shininess: 140 });
  const hoodMat = new THREE.MeshPhongMaterial({ color: 0x0c0c0d, specular: 0x777777, shininess: 80, side: THREE.DoubleSide });
  camAdd(mesh(new THREE.BoxGeometry(0.13, 0.058, 0.04), leatherette, { part: 'off', edges: 'light' }), 0, -0.004, 0);
  camAdd(mesh(new THREE.BoxGeometry(0.133, 0.022, 0.043), silver, { part: 'off', edges: 'dark' }), 0, 0.034, 0);
  camAdd(mesh(new THREE.BoxGeometry(0.133, 0.011, 0.043), silver, { part: 'off', edges: 'dark' }), 0, -0.035, 0);
  /* rangefinder and viewfinder windows, and the bright frame-line window between them */
  camAdd(mesh(new THREE.BoxGeometry(0.02, 0.012, 0.004), camGlass, { part: 'off', edges: 'dark' }), -0.045, 0.034, 0.0215);
  camAdd(mesh(new THREE.BoxGeometry(0.016, 0.012, 0.004), camGlass, { part: 'off', edges: 'dark' }), 0.044, 0.034, 0.0215);
  camAdd(mesh(new THREE.BoxGeometry(0.012, 0.008, 0.003), paper, { part: 'off', edges: 'dark' }), 0.024, 0.034, 0.0215);
  /* the lens, front to back along its axis: mount, barrel, knurled focus ring with its tab, aperture scale,
     knurled aperture ring, and an open hood with the glass sitting back inside it */
  const lensG = new THREE.Group();
  lensG.rotation.x = Math.PI / 2;
  lensG.position.set(0, -0.002, 0.02);
  rf.add(lensG);
  const ring = (r0: number, r1: number, h: number, y: number, mat: THREE.Material, edges: 'light' | 'dark', ridges = 0) =>
    camAdd(mesh(new THREE.CylinderGeometry(r0, r1, h, ridges || 32), mat, { part: 'off', edges, threshold: ridges ? 10 : 40 }), 0, y, 0, lensG);
  ring(0.027, 0.027, 0.006, 0.003, silver, 'dark');
  ring(0.024, 0.024, 0.012, 0.012, ebony, 'light');
  ring(0.0255, 0.0255, 0.009, 0.0225, ebony, 'light', 16);
  ring(0.023, 0.023, 0.006, 0.03, silver, 'dark');
  ring(0.024, 0.024, 0.008, 0.037, ebony, 'light', 16);
  camAdd(mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.014, 32, 1, true), hoodMat, { part: 'off', edges: 'light', threshold: 40 }), 0, 0.048, 0, lensG);
  camAdd(mesh(new THREE.BoxGeometry(0.008, 0.005, 0.012), silver, { part: 'off', edges: 'dark' }), 0, 0.022, -0.026, lensG);
  const glass = camAdd(mesh(new THREE.SphereGeometry(0.03, 32, 10, 0, Math.PI * 2, 0, 0.8), camGlass, { part: 'off' }), 0, 0.0325, 0, lensG);
  glass.scale.y = 0.5;
  /* on top: shutter-speed dial, the release in its collar, the film advance lever, the rewind knob, the accessory shoe */
  camAdd(mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.007, 18), silver, { part: 'off', edges: 'dark', threshold: 10 }), 0.033, 0.0485, -0.004);
  camAdd(mesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.006, 20), silver, { part: 'off', edges: 'dark', threshold: 40 }), 0.051, 0.048, 0.008);
  camAdd(mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.004, 12), ebony, { part: 'off' }), 0.051, 0.0525, 0.008);
  const lever = camAdd(mesh(new THREE.BoxGeometry(0.03, 0.003, 0.008), silver, { part: 'off', edges: 'dark' }), 0.05, 0.0485, -0.014);
  lever.rotation.y = 0.5;
  camAdd(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 16), silver, { part: 'off', edges: 'dark', threshold: 10 }), -0.046, 0.05, -0.004);
  camAdd(mesh(new THREE.BoxGeometry(0.02, 0.004, 0.018), silver, { part: 'off', edges: 'dark' }), -0.008, 0.047, -0.002);
  /* strap lugs */
  [-1, 1].forEach((s) => {
    const lug = camAdd(mesh(new THREE.TorusGeometry(0.004, 0.0013, 8, 16), silver, { part: 'off' }), s * 0.0675, 0.026, 0);
    lug.rotation.y = Math.PI / 2;
  });
  /* a little light on top that blinks while you're looking at the bench: the camera still works */
  const tally = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.006, 0.008), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  tally.position.set(0.012, 0.052, 0.012);
  tally.visible = false;
  cam.add(tally);
  camParts.forEach((m) => {
    m.userData.stageOnly = true;
    m.userData.camera = true;
  });
  tally.userData.camera = true;
  tally.userData.part = 'off';
  pickables.push(tally);
  bench.add(cam);
  /* a notebook: a dark cover hinged at the spine over a block of pages, and one loose leaf for turning */
  const coverMat = new THREE.MeshLambertMaterial({ color: 0x2b2a2e });
  const book = new THREE.Group();
  book.position.set(-0.1, 0.535, 0.01);
  book.rotation.y = -0.1;
  const backCover = mesh(new THREE.BoxGeometry(BOOK.w, BOOK.c, BOOK.d), coverMat, { part: 'off', edges: 'light' });
  backCover.position.set(0, BOOK.c / 2, 0);
  const rightBlock = mesh(new THREE.BoxGeometry(BOOK.pw, BOOK.t, BOOK.pd), paper, { part: 'off', edges: 'dark' });
  rightBlock.position.set(SPINE + 0.002 + BOOK.pw / 2, BOOK.c + BOOK.t / 2, 0);
  const flap = new THREE.Group(); // the front cover and the left half of the pages, swinging on the spine
  flap.position.set(SPINE, PAGE_Y, 0);
  const leftBlock = mesh(new THREE.BoxGeometry(BOOK.pw, BOOK.t, BOOK.pd), paper, { part: 'off', edges: 'dark' });
  leftBlock.position.set(0.002 + BOOK.pw / 2, BOOK.t / 2, 0);
  const frontCover = mesh(new THREE.BoxGeometry(BOOK.w, BOOK.c, BOOK.d), coverMat, { part: 'off', edges: 'light' });
  frontCover.position.set(BOOK.w / 2, BOOK.t + BOOK.c / 2, 0);
  /* an EPFL notebook: the wordmark printed on the front cover, painted from the logo's own outlines (in a
     182.4 × 53 box). It's light on the dark cloth on stage, so it reads crisply in the dots, and the colour
     pass prints it in EPFL red. It rides on the cover, so it ends up face down on the bench when the book's open */
  const EPFL_LOGO = [
    'M0 21.6H11.43V9.8H38.34V0H0Z',
    'M0 53H38.34V43.2H11.43V31.4H0Z',
    'M11.43 21.6H36.04V31.4H11.43Z',
    'M86,4.87a16.12,16.12,0,0,0-5.68-3.53A23.76,23.76,0,0,0,71.82,0H48.14V53H59.57V31.4H71.82a23.76,23.76,0,0,0,8.46-1.34A16.12,16.12,0,0,0,86,26.53a13.43,13.43,0,0,0,3.19-5,17.38,17.38,0,0,0,0-11.62A13.52,13.52,0,0,0,86,4.87ZM78,18.73a5.7,5.7,0,0,1-2.26,1.8,11.33,11.33,0,0,1-3.27.85,32,32,0,0,1-3.86.22H59.57V9.8h9.05a32,32,0,0,1,3.86.22,11,11,0,0,1,3.27.86A5.59,5.59,0,0,1,78,12.67a5,5,0,0,1,.86,3A5,5,0,0,1,78,18.73Z',
    'M97.42 21.6H108.85V9.8H135.76V0H97.42Z',
    'M97.42 31.4H108.85V53H97.42Z',
    'M108.85 21.6H133.46V31.4H108.85Z',
    'M155.47 43.2V0H144.04V53H182.38V43.2Z',
  ];
  const LOGO_W = 0.13; // metres across the cover
  const logoPx = 5.5; // canvas pixels per logo unit
  const logoPad = 16;
  const logoCanvas = document.createElement('canvas');
  logoCanvas.width = Math.ceil(182.4 * logoPx + logoPad * 2);
  logoCanvas.height = Math.ceil(53 * logoPx + logoPad * 2);
  const lg = logoCanvas.getContext('2d')!;
  lg.translate(logoPad, logoPad);
  lg.scale(logoPx, logoPx);
  lg.fillStyle = '#fff';
  EPFL_LOGO.forEach((d) => lg.fill(new Path2D(d), 'evenodd'));
  const logoTex = new THREE.CanvasTexture(logoCanvas);
  logoTex.colorSpace = THREE.SRGBColorSpace;
  logoTex.anisotropy = 8;
  const logoGeo = new THREE.PlaneGeometry(
    (logoCanvas.width / logoPx) * (LOGO_W / 182.4),
    (logoCanvas.height / logoPx) * (LOGO_W / 182.4),
  );
  logoGeo.rotateX(-Math.PI / 2); // lying on the cover, its top toward the far edge
  const decal = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const logo = new THREE.Mesh(logoGeo, new THREE.MeshLambertMaterial({ map: logoTex, color: 0xe9e5dc, ...decal }));
  logo.userData.colourMat = new THREE.MeshStandardMaterial({ map: logoTex, color: 0xff0000, roughness: 0.55, ...decal });
  logo.position.set(0.006, BOOK.c / 2 + 0.0003, -0.058);
  logo.receiveShadow = true;
  frontCover.add(logo);
  flap.add(leftBlock, frontCover);
  const leaf = new THREE.Group();
  leaf.position.set(SPINE, PAGE_Y + 0.0008, 0);
  leaf.visible = false;
  const leafGeo = new THREE.PlaneGeometry(BOOK.pw, BOOK.pd, 12, 1);
  leafGeo.rotateX(-Math.PI / 2);
  leafGeo.translate(0.002 + BOOK.pw / 2, 0, 0);
  const leafRest = Float32Array.from(leafGeo.attributes.position.array as Float32Array);
  leaf.add(new THREE.Mesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0xf2efe6, side: THREE.DoubleSide })));
  book.add(backCover, rightBlock, flap, leaf);
  [backCover, rightBlock, leftBlock, frontCover].forEach((m) => (m.userData.book = true));
  /* the camera and the notebook light up on their own when pointed at, so each gets its own copies of the
     materials it shares with the rest of the bench */
  const ownMats = (ms: THREE.Mesh[]) =>
    ms.map((m) => {
      m.material = (m.material as THREE.Material).clone();
      return m.material as THREE.MeshLambertMaterial;
    });
  const thingMats = { camera: ownMats(camParts), book: ownMats([backCover, rightBlock, leftBlock, frontCover]) };
  bench.add(book);
  piano.add(bench);

  /* floor and rug */
  const floorMat = new THREE.MeshLambertMaterial({ color: 0x2a2724 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.stageOnly = true;
  scene.add(floor);
  const rugMat = new THREE.MeshLambertMaterial({ color: 0x46423d });
  const rug = new THREE.Mesh(new THREE.CircleGeometry(2.05, 72), rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.002;
  rug.receiveShadow = true;
  scene.add(rug);

  /* the dandelion: a clock gone to seed on the boards in front of the bench, in the pool of light but out of shot
     until the camera backs right off, when it grows up out of the floor. Blowing it sends its seeds off on a gust
     and the stage gives way to the meadow in colour (see dandelion.ts) */
  const dandelion = createDandelion();
  dandelion.group.position.set(1.0, 0, 0.9);
  dandelion.group.visible = false;
  pickables.push(dandelion.hit);
  scene.add(dandelion.group);
  /* the lead, the stage box and the backline that comes up when the one's plugged into the other (rig.ts) */
  const rig = createRig();
  scene.add(rig.group, rig.light, rig.light.target);
  /* out in the meadow, the bare stalk is the way home: a soft blue halo round its head, slowly breathing, so it
     reads as something to press. It lights the moment the dandelion is blown on the stage, so the glow is there
     through the whole change into colour (on the stage it comes out in dots, a little stronger: uGain) */
  const auraMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uGain: { value: 1 } },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAmt;
      uniform float uGain;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        if (r > 1.0) discard;
        /* clear at its heart so the head still shows */
        float halo = exp(-pow((r - 0.4) / 0.2, 2.0)) * 0.42 * (0.72 + 0.28 * sin(uTime * 1.4));
        gl_FragColor = vec4(0.3, 0.56, 1.0, min(1.0, halo * uGain) * uAmt * smoothstep(1.0, 0.9, r));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), auraMat);
  aura.position.copy(dandelion.stem.getPoint(1));
  aura.castShadow = false;
  aura.receiveShadow = false;
  /* drawn by both passes, as itself */
  aura.userData.colourToo = true;
  dandelion.stalk.add(aura);
  const auraTurn = new THREE.Quaternion();
  const dandHead = new THREE.Vector3();
  [
    [1.9, 1.96],
    [1.62, 1.66],
  ].forEach(([a, b]) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(a, b, 96), new THREE.MeshLambertMaterial({ color: 0x625c55 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    ring.receiveShadow = true;
    ring.userData.stageOnly = true;
    scene.add(ring);
  });

  /* dust in the light */
  const MOTES = 110;
  const moteBase = new Float32Array(MOTES * 3);
  for (let i = 0; i < MOTES; i += 1) {
    moteBase[i * 3] = -1 + Math.random() * 2.6;
    moteBase[i * 3 + 1] = 0.3 + Math.random() * 2.6;
    moteBase[i * 3 + 2] = -1.6 + Math.random() * 2.8;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(moteBase.slice(), 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xbbbbbb, size: 1, sizeAttenuation: false }));
  scene.add(motes);

  /* the colour world (colourRoom.ts) isn't built up front: only the part the stage must already agree with is done
     now (the sun joining the scene, meadow-only things hiding), and the rest is built a slice at a time in idle
     moments once prepareColour() is called after the intro, or all at once if the dandelion is blown first */
  let colourWorld: ColourWorld | null = null;
  const colourRun = buildColourWorld({
    renderer,
    scene,
    piano,
    bench,
    cam,
    metronome,
    dandelion: { stalk: dandelion.stalk, stem: dandelion.stem },
    centre: V(HOME.wide.target.x, 0, HOME.wide.target.z),
    outline: OUTER_PTS,
    legs: [
      [-0.64, -0.1],
      [0.64, -0.1],
      [-0.42, -1.58],
    ],
    stringPositions: stringPts,
    bassStrings: 12,
    inkLine: INK_LINE,
    mats: {
      lacquer,
      lid: lidMat,
      ivory,
      whiteKeys: whiteKeys.material as THREE.Material,
      ebony,
      blackKeys: blackKeys.material as THREE.Material,
      plate: plateMat,
      board: boardMat,
      brass,
      walnut,
      paper,
      silver,
      cover: coverMat,
      name: nameMat,
      rug: rugMat,
      roleBars: roleBars.material as THREE.Material,
    },
    seat,
    lights: { spot, hemi, rim, bounce, house },
  });
  colourRun.next();
  /* once built, its shaders are compiled straight away (in parallel where the browser can), so the first colour frame
     doesn't stall compiling them */
  const precompileColour = (w: ColourWorld) => {
    const keep = renderer.getRenderTarget();
    renderer.setRenderTarget(colourTarget);
    w.enter(camera);
    renderer.compileAsync(scene, camera).catch(() => undefined);
    w.leave();
    renderer.setRenderTarget(keep);
  };
  /* run slices until the budget (ms) is spent; true once the world is ready */
  const stepColour = (budget: number) => {
    if (colourWorld) return true;
    const t0 = performance.now();
    do {
      const r = colourRun.next();
      if (r.done) {
        colourWorld = r.value;
        precompileColour(r.value);
        return true;
      }
    } while (performance.now() - t0 < budget);
    return false;
  };
  let colourPump = 0;
  const idle = (window as Window & { requestIdleCallback?: (cb: (d: { timeRemaining: () => number }) => void, o?: { timeout: number }) => number })
    .requestIdleCallback;
  const pumpColour = () => {
    colourPump = 0;
    if (colourWorld) return;
    if (idle) {
      colourPump = idle.call(window, (d) => {
        stepColour(Math.max(3, Math.min(10, d.timeRemaining() - 1)));
        pumpColour();
      }, { timeout: 400 });
    } else {
      colourPump = window.setTimeout(() => {
        stepColour(6);
        pumpColour();
      }, 30);
    }
  };

  /* ── state ── */
  let W = 1;
  let H = 1;
  let narrow = false;
  let split = 0.5; // see setSplit
  let px = 1.75; // CSS pixels per dither dot
  let hovered: PartId | null = null;
  /* free orbit around the piano: azimuth (around), polar (up/down), distance (zoom) */
  type Orbit = { az: number; pol: number; dist: number };
  const POLAR_MIN = 0.2;
  const POLAR_MAX = 1.42;
  const DIST_MIN = 1.9;
  const distMax = () => (narrow ? 9 : 7.5);
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const orbitTarget = () => (narrow ? HOME.narrow.target : HOME.wide.target);
  const orbitPos = (o: Orbit) => new THREE.Vector3().setFromSphericalCoords(o.dist, o.pol, o.az).add(orbitTarget());
  let orbitDefault: Orbit = { az: 0, pol: 1, dist: 4 };
  let orbit: Orbit = { ...orbitDefault };
  let orbitGoal: Orbit = { ...orbitDefault };
  let orbitReady = false;
  const resetOrbit = () => {
    const h = narrow ? HOME.narrow : HOME.wide;
    const sph = new THREE.Spherical().setFromVector3(h.pos.clone().sub(h.target));
    orbitDefault = { az: sph.theta, pol: sph.phi, dist: sph.radius };
    orbit = { ...orbitDefault };
    orbitGoal = { ...orbitDefault };
    orbitReady = true;
  };
  const pressed = new Map<number, number>(); // midi → 0..1, a brief tap from the pointer
  const keyDepth = new Map<number, number>(); // midi → how far down the key is, 0..1
  const WHITE_AT = new Map(WHITE_KEYS.map((k, i) => [k.midi, i]));
  const BLACK_AT = new Map(BLACK_KEYS.map((k, i) => [k.midi, i]));
  let song: { track: SongTrack; time: () => number } | null = null;
  const songHeld = new Map<number, number>(); // midi → onset of the note holding it down
  const lastOnset = new Map<number, number>();
  let songPedal = false;
  const damperLift = new Float32Array(44);
  const keyTint = new THREE.Color();
  const seamEnds = [V(-WHITE_W * 26, 0.7156, 0.149), V(WHITE_W * 26, 0.7156, 0.149)];
  const seamA = new THREE.Vector3();
  const seamB = new THREE.Vector3();
  let seamsReady = false;
  let metroSong = 0; // 0 = the idle tick, 1 = following the song's beat
  let songAngle = 0;
  const keyRot = new THREE.Matrix4();
  const keyShift = new THREE.Matrix4();

  /* keys pivot at the back, so a pressed key tips: the front drops and the top catches the light differently */
  const keyPose = (black: boolean, x: number, d: number) => {
    const len = black ? 0.092 : 0.148;
    const base = keyBase(black, x);
    mtx.makeTranslation(base.x, base.y - d * 0.002, base.z - len / 2);
    mtx.multiply(keyRot.makeRotationX(d * 0.075));
    return mtx.multiply(keyShift.makeTranslation(0, 0, len / 2));
  };

  const readSong = () => {
    songHeld.clear();
    songPedal = false;
    if (!song) return;
    const t = song.time() + 0.02;
    const { notes, pedal } = song.track;
    for (let i = 0; i < notes.length; i += 1) {
      const [on, off, midi] = notes[i];
      if (on > t) break;
      if (t < Math.max(off, on + 0.09) && on > (songHeld.get(midi) ?? -1)) songHeld.set(midi, on);
    }
    for (let i = 0; i < pedal.length; i += 1) {
      if (pedal[i][0] > t) break;
      if (t < pedal[i][1]) {
        songPedal = true;
        break;
      }
    }
  };
  const PIANO_CENTRE = V(-0.05, 0.95, -0.55);
  const focusNow = { x: 0.5, y: 0.5, r: 0.46, s: 0.3 };
  const behind = { about: false, name: false, work: false, thoughts: false, off: false, socials: false } as Record<PartId, boolean>;
  const sight = new THREE.Raycaster();
  /* what can hide a label: the piano's solid parts only (its outlines are many thousands of segments, and far
     too slow to test against on a phone). Gathered on first use, once everything's built */
  let occluders: THREE.Object3D[] | null = null;
  const sightFrom = new THREE.Matrix4(); // where the camera was at the last check
  let sweep = -1; // which label is being looked at next, while a look round is under way
  let frameNo = 0;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  type View = { pos: THREE.Vector3; target: THREE.Vector3; off: number };
  const homeView = (): View => ({ pos: orbitPos(orbitGoal), target: orbitTarget().clone(), off: 0 });
  /* the name: stand off the bass side, square to the lid's outer face and a touch above it, so the lettering on
     top reads straight and level; far enough back that the whole name fits beside the text. (Any step sideways,
     along the way the name reads, would tip it on screen.) */
  const nameCentre = () => {
    piano.updateMatrixWorld(true);
    return lid.localToWorld(V(NAME_SPOT.x, 0.025, NAME_SPOT.z));
  };
  const nameView = (): View => {
    const centre = nameCentre();
    const turn = lid.getWorldQuaternion(new THREE.Quaternion());
    const face = V(0, 1, 0).applyQuaternion(turn).normalize(); // out of the lid's top
    const d = narrow ? 2.5 : 2.2; // on a phone, near enough that the name reads at a decent size
    const pos = centre.clone().addScaledVector(face, d * 0.95).add(V(0, d * 0.18, 0));
    return { pos, target: centre, off: 1 };
  };
  /* the intro: sand.ts draws it over the canvas. Meanwhile the piano holds still on the overview, lid up and lights
     on, and a few frames in (once textures and shadows have settled) hands over the frame it drew as dots, so the
     sand can land on exactly those */
  let intro: { frames: number; onDots: ((dots: IntroDots | null) => void) | null } | null = null;
  /* the frame just drawn, read back off the canvas, which is the dot grid itself (one pixel per dot) unless the
     room is in colour */
  const readDots = (): IntroDots | null => {
    if (hiRes) return null;
    const gl = renderer.getContext();
    const w = renderer.domElement.width;
    const h = renderer.domElement.height;
    const raw = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    const on = new Uint8Array(w * h);
    let light: [number, number, number] | null = null;
    let dark: [number, number, number] | null = null;
    for (let r = 0; r < h; r += 1) {
      for (let c = 0; c < w; c += 1) {
        const i = (r * w + c) * 4;
        const lit = raw[i] > 128;
        on[(h - 1 - r) * w + c] = lit ? 1 : 0; // GL rows run bottom up
        if (lit && !light) light = [raw[i], raw[i + 1], raw[i + 2]];
        if (!lit && !dark) dark = [raw[i], raw[i + 1], raw[i + 2]];
      }
    }
    return light && dark ? { w, h, on, light, dark } : null;
  };

  const closeView = (p: PartId): View =>
    p === 'name' ? nameView() : { pos: CLOSE[p].pos.clone(), target: CLOSE[p].target.clone(), off: 1 };
  let resting: PartId | null = null;
  const cur: View = homeView();
  /* concert mode: low and close, circling slowly round the piano */
  let concert: { t0: number } | null = null;
  const concertView = (now: number): View => {
    /* it lands front-right of the keys and from there goes all the way round the piano, steadily, once every 90s:
       across the front to the bass side first, then behind and back up the treble side */
    const turn = reduceMotion ? 0 : (((now - (concert?.t0 ?? now)) / 90000) % 1) * Math.PI * 2;
    const az = 0.72 - turn;
    const pol = 1.26;
    const dist = narrow ? 5.3 : 3.05;
    const target = V(-0.08, narrow ? 0.88 : 0.86, -0.3);
    return { pos: new THREE.Vector3().setFromSphericalCoords(dist, pol, az).add(target), target, off: 0 };
  };
  /* the backline up: square on to it from a little above the desk, drifting slowly from side to side */
  let rigOn = false;
  let rigT0 = 0;
  let rigRise = 0; // 0 under the boards .. 1 standing
  let rigDim = 0; // how far the house light has dropped
  let rigLevels: (() => Levels) | null = null;
  const rigQuiet: Levels = { bass: 0, mid: 0, high: 0 };
  const SPOT_FULL = spot.intensity;
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const floorHit = new THREE.Vector3();
  const rigView = (now: number): View => {
    const sway = reduceMotion ? 0 : Math.sin((now - rigT0) / 7000) * 0.14;
    const target = RIG_MID.clone();
    return {
      pos: new THREE.Vector3().setFromSphericalCoords(narrow ? 6.2 : 3.4, 1.4, RIG_TURN + sway).add(target),
      target,
      off: 0,
    };
  };
  let hidden = false;
  /* a straight glide along the lens axis, curving in from wherever the camera was */
  let dolly: {
    p0: THREE.Vector3;
    p1: THREE.Vector3;
    p2: THREE.Vector3;
    aimFrom: THREE.Vector3;
    aim: THREE.Vector3;
    off0: number;
    off1?: number; // the view offset it ends on (0 unless given)
    up?: [THREE.Vector3, THREE.Vector3]; // the camera's up, turning from one to the other as it comes round
    t0: number;
    dur: number;
    done: () => void;
    /* called once, this far through (0..1), for whatever should start before the camera's quite settled */
    near?: { at: number; fn: () => void };
  } | null = null;
  const camSpot = V(0, 0.06, 0);
  let camSpotReady = false;

  /* notebook state: whether the camera is leaning over it, the cover's swing, and page turns in flight */
  let bookMode = false;
  /* the pig, picked up close: front-on, a little from the right and above, near enough that it fills a good part of
     the screen */
  let pigMode = false;
  const pigMid = () => {
    piano.updateMatrixWorld(true);
    return pig.localToWorld(V(0, 0.055, 0));
  };
  const pigView = (): View => {
    const target = pigMid();
    const d = narrow ? 0.62 : 0.4;
    const pos = target.clone().add(V(0.28, 0.32, 1).normalize().multiplyScalar(d));
    return { pos, target, off: 0 };
  };
  let coverAnim: { from: number; to: number; t0: number; dur: number; done?: () => void } | null = null;
  const leafQueue: { from: number; to: number; dur: number; gap: number; done?: () => void }[] = [];
  let leafAnim: { from: number; to: number; t0: number; dur: number; done?: () => void } | null = null;
  let flicksDone = 0;
  let leafCurl = 0;
  const leafCorner = (x: number, y: number, z: number) => leaf.localToWorld(V(x, y, z));
  const bookSpot = V(0, 0.04, 0);
  const pageLocal = (side: 'left' | 'right') => {
    const x0 = side === 'right' ? SPINE + 0.002 : SPINE - 0.002 - BOOK.pw;
    const y = PAGE_Y + 0.0006;
    const z = BOOK.pd / 2;
    return [V(x0, y, -z), V(x0 + BOOK.pw, y, -z), V(x0 + BOOK.pw, y, z), V(x0, y, z)];
  };
  const pageWorld = { left: pageLocal('left'), right: pageLocal('right') };
  let bookReady = false;
  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H];
  };

  /* lean over the open spread, sized so it fits beside the text; on a phone, come down over just the right-hand
     page, nearly square on, until it fills the screen (the list steps aside while it's open) */
  const bookView = (): View => {
    book.updateMatrixWorld(true);
    const centre = book.localToWorld(narrow ? V(SPINE + 0.002 + BOOK.pw / 2, PAGE_Y, 0) : V(SPINE, PAGE_Y, 0));
    const fwd = book.localToWorld(V(0, 0, 1)).sub(book.localToWorld(V(0, 0, 0))).normalize();
    const t = 2 * Math.tan(THREE.MathUtils.degToRad((narrow ? HOME.narrow.fov : HOME.wide.fov) / 2));
    const aspect = W / Math.max(1, H);
    const d = narrow
      ? Math.max(BOOK.pd / (0.86 * t), BOOK.pw / (0.92 * t * aspect))
      : Math.max(0.42 / (0.5 * t * aspect), 0.33 / (0.9 * t));
    const tilt = narrow ? 0.08 : 0.3;
    const pos = centre.clone().addScaledVector(V(0, 1, 0), d * Math.cos(tilt)).addScaledVector(fwd, d * Math.sin(tilt));
    return { pos, target: centre, off: narrow ? 0 : 1 };
  };
  /* the thought's page: the left-hand sheet on the music desk, 0.2 × 0.27, its corners and middle in the world */
  let sheetMode = false;
  let spotNow = 0;
  /* which way is up for the camera: the room's, except while it's coming round to a thought's page, when it turns
     to the page's own up so the page doesn't look tipped on the way in (square on, the two are the same) */
  const WORLD_UP = V(0, 1, 0);
  const camUp = V(0, 1, 0);
  const sheetUp = V(0, 1, 0);
  const SHEET = { x: -0.105, y: 0.16, z: 0.011, w: 0.2, h: 0.27 };
  const sheetPts = [
    V(SHEET.x - SHEET.w / 2, SHEET.y + SHEET.h / 2, SHEET.z),
    V(SHEET.x + SHEET.w / 2, SHEET.y + SHEET.h / 2, SHEET.z),
    V(SHEET.x + SHEET.w / 2, SHEET.y - SHEET.h / 2, SHEET.z),
    V(SHEET.x - SHEET.w / 2, SHEET.y - SHEET.h / 2, SHEET.z),
  ];
  const sheetMid = V(SHEET.x, SHEET.y, SHEET.z);
  const sheetFace = V(0, 0, 1);
  let sheetReady = false;
  const readySheet = () => {
    if (sheetReady) return;
    piano.updateMatrixWorld(true);
    sheetPts.forEach((v) => desk.localToWorld(v));
    desk.localToWorld(sheetMid);
    sheetFace.transformDirection(desk.matrixWorld);
    sheetUp.set(0, 1, 0).transformDirection(desk.matrixWorld);
    sheetReady = true;
  };
  /* how far back to stand so the page fits the screen, in the middle: within its height, and within its width */
  const sheetFit = () => {
    const t = 2 * Math.tan(THREE.MathUtils.degToRad((narrow ? HOME.narrow.fov : HOME.wide.fov) / 2));
    const aspect = W / Math.max(1, H);
    const d = Math.max(SHEET.h / ((narrow ? 0.8 : 0.9) * t), SHEET.w / ((narrow ? 0.94 : 0.92) * t * aspect));
    const h = (H * SHEET.h) / (d * t);
    return { d, w: (h * SHEET.w) / SHEET.h, h };
  };
  /* square on to the page, so it comes out as a plain rectangle and hands over to flat text with nothing moving */
  const sheetView = (): View => {
    readySheet();
    return { pos: sheetMid.clone().addScaledVector(sheetFace, sheetFit().d), target: sheetMid.clone(), off: 0 };
  };
  let tween: {
    from: View;
    to: View;
    a: THREE.Spherical;
    b: THREE.Spherical;
    t0: number;
    dur: number;
    done?: () => void;
  } | null = null;

  const applyCamera = () => {
    camera.position.copy(cur.pos);
    camera.up.copy(camUp);
    camera.lookAt(cur.target);
    camera.fov = narrow ? HOME.narrow.fov : HOME.wide.fov;
    if (cur.off > 0.0001) {
      if (narrow) {
        /* the close-ups were framed for the top half of the screen; when the text takes more than half, widen the
           view to match, and when it takes less, widen it a little too rather than let the part fill the space
           edge to edge. Either way the part is centred in what's left */
        const room = split < 0.5 ? 0.5 / Math.max(0.2, split) : 1 + (split - 0.5) * 1.6; // more room: step back a little, so the part has dark round it
        const k = 1 + (room - 1) * cur.off;
        camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * k));
        camera.setViewOffset(W, H, 0, cur.off * (0.5 - split / 2 + 0.01) * H, W, H);
      }
      else camera.setViewOffset(W, H, cur.off * 0.23 * W, 0, W, H);
    } else {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  };

  const project = (v: THREE.Vector3): ScreenPoint => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, visible: p.z < 1 };
  };

  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const clock = new THREE.Clock();
  let elapsed = 0;
  let raf = 0;

  /* the meadow: how far the colour has spread (0 = all stage, 1 = all meadow), the change in progress, and
     whether the canvas is drawn at full sharpness (only needed once colour is involved) */
  let wave = 0;
  let colourOn = false;
  /* waveAt: how long after the blow the colour starts to come in (held back while the colour world finishes building) */
  let shift: { t0: number; on: boolean; onTurn: (colour: boolean) => void; turned: boolean; waveAt: number } | null = null;
  let hiRes = false;
  /* the dandelion: growth, discovery after returning from a section, and the full gust's flight clock */
  let dandVis = 0;
  let dandHintAt: number | null = null;
  let dandExplored = false;
  let dandReturnAt: number | null = null;
  let dandHeight = 1;
  let dandIdleClock = 0;
  let seedClock = 0;
  const trailPt = new THREE.Vector3();
  /* how wide each seed's streak of colour opens, so they don't all grow in step */
  const BLOOM_SIZE = Array.from({ length: CARRIERS }, (_, k) => 0.6 + ((k * 0.618034) % 1) * 0.75);
  const applySize = () => {
    const lw = Math.max(1, Math.round(W / px));
    const lh = Math.max(1, Math.round(H / px));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const ow = hiRes ? Math.round(W * dpr) : lw;
    const oh = hiRes ? Math.round(H * dpr) : lh;
    renderer.setSize(ow, oh, false);
    target.setSize(lw, lh);
    colourTarget.setSize(hiRes ? ow : 4, hiRes ? oh : 4);
    (ditherMat.uniforms.lowRes.value as THREE.Vector2).set(lw, lh);
    (ditherMat.uniforms.outRes.value as THREE.Vector2).set(ow, oh);
  };
  const setHiRes = (on: boolean) => {
    if (hiRes === on) return;
    hiRes = on;
    nameDots.setFine(on);
    applySize();
  };
  const smooth = THREE.MathUtils.smoothstep;

  const frame = () => {
    const dt = Math.min(0.05, clock.getDelta());
    elapsed += dt;

    /* the metronome ticks at 96 on its own; while the song plays it swings to the song's beat instead,
       reaching the end of each swing exactly on a beat */
    const beats = song?.track.beats;
    metroSong += ((beats ? 1 : 0) - metroSong) * Math.min(1, dt * 3);
    let angle = Math.sin(elapsed * Math.PI * (96 / 60)) * 0.42;
    if (beats && beats.length > 1 && song) {
      const t = song.time();
      let k = 0;
      while (k < beats.length - 2 && beats[k + 1] <= t) k += 1;
      const span = beats[k + 1] - beats[k];
      const phase = k + (t - beats[k]) / span; // may run below 0 or past the end: the last spacing carries on
      songAngle = Math.cos(Math.PI * phase) * 0.42;
    }
    angle += (songAngle - angle) * metroSong; // eases in when the song starts and back out when it stops
    /* pointing at a social link settles it, so the mark on the weight can be read */
    pendulumRest += ((socialHot ? 1 : 0) - pendulumRest) * Math.min(1, dt * 4);
    angle *= 1 - pendulumRest;
    swing.rotation.z = angle;
    /* the pig, still turning a little after it's let go */
    if (pigVel !== 0 && performance.now() - pigSpunAt > 60) {
      pigBody.rotation.y += pigVel * dt * 60;
      pigVel *= Math.pow(0.93, dt * 60);
      if (Math.abs(pigVel) < 0.0004) pigVel = 0;
    }
    /* the marks: the one pointed at comes up once any other has nearly gone */
    const clearOf = (kind: SocialKind) => marks.every((k) => k.kind === kind || k.amt < 0.15);
    marks.forEach((k) => {
      const want = k.kind === socialHot && clearOf(k.kind) ? 1 : 0;
      if (k.amt === want) return;
      k.amt += (want - k.amt) * Math.min(1, dt * (want ? 9 : 14));
      if (Math.abs(want - k.amt) < 0.01) k.amt = want;
      k.mat.opacity = k.amt;
      k.m.visible = k.amt > 0;
    });

    const pos = moteGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < MOTES; i += 1) {
      pos.setXYZ(
        i,
        moteBase[i * 3] + Math.sin(elapsed * 0.15 + i) * 0.12,
        moteBase[i * 3 + 1] + Math.sin(elapsed * 0.11 + i * 1.7) * 0.18,
        moteBase[i * 3 + 2] + Math.cos(elapsed * 0.13 + i * 0.7) * 0.12,
      );
    }
    pos.needsUpdate = true;

    /* keys: the song holds them down; a pointer tap dips them briefly */
    readSong();
    if (songHeld.size || pressed.size || keyDepth.size) {
      let moved = false;
      for (let i = 0; i < KEYS.length; i += 1) {
        const { midi, black, x } = KEYS[i];
        const tap = pressed.get(midi) ?? 0;
        if (tap) {
          const next = tap - dt * 5;
          if (next <= 0) pressed.delete(midi);
          else pressed.set(midi, next);
        }
        const onset = songHeld.get(midi);
        let d = keyDepth.get(midi) ?? 0;
        if (onset !== undefined && onset !== lastOnset.get(midi)) {
          lastOnset.set(midi, onset);
          d = Math.min(d, 0.25); // struck again: let it come up and go down anew
        }
        const target = Math.max(onset !== undefined ? 1 : 0, tap);
        if (target === d && !keyDepth.has(midi)) continue;
        let next = d + (target - d) * Math.min(1, dt * (target > d ? 45 : 16));
        if (Math.abs(target - next) < 0.003) next = target;
        if (next === (keyDepth.get(midi) ?? 0)) continue;
        if (next === 0) keyDepth.delete(midi);
        else keyDepth.set(midi, next);
        const at = black ? BLACK_AT.get(midi) : WHITE_AT.get(midi);
        if (at === undefined) continue;
        if (black) blackKeys.setMatrixAt(at, keyPose(true, x, next));
        else {
          whiteKeys.setMatrixAt(at, keyPose(false, x, next));
          whiteKeys.setColorAt(at, keyTint.lerpColors(IVORY, PRESSED_WHITE, next));
        }
        moved = true;
      }
      if (moved) {
        whiteKeys.instanceMatrix.needsUpdate = true;
        blackKeys.instanceMatrix.needsUpdate = true;
        if (whiteKeys.instanceColor) whiteKeys.instanceColor.needsUpdate = true;
      }
    }

    /* dampers lift off the strings with the sustain pedal, or above a held note */
    let dampersMoved = false;
    for (let i = 0; i < 44; i += 1) {
      let want = songPedal ? 1 : 0;
      if (!want && songHeld.size) {
        const lo = 21 + Math.floor((i * 68) / 44);
        const hi = 21 + Math.floor(((i + 1) * 68) / 44);
        for (let m = lo; m < hi && !want; m += 1) if (songHeld.has(m)) want = 1;
      }
      const cur = damperLift[i];
      if (cur === want) continue;
      let next = cur + (want - cur) * Math.min(1, dt * (want > cur ? 30 : 12));
      if (Math.abs(want - next) < 0.01) next = want;
      damperLift[i] = next;
      dampers.setMatrixAt(i, mtx.makeTranslation(-0.38 + i * 0.0232, 0.875 + next * 0.016, -0.37));
      dampersMoved = true;
    }
    if (dampersMoved) dampers.instanceMatrix.needsUpdate = true;

    /* the role strings: the one pointed at shivers and the rest of the bed steps back; let go, and it rings out */
    let rolesMoved = false;
    let rolesTinted = false;
    roles.forEach((r, n) => {
      /* only the string being pointed at stays lit; the other roles step back with the rest of the bed */
      const glowWant = roleHot === null || roleHot === n ? 1 : 0;
      if (r.glow !== glowWant) {
        r.glow += (glowWant - r.glow) * Math.min(1, dt * 8);
        if (Math.abs(glowWant - r.glow) < 0.01) r.glow = glowWant;
        tintRole(n);
        rolesTinted = true;
      }
      const want = roleHot === n ? 1 : 0;
      if (want === 0 && r.energy === 0) return;
      r.energy += (want - r.energy) * Math.min(1, dt * (want > r.energy ? 14 : 2.4));
      if (want === 0 && r.energy < 0.004) r.energy = 0;
      placeRole(n, elapsed);
      rolesMoved = true;
    });
    if (rolesMoved) roleBars.instanceMatrix.needsUpdate = true;
    if (rolesTinted && roleBars.instanceColor) roleBars.instanceColor.needsUpdate = true;
    stringMat.color.lerp(roleHot === null ? STRING_LIT : STRING_DIM, Math.min(1, dt * 8));
    const dimWant = roleHot === null ? 0 : 1;
    if (boardDim !== dimWant) {
      boardDim += (dimWant - boardDim) * Math.min(1, dt * 8);
      if (Math.abs(dimWant - boardDim) < 0.01) boardDim = dimWant;
      benchDim.forEach(({ mat, base, spec }) => {
        mat.color.copy(base).multiplyScalar(1 - 0.68 * boardDim);
        if (spec) mat.specular.copy(spec).multiplyScalar(1 - 0.85 * boardDim);
      });
    }

    tally.visible = resting === 'off' && !bookMode && !dolly && !hidden && Math.floor(elapsed * 1.6) % 2 === 0;

    /* the notebook: the cover swinging on its spine, then any page turns queued up behind it */
    const now = performance.now();
    if (nameDots.step(now)) {
      nameTex.needsUpdate = true;
      if (hiRes) nameFineTex.needsUpdate = true;
    }

    if (coverAnim && now >= coverAnim.t0) {
      const p = Math.min(1, (now - coverAnim.t0) / coverAnim.dur);
      flap.rotation.z = coverAnim.from + (coverAnim.to - coverAnim.from) * ease(p);
      if (p >= 1) {
        const { done } = coverAnim;
        coverAnim = null;
        done?.();
      }
    }
    if (!leafAnim && leafQueue.length) {
      const next = leafQueue.shift()!;
      leafAnim = { from: next.from, to: next.to, t0: now + next.gap, dur: next.dur, done: next.done };
    }
    if (leafAnim && now >= leafAnim.t0) {
      const p = Math.min(1, (now - leafAnim.t0) / leafAnim.dur);
      const e = ease(p);
      leaf.rotation.z = leafAnim.from + (leafAnim.to - leafAnim.from) * e;
      leafCurl = Math.sin(Math.PI * e) * 0.045;
      /* the free edge lifts and trails a little as the page goes over */
      const pos = leafGeo.attributes.position as THREE.BufferAttribute;
      const curl = Math.sin(Math.PI * e) * 0.045;
      for (let i = 0; i < pos.count; i += 1) {
        const u = leafRest[i * 3] / (BOOK.pw + 0.002);
        pos.setY(i, curl * u * u);
      }
      pos.needsUpdate = true;
      if (p >= 1) {
        const { done } = leafAnim;
        leafAnim = null;
        flicksDone += 1;
        done?.();
      }
    }
    if (dolly) {
      const p = Math.min(1, (performance.now() - dolly.t0) / dolly.dur);
      const e = ease(p);
      const u = 1 - e;
      cur.pos.set(0, 0, 0).addScaledVector(dolly.p0, u * u).addScaledVector(dolly.p1, 2 * u * e).addScaledVector(dolly.p2, e * e);
      const aimT = Math.min(1, e * 1.6);
      cur.target.lerpVectors(dolly.aimFrom, dolly.aim, aimT);
      cur.off = dolly.off0 + ((dolly.off1 ?? 0) - dolly.off0) * aimT;
      if (dolly.up) camUp.lerpVectors(dolly.up[0], dolly.up[1], aimT).normalize();
      if (dolly.near && p >= dolly.near.at) {
        const { fn } = dolly.near;
        dolly.near = undefined;
        fn();
      }
      if (p >= 1) {
        const { done } = dolly;
        dolly = null;
        done();
      }
    }
    if (tween) {
      const p = Math.min(1, (performance.now() - tween.t0) / tween.dur);
      const e = ease(p);
      /* swing around the target rather than cutting straight through the piano */
      cur.target.lerpVectors(tween.from.target, tween.to.target, e);
      const { a, b } = tween;
      cur.pos
        .setFromSphericalCoords(
          a.radius + (b.radius - a.radius) * e,
          a.phi + (b.phi - a.phi) * e,
          a.theta + wrap(b.theta - a.theta) * e,
        )
        .add(cur.target);
      cur.off = tween.from.off + (tween.to.off - tween.from.off) * e;
      if (p >= 1) {
        const done = tween.done;
        tween = null;
        done?.();
      }
    }
    if (!tween && concert) {
      const v = concertView(now);
      cur.pos.copy(v.pos);
      cur.target.copy(v.target);
      cur.off = 0;
    }
    if (!tween && rigOn) {
      const v = rigView(now);
      cur.pos.copy(v.pos);
      cur.target.copy(v.target);
      cur.off = 0;
    }
    if (!tween && resting === null && !intro && !concert && !rigOn && !pigMode) {
      const k = reduceMotion ? 1 : 0.18;
      orbit.az += (orbitGoal.az - orbit.az) * k;
      orbit.pol += (orbitGoal.pol - orbit.pol) * k;
      orbit.dist += (orbitGoal.dist - orbit.dist) * k;
      cur.pos.copy(orbitPos(orbit));
      cur.target.copy(orbitTarget());
    }
    applyCamera();
    const camDist = camera.position.distanceTo(orbitTarget());
    const fog = scene.fog as THREE.Fog;
    fog.near = camDist + 0.8;
    fog.far = camDist + 5.5;

    /* Before exploring, zooming out reveals the flower. After returning from a section it also grows at the
       home distance. Keep it out of overhead views; in the meadow the bare stalk stays up wherever we go. */
    const tNow = performance.now();
    const free = !tween && resting === null && !intro && !concert && !rigOn && !rigRise && !bookMode;
    const dandWant =
      colourOn || shift ? 1 : free ? (dandExplored ? 1 : smooth(orbit.dist, distMax() * 0.84, distMax() * 0.97)) * smooth(orbit.pol, 0.7, 0.9) : 0;
    dandVis += (dandWant - dandVis) * (reduceMotion ? 1 : Math.min(1, dt * (dandWant > dandVis ? 1.7 : 3)));
    dandHeight += ((dandExplored ? 1.2 : 1) - dandHeight) * (reduceMotion ? 1 : Math.min(1, dt * 1.7));
    if (dandVis > 0.6 && dandHintAt === null) dandHintAt = tNow;
    /* the first time it comes up, a breeze runs through it as it opens; after that a gentler one every few seconds
       while it stands on the stage, so the eye catches it moving and goes to it */
    let shiver = dandHintAt !== null && !reduceMotion ? Math.exp(-(tNow - dandHintAt) / 700) : 0;
    if (dandHintAt !== null && !reduceMotion && !colourOn && !shift) {
      const since = (tNow - dandHintAt) % 5200;
      shiver = Math.max(shiver, 0.55 * Math.exp(-since / 600) * dandVis);
      if (dandReturnAt !== null) shiver = Math.max(shiver, Math.exp(-(tNow - dandReturnAt) / 1100) * dandVis);
    }

    let flick = 1;
    if (shift) {
      const e = tNow - shift.t0;
      if (shift.on) {
        /* the gust takes the seeds, and the colour comes in behind them */
        shiver = Math.max(shiver, Math.exp(-e / 450));
        seedClock = Math.min(FLIGHT_END, e / 1000);
        /* blown before the meadow was ready: the seeds go anyway, and the colour waits for the last slices */
        if (!colourWorld && !stepColour(24)) shift.waveAt = Math.max(shift.waveAt, e);
        const w = Math.min(1, Math.max(0, (e - shift.waveAt) / 2900));
        wave = w * w * (3 - 2 * w);
        if (!shift.turned && e > shift.waveAt + 1350) {
          shift.turned = true;
          shift.onTurn(true);
        }
        if (w >= 1 && seedClock >= FLIGHT_END) shift = null;
      } else {
        if (!shift.turned) {
          shift.turned = true;
          shift.onTurn(false);
        }
        /* the seeds come back in on the wind as the colour drains away, and settle on the head as it goes */
        const w = Math.min(1, Math.max(0, (e - 200) / 1400));
        const back = w * w * (3 - 2 * w);
        wave = 1 - back;
        seedClock = FLIGHT_BACK * (1 - back);
        if (w >= 1) shiver = Math.max(shiver, Math.exp(-(e - 1600) / 400));
        if (e >= 2100) {
          shift = null;
          setHiRes(false);
        }
      }
    } else seedClock = colourOn ? FLIGHT_END : 0;
    const idleSeeds = free && dandVis > 0.95 && !colourOn && !shift && !reduceMotion;
    dandIdleClock = idleSeeds ? dandIdleClock + dt : 0;
    // Leave a pause between seeds; each drifts out and fades before the next one lets go.
    const idleFlight = idleSeeds ? Math.max(0, (dandIdleClock % 9) - 3.5) : 0;
    dandelion.update(reduceMotion ? 0 : tNow / 1000, dandVis, seedClock, reduceMotion ? 0 : shiver, idleFlight, dandHeight);
    /* the halo: on the stage, a fainter one breathing round the head once it's grown, so it reads as something to
       press; full the moment the dandelion's blown, and through the change into colour */
    const auraU = auraMat.uniforms;
    const auraWant = colourOn ? 1 : 0.6 * smooth(dandVis, 0.7, 1);
    auraU.uAmt.value += (auraWant - auraU.uAmt.value) * Math.min(1, dt * (auraWant ? 5 : 8));
    auraU.uTime.value = reduceMotion ? 0 : tNow / 1000;
    if (auraU.uAmt.value > 0.001) {
      dandelion.stalk.getWorldQuaternion(auraTurn).invert();
      aura.quaternion.copy(auraTurn).multiply(camera.quaternion);
    }
    /* the streaks of colour ride on the seeds: where each carrier is on screen now and where it was 0.6 and 1.3
       seconds ago, and how wide its streak has opened (they stay slim; the colour seeps out from them in the
       shader) */
    if (shift || (wave > 0 && wave < 1)) {
      const heads = ditherMat.uniforms.bloomHead.value as THREE.Vector3[];
      const tails = ditherMat.uniforms.bloomTail.value as THREE.Vector4[];
      const open = 0.016 * smooth(wave, 0, 0.12) + 0.06 * wave * wave;
      const onScreen = (k: number, back: number) => {
        dandelion.carrierAt(k, Math.max(0, seedClock - back), trailPt).project(camera);
        return trailPt.z < 1;
      };
      for (let k = 0; k < CARRIERS; k += 1) {
        const seen = onScreen(k, 0);
        heads[k].set((trailPt.x + 1) / 2, (trailPt.y + 1) / 2, seen ? BLOOM_SIZE[k] * open : 0);
        const tail = tails[k];
        tail.set(heads[k].x, heads[k].y, heads[k].x, heads[k].y);
        if (onScreen(k, 0.6)) tail.setX((trailPt.x + 1) / 2).setY((trailPt.y + 1) / 2);
        if (onScreen(k, 1.3)) tail.setZ((trailPt.x + 1) / 2).setW((trailPt.y + 1) / 2);
      }
    }
    ditherMat.uniforms.bloomTime.value = (tNow / 1000) % 600;
    ditherMat.uniforms.flick.value = flick;
    ditherMat.uniforms.wave.value = wave;
    ditherMat.uniforms.grainSeed.value = (frameNo % 97) * 13.7;

    /* the backline: the house light drops first, then it comes up (after a beat) under its own; going, it sinks
       first and the house light comes back as it goes under */
    const rigWas = rigRise;
    if (rigOn && now - rigT0 > 450) rigRise = Math.min(1, rigRise + (reduceMotion ? 1 : dt / 2.1));
    if (!rigOn) rigRise = Math.max(0, rigRise - (reduceMotion ? 1 : dt / 1.2));
    rigDim += ((rigOn ? 1 : rigRise) - rigDim) * (reduceMotion ? 1 : Math.min(1, dt * 3));
    if (rigDim < 0.001) rigDim = 0;
    if (rigDim > 0 || rigWas > 0) spot.intensity = SPOT_FULL * (1 - 0.8 * rigDim);
    rig.update(now, rigRise, rigOn && rigLevels ? rigLevels() : rigQuiet);

    const goal = rigOn || rigRise > 0
      ? { pt: RIG_MID, r: 0.5, s: 0.45 }
      : sheetMode
      ? { pt: sheetMid, r: 0.6, s: 0.2 }
      : pigMode
      ? { pt: pigMid(), r: 0.4, s: 0.5 }
      : resting
      ? { pt: resting === 'name' ? nameCentre() : ANCHORS[resting], r: 0.34, s: 0.62 }
      : hovered
        ? { pt: ANCHORS[hovered], r: 0.22, s: 0.42 }
        : { pt: PIANO_CENTRE, r: 0.46, s: 0.3 };
    const fp = goal.pt.clone().project(camera);
    const k = reduceMotion ? 1 : 0.09;
    focusNow.x += ((fp.x + 1) / 2 - focusNow.x) * k;
    focusNow.y += ((fp.y + 1) / 2 - focusNow.y) * k;
    focusNow.r += (goal.r - focusNow.r) * k;
    focusNow.s += (goal.s - focusNow.s) * k;
    const u = ditherMat.uniforms;
    (u.focus.value as THREE.Vector2).set(focusNow.x, focusNow.y);
    u.focusRadius.value = focusNow.r;
    u.focusStrength.value = focusNow.s;
    u.aspect.value = W / H;
    u.quiet.value = cur.off;
    u.quietAxis.value = narrow ? 1 : 0;
    u.quietEdge.value = 1 - split;
    /* a thought's page: the light narrows to just the page, following it in as the camera comes up to it */
    spotNow += ((sheetMode ? 1 : 0) - spotNow) * (reduceMotion ? 1 : Math.min(1, dt * 2.6));
    u.spot.value = spotNow;
    if (spotNow > 0.001) {
      readySheet();
      const c = sheetMid.clone().project(camera);
      const corners = u.spotQuad.value as THREE.Vector2[];
      sheetPts.forEach((v, i) => {
        const q = v.clone().project(camera);
        corners[i].set(((q.x + 1) / 2) * (W / H), (q.y + 1) / 2);
      });
      (u.focus.value as THREE.Vector2).set((c.x + 1) / 2, (c.y + 1) / 2);
    }

    renderer.setRenderTarget(target);
    /* a one-dot seam only helps once a white key is a few dots wide; any narrower and it just stripes the keyboard */
    if (!seamsReady) {
      piano.updateMatrixWorld(true);
      seamEnds.forEach((v) => piano.localToWorld(v));
      seamsReady = true;
    }
    seamA.copy(seamEnds[0]).project(camera);
    seamB.copy(seamEnds[1]).project(camera);
    const keyDots = Math.hypot(((seamA.x - seamB.x) / 2) * target.width, ((seamA.y - seamB.y) / 2) * target.height) / WHITE_KEYS.length;
    seams.visible = keyDots >= 2.7;

    /* how many dots apart the staff lines are right now, and so how dark the score should be */
    if (!pageEndsReady) {
      desk.updateMatrixWorld(true);
      desk.localToWorld(pageTop);
      desk.localToWorld(pageFoot);
      pageEndsReady = true;
    }
    seamA.copy(pageTop).project(camera);
    seamB.copy(pageFoot).project(camera);
    const pageDots = Math.hypot(((seamA.x - seamB.x) / 2) * target.width, ((seamA.y - seamB.y) / 2) * target.height);
    const lineDots = (pageDots * 0.0028) / 0.27;
    INK_LINE.color.lerpColors(INK_FAR, INK_NEAR, Math.min(1, Math.max(0, (lineDots - 0.45) / 1.1)));

    if (lightShadows) renderer.shadowMap.needsUpdate = frameNo % 2 === 0;
    if (!hidden) {
      auraMat.uniforms.uGain.value = 2.2;
      if (wave < 1) renderer.render(scene, camera);
      auraMat.uniforms.uGain.value = 1;
      if (wave > 0 && colourWorld) {
        const keepLine = INK_LINE.color.clone();
        INK_LINE.color.copy(INK_NEAR);
        colourWorld.enter(camera);
        renderer.setRenderTarget(colourTarget);
        renderer.render(scene, camera);
        colourWorld.leave();
        INK_LINE.color.copy(keepLine);
      }
      renderer.setRenderTarget(null);
      renderer.render(post, postCam);
      if (intro?.onDots && (intro.frames -= 1) <= 0) {
        const hand = intro.onDots;
        intro.onDots = null;
        hand(readDots());
      }
    }

    const points = {} as Record<PartId, ScreenPoint>;
    PART_IDS.forEach((id) => {
      points[id] = project(ANCHORS[id]);
    });
    frameNo += 1;
    /* when the camera has moved since the last look, every label is looked at again, one a frame: a line of sight
       through the whole piano is slow on a phone, and six at once dropped frames whenever the camera moved */
    if (resting === null) {
      if (sweep < 0 && !sightFrom.equals(camera.matrixWorld)) {
        sightFrom.copy(camera.matrixWorld);
        sweep = 0;
      }
      if (sweep >= 0) {
        if (!occluders) {
          const found: THREE.Object3D[] = [];
          piano.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) found.push(o);
          });
          occluders = found;
        }
        const id = PART_IDS[sweep];
        const to = ANCHORS[id].clone().sub(camera.position);
        const dist = to.length();
        sight.set(camera.position, to.normalize());
        sight.far = dist;
        const hit = sight.intersectObjects(occluders, false)[0];
        behind[id] = !!hit && hit.distance < dist - 0.06 && hit.object.userData.part !== id;
        sweep = sweep + 1 < PART_IDS.length ? sweep + 1 : -1;
      }
    }
    const moved = clamp(
      (Math.abs(wrap(orbit.az - orbitDefault.az)) + Math.abs(orbit.pol - orbitDefault.pol)) / 0.6 +
        Math.abs(Math.log(orbit.dist / orbitDefault.dist)) * 1.5,
      0,
      1,
    );
    if (!camSpotReady) {
      piano.updateMatrixWorld(true);
      cam.localToWorld(camSpot);
      camSpotReady = true;
    }
    if (!bookReady) {
      piano.updateMatrixWorld(true);
      book.localToWorld(bookSpot);
      [...pageWorld.left, ...pageWorld.right].forEach((v) => book.localToWorld(v));
      bookReady = true;
    }
    const open = bookMode && flap.rotation.z > Math.PI - 0.001;
    const quads = open ? { left: pageWorld.left.flatMap(toScreen), right: pageWorld.right.flatMap(toScreen) } : null;
    let leafQuads: LeafQuads | null = null;
    if (open && leafAnim && now >= leafAnim.t0) {
      leaf.updateMatrixWorld(true);
      const x0 = 0.002;
      const x1 = 0.002 + BOOK.pw;
      const z = BOOK.pd / 2;
      const c = leafCurl;
      const sp0 = leafCorner(x0, 0, -z);
      const sp1 = leafCorner(x0, 0, z);
      const far0 = leafCorner(x1, c, -z);
      const far1 = leafCorner(x1, c, z);
      leafQuads = {
        front: [sp0, far0, far1, sp1].flatMap(toScreen),
        back: [far0, sp0, sp1, far1].flatMap(toScreen),
        showBack: leaf.rotation.z > Math.PI / 2,
      };
    }
    let sheetInfo: SheetQuad | null = null;
    if (sheetMode) {
      readySheet();
      const fit = sheetFit();
      sheetInfo = { quad: sheetPts.flatMap(toScreen), w: fit.w, h: fit.h };
    }
    onFrame(points, {
      sheet: sheetInfo,
      centre: project(PIANO_CENTRE),
      moved,
      behind,
      camera: project(camSpot),
      notebook: project(bookSpot),
      dandelion: { ...project(aura.getWorldPosition(dandHead)), grown: colourOn || shift ? 0 : dandVis },
      book: quads,
      leaf: leafQuads,
      flicks: flicksDone,
    });
    raf = requestAnimationFrame(frame);
  };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  /* swing the camera to a view around its target rather than cutting straight through the piano */
  const flyView = (to: View, onDone?: () => void, durFixed?: number) => {
    const from: View = { pos: camera.position.clone(), target: cur.target.clone(), off: cur.off };
    cur.pos.copy(from.pos);
    if (reduceMotion) {
      cur.pos.copy(to.pos);
      cur.target.copy(to.target);
      cur.off = to.off;
      tween = null;
      onDone?.();
      return;
    }
    const travel = from.pos.distanceTo(to.pos) + from.target.distanceTo(to.target) * 0.5;
    const dur = durFixed ?? Math.min(1100, Math.max(700, 620 + travel * 150));
    const a = new THREE.Spherical().setFromVector3(from.pos.clone().sub(from.target));
    const b = new THREE.Spherical().setFromVector3(to.pos.clone().sub(to.target));
    tween = { from, to, a, b, t0: performance.now(), dur, done: onDone };
  };

  const handle: PianoScene = {
    setSplit(top) {
      split = Math.min(0.75, Math.max(0.2, top));
    },
    resize(w, h, isNarrow) {
      W = w;
      H = h;
      const flipped = narrow !== isNarrow || !orbitReady;
      narrow = isNarrow;
      px = narrow ? 1.5 : 1.75;
      if (flipped) resetOrbit();
      applySize();
      camera.aspect = w / h;
      if (!tween && !intro) {
        const v = concert
          ? concertView(performance.now())
          : bookMode
            ? bookView()
            : sheetMode
              ? sheetView()
              : resting
                ? closeView(resting)
                : homeView();
        cur.pos.copy(v.pos);
        cur.target.copy(v.target);
        cur.off = v.off;
      }
      applyCamera();
    },
    pick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      /* the dandelion only counts once it's grown; until then it's not in the way of anything behind it */
      const hit = raycaster.intersectObjects(pickables, false).find((h) => !h.object.userData.dandelion || dandVis > 0.5);
      if (!hit) return { part: null, midi: null, camera: false, book: false, dandelion: false, pig: false };
      if (hit.object.userData.dandelion) return { part: null, midi: null, camera: false, book: false, dandelion: true, pig: false };
      if (hit.object.userData.pig) return { part: null, midi: null, camera: false, book: false, dandelion: false, pig: true };
      const part = (hit.object.userData.part as PartId) ?? null;
      let midi: number | null = null;
      if (hit.object === whiteKeys && hit.instanceId !== undefined) midi = WHITE_KEYS[hit.instanceId].midi;
      if (hit.object === blackKeys && hit.instanceId !== undefined) midi = BLACK_KEYS[hit.instanceId].midi;
      return { part, midi, camera: hit.object.userData.camera === true, book: hit.object.userData.book === true, dandelion: false, pig: false };
    },
    blowDandelion(onTurn) {
      if (shift) return;
      const now = performance.now();
      colourOn = !colourOn;
      if (colourOn) setHiRes(true);
      if (reduceMotion) {
        /* no gust to cover the last slices: finish the meadow now */
        if (colourOn) stepColour(Infinity);
        wave = colourOn ? 1 : 0;
        if (!colourOn) setHiRes(false);
        onTurn(colourOn);
        return;
      }
      shift = { t0: now, on: colourOn, onTurn, turned: false, waveAt: 350 };
    },
    setHover(part) {
      if (part === hovered) return;
      const glow = (id: PartId | null, v: number) => {
        if (!id) return;
        partMeshes[id].forEach((m) => {
          const mat = m.material as THREE.MeshPhongMaterial;
          if (mat.emissive) mat.emissive.setScalar(v);
        });
      };
      glow(hovered, 0);
      glow(part, part === 'about' ? 0.04 : 0.16);
      hovered = part;
    },
    orbitBy(dAz, dPol) {
      if (resting || tween || pigMode || rigOn) return;
      orbitGoal.az += dAz;
      orbitGoal.pol = clamp(orbitGoal.pol + dPol, POLAR_MIN, POLAR_MAX);
    },
    zoomBy(factor) {
      if (resting || tween || pigMode || rigOn) return;
      orbitGoal.dist = clamp(orbitGoal.dist * factor, DIST_MIN, distMax());
    },
    resetView() {
      orbit.az = orbitDefault.az + wrap(orbit.az - orbitDefault.az);
      orbitGoal = { ...orbitDefault };
    },
    pressKey(midi) {
      pressed.set(midi, 1);
    },
    setSong(next) {
      song = next;
      lastOnset.clear();
    },
    lightThing(onCamera, onBook) {
      const set = (ms: THREE.MeshLambertMaterial[], on: boolean) => ms.forEach((m) => m.emissive?.setScalar(on ? 0.16 : 0));
      set(thingMats.camera, onCamera);
      set(thingMats.book, onBook);
    },
    nameGlyph(key) {
      nameDots.setGlyph(key);
    },
    setConcert(on) {
      if (on === !!concert) return;
      if (on) {
        /* start the sway where the glide lands, so there's no jump when it takes over */
        concert = { t0: performance.now() + 1700 };
        flyView(concertView(concert.t0), undefined, 1700);
      } else {
        concert = null;
        orbit = { ...orbitGoal };
        flyView(homeView(), undefined, 1200);
      }
    },
    setRole(index) {
      roleHot = index;
    },
    pickPlug(clientX, clientY) {
      if (colourOn || shift || hidden) return false;
      const rect = canvas.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      return raycaster.intersectObject(rig.hit, false).length > 0;
    },
    dragPlug(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(floorPlane, floorHit)) rig.holdAt(floorHit);
    },
    dropPlug() {
      return rig.letGo();
    },
    setRig(on, levels) {
      if (on === rigOn) return;
      rigOn = on;
      const now = performance.now();
      if (on) {
        rigLevels = levels ?? null;
        rigT0 = now;
        flyView(rigView(now + 2000), undefined, 2000);
      } else {
        rigLevels = null;
        rig.popOut();
        orbit = { ...orbitGoal };
        flyView(homeView(), undefined, 1500);
      }
    },
    setSocial(kind) {
      socialHot = kind;
    },
    playIntro(onDots) {
      if (reduceMotion) {
        onDots(null);
        return;
      }
      tween = null;
      orbit = { ...orbitGoal };
      const home = homeView();
      cur.pos.copy(home.pos);
      cur.target.copy(home.target);
      cur.off = 0;
      setLid(LID_OPEN);
      intro = { frames: 3, onDots };
    },
    prepareColour() {
      if (!colourWorld && !colourPump) pumpColour();
    },
    endIntro() {
      intro = null;
    },
    flyIntoLens(onDone) {
      piano.updateMatrixWorld(true);
      const front = cam.localToWorld(V(0, 0.002, 0.075)); // the front of the lens hood
      const axis = cam.localToWorld(V(0, 0, 1)).sub(cam.localToWorld(V(0, 0, 0))).normalize();
      tween = null;
      dolly = {
        p0: cur.pos.clone(),
        p1: front.clone().addScaledVector(axis, 0.55),
        p2: front.clone().addScaledVector(axis, 0.06),
        aimFrom: cur.target.clone(),
        aim: front.clone().addScaledVector(axis, -0.3),
        off0: cur.off,
        t0: performance.now(),
        dur: reduceMotion ? 1 : 1150,
        done: onDone,
      };
    },
    leaveLens() {
      dolly = null;
      tween = null;
      resting = 'off';
      const v = closeView('off');
      cur.pos.copy(v.pos);
      cur.target.copy(v.target);
      cur.off = v.off;
    },
    setHidden(next) {
      hidden = next;
    },
    flyTo(part, onDone) {
      const returningFromSection = part === null && resting !== null;
      if (!part) orbit = { ...orbitGoal };
      if (part !== 'name') nameDots.setName(false);
      resting = part;
      flyView(part ? closeView(part) : homeView(), () => {
        if (returningFromSection) {
          dandExplored = true;
          dandReturnAt = performance.now();
        }
        /* written in once the camera has arrived to watch */
        if (part === 'name' && resting === 'name') nameDots.setName(true);
        onDone?.();
      });
    },
    openPig(onDone) {
      if (pigMode || tween) return;
      pigMode = true;
      flyView(pigView(), onDone);
    },
    closePig(onDone) {
      if (!pigMode) return;
      orbit = { ...orbitGoal };
      flyView(homeView(), () => {
        pigMode = false;
        onDone?.();
      });
    },
    spinPig(turn) {
      pigBody.rotation.y += turn;
      pigVel = turn;
      pigSpunAt = performance.now();
    },
    openBook(onOpen) {
      bookMode = true;
      let pending = 2;
      const one = () => {
        pending -= 1;
        if (pending === 0) onOpen();
      };
      if (reduceMotion) {
        flap.rotation.z = Math.PI;
        flyView(bookView(), one);
        one();
        return;
      }
      flyView(bookView(), one);
      coverAnim = { from: flap.rotation.z, to: Math.PI, t0: performance.now() + 260, dur: 820, done: one };
    },
    closeBook(onClosed) {
      leafQueue.length = 0;
      leafAnim = null;
      leaf.visible = false;
      const back = () => {
        bookMode = false;
        onClosed?.();
      };
      if (reduceMotion) {
        flap.rotation.z = 0;
        flyView(closeView('off'), back);
        return;
      }
      /* on a phone the camera is right down over the page, so the cover would come up in its face and blank the
         screen: rise away first, and let the cover come down once there's room to see it close */
      if (narrow) {
        flyView(closeView('off'), back);
        coverAnim = { from: flap.rotation.z, to: 0, t0: performance.now() + 200, dur: 620 };
        return;
      }
      coverAnim = { from: flap.rotation.z, to: 0, t0: performance.now(), dur: 620 };
      window.setTimeout(() => flyView(closeView('off'), back), 220);
    },
    turnPage(dir, flicks, onDone) {
      flicksDone = 0;
      const n = Math.max(1, Math.min(3, flicks));
      for (let i = 0; i < n; i += 1) {
        const last = i === n - 1;
        leafQueue.push({
          from: dir > 0 ? 0 : Math.PI,
          to: dir > 0 ? Math.PI : 0,
          dur: reduceMotion ? 1 : last ? 520 : 240,
          gap: 30,
          done: last ? onDone : undefined,
        });
      }
    },
    openSheet(onOpen) {
      sheetMode = true;
      const v = sheetView();
      if (reduceMotion) {
        cur.pos.copy(v.pos);
        cur.target.copy(v.target);
        cur.off = v.off;
        camUp.copy(sheetUp);
        onOpen();
        return;
      }
      /* curve onto the page's axis well back from it, then push straight in along it, the way a camera dollies in:
         the page squares up early and only grows after that. The page comes up a beat before it stops */
      const d = v.pos.distanceTo(sheetMid);
      tween = null;
      dolly = {
        p0: cur.pos.clone(),
        p1: sheetMid.clone().addScaledVector(sheetFace, d * 1.9),
        p2: v.pos,
        aimFrom: cur.target.clone(),
        aim: sheetMid.clone(),
        off0: cur.off,
        off1: v.off,
        up: [camUp.clone(), sheetUp.clone()],
        t0: performance.now(),
        dur: 1250,
        done: () => undefined,
        near: { at: 0.8, fn: onOpen },
      };
    },
    closeSheet(onClosed) {
      sheetMode = false;
      const v = closeView(resting ?? 'thoughts');
      if (reduceMotion) {
        camUp.copy(WORLD_UP);
        flyView(v, onClosed);
        return;
      }
      /* back out along the page's axis first, then round to the desk */
      const d = cur.pos.distanceTo(sheetMid);
      tween = null;
      dolly = {
        p0: cur.pos.clone(),
        p1: sheetMid.clone().addScaledVector(sheetFace, d * 1.9),
        p2: v.pos,
        aimFrom: cur.target.clone(),
        aim: v.target,
        off0: cur.off,
        off1: v.off,
        up: [camUp.clone(), WORLD_UP.clone()],
        t0: performance.now(),
        dur: 1100,
        done: () => onClosed?.(),
      };
    },
    resetSheet() {
      sheetMode = false;
      camUp.copy(WORLD_UP); // square on to the page, this makes no difference to what's seen
    },
    resetBook() {
      bookMode = false;
      coverAnim = null;
      leafQueue.length = 0;
      leafAnim = null;
      leaf.visible = false;
      flap.rotation.z = 0;
    },
    dispose() {
      cancelAnimationFrame(raf);
      renderer.dispose();
      target.dispose();
      colourTarget.dispose();
      colourWorld?.leave();
      if (colourPump) (window.cancelIdleCallback ?? window.clearTimeout)(colourPump);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
    },
  };

  raf = requestAnimationFrame(frame);
  return handle;
};
