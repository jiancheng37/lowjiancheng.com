import * as THREE from 'three';
import { canvas, rng, tex } from './paint';

/* ──────────────────────────────────────────────────────────────────────────
   Cumulus, rendered as volumes rather than painted as discs: once, at load, each cloud picture is raymarched on
   the GPU and read back into an ordinary texture for the meadow's cloud cards.

   The shape is a few dozen billows (spheres) laid out under a lumpy skyline, blended into one surface and stored
   as a distance field in a small 3D texture; the shader roughens that surface with several octaves of noise
   (lumps on lumps, the cauliflower look), cuts a flat base, and marches through it toward the viewer. Light is
   the sun from the upper left (how far it gets through the cloud, plus a share that has bounced about inside),
   blue light from the sky above, and a little grey bounce from below on the base.
   ────────────────────────────────────────────────────────────────────────── */

const BASE = 0.12; // the flat base, as a share of the picture's height from the bottom
const GRID = 80; // distance-field cells per unit of height
const SMOOTH = 0.06; // how broadly neighbouring billows blend into one another
const PAD = 0.1; // how far out from each billow its distance is worked out

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uSdf;
uniform vec3 uLo;
uniform vec3 uHi;
uniform float uA;
uniform float uBase;
uniform vec3 uL;
uniform float uSeed;
varying vec2 vUv;

float h3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float n3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z
  );
}
float sdf(vec3 p) {
  vec3 t = (p - uLo) / (uHi - uLo);
  if (any(lessThan(t, vec3(0.0))) || any(greaterThan(t, vec3(1.0)))) return 0.2;
  return (texture(uSdf, t).r - 0.5) * 0.4;
}
float density(vec3 p) {
  float d = sdf(p);
  if (d > 0.1) return 0.0;
  vec3 q = p + vec3(uSeed);
  /* lumps on lumps */
  float b = n3(q * 3.0) * 0.34 + n3(q * 7.0) * 0.3 + n3(q * 15.0) * 0.18 + n3(q * 31.0) * 0.11 + n3(q * 65.0) * 0.07;
  d += (0.5 - b) * 0.17;
  float den = smoothstep(0.0, -0.014, d);
  /* a flat, slightly ragged base */
  den *= smoothstep(uBase - 0.01, uBase + 0.03 + n3(q * 20.0) * 0.02, p.y);
  /* and nothing reaching the picture's edges */
  float u = (p.x - uLo.x) / (uHi.x - uLo.x);
  den *= smoothstep(0.0, 0.035, u) * smoothstep(1.0, 0.965, u) * smoothstep(1.0, 0.97, p.y);
  return den;
}

