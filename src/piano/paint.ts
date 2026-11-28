import * as THREE from 'three';

/* small helpers for painting textures on canvases at load, shared by the colour pass and the meadow */

/* a seeded random, so everything is dressed the same on every visit */
export const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

export const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};

export const tex = (c: HTMLCanvasElement, opts: { repeat?: [number, number]; srgb?: boolean } = {}) => {
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...opts.repeat);
  }
  return t;
};

/* fine per-pixel noise over whatever is on the canvas */
export const grain = (g: CanvasRenderingContext2D, w: number, h: number, amount: number, seed = 7) => {
  const r = rng(seed);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
};

export const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;
