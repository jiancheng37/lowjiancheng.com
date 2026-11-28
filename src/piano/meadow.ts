import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { bakeCumulusSlices } from './cloudBake';
import { canvas, grain, rng, tex } from './paint';

/* ──────────────────────────────────────────────────────────────────────────
   Where the house lights open onto: a wide flowering plain in high summer. The piano stands where the stage
   light fell, a round of cropped grass the exact shape of that pool of light; past its soft edge the grass grows
   long and leans and ripples as gusts roll over it. Drifts of pink, white, yellow, lavender and red flowers run
   through the grass and crowd the banks of long shallow pools, little grassy islands in them, the water holding
   the sky. Far off, the plain meets snow-capped mountains wrapped in mist at their feet, under a deep blue sky
   with one enormous cumulus piled up between them. Fluff drifts on the wind and a few white butterflies wander.

   All of it is built once and lives in one group the colour pass shows; update() moves the wind, the water, the
   clouds, the fluff and the butterflies each colour frame. The grass and flowers live on layer 1 only, so the
   water's reflection (drawn on layer 0) skips them.
   ────────────────────────────────────────────────────────────────────────── */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* the layer the grass and flowers are drawn on: the main camera sees it in colour, the water's reflection doesn't */
export const MEADOW_LAYER = 1;

/* seeded value noise in two dimensions, and a few octaves of it */
const makeNoise = (seed: number) => {
  const r = rng(seed);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const P = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) P[i] = perm[i & 255];
  const vals = Float32Array.from({ length: 256 }, () => r());
  const fade = (t: number) => t * t * (3 - 2 * t);
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = fade(x - xi);
    const w = fade(y - yi);
    const X = xi & 255;
    const Y = yi & 255;
    const a = vals[P[P[X] + Y]];
    const b = vals[P[P[X + 1] + Y]];
    const c = vals[P[P[X] + Y + 1]];
    const d = vals[P[P[X + 1] + Y + 1]];
    return (a + (b - a) * u) * (1 - w) + (c + (d - c) * u) * w;
  };
  const fbm = (x: number, y: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    let f = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o += 1) {
      sum += noise(x * f, y * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  };
  return { noise, fbm };
};

/* ── the shared shader code: wind, gusts and cloud shadows, the same on every blade, flower and the ground ── */

const NOISE_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2 uWind;
uniform vec2 uCentre;
float mHash(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float mNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
/* gusts: broad soft fronts of wind rolling downwind across the plain, 0 in a lull to 1 in a gust */
float meadowGust(vec2 xz) {
  vec2 p = xz * 0.12 - uWind * uTime * 0.7;
  return smoothstep(0.32, 0.86, mNoise(p) * 0.65 + mNoise(p * 2.7 + 11.3) * 0.35);
}
/* the shadows of clouds drifting over the far plain; the piano's round stays in the sun */
float meadowCloud(vec2 xz) {
  vec2 p = xz * 0.012 - uWind * uTime * 0.03;
  float n = mNoise(p) * 0.62 + mNoise(p * 2.13 + 3.7) * 0.38;
  return mix(1.0, 0.7, smoothstep(0.52, 0.66, n) * smoothstep(14.0, 30.0, length(xz - uCentre)));
}
`;

/* bends anything instanced from its root: the higher up, the further it goes, downwind in a gust and side to
   side in a flutter, dropping a little so it doesn't stretch */
const windProject = (kind: 'blade' | 'plant') => /* glsl */ `
vec4 mvPosition = vec4(transformed, 1.0);
vec3 root = vec3(0.0);
float tall = 0.3;
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  root = instanceMatrix[3].xyz;
  tall = max(length(instanceMatrix[1].xyz), 0.02);
#endif
float hAbove = max(mvPosition.y - root.y, 0.0);
float up = hAbove / tall;
float gust = meadowGust(root.xz);
float sway = sin(uTime * 2.1 + root.x * 1.7 + root.z * 1.3) * 0.6 + sin(uTime * 3.4 + root.x * 3.1 - root.z * 2.6) * 0.4;
float bendK = up * up * tall * uBend;
vec2 off = uWind * (0.16 + gust * 0.7) * bendK + vec2(-uWind.y, uWind.x) * sway * 0.07 * bendK;
mvPosition.xz += off;
mvPosition.y -= 0.5 * dot(off, off) / max(hAbove, 0.02);
vH = ${kind === 'blade' ? 'clamp(position.y, 0.0, 1.0)' : 'clamp(up, 0.0, 1.0)'};
vGust = gust;
vRoot = root.xz;
vCloud = meadowCloud(root.xz);
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;

const GROUND_PROJECT = /* glsl */ `
#include <project_vertex>
vWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
`;

/* a blade: dark down among the roots, warmer and paler at the tip, catching the light as a gust bends it over, and
   darker still where the piano and the bench keep the sky off */
const BLADE_COLOUR = /* glsl */ `
diffuseColor.rgb *= mix(0.45, 1.0, smoothstep(0.0, 0.85, vH));
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.12, 0.8), vH * vH * 0.55);
diffuseColor.rgb += vec3(0.06, 0.08, 0.025) * vGust * vH;
vec2 aoUv = (vRoot - uAOBox.xy) / uAOBox.zw;
aoUv.y = 1.0 - aoUv.y;
float aoDark = texture2D(uAO, clamp(aoUv, 0.0, 1.0)).a;
diffuseColor.rgb *= 1.0 - aoDark * (0.8 - 0.3 * vH);
`;

/* the ground: grass catching the light in each gust, and drifts of flowers painted into it, so the colour carries
   on where the flowers themselves are too small to draw. Up close the drifts break into separate blobs of
   colour; far off they blend into a wash */
const GROUND_COLOUR = /* glsl */ `
diffuseColor.rgb += vec3(0.05, 0.065, 0.02) * meadowGust(vWXZ);
vec2 duv = (vWXZ - uDriftBox.xy) / uDriftBox.zw;
duv.y = 1.0 - duv.y;
float inBox = step(0.0, duv.x) * step(duv.x, 1.0) * step(0.0, duv.y) * step(duv.y, 1.0);
vec4 dm = texture2D(uDrift, clamp(duv, 0.0, 1.0));
float farDrift = smoothstep(0.5, 0.72, mNoise(vWXZ * vec2(0.03, 0.08) + 5.0) * 0.7 + mNoise(vWXZ * 0.11) * 0.3);
float farHue = fract(mNoise(vWXZ * 0.02 + 9.0) * 2.7);
float drift = mix(farDrift, dm.r, inBox);
float hueSel = mix(farHue, dm.g, inBox);
float speck = smoothstep(0.56, 0.72, mNoise(vWXZ * 3.6));
float fw = fwidth(vWXZ.x * 3.6) + fwidth(vWXZ.y * 3.6);
speck = mix(speck, 0.32, smoothstep(0.4, 1.5, fw));
int fi = int(clamp(floor(hueSel * 5.0), 0.0, 4.0));
diffuseColor.rgb = mix(diffuseColor.rgb, uFlowers[fi], drift * speck * 0.9);
`;

type Kind = 'blade' | 'plant' | 'card' | 'ground';
type Uniforms = { [name: string]: THREE.IUniform };

const patch = <T extends THREE.Material>(m: T, kind: Kind, U: Uniforms) => {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    const vary =
      kind === 'ground' ? 'varying vec2 vWXZ;' : 'varying float vH;\nvarying float vGust;\nvarying vec2 vRoot;\nvarying float vCloud;';
    const head = `#include <common>\n${NOISE_GLSL}\nuniform float uBend;\nuniform sampler2D uAO;\nuniform vec4 uAOBox;\nuniform float uSunBack;\nuniform sampler2D uDrift;\nuniform vec4 uDriftBox;\nuniform vec3 uFlowers[5];\n${vary}\n`;
    let v = shader.vertexShader
      .replace('#include <common>', kind === 'card' ? `${head}\nattribute vec2 aCell;\n` : head)
      .replace('#include <project_vertex>', kind === 'ground' ? GROUND_PROJECT : windProject(kind === 'blade' ? 'blade' : 'plant'));
    /* the flower cards share one sheet of eight posies; each card picks its own */
    if (kind === 'card') v = v.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv += aCell;');
    shader.vertexShader = v;
    let f = shader.fragmentShader.replace('#include <common>', head);
    if (kind === 'blade') f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${BLADE_COLOUR}`);
    if (kind === 'ground') {
      f = f.replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND_COLOUR}`);
      f = f.replace('#include <opaque_fragment>', 'outgoingLight *= meadowCloud(vWXZ);\n#include <opaque_fragment>');
    } else {
      /* lit like the ground they grow from, whichever way a blade happens to face, and glowing when the sun is
         behind them */
      f = f.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz + normal * 0.3);',
      );
      f = f.replace(
        '#include <opaque_fragment>',
        'outgoingLight *= vCloud;\noutgoingLight += diffuseColor.rgb * vec3(0.32, 0.45, 0.12) * uSunBack * vH * vH;\n#include <opaque_fragment>',
      );
    }
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `meadow-${kind}`;
  return m;
};

