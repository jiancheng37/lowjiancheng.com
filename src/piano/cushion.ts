import * as THREE from 'three';

/* an upholstered box cushion, for the bench: a rounded-rectangle plan, a tight roll under the bottom edge, sides
   bowed out a touch, a generous roll over the top edge, and a top that puffs up from that roll to a flat middle.
   It's built ring by ring, each ring an inset copy of the plan, so the whole thing is one smooth skin. Centred on
   the origin, with the flat middle of the top at y = h / 2 and the bottom at -h / 2 */
export type CushionShape = {
  w: number; // width (x)
  h: number; // height, bottom to the top's flat middle (y)
  d: number; // depth (z)
  corner: number; // the plan's corner radius
  rollTop: number; // radius of the roll over the top edge
  rollBottom: number; // radius of the roll under the bottom edge
  bulge: number; // how far the sides bow out at half height
  crown: number; // how far the top rises from its edge to its middle
  puff: number; // how far in from the roll the top takes to rise
  piping: number; // radius of the cord along the seams
};

const SIDE_X = 30; // samples along each long side
const SIDE_Z = 12; // along each short side
const ARC = 6; // around each corner

/* one ring: the plan inset by `inset` (negative bows it out) at height y, its corners rounded to radius rr. The
   sample count and order never change, so neighbouring rings join up point for point */
const ring = (s: CushionShape, inset: number, y: number, rr: number) => {
  const a = s.w / 2 - inset;
  const b = s.d / 2 - inset;
  const r = Math.max(0, Math.min(rr, a, b));
  const ax = a - r;
  const bz = b - r;
  const pts: THREE.Vector3[] = [];
  const straight = (x0: number, z0: number, x1: number, z1: number, n: number) => {
    for (let i = 0; i < n; i += 1) pts.push(new THREE.Vector3(x0 + ((x1 - x0) * i) / n, y, z0 + ((z1 - z0) * i) / n));
  };
  const arc = (cx: number, cz: number, from: number) => {
    for (let i = 0; i < ARC; i += 1) {
      const t = from + (i / ARC) * (Math.PI / 2);
      pts.push(new THREE.Vector3(cx + r * Math.cos(t), y, cz + r * Math.sin(t)));
    }
  };
  straight(a, -bz, a, bz, SIDE_Z);
  arc(ax, bz, 0);
  straight(ax, b, -ax, b, SIDE_X);
  arc(-ax, bz, Math.PI / 2);
  straight(-a, bz, -a, -bz, SIDE_Z);
  arc(-ax, -bz, Math.PI);
  straight(-ax, -b, ax, -b, SIDE_X);
  arc(ax, -bz, Math.PI * 1.5);
  return pts;
};

/* the plan's corner radius for a ring: an exact offset of the outline down the sides and around the rolls, then
   shrinking to nothing across the top and bottom so the rings close up neatly in the middle */
const radiusAt = (s: CushionShape, inset: number, roll: number) =>
  inset <= roll ? s.corner - inset : (s.corner - roll) * Math.max(0, (s.d / 2 - inset) / (s.d / 2 - roll));

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export const cushionGeometry = (s: CushionShape) => {
  const bottom = -s.h / 2;
  const edgeTop = s.h / 2 - s.crown; // where the top roll comes over onto the top
  const rT = s.rollTop;
  const rB = s.rollBottom;
  const hz = s.d / 2;
  /* the profile, from the middle of the bottom out, up the side, over the top edge and in to the middle of the top */
  const profile: [number, number, number][] = []; // inset, y, corner radius
  for (let k = 0; k < 6; k += 1) {
    const inset = hz + (rB - hz) * (k / 6);
    profile.push([inset, bottom, radiusAt(s, inset, rB)]);
  }
  for (let k = 0; k < 4; k += 1) {
    const t = (k / 4) * (Math.PI / 2);
    const inset = rB * (1 - Math.sin(t));
    profile.push([inset, bottom + rB * (1 - Math.cos(t)), s.corner - inset]);
  }
  const sideFrom = bottom + rB;
  const sideTo = edgeTop - rT;
  for (let k = 0; k < 7; k += 1) {
    const t = k / 7;
    const inset = -s.bulge * Math.sin(Math.PI * t);
    profile.push([inset, sideFrom + (sideTo - sideFrom) * t, s.corner - inset]);
  }
  for (let k = 0; k < 9; k += 1) {
    const t = (k / 9) * (Math.PI / 2);
    const inset = rT * (1 - Math.cos(t));
    profile.push([inset, sideTo + rT * Math.sin(t), s.corner - inset]);
  }
  for (let k = 0; k <= 16; k += 1) {
    const inset = rT + (hz - rT) * (k / 16) ** 1.6;
    profile.push([inset, edgeTop + s.crown * smooth(0, s.puff, inset - rT), radiusAt(s, inset, rT)]);
  }

  const rings = profile.map(([inset, y, rr]) => ring(s, inset, y, rr));
  const N = rings[0].length;
  const pos: number[] = [];
  const uv: number[] = [];
  rings.forEach((pts) =>
    pts.forEach((p) => {
      pos.push(p.x, p.y, p.z);
      /* leather grain mapped in metres, sheared by height so the sides get it as well as the top */
      uv.push((p.x + p.y) * 2, (p.z + p.y) * 2);
    }),
  );
  const index: number[] = [];
  for (let r = 0; r < rings.length - 1; r += 1) {
    for (let i = 0; i < N; i += 1) {
      const a = r * N + i;
      const b = r * N + ((i + 1) % N);
      const c = a + N;
      const d = b + N;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
};

/* where the piping runs: round the seam halfway over the top roll, or halfway under the bottom one, sitting on
   the surface. `lift` moves the path out from the cord's centre, to draw a line along its outside */
export const pipingPath = (s: CushionShape, edge: 'top' | 'bottom', lift = 0) => {
  const t = Math.PI / 4;
  const reach = s.piping + lift;
  if (edge === 'top') {
    const edgeTop = s.h / 2 - s.crown;
    const inset = s.rollTop - (s.rollTop + reach) * Math.cos(t);
    return ring(s, inset, edgeTop - s.rollTop + (s.rollTop + reach) * Math.sin(t), s.corner - inset);
  }
  const inset = s.rollBottom - (s.rollBottom + reach) * Math.sin(t);
  return ring(s, inset, -s.h / 2 + s.rollBottom - (s.rollBottom + reach) * Math.cos(t), s.corner - inset);
};

export const pipingGeometry = (s: CushionShape, edge: 'top' | 'bottom') =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipingPath(s, edge), true, 'centripetal'), 360, s.piping, 6, true);