void main() {
  vec2 xy = vec2((vUv.x - 0.5) * uA, vUv.y);
  if (sdf(vec3(xy, 0.0)) > 0.3) {
    gl_FragColor = vec4(0.0);
    return;
  }
  const int STEPS = 96;
  float z0 = uHi.z;
  float dz = (uHi.z - uLo.z) / float(STEPS);
  float T = 1.0;
  vec3 col = vec3(0.0);
  float jit = h3(vec3(gl_FragCoord.xy, uSeed));
  vec3 sun = vec3(1.0, 0.97, 0.92) * 0.95;
  vec3 skyTop = vec3(0.55, 0.68, 0.95);
  vec3 below = vec3(0.5, 0.53, 0.56);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = vec3(xy, z0 - (float(i) + jit) * dz);
    float den = density(p);
    if (den < 0.01) continue;
    float sig = den * 90.0;
    /* toward the sun */
    float od = 0.0;
    for (int j = 1; j <= 6; j++) od += density(p + uL * 0.04 * float(j)) * 0.04;
    float direct = exp(-od * 90.0);
    float bounced = exp(-od * 18.0) * 0.3 + exp(-od * 4.5) * 0.2;
    /* how much cloud is overhead, for the sky's light */
    float up = 0.0;
    for (int j = 1; j <= 3; j++) up += density(p + vec3(0.0, 0.06 * float(j), 0.0)) * 0.06;
    float sky = exp(-up * 20.0);
    float powder = 1.0 - exp(-sig * 0.03);
    float hgt = clamp((p.y - uBase) / 0.5, 0.0, 1.0);
    vec3 light = sun * (direct * mix(0.5, 1.0, powder) + bounced) + skyTop * (0.22 + sky * 0.3) + below * (1.0 - hgt) * 0.15;
    float a = 1.0 - exp(-sig * dz);
    col += T * a * light;
    T *= 1.0 - a;
    if (T < 0.01) break;
  }
  float alpha = 1.0 - T;
  vec3 c = col / max(alpha, 1e-4);
  c = pow(1.0 - exp(-c * 1.6), vec3(1.0 / 2.2));
  gl_FragColor = vec4(c, alpha);
}
`;

type Billow = [number, number, number, number]; // x, y, z, radius

/* billows under a lumpy skyline: a few peaks, tower setting how high it piles up (low ones make banks of mist) */
const billows = (seed: number, tower: number, aspect: number, count: number): Billow[] => {
  const r = rng(seed);
  const peaks = Array.from({ length: 2 + Math.floor(r() * 3) }, () => ({ x: 0.22 + r() * 0.56, w: 0.07 + r() * 0.15, h: 0.35 + r() * 0.65 }));
  const top = (u: number) => {
    let v = 0.2;
    peaks.forEach((p) => {
      v = Math.max(v, p.h * Math.exp(-((u - p.x) ** 2) / (2 * p.w * p.w)));
    });
    return v * tower * Math.pow(Math.sin(Math.PI * u), 0.6) * 0.82;
  };
  const out: Billow[] = [];
  for (let i = 0; i < count && out.length < 160; i += 1) {
    const u = 0.07 + r() * 0.86;
    const t = top(u);
    if (t < 0.04) continue;
    const rad = Math.min(t * 0.5, 0.05 + r() * 0.11);
    const y = BASE + rad * 0.75 + r() * Math.max(0, t - rad * 1.5);
    out.push([(u - 0.5) * aspect, y, (r() - 0.5) * Math.min(t, 0.45) * 0.9, rad]);
  }
  return out;
};

/* the billows blended into one surface, as a distance field in bytes (0.5 is the surface, ±0.2 at the ends) */
const distanceField = (bs: Billow[], aspect: number) => {
  const lo = new THREE.Vector3(-aspect / 2, 0, -0.55);
  const hi = new THREE.Vector3(aspect / 2, 1, 0.55);
  const NX = Math.round(aspect * GRID);
  const NY = GRID;
  const NZ = Math.round(1.1 * GRID);
  const field = new Float32Array(NX * NY * NZ).fill(0.2);
  const vx = (hi.x - lo.x) / (NX - 1);
  const vy = (hi.y - lo.y) / (NY - 1);
  const vz = (hi.z - lo.z) / (NZ - 1);
  bs.forEach(([cx, cy, cz, rad]) => {
    const m = rad + PAD;
    const x0 = Math.max(0, Math.floor((cx - m - lo.x) / vx));
    const x1 = Math.min(NX - 1, Math.ceil((cx + m - lo.x) / vx));
    const y0 = Math.max(0, Math.floor((cy - m - lo.y) / vy));
    const y1 = Math.min(NY - 1, Math.ceil((cy + m - lo.y) / vy));
    const z0 = Math.max(0, Math.floor((cz - m - lo.z) / vz));
    const z1 = Math.min(NZ - 1, Math.ceil((cz + m - lo.z) / vz));
    for (let z = z0; z <= z1; z += 1) {
      const dz = lo.z + z * vz - cz;
      for (let y = y0; y <= y1; y += 1) {
        const dy = lo.y + y * vy - cy;
        for (let x = x0; x <= x1; x += 1) {
          const i = (z * NY + y) * NX + x;
          const d = Math.hypot(lo.x + x * vx - cx, dy, dz) - rad;
          /* smooth minimum, so touching billows merge */
          const a = field[i];
          const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (d - a)) / SMOOTH));
          field[i] = d + (a - d) * h - SMOOTH * h * (1 - h);
        }
      }
    }
  });
  const bytes = new Uint8Array(field.length);
  for (let i = 0; i < field.length; i += 1) bytes[i] = Math.max(0, Math.min(255, Math.round((field[i] / 0.4 + 0.5) * 255)));
  const t = new THREE.Data3DTexture(bytes, NX, NY, NZ);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return { t, lo, hi };
};

/* a cumulus picture, W × H, transparent round it and lit from the upper left; null where the GPU can't do it.
   Made in slices (the meadow builds in idle moments): the distance field, then the picture rendered a band at a time
   over several frames, then read back once the GPU has long finished */
export function* bakeCumulusSlices(
  renderer: THREE.WebGLRenderer,
  seed: number,
  tower: number,
  W: number,
  H: number,
  count: number,
): Generator<void, THREE.Texture | null, void> {
  if (!renderer.capabilities.isWebGL2) return null;
  const aspect = W / H;
  const { t: sdf, lo, hi } = distanceField(billows(seed, tower, aspect, count), aspect);
  yield;
  const L = new THREE.Vector3(-0.62, 0.62, 0.48).normalize();
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uSdf: { value: sdf },
      uLo: { value: lo },
      uHi: { value: hi },
      uA: { value: aspect },
      uBase: { value: BASE },
      uL: { value: L },
      uSeed: { value: seed * 3.7 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.Camera();
  const target = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
  const pixels = new Uint8Array(W * H * 4);

  /* bands of about 160 rows, each rendered in its own slice */
  const BANDS = Math.max(1, Math.ceil(H / 160));
  try {
    for (let b = 0; b < BANDS; b += 1) {
      const y0 = Math.floor((b * H) / BANDS);
      const y1 = Math.floor(((b + 1) * H) / BANDS);
      const before = renderer.getRenderTarget();
      const clear = renderer.getClearColor(new THREE.Color());
      const clearAlpha = renderer.getClearAlpha();
      const auto = renderer.autoClear;
      target.scissor.set(0, y0, W, y1 - y0);
      target.scissorTest = BANDS > 1;
      try {
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.autoClear = true;
        renderer.render(scene, cam);
      } finally {
        renderer.setRenderTarget(before);
        renderer.setClearColor(clear, clearAlpha);
        renderer.autoClear = auto;
      }
      yield;
    }
    renderer.readRenderTargetPixels(target, 0, 0, W, H, pixels);
  } finally {
    target.dispose();
    sdf.dispose();
    mat.dispose();
    quad.geometry.dispose();
  }
  yield;

  /* into a canvas, top row first */
  const [c, g] = canvas(W, H);
  const img = g.createImageData(W, H);
  const row = W * 4;
  for (let y = 0; y < H; y += 1) img.data.set(pixels.subarray((H - 1 - y) * row, (H - y) * row), y * row);
  g.putImageData(img, 0, 0);
  return tex(c);
}

/* the same, all at once */
export const bakeCumulus = (renderer: THREE.WebGLRenderer, seed: number, tower: number, W: number, H: number, count: number) => {
  const run = bakeCumulusSlices(renderer, seed, tower, W, H, count);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
};