/* ── painted textures ── */

const mixHex = (a: string, b: string, t: number) => {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  return `#${ca.lerp(cb, t).getHexString()}`;
};

/* short grass seen from above, nearly colourless: the ground's own colour comes from its vertices */
const grassTexture = () => {
  const S = 512;
  const [c, g] = canvas(S, S);
  const r = rng(21);
  g.fillStyle = '#e2ead0';
  g.fillRect(0, 0, S, S);
  const wrapped = (x: number, y: number, pad: number, draw: (x: number, y: number) => void) => {
    [-S, 0, S].forEach((ox) =>
      [-S, 0, S].forEach((oy) => {
        if (x + ox > -pad && x + ox < S + pad && y + oy > -pad && y + oy < S + pad) draw(x + ox, y + oy);
      }),
    );
  };
  for (let i = 0; i < 70; i += 1) {
    const x = r() * S;
    const y = r() * S;
    const rad = 20 + r() * 70;
    const l = 58 + r() * 30;
    const h = 70 + r() * 35;
    wrapped(x, y, rad, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, `hsla(${h}, 30%, ${l}%, 0.35)`);
      gr.addColorStop(1, `hsla(${h}, 30%, ${l}%, 0)`);
      g.fillStyle = gr;
      g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
  for (let i = 0; i < 16000; i += 1) {
    const x = r() * S;
    const y = r() * S;
    const len = 4 + r() * 10;
    const a = -Math.PI / 2 + (r() - 0.5) * 1.1;
    g.strokeStyle = `hsl(${68 + r() * 45} ${18 + r() * 28}% ${52 + r() * 44}%)`;
    g.lineWidth = 0.7 + r() * 1.3;
    wrapped(x, y, 16, (px, py) => {
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      g.stroke();
    });
  }
  grain(g, S, S, 12, 22);
  return tex(c, { repeat: [1, 1] });
};

/* flower heads, drawn from above: each is a round sprite with a clear background */
const flowerTexture = (draw: (g: CanvasRenderingContext2D) => void, S = 128) => {
  const [c, g] = canvas(S, S);
  g.translate(S / 2, S / 2);
  draw(g);
  return tex(c);
};

const petals = (g: CanvasRenderingContext2D, n: number, at: number, rx: number, ry: number, fill: (k: number) => string | CanvasGradient, jitter = 0, seed = 1) => {
  const r = rng(seed);
  for (let k = 0; k < n; k += 1) {
    g.save();
    g.rotate((k / n) * Math.PI * 2 + (r() - 0.5) * jitter);
    g.fillStyle = fill(k);
    g.beginPath();
    g.ellipse(0, -at, rx * (0.9 + r() * 0.2), ry * (0.9 + r() * 0.2), 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
};

const disc = (g: CanvasRenderingContext2D, r: number, inner: string, outer: string) => {
  const cg = g.createRadialGradient(-r * 0.2, -r * 0.2, 1, 0, 0, r);
  cg.addColorStop(0, inner);
  cg.addColorStop(1, outer);
  g.fillStyle = cg;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
};

const daisyTexture = () =>
  flowerTexture((g) => {
    petals(g, 16, 32, 7.5, 25, (k) => (k % 3 ? '#fbfaf4' : '#efece2'), 0.18, 4);
    petals(g, 12, 24, 5, 16, () => 'rgba(255,255,255,0.9)', 0.3, 5);
    disc(g, 14, '#ffe066', '#d4950f');
  });

const buttercupTexture = () =>
  flowerTexture((g) => {
    petals(
      g,
      5,
      22,
      24,
      27,
      () => {
        const pg = g.createRadialGradient(0, -30, 2, 0, -22, 30);
        pg.addColorStop(0, '#fff6a8');
        pg.addColorStop(0.35, '#ffd92e');
        pg.addColorStop(1, '#e8a90c');
        return pg;
      },
      0.12,
      7,
    );
    disc(g, 10, '#d8c43a', '#8a9a2c');
  });

const cornflowerTexture = () =>
  flowerTexture((g) => {
    const r = rng(9);
    for (let k = 0; k < 11; k += 1) {
      g.save();
      g.rotate((k / 11) * Math.PI * 2 + (r() - 0.5) * 0.2);
      const fill = g.createLinearGradient(0, -10, 0, -58);
      fill.addColorStop(0, '#3d4fb8');
      fill.addColorStop(1, '#6f8ff2');
      g.fillStyle = fill;
      /* a little trumpet with a ragged, toothed mouth */
      g.beginPath();
      g.moveTo(-4, -10);
      g.lineTo(-14, -48);
      for (let t = 0; t <= 5; t += 1) g.lineTo(-14 + t * 5.6, t % 2 ? -52 : -60);
      g.lineTo(4, -10);
      g.closePath();
      g.fill();
      g.restore();
    }
    disc(g, 13, '#4a3a8f', '#231d55');
  });

const poppyTexture = () =>
  flowerTexture((g) => {
    petals(
      g,
      4,
      20,
      30,
      32,
      () => {
        const pg = g.createRadialGradient(0, -6, 4, 0, -20, 40);
        pg.addColorStop(0, '#a0140c');
        pg.addColorStop(0.25, '#e0321c');
        pg.addColorStop(1, '#f2553a');
        return pg;
      },
      0.25,
      12,
    );
    disc(g, 11, '#2c201c', '#140e0c');
    g.fillStyle = '#9aa055';
    g.beginPath();
    g.arc(0, 0, 5, 0, Math.PI * 2);
    g.fill();
  });

/* cosmos: eight broad notched petals in pink, round a gold eye */
const cosmosTexture = () =>
  flowerTexture((g) => {
    petals(
      g,
      8,
      30,
      13,
      26,
      (k) => {
        const pg = g.createLinearGradient(0, -6, 0, -58);
        pg.addColorStop(0, k % 2 ? '#d9488c' : '#e2589a');
        pg.addColorStop(0.35, k % 2 ? '#f08cba' : '#f39ac4');
        pg.addColorStop(1, '#fbd3e5');
        return pg;
      },
      0.15,
      14,
    );
    disc(g, 12, '#ffe36a', '#d9a414');
  });

/* clover: a round pompom of tiny pink-and-cream florets */
const cloverTexture = () =>
  flowerTexture((g) => {
    const r = rng(16);
    disc(g, 40, '#f5c7da', '#d9759f');
    for (let i = 0; i < 160; i += 1) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 38;
      g.fillStyle = r() < 0.35 ? '#fff1f6' : r() < 0.6 ? '#e48ab0' : '#c85a8a';
      g.beginPath();
      g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 3 + r() * 2, 2 + r() * 1.5, a, 0, Math.PI * 2);
      g.fill();
    }
  });

/* a grass seed head: a soft spike of whiskery florets, seen from the side */
const seedHeadTexture = () => {
  const [c, g] = canvas(64, 256);
  const r = rng(15);
  for (let i = 0; i < 520; i += 1) {
    const t = r();
    const y = 12 + t * 236;
    const half = 18 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 3;
    const x = 32 + (r() - 0.5) * 2 * half;
    g.strokeStyle = `hsla(${50 + r() * 30}, ${30 + r() * 25}%, ${58 + r() * 25}%, 0.9)`;
    g.lineWidth = 1 + r() * 1.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 6, y - 5 - r() * 8);
    g.stroke();
  }
  return tex(c);
};

