/* ──────────────────────────────────────────────────────────────────────────
   Lettering cut into a surface, for the room in colour: from a shape (white on clear) it makes a greyscale
   picture of the groove a burin leaves, to be tinted by the material (gold, on the lid). The groove's depth is
   the shape blurred, so thin strokes come out as a V and broad ones as a flat floor with bevelled walls; lit
   from the top left, the wall nearest the light falls into shadow and the far wall catches it, with a little
   shine where it faces the light square on.
   ────────────────────────────────────────────────────────────────────────── */

const RADIUS = 4; // how far in from the edge the groove reaches full depth (px, three box passes)
const DEPTH = 10; // how steep its walls are
const LIGHT = (() => {
  const l = [-1, -1.25, 1.4];
  const n = Math.hypot(l[0], l[1], l[2]);
  return l.map((v) => v / n);
})();
const HALF = (() => {
  const h = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
  const n = Math.hypot(h[0], h[1], h[2]);
  return h.map((v) => v / n);
})();
const BASE = 0.66; // the floor of the cut, facing straight up
const CONTRAST = 0.85; // how much the walls darken and brighten
const SHINE = 0.35;
const SHININESS = 30;
const FLOOR = 0.24; // the darkest a wall gets: deep gold, not black

/* separable box blur, run three times (close to a gaussian), over a w × h block */
const blur = (src: Float32Array, w: number, h: number, r: number) => {
  let a = src;
  const tmp = new Float32Array(w * h);
  const span = 2 * r + 1;
  for (let pass = 0; pass < 3; pass += 1) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) {
      const o = y * w;
      let s = 0;
      for (let x = -r; x <= r; x += 1) s += a[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x += 1) {
        tmp[o + x] = s / span;
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x += 1) {
      let s = 0;
      for (let y = -r; y <= r; y += 1) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y += 1) {
        out[y * w + x] = s / span;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    a = out;
  }
  return a;
};

/* the engraved picture of `shape`, the same size; only the block around the shape is worked on */
export const engrave = (shape: HTMLCanvasElement): HTMLCanvasElement => {
  const W = shape.width;
  const H = shape.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const sg = shape.getContext('2d', { willReadFrequently: true })!;
  const px = sg.getImageData(0, 0, W, H).data;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (px[(y * W + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return out;
  const m = RADIUS * 3 + 2;
  x0 = Math.max(0, x0 - m);
  y0 = Math.max(0, y0 - m);
  x1 = Math.min(W - 1, x1 + m);
  y1 = Math.min(H - 1, y1 + m);
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const alpha = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) alpha[y * w + x] = px[((y + y0) * W + x + x0) * 4 + 3] / 255;
  }
  const depth = blur(alpha, w, h, RADIUS);
  const og = out.getContext('2d')!;
  const img = og.createImageData(w, h);
  const o = img.data;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      if (alpha[i] <= 0) continue;
      /* the surface is pushed down by the depth, so its normal leans the way the depth grows */
      const gx = (depth[i + 1] - depth[i - 1]) * DEPTH;
      const gy = (depth[i + w] - depth[i - w]) * DEPTH;
      const n = Math.hypot(gx, gy, 1);
      const lit = (gx * LIGHT[0] + gy * LIGHT[1] + LIGHT[2]) / n;
      const facing = Math.max(0, (gx * HALF[0] + gy * HALF[1] + HALF[2]) / n);
      const v = Math.max(FLOOR, Math.min(1, BASE + CONTRAST * (lit - LIGHT[2]) + SHINE * facing ** SHININESS));
      const c = Math.round(v * 255);
      o[i * 4] = c;
      o[i * 4 + 1] = c;
      o[i * 4 + 2] = c;
      o[i * 4 + 3] = Math.round(alpha[i] * 255);
    }
  }
  og.putImageData(img, x0, y0);
  return out;
};