/* the flower colours, in the order the drifts pick them */
const PALETTE = ['#f39bc0', '#fbf8f0', '#f7de45', '#e0559c', '#a88be0'];

/* eight posies on one sheet, four across and two down: each a little bunch of stems from the ground with its
   flowers at the tops, seen from the side. pink cosmos, magenta, white, yellow, lavender spikes, red, pale pink,
   blue */
const POSIES: { petals: string[]; eye: string; kind: 'cosmos' | 'round' | 'daisy' | 'spike' }[] = [
  { petals: ['#f6a5c8', '#ef7fb0', '#fbd0e2'], eye: '#f2d14a', kind: 'cosmos' },
  { petals: ['#e0559c', '#c93f86', '#f07fb8'], eye: '#f6d35a', kind: 'round' },
  { petals: ['#ffffff', '#f6f3ea', '#fffaf0'], eye: '#f2c230', kind: 'daisy' },
  { petals: ['#f9e04b', '#f6c928', '#fff07a'], eye: '#d99a12', kind: 'round' },
  { petals: ['#a68ae2', '#8f72d6', '#c2adf0'], eye: '#6a4bb0', kind: 'spike' },
  { petals: ['#ea4a3c', '#d63a2e', '#f26b55'], eye: '#2a1a14', kind: 'round' },
  { petals: ['#f7c6d8', '#fbe0ea', '#f3afc8'], eye: '#f4d36a', kind: 'round' },
  { petals: ['#6f8fe6', '#5a78d6', '#93acf2'], eye: '#2f3f8f', kind: 'round' },
];
const posyAtlas = () => {
  const CW = 256;
  const CH = 256;
  const [c, g] = canvas(CW * 4, CH * 2);
  POSIES.forEach((p, cell) => {
    const r = rng(300 + cell);
    const ox = (cell % 4) * CW;
    const oy = Math.floor(cell / 4) * CH;
    g.save();
    g.beginPath();
    g.rect(ox + 4, oy + 4, CW - 8, CH - 8);
    g.clip();
    const stems = 7 + Math.floor(r() * 4);
    const tops: [number, number][] = [];
    for (let s = 0; s < stems; s += 1) {
      const bx = ox + CW * (0.4 + r() * 0.2);
      const tx = ox + CW * (0.12 + r() * 0.76);
      const ty = oy + CH * (0.12 + r() * 0.45);
      g.strokeStyle = `hsl(${85 + r() * 25} ${40 + r() * 20}% ${28 + r() * 14}%)`;
      g.lineWidth = 2 + r() * 1.5;
      g.beginPath();
      g.moveTo(bx, oy + CH - 4);
      g.quadraticCurveTo((bx + tx) / 2 + (r() - 0.5) * 30, oy + CH * 0.6, tx, ty);
      g.stroke();
      /* a leaf or two on the way up */
      if (r() < 0.6) {
        g.fillStyle = `hsl(${90 + r() * 20} 45% ${30 + r() * 12}%)`;
        g.beginPath();
        g.ellipse((bx + tx) / 2, oy + CH * (0.7 + r() * 0.15), 12, 4, (r() - 0.5) * 1.6, 0, Math.PI * 2);
        g.fill();
      }
      tops.push([tx, ty]);
    }
    tops.forEach(([tx, ty]) => {
      g.save();
      g.translate(tx, ty);
      const size = 0.75 + r() * 0.5;
      g.scale(size, size);
      const col = () => p.petals[Math.floor(r() * p.petals.length)];
      if (p.kind === 'spike') {
        for (let k = 0; k < 9; k += 1) {
          g.fillStyle = col();
          g.beginPath();
          g.ellipse((r() - 0.5) * 8, k * 5 - 8, 6 - k * 0.3, 5, 0, 0, Math.PI * 2);
          g.fill();
        }
      } else {
        const n = p.kind === 'daisy' ? 12 : p.kind === 'cosmos' ? 8 : 5;
        const len = p.kind === 'daisy' ? 12 : p.kind === 'cosmos' ? 13 : 9;
        const wide = p.kind === 'daisy' ? 3 : p.kind === 'cosmos' ? 6 : 7;
        const tilt = 0.45 + r() * 0.3;
        for (let k = 0; k < n; k += 1) {
          const a = (k / n) * Math.PI * 2;
          g.fillStyle = col();
          g.beginPath();
          g.ellipse(Math.cos(a) * len * 0.6, Math.sin(a) * len * 0.6 * tilt, wide, len * 0.55, a + Math.PI / 2, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = p.eye;
        g.beginPath();
        g.ellipse(0, 0, p.kind === 'round' ? 3.5 : 5, 3, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    });
    g.restore();
  });
  const t = tex(c);
  t.repeat.set(0.25, 0.5);
  return t;
};

/* a cabbage white's wing, hinge on the left: white, the forewing tip dipped in charcoal, one dark spot */
const wingTexture = () => {
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#fbfaf3';
  g.beginPath();
  g.ellipse(30, 22, 30, 19, -0.25, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(24, 44, 22, 16, 0.3, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#3a3a3c';
  g.beginPath();
  g.ellipse(54, 12, 9, 7, -0.4, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(36, 26, 3.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(200,205,180,0.6)';
  g.fillRect(0, 26, 6, 12);
  return tex(c);
};

/* a dandelion seed: a soft dot with a halo of fine threads */
const fluffTexture = () => {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.2, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 1;
  for (let k = 0; k < 18; k += 1) {
    const a = (k / 18) * Math.PI * 2;
    g.beginPath();
    g.moveTo(32, 32);
    g.lineTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28);
    g.stroke();
  }
  return tex(c);
};

/* a summer cumulus, painted: hundreds of round billows filling a lumpy silhouette, each lit white from the upper
   left and shading to lilac-grey, the lower ones overlapping those above, and a flat grey underside. tower sets
   how high it piles up; low ones make banks of mist. Only where the GPU can't render one as a volume (cloudBake) */
const paintCumulus = (seed: number, tower: number, W = 1024, H = 640, count = 380) => {
  const [c, g] = canvas(W, H);
  const r = rng(seed);
  const base = H * 0.88;
  const peaks = Array.from({ length: 2 + Math.floor(r() * 3) }, () => ({ x: 0.22 + r() * 0.56, w: 0.07 + r() * 0.15, h: 0.35 + r() * 0.65 }));
  const top = (u: number) => {
    let v = 0.2;
    peaks.forEach((p) => {
      v = Math.max(v, p.h * Math.exp(-((u - p.x) ** 2) / (2 * p.w * p.w)));
    });
    return v * tower * Math.pow(Math.sin(Math.PI * u), 0.6) * H * 0.82;
  };
  const puffs: { x: number; y: number; rad: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const u = 0.04 + r() * 0.92;
    const t = top(u);
    if (t < 12) continue;
    const rad = Math.min(t * 0.5, H * (0.03 + r() * 0.08));
    const y = base - rad * 0.7 - r() * Math.max(0, t - rad * 1.6);
    puffs.push({ x: u * W, y, rad });
  }
  puffs.sort((a, b) => a.y - b.y);
  const span = H * 0.8;
  puffs.forEach((p) => {
    const depth = Math.min(1, Math.max(0, (p.y - (base - span)) / span));
    const gr = g.createRadialGradient(p.x - p.rad * 0.24, p.y - p.rad * 0.32, p.rad * 0.05, p.x, p.y, p.rad * 1.02);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.45, '#fbfcfe');
    gr.addColorStop(0.78, mixHex('#e8eef6', '#cbd4e4', depth));
    gr.addColorStop(1, mixHex('#cad4e5', '#a3b2cc', depth));
    g.fillStyle = gr;
    g.beginPath();
    g.arc(p.x, p.y, p.rad, 0, Math.PI * 2);
    g.fill();
  });
  g.globalCompositeOperation = 'source-atop';
  const under = g.createLinearGradient(0, base - H * 0.3, 0, base);
  under.addColorStop(0, 'rgba(150,165,195,0)');
  under.addColorStop(1, 'rgba(136,152,186,0.55)');
  g.fillStyle = under;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-out';
  const cut = g.createLinearGradient(0, base - 6, 0, base + 10);
  cut.addColorStop(0, 'rgba(0,0,0,0)');
  cut.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = cut;
  g.fillRect(0, base - 6, W, H - base + 6);
  g.globalCompositeOperation = 'source-over';
  return tex(c);
};

/* ── geometry ── */

/* one grass blade, a unit tall and a unit wide at the root, tapering to a point and curving forward a little */
const bladeGeometry = () => {
  const SEG = 4;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEG; i += 1) {
    const t = i / SEG;
    const w = 0.5 * (1 - Math.pow(t, 1.5));
    const z = 0.12 * t * t;
    if (i < SEG) {
      pos.push(-w, t, z, w, t, z);
      uv.push(0, t, 1, t);
      nor.push(0, 1, 0, 0, 1, 0);
    } else {
      pos.push(0, t, z);
      uv.push(0.5, 1);
      nor.push(0, 1, 0);
    }
  }
  for (let i = 0; i < SEG - 1; i += 1) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const last = (SEG - 1) * 2;
  idx.push(last, last + 1, last + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
};

/* a flower on a unit-tall stem (two crossed strips), its head either a disc at the top facing the sky, tipped a
   little, or for the seed grasses a crossed pair of upright cards. Group 0 is the stem, group 1 the head */
const flowerGeometry = (headR: number, spike: boolean) => {
  const stemA = new THREE.PlaneGeometry(0.005, 1);
  stemA.translate(0, 0.5, 0);
  const stemB = stemA.clone();
  stemB.rotateY(Math.PI / 2);
  const stem = mergeGeometries([stemA, stemB]);
  let headGeo: THREE.BufferGeometry;
  if (spike) {
    const a = new THREE.PlaneGeometry(0.03, 0.16);
    a.translate(0, 0.92, 0);
    const b = a.clone();
    b.rotateY(Math.PI / 2);
    headGeo = mergeGeometries([a, b]);
  } else {
    headGeo = new THREE.CircleGeometry(headR, 10);
    headGeo.rotateX(-Math.PI / 2 + 0.32);
    headGeo.translate(0, 1, 0);
  }
  const geo = mergeGeometries([stem, headGeo], true);
  geo.groups.forEach((gr, i) => (gr.materialIndex = i));
  return geo;
};

/* a posy card: two crossed upright squares, a unit wide and tall, standing on the ground */
const cardGeometry = () => {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, 0.5, 0);
  const b = a.clone();
  b.rotateY(Math.PI / 2);
  return mergeGeometries([a, b]);
};

/* ── the meadow ── */

export type MeadowOptions = {
  /* the middle of the stage, on the ground */
  centre: THREE.Vector3;
  /* the piano's outline from above (x across, y from the keyboard toward the tail), its legs, and the pedals */
  outline: THREE.Vector2[];
  legs: [number, number][];
  /* the 1-bit stage light, so the cropped round of grass lies exactly where its pool of light fell */
  spot: { position: THREE.Vector3; target: THREE.Vector3; angle: number; penumbra: number };
  /* 1 for a full meadow; less on small or slow screens */
  quality: number;
  /* to render the clouds as volumes, once, at load */
  renderer?: THREE.WebGLRenderer;
};

export type Meadow = {
  group: THREE.Group;
  /* a small stand-in for the sky and the plain, for reflections */
  envScene: THREE.Scene;
  /* the plain's colour in envScene, so a glossy finish can be given reflections of a darker field */
  envGround: THREE.MeshBasicMaterial;
  /* toward the sun */
  sunDir: THREE.Vector3;
  sunColour: THREE.Color;
  /* the colour of the air at the horizon, for fog */
  haze: THREE.Color;
  update: (seconds: number, camPos: THREE.Vector3, camDir: THREE.Vector3) => void;
};

/* built a slice at a time: each yield is a point where the page can draw a frame before the next piece is made, so
   the meadow can be put together in the background without stalling the stage (colourRoom.ts drives it) */
export function* buildMeadow(o: MeadowOptions): Generator<void, Meadow, void> {
  const C = o.centre;
  const q = Math.max(0.2, Math.min(1, o.quality));
  const group = new THREE.Group();

  const sunDir = V(-0.78, 0.86, 0.4).normalize();
  const sunColour = new THREE.Color('#fff4e2');
  const haze = new THREE.Color('#d3e6f0');
  const wind = new THREE.Vector2(0.83, 0.56).normalize();

  const terrainNoise = makeNoise(5);
  const patchNoise = makeNoise(17);
  const pondNoise = makeNoise(19);
  const isleNoise = makeNoise(27);
  const driftNoise = makeNoise(23);
  const hueNoise = makeNoise(29);

  /* how strongly the stage light fell on a spot of floor, 0 to 1, with the same cone and soft edge as the light */
  const spotAxis = o.spot.target.clone().sub(o.spot.position).normalize();
  const cosOuter = Math.cos(o.spot.angle);
  const cosInner = Math.cos(o.spot.angle * (1 - o.spot.penumbra));
  const toFloor = new THREE.Vector3();
  const litAt = (x: number, z: number) => {
    toFloor.set(x - o.spot.position.x, -o.spot.position.y, z - o.spot.position.z).normalize();
    return smooth(cosOuter, cosInner, toFloor.dot(spotAxis));
  };

  /* water: long pools running across the plain, one crossing behind the piano, with grassy islands in them */
  const WATER = -0.08;
  const pondAt = (x: number, z: number) => {
    const r = Math.hypot(x - C.x, z - C.z);
    const n = pondNoise.fbm(x * 0.022, z * 0.065, 3);
    const band = Math.exp(-((z - (C.z - 14 + 3.5 * Math.sin(x * 0.11 + 1.3))) ** 2) / 10);
    const p = Math.max(smooth(0.55, 0.61, n), smooth(0.25, 0.45, band * (0.6 + n)));
    return p * smooth(8, 11, r) * (1 - smooth(70, 110, r));
  };
  const isleAt = (x: number, z: number) => smooth(0.6, 0.7, isleNoise.fbm(x * 0.09 + 3, z * 0.14 - 5, 3));

  /* the ground: dead flat where the light fell, the faintest swell further out, and dipping into the pools */
  const heightAt = (x: number, z: number) => {
    const r = Math.hypot(x - C.x, z - C.z);
    const swell = terrainNoise.fbm(x * 0.03, z * 0.03) * 0.3 * smooth(8, 30, r);
    return swell - pondAt(x, z) * (0.5 - 0.62 * isleAt(x, z));
  };
  const dry = (x: number, z: number) => heightAt(x, z) > WATER + 0.025;

  /* drifts of flowers: bands across the plain, thickest along the pool banks, none in the cropped round. The hue
     picks which flowers a drift is made of */
  const driftAt = (x: number, z: number) => {
    const p = pondAt(x, z);
    const bank = smooth(0.02, 0.3, p) * (1 - smooth(0.55, 0.9, p));
    const d = smooth(0.46, 0.68, driftNoise.fbm(x * 0.06, z * 0.11)) + bank * 0.8;
    return Math.min(1, d) * (1 - litAt(x, z));
  };
  const hueAt = (x: number, z: number) => (hueNoise.fbm(x * 0.035, z * 0.035) * 3.1) % 1;
  const DRIFT = { x0: C.x - 60, z0: C.z - 60, size: 120 };
  const driftTex = (() => {
    const S = 256;
    const [c, g] = canvas(S, S);
    const img = g.createImageData(S, S);
    for (let j = 0; j < S; j += 1) {
      for (let i = 0; i < S; i += 1) {
        const x = DRIFT.x0 + ((i + 0.5) / S) * DRIFT.size;
        const z = DRIFT.z0 + ((j + 0.5) / S) * DRIFT.size;
        const k = (j * S + i) * 4;
        img.data[k] = driftAt(x, z) * 255;
        img.data[k + 1] = hueAt(x, z) * 255;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const t = tex(c, { srgb: false });
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  })();
  yield;

  /* ── where the piano keeps the sky off the grass: contact shade under the case, the bench, the legs ── */
  const AO = { x0: -1.7, z0: -2.6, sx: 3.4, sz: 4.6 };
  const aoTex = (() => {
    const PX = 150;
    const [cc, cg] = canvas(Math.round(AO.sx * PX), Math.round(AO.sz * PX));
    const at = (x: number, z: number) => [(x - AO.x0) * PX, (z - AO.z0) * PX] as const;
    cg.filter = 'blur(26px)';
    cg.fillStyle = 'rgba(0,0,0,0.55)';
    cg.beginPath();
    o.outline.forEach((p, i) => {
      const [x, y] = at(p.x, -p.y);
      if (i) cg.lineTo(x, y);
      else cg.moveTo(x, y);
    });
    cg.closePath();
    cg.fill();
    const [bx, bz] = at(-0.4, 0.66 - 0.19);
    cg.fillStyle = 'rgba(0,0,0,0.4)';
    cg.fillRect(bx, bz, 0.8 * PX, 0.38 * PX);
    cg.filter = 'blur(5px)';
    cg.fillStyle = 'rgba(0,0,0,0.85)';
    [...o.legs, [0, -0.34] as [number, number], [-0.32, 0.54], [0.32, 0.54], [-0.32, 0.78], [0.32, 0.78]].forEach(([x, z]) => {
      const [px, pz] = at(x, z);
      cg.beginPath();
      cg.arc(px, pz, 0.06 * PX, 0, Math.PI * 2);
      cg.fill();
    });
    return tex(cc);
  })();
  yield;
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(AO.sx, AO.sz),
    new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(AO.x0 + AO.sx / 2, 0.004, AO.z0 + AO.sz / 2);
  group.add(contact);

  const U: Uniforms = {
    uTime: { value: 0 },
    uWind: { value: wind },
    uCentre: { value: new THREE.Vector2(C.x, C.z) },
    uBend: { value: 0.75 },
    uAO: { value: aoTex },
    uAOBox: { value: new THREE.Vector4(AO.x0, AO.z0, AO.sx, AO.sz) },
    uSunBack: { value: 0 },
    uDrift: { value: driftTex },
    uDriftBox: { value: new THREE.Vector4(DRIFT.x0, DRIFT.z0, DRIFT.size, DRIFT.size) },
    uFlowers: { value: PALETTE.map((h) => new THREE.Color(h)) },
  };

  /* ── the ground: a disc of rings, close together near the piano and wide apart out to the horizon ── */
  {
    const RINGS = 150;
    const SEGS = 240;
    const RMAX = 850;
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const lush = new THREE.Color('#62b83c');
    const deep = new THREE.Color('#3f8f2e');
    const sunny = new THREE.Color('#b0dc4e');
    const cropped = new THREE.Color('#a6c45c');
    const bank = new THREE.Color('#4d7a3a');
    const c = new THREE.Color();
    const vert = (x: number, z: number) => {
      const h = heightAt(x, z);
      pos.push(x, h, z);
      uv.push(x / 2.2, z / 2.2);
      const n1 = patchNoise.fbm(x * 0.05, z * 0.05);
      const n2 = patchNoise.fbm(x * 0.18 + 40, z * 0.18 - 7);
      c.copy(lush)
        .lerp(deep, smooth(0.35, 0.65, n1) * 0.7)
        .lerp(sunny, smooth(0.5, 0.75, n2) * 0.6)
        .lerp(cropped, litAt(x, z) * 0.8)
        .lerp(bank, smooth(0, -0.3, h) * 0.9);
      col.push(c.r, c.g, c.b);
    };
    vert(C.x, C.z);
    for (let i = 1; i <= RINGS; i += 1) {
      const r = RMAX * Math.pow(i / RINGS, 2.6);
      for (let j = 0; j < SEGS; j += 1) {
        const a = (j / SEGS) * Math.PI * 2;
        vert(C.x + Math.cos(a) * r, C.z + Math.sin(a) * r);
      }
      /* the noise for every vertex is the slow part: a few rings per slice */
      if (i % 12 === 0) yield;
    }
    for (let j = 0; j < SEGS; j += 1) idx.push(0, 1 + ((j + 1) % SEGS), 1 + j);
    for (let i = 1; i < RINGS; i += 1) {
      const a0 = 1 + (i - 1) * SEGS;
      const b0 = 1 + i * SEGS;
      for (let j = 0; j < SEGS; j += 1) {
        const j1 = (j + 1) % SEGS;
        idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const groundMat = patch(new THREE.MeshLambertMaterial({ map: grassTexture(), vertexColors: true }), 'ground', U);
    const ground = new THREE.Mesh(geo, groundMat);
    ground.receiveShadow = true;
    group.add(ground);
  }
  yield;

  /* ── the pools: a still mirror of the sky, rippling faintly, deepening to blue looking down into it ── */
  const water = new Reflector(new THREE.PlaneGeometry(240, 240), {
    textureWidth: Math.max(256, Math.round(window.innerWidth * 0.5)),
    textureHeight: Math.max(256, Math.round(window.innerHeight * 0.5)),
    clipBias: 0.003,
    multisample: 0,
    shader: {
      name: 'MeadowWater',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#1f6aa6') },
        uShallow: { value: new THREE.Color('#58b0d6') },
        uHaze: { value: haze },
        uFog: { value: new THREE.Vector2(60, 1400) },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          vUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uHaze;
        uniform vec2 uFog;
        varying vec4 vUv;
        varying vec3 vWorld;
        float wHash(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float wNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        void main() {
          vec2 p = vWorld.xz;
          vec2 ripple = vec2(wNoise(p * 1.7 + vec2(uTime * 0.35, 0.0)) - 0.5, wNoise(p * 1.5 - vec2(0.0, uTime * 0.3) + 7.0) - 0.5);
          ripple += 0.5 * vec2(wNoise(p * 5.0 + uTime * 0.8) - 0.5, wNoise(p * 4.3 - uTime * 0.7 + 3.0) - 0.5);
          vec4 uv = vUv;
          uv.xy += ripple * 0.01 * uv.w;
          vec3 refl = texture2DProj(tDiffuse, uv).rgb;
          vec3 v = normalize(cameraPosition - vWorld);
          float fres = 0.42 + 0.58 * pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);
          vec3 body = mix(uShallow, uDeep, clamp(v.y * 1.4, 0.0, 1.0));
          vec3 col = mix(body, refl * vec3(0.92, 0.97, 1.0), fres);
          float d = length(cameraPosition - vWorld);
          col = mix(col, uHaze, clamp((d - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    },
  });
  water.rotation.x = -Math.PI / 2;
  water.position.set(C.x, WATER, C.z);
  group.add(water);
  const waterTime = (water.material as THREE.ShaderMaterial).uniforms.uTime;
  yield;

  /* scatter points over a ring of the plain, evenly by area */
  const scatter = (count: number, r0: number, r1: number, seed: number, each: (x: number, z: number, rr: number, r: () => number) => void) => {
    const r = rng(seed);
    for (let i = 0; i < count; i += 1) {
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(r0 * r0 + r() * (r1 * r1 - r0 * r0));
      each(C.x + Math.cos(a) * rr, C.z + Math.sin(a) * rr, rr, r);
    }
  };

  const pos3 = new THREE.Vector3();
  const scl3 = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();
  const onMeadowLayer = (obj: THREE.Object3D) => {
    obj.layers.set(MEADOW_LAYER);
    group.add(obj);
  };

  /* ── grass: cropped close where the light fell, long beyond its soft edge, in drifts of slightly different
     greens, down to the water's edge and out on the islands ── */
  {
    const near = Math.round(28000 * q);
    const far = Math.round(38000 * q);
    const mat = patch(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'blade', U);
    const grass = new THREE.InstancedMesh(bladeGeometry(), mat, near + far);
    grass.receiveShadow = true;
    grass.castShadow = false;
    let n = 0;
    const place = (x: number, z: number, rr: number, r: () => number, farZone: boolean) => {
      if (!dry(x, z)) return;
      const lit = litAt(x, z);
      /* the cropped round is thinner, a worn lawn */
      if (r() < lit * 0.55) return;
      const tuft = patchNoise.fbm(x * 0.09, z * 0.09);
      let h = farZone ? lerp(0.35, 0.8, r()) : lerp(0.32, 0.6, r());
      h *= 0.75 + tuft * 0.6;
      h = lerp(h, lerp(0.025, 0.06, r()), lit);
      const w = farZone ? lerp(0.022, 0.036, r()) : lerp(0.01, 0.018, r());
      eul.set((r() - 0.5) * 0.35, r() * Math.PI * 2, (r() - 0.5) * 0.35, 'YXZ');
      quat.setFromEuler(eul);
      pos3.set(x, heightAt(x, z) - 0.01, z);
      scl3.set(w, h, h);
      mtx.compose(pos3, quat, scl3);
      grass.setMatrixAt(n, mtx);
      if (r() < 0.05) col.setHSL(0.13 + r() * 0.04, 0.5, 0.55 + r() * 0.1);
      else col.setHSL(0.22 + r() * 0.07 - tuft * 0.03, 0.6 + r() * 0.22, 0.36 + r() * 0.14 + tuft * 0.05 + lit * 0.06);
      grass.setColorAt(n, col);
      n += 1;
    };
    scatter(near, 0, 9, 41, (x, z, rr, r) => place(x, z, rr, r, false));
    scatter(far, 8.5, 30, 42, (x, z, rr, r) => place(x, z, rr, r, true));
    grass.count = n;
    onMeadowLayer(grass);
  }
  yield;

  /* ── flowers on stems: daisies, buttercups, cornflowers, poppies, pink cosmos, clover and seed grasses, in the
     drifts, thickest along the banks, none in the cropped round ── */
  {
    const stemMat = patch(new THREE.MeshLambertMaterial({ color: '#5f9a39', side: THREE.DoubleSide }), 'plant', U);
    type FlowerKind = { map: THREE.Texture; headR: number; spike?: boolean; count: number; r1: number; stem: [number, number]; size: [number, number]; seed: number; hue: [number, number] };
    const kinds: FlowerKind[] = [
      { map: daisyTexture(), headR: 0.024, count: 5200, r1: 20, stem: [0.16, 0.38], size: [0.8, 1.25], seed: 101, hue: [0.2, 0.45] },
      { map: buttercupTexture(), headR: 0.016, count: 4000, r1: 20, stem: [0.24, 0.5], size: [0.8, 1.2], seed: 102, hue: [0.4, 0.62] },
      { map: cornflowerTexture(), headR: 0.02, count: 1800, r1: 20, stem: [0.32, 0.58], size: [0.85, 1.2], seed: 103, hue: [0.85, 1] },
      { map: poppyTexture(), headR: 0.03, count: 1200, r1: 20, stem: [0.38, 0.62], size: [0.8, 1.15], seed: 104, hue: [0.6, 0.78] },
      { map: cosmosTexture(), headR: 0.032, count: 3800, r1: 20, stem: [0.4, 0.7], size: [0.8, 1.2], seed: 106, hue: [0, 0.22] },
      { map: cloverTexture(), headR: 0.014, count: 3600, r1: 20, stem: [0.1, 0.22], size: [0.9, 1.3], seed: 107, hue: [0.55, 0.85] },
      { map: seedHeadTexture(), headR: 0, spike: true, count: 2400, r1: 22, stem: [0.55, 0.95], size: [0.8, 1.2], seed: 105, hue: [0, 1] },
    ];
    kinds.forEach((k) => {
      const count = Math.round(k.count * q);
      const headMat = patch(new THREE.MeshLambertMaterial({ map: k.map, alphaTest: 0.45, side: THREE.DoubleSide }), 'plant', U);
      const mesh = new THREE.InstancedMesh(flowerGeometry(k.headR, !!k.spike), [stemMat, headMat], count);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      let n = 0;
      scatter(count * 6, 1.2, k.r1, k.seed, (x, z, rr, r) => {
        if (n >= count || !dry(x, z)) return;
        const d = driftAt(x, z);
        const h = hueAt(x, z);
        /* most of each kind grows in the drifts of its own colour, the odd one anywhere */
        const mine = h >= k.hue[0] && h <= k.hue[1] ? 1 : 0.12;
        if (r() > (d * 0.9 + 0.04) * mine) return;
        const stem = lerp(k.stem[0], k.stem[1], r());
        const size = lerp(k.size[0], k.size[1], r());
        eul.set((r() - 0.5) * 0.25, r() * Math.PI * 2, (r() - 0.5) * 0.25, 'YXZ');
        quat.setFromEuler(eul);
        pos3.set(x, heightAt(x, z) - 0.01, z);
        scl3.set(size, stem, size);
        mtx.compose(pos3, quat, scl3);
        mesh.setMatrixAt(n, mtx);
        n += 1;
      });
      mesh.count = n;
      onMeadowLayer(mesh);
    });
  }
  yield;

  /* ── posies: little bunches of flowers on one card each, by the tens of thousands, so the drifts are carpets
     right out across the plain ── */
  {
    const count = Math.round(42000 * q);
    const mat = patch(new THREE.MeshLambertMaterial({ map: posyAtlas(), alphaTest: 0.5, side: THREE.DoubleSide }), 'card', U);
    const geo = cardGeometry();
    const cells = new Float32Array(count * 2);
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 2));
    const posies = new THREE.InstancedMesh(geo, mat, count);
    posies.receiveShadow = true;
    posies.castShadow = false;
    /* which posies each drift colour is made of: pink, white, yellow, magenta, lavender (and the odd red, pale
       pink or blue mixed in) */
    const byHue = [
      [0, 6, 0, 5],
      [2, 2, 6, 3],
      [3, 3, 2, 5],
      [1, 1, 0, 7],
      [4, 4, 7, 1],
    ];
    let n = 0;
    scatter(count * 3, 1.5, 45, 140, (x, z, rr, r) => {
      if (n >= count || !dry(x, z)) return;
      const d = driftAt(x, z);
      if (r() > d * 0.95 + 0.02) return;
      const set = byHue[Math.min(4, Math.floor(hueAt(x, z) * 5))];
      const cell = set[Math.floor(r() * set.length)];
      cells[n * 2] = (cell % 4) * 0.25;
      cells[n * 2 + 1] = (1 - Math.floor(cell / 4)) * 0.5;
      const w = lerp(0.18, 0.32, r()) * (rr > 20 ? 1.4 : 1);
      const h = lerp(0.16, 0.3, r()) * (rr > 20 ? 1.3 : 1);
      eul.set(0, r() * Math.PI * 2, 0);
      quat.setFromEuler(eul);
      pos3.set(x, heightAt(x, z) - 0.02, z);
      scl3.set(w, h, w);
      mtx.compose(pos3, quat, scl3);
      posies.setMatrixAt(n, mtx);
      n += 1;
    });
    posies.count = n;
    onMeadowLayer(posies);
  }
  yield;

  /* ── mountains: great rocky peaks with snow on their shoulders, green at their feet, the far ones paler ── */
  const mountain = (ax: number, dist: number, R: number, H: number, seed: number, snowline: number) => {
    const { noise } = makeNoise(seed);
    const r = rng(seed + 1);
    const ridged = (x: number, z: number) => {
      let s = 0;
      let a = 0.5;
      let f = 1;
      let norm = 0;
      for (let k = 0; k < 5; k += 1) {
        const v = 1 - Math.abs(noise(x * f + 17, z * f - 5) * 2 - 1);
        s += v * v * a;
        norm += a;
        a *= 0.5;
        f *= 2.1;
      }
      return s / norm;
    };
    const peaks = [
      { x: 0, z: 0, r: R, h: 1 },
      { x: (r() - 0.5) * R * 0.9, z: (r() - 0.5) * R * 0.5, r: R * 0.55, h: 0.55 + r() * 0.25 },
      { x: (r() - 0.5) * R * 1.1, z: (r() - 0.5) * R * 0.5, r: R * 0.45, h: 0.4 + r() * 0.2 },
    ];
    const N = 120;
    const geo = new THREE.PlaneGeometry(R * 2, R * 2, N, N);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 1) {
      const x = p.getX(i);
      const z = p.getZ(i);
      let f = 0;
      peaks.forEach((pk) => {
        f = Math.max(f, pk.h * Math.pow(Math.max(0, 1 - Math.hypot(x - pk.x, z - pk.z) / pk.r), 1.35));
      });
      p.setY(i, H * f * (0.5 + 0.65 * ridged((x / R) * 2.2, (z / R) * 2.2)) - 12);
    }
    geo.computeVertexNormals();
    const nAttr = geo.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(p.count * 3);
    const green = new THREE.Color('#5f9e4a');
    const rock = new THREE.Color('#6b7789');
    const crag = new THREE.Color('#465264');
    const snow = new THREE.Color('#f5f8fc');
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i += 1) {
      const t = (p.getY(i) + 12) / H;
      const slope = 1 - nAttr.getY(i);
      const nn = noise(p.getX(i) * 0.03 + 50, p.getZ(i) * 0.03);
      c.copy(rock).lerp(crag, smooth(0.25, 0.6, slope) * 0.8 + (nn - 0.5) * 0.4);
      c.lerp(green, 1 - smooth(0.1 + nn * 0.1, 0.26 + nn * 0.1, t));
      c.lerp(snow, smooth(snowline - 0.05 + nn * 0.12, snowline + 0.05 + nn * 0.12, t) * (1 - smooth(0.45, 0.75, slope)));
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.position.set(C.x + Math.cos(ax) * dist, 0, C.z + Math.sin(ax) * dist);
    m.rotation.y = r() * Math.PI * 2;
    group.add(m);
  };
  /* behind the piano, seen past its tail: the two big ones either side, a paler one between them far behind the
     cloud, and lower ranges round the rest of the horizon */
  mountain(-2.25, 560, 260, 230, 401, 0.55);
  yield;
  mountain(-0.95, 600, 280, 210, 402, 0.58);
  yield;
  mountain(-1.55, 820, 260, 190, 403, 0.5);
  yield;
  mountain(0.4, 700, 300, 150, 404, 0.62);
  yield;
  mountain(1.5, 720, 320, 130, 405, 0.66);
  yield;
  mountain(2.7, 680, 300, 160, 406, 0.6);
  yield;

  /* ── the sky: deep blue overhead paling to haze at the horizon, a glow round the sun, faint high wisps ── */
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uSun: { value: sunDir },
      uZenith: { value: new THREE.Color('#1f63c8') },
      uMid: { value: new THREE.Color('#4f9be6') },
      uHorizon: { value: haze },
      uGlow: { value: new THREE.Color('#fff1d2') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      varying vec3 vDir;
      float sHash(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float sNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), u.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, h));
        col = mix(col, uZenith, smoothstep(0.14, 0.75, h));
        col = mix(col, uHorizon * 0.96, 1.0 - smoothstep(-0.05, 0.0, h));
        vec2 q = d.xz / max(h + 0.12, 0.05);
        float w = sNoise(q * vec2(0.9, 3.2) + 7.0) * 0.6 + sNoise(q * vec2(2.1, 7.0)) * 0.4;
        col = mix(col, vec3(0.92, 0.95, 1.0), smoothstep(0.62, 0.85, w) * 0.25 * smoothstep(0.08, 0.35, h));
        float s = max(dot(d, normalize(uSun)), 0.0);
        col += uGlow * (pow(s, 6.0) * 0.18 + pow(s, 48.0) * 0.5);
        col += uGlow * smoothstep(0.99955, 0.9998, s) * 6.0;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 32), skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.add(sky);
  yield;

  /* ── clouds: one enormous cumulus piled up behind the piano between the two big mountains, banks of mist round
     the mountains' feet, and smaller cumulus about the rest of the sky, each lit from whichever side the sun is ── */
  const clouds = new THREE.Group();
  clouds.position.set(C.x, 0, C.z);
  /* rendered as volumes where the GPU can, a little smaller than the painted ones (they're soft anyway) */
  const bakeScale = q < 1 ? 0.55 : 0.75;
  /* a slice at a time: yields while the GPU bakes it, falls back to painting it where it can't */
  function* cumulusTexture(seed: number, tower: number, W = 1024, H = 640, count = 380): Generator<void, THREE.Texture, void> {
    if (o.renderer) {
      const run = bakeCumulusSlices(o.renderer, seed, tower, Math.round(W * bakeScale), Math.round(H * bakeScale), Math.round(count / 6));
      let step = run.next();
      while (!step.done) {
        yield;
        step = run.next();
      }
      if (step.value) return step.value;
    }
    return paintCumulus(seed, tower, W, H, count);
  }
  /* drive one of those from the meadow's own slices */
  let cloudTex: THREE.Texture | null = null;
  {
    const sunFlat = new THREE.Vector2(sunDir.x, sunDir.z).normalize();
    const add = (map: THREE.Texture, a: number, R: number, y: number, w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false }));
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      m.position.set(dx * R, y + h / 2, dz * R);
      m.lookAt(0, y + h / 2, 0);
      /* painted lit from the left; mirror it where the sun is to the right as seen from the piano */
      if (sunFlat.x * -dz + sunFlat.y * dx > 0) m.scale.x = -1;
      m.renderOrder = -4;
      clouds.add(m);
    };
    const r = rng(93);
    /* the great one */
    const great = cumulusTexture(1, 1.35, 2048, 1600, 900);
    for (let st = great.next(); ; st = great.next()) {
      if (st.done) {
        cloudTex = st.value;
        break;
      }
      yield;
    }
    add(cloudTex as THREE.Texture, -1.6, 760, -30, 640, 500);
    yield;
    /* mist banks along the feet of the mountains */
    const mist: THREE.Texture[] = [];
    for (const [seed, tower] of [
      [7, 0.22],
      [8, 0.28],
    ]) {
      const run = cumulusTexture(seed, tower, 1024, 400, 260);
      for (let st = run.next(); ; st = run.next()) {
        if (st.done) {
          mist.push(st.value);
          break;
        }
        yield;
      }
      yield;
    }
    [-2.45, -2.1, -1.85, -1.1, -0.8, -1.4, 0.3, 0.55, 1.4, 1.7, 2.6, 2.9].forEach((a, i) => {
      const w = lerp(220, 380, r());
      add(mist[i % 2], a + (r() - 0.5) * 0.15, lerp(470, 560, r()), -14, w, w * 0.39);
    });
    /* fair-weather cumulus about the sky */
    const small: THREE.Texture[] = [];
    for (const [seed, tower, W, H] of [
      [4, 0.45, 768, 480],
      [5, 0.35, 768, 480],
      [6, 0.55, 768, 480],
      [2, 0.8, 1024, 640],
    ]) {
      const run = cumulusTexture(seed, tower, W, H);
      for (let st = run.next(); ; st = run.next()) {
        if (st.done) {
          small.push(st.value);
          break;
        }
        yield;
      }
      yield;
    }
    for (let k = 0; k < 14; k += 1) {
      const a = r() * Math.PI * 2;
      if (Math.abs(a - (Math.PI * 2 - 1.6)) < 0.35) continue;
      const w = lerp(90, 200, r());
      add(small[k % 4], a, lerp(620, 800, r()), lerp(120, 330, r()), w, w * 0.62);
    }
  }
  group.add(clouds);
  yield;

  /* ── dandelion fluff drifting on the wind, round the piano ── */
  const FLUFF = Math.round(260 * Math.max(0.5, q));
  const fluffBase = new Float32Array(FLUFF * 4);
  {
    const r = rng(111);
    for (let i = 0; i < FLUFF; i += 1) {
      fluffBase[i * 4] = (r() - 0.5) * 18;
      fluffBase[i * 4 + 1] = 0.2 + r() * 3.2;
      fluffBase[i * 4 + 2] = (r() - 0.5) * 18;
      fluffBase[i * 4 + 3] = r() * 100;
    }
  }
  const fluffGeo = new THREE.BufferGeometry();
  fluffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLUFF * 3), 3));
  const fluff = new THREE.Points(
    fluffGeo,
    new THREE.PointsMaterial({ map: fluffTexture(), size: 0.05, transparent: true, depthWrite: false, sizeAttenuation: true }),
  );
  fluff.frustumCulled = false;
  onMeadowLayer(fluff);

  /* ── a few cabbage whites, wandering ── */
  const wingMat = new THREE.MeshLambertMaterial({ map: wingTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const wingGeo = new THREE.PlaneGeometry(0.034, 0.03);
  wingGeo.rotateX(-Math.PI / 2);
  wingGeo.translate(0.017, 0, 0);
  const bodyGeo = new THREE.BoxGeometry(0.004, 0.004, 0.022);
  const bodyMat = new THREE.MeshLambertMaterial({ color: '#2b2a26' });
  const flyers = Array.from({ length: 5 }, (_, i) => {
    const r = rng(120 + i);
    const g = new THREE.Group();
    const left = new THREE.Mesh(wingGeo, wingMat);
    const right = new THREE.Mesh(wingGeo, wingMat);
    right.scale.x = -1;
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    [left, right, body].forEach((m) => m.layers.set(MEADOW_LAYER));
    g.add(left, right, body);
    group.add(g);
    const a = r() * Math.PI * 2;
    const d = lerp(2.2, 5, r());
    return {
      g,
      left,
      right,
      cx: C.x + Math.cos(a) * d,
      cz: C.z + Math.sin(a) * d,
      ax: lerp(1.2, 2.6, r()),
      az: lerp(1.2, 2.6, r()),
      fa: lerp(0.12, 0.22, r()),
      fb: lerp(0.1, 0.2, r()),
      y: lerp(0.35, 1.1, r()),
      ph: r() * 100,
    };
  });
  const flyAt = (f: (typeof flyers)[number], t: number, out: THREE.Vector3) =>
    out.set(
      f.cx + Math.sin(t * f.fa * 6.28 + f.ph) * f.ax + Math.sin(t * 1.7 + f.ph) * 0.25,
      f.y + Math.sin(t * 1.3 + f.ph) * 0.3 + Math.sin(t * 7.1 + f.ph * 2) * 0.05,
      f.cz + Math.sin(t * f.fb * 6.28 + f.ph * 1.3) * f.az + Math.cos(t * 1.3 + f.ph) * 0.25,
    );
  const here = new THREE.Vector3();
  const ahead = new THREE.Vector3();

  /* ── reflections: a small sky and plain, with the sun, for the lacquer to show ── */
  const envScene = new THREE.Scene();
  const envGroundMat = new THREE.MeshBasicMaterial({ color: '#56892f' });
  {
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), skyMat);
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(40, 32), envGroundMat);
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -1.2;
    const envSun = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3dc').multiplyScalar(18) }));
    envSun.position.copy(sunDir).multiplyScalar(30);
    envScene.add(envSky, envGround, envSun);
    const r = rng(131);
    const puff = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f3f6fb').multiplyScalar(1.1) });
    for (let k = 0; k < 7; k += 1) {
      const a = r() * Math.PI * 2;
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), puff);
      m.scale.set(lerp(4, 8, r()), lerp(2.5, 4.5, r()), lerp(4, 8, r()));
      m.position.set(Math.cos(a) * 32, lerp(3, 9, r()), Math.sin(a) * 32);
      envScene.add(m);
    }
  }

  const fluffPos = fluffGeo.attributes.position as THREE.BufferAttribute;
  const wrap = (v: number, half: number) => ((((v + half) % (half * 2)) + half * 2) % (half * 2)) - half;

  return {
    group,
    envScene,
    envGround: envGroundMat,
    sunDir,
    sunColour,
    haze,
    update(seconds, camPos, camDir) {
      const t = seconds % 900;
      U.uTime.value = t;
      waterTime.value = t;
      U.uSunBack.value = Math.pow(Math.max(0, camDir.dot(sunDir)), 2);
      sky.position.copy(camPos);
      clouds.rotation.y = Math.sin(seconds * 0.004) * 0.05;

      for (let i = 0; i < FLUFF; i += 1) {
        const ph = fluffBase[i * 4 + 3];
        fluffPos.setXYZ(
          i,
          C.x + wrap(fluffBase[i * 4] + wind.x * seconds * 0.55 + Math.sin(seconds * 0.7 + ph) * 0.3, 9),
          fluffBase[i * 4 + 1] + Math.sin(seconds * 0.9 + ph) * 0.25 + Math.sin(seconds * 2.3 + ph * 2) * 0.06,
          C.z + wrap(fluffBase[i * 4 + 2] + wind.y * seconds * 0.55 + Math.cos(seconds * 0.6 + ph) * 0.3, 9),
        );
      }
      fluffPos.needsUpdate = true;

      flyers.forEach((f) => {
        flyAt(f, seconds, here);
        flyAt(f, seconds + 0.06, ahead);
        f.g.position.copy(here);
        f.g.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z);
        const flap = 0.3 + 1.05 * Math.abs(Math.sin(seconds * 26 + f.ph));
        f.left.rotation.z = flap;
        f.right.rotation.z = -flap;
      });
    },
  };
}

/* all at once, for anything that needs the meadow now */
export const createMeadow = (o: MeadowOptions): Meadow => {
  const run = buildMeadow(o);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
};
