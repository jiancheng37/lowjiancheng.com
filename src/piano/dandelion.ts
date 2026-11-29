import * as THREE from 'three';
import { rng } from './paint';

/* the dandelion: a clock gone to seed on the stage floor, in the pool of light, that only grows up out of the
   boards once the camera has backed right off. Blow it (click) and its seeds go off on a gust, and the meadow
   spreads out behind them; in the meadow its bare stalk is left standing, and blowing that brings the seeds back
   in and the stage with them.

   It's drawn for the dots. The stem is one line, so it stays a dot wide however far off the camera is. A clock
   only a dozen dots across can't be drawn seed by seed (they all land on the same dots and it comes out a solid
   white ball), so while the seeds sit on the head it's a puff turned to face the camera, painted dense and ragged
   round the rim, airy inside, with a small bright heart: that's what a clock looks like at a few dots. When the
   seeds let go, each one is drawn on its own (a line for its beak and a fan for its parachute) and the puff thins
   out as they leave. The seeds are drawn in the colour pass too, so they fly on out over the field */

export const FLIGHT_END = 3.6; // seconds after a blow when the last seed has drifted out of sight
export const FLIGHT_BACK = 3.2; // how far along their flight the seeds start from when they're called back

const SEEDS = 96;
/* every fourth seed carries a bloom of colour with it when they're blown (see the dither pass in scene.ts) */
export const CARRIERS = 24;
const FANS = 6; // filaments in each seed's parachute
const HEAD_R = 0.072; // big enough to read as a ball of dots from the far side of the stage
const UP = new THREE.Vector3(0, 1, 0);
const WIND = new THREE.Vector3(0.83, 0, 0.56).normalize(); // the meadow's wind, so the seeds go the way the grass leans

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/* the clock's puff, as coverage (0 to 255) on a size × size square, its rim at about 0.84 of the way out. The rim
   wanders in and out so the outline's ragged, the parachutes catch the light round it in tufts and wisps, fine
   fibres run out from the heart (they only show up close, in colour) and the middle's left nearly clear */
export const CLOCK_RIM = 0.84;
export const clockCoverage = (size: number) => {
  const out = new Uint8Array(size * size);
  const r = rng(9);
  const ph = Array.from({ length: 6 }, () => r() * Math.PI * 2);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const rr = Math.hypot(u, v);
      if (rr >= 1) continue;
      const th = Math.atan2(v, u);
      const edge =
        CLOCK_RIM + 0.035 * Math.sin(th * 5 + ph[0]) + 0.025 * Math.sin(th * 11 + ph[1]) + 0.02 * Math.sin(th * 23 + ph[2]);
      const fibre = (0.5 + 0.5 * Math.cos(th * 64 + 3 * Math.sin(th * 7 + ph[3]))) ** 24;
      const tuft = (0.5 + 0.5 * Math.cos(th * 41 + ph[4])) ** 6;
      let a = 0.38 * Math.exp(-((rr / 0.11) ** 2)); // the heart, where the beaks meet
      if (rr < edge) a += 0.16; // the airy middle, filled enough that the head reads as a ball rather than a ring
      a += 0.14 * fibre * smooth(0.05, 0.2, rr) * (1 - smooth(edge - 0.1, edge, rr));
      a += Math.exp(-(((rr - edge) / 0.088) ** 2)) * (0.65 + 0.35 * tuft); // the rim
      a += 0.35 * tuft * Math.exp(-(((rr - edge - 0.08) / 0.05) ** 2)); // wisps out past it
      out[y * size + x] = Math.round(255 * Math.min(1, a));
    }
  }
  return out;
};

export type Dandelion = {
  group: THREE.Group;
  /* the stem and the head, which sway together; the colour pass hangs its green stalk on here */
  stalk: THREE.Group;
  stem: THREE.CatmullRomCurve3;
  /* the invisible box that takes the click */
  hit: THREE.Mesh;
  /* grow: 0 (not there) to 1 (a full clock); flight: seconds since the seeds let go (0 = all on the head);
     shiver: a breeze through it, 0 to 1; idleFlight: one loose seed's flight clock; height: stem stretch */
  update: (seconds: number, grow: number, flight: number, shiver: number, idleFlight?: number, height?: number) => void;
  /* where carrier k (0 to CARRIERS - 1) is, in the world, at a given point in the seeds' flight (so its trail can
     be traced back along its path), with the head where it was at the last update */
  carrierAt: (k: number, flight: number, out: THREE.Vector3) => THREE.Vector3;
};

export const createDandelion = (): Dandelion => {
  const group = new THREE.Group();
  const stalk = new THREE.Group();
  group.add(stalk);

  /* a stem with a little S in it, as they grow */
  const stem = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.008, 0.09, 0.003),
    new THREE.Vector3(0.007, 0.2, -0.004),
    new THREE.Vector3(-0.006, 0.3, 0.001),
    new THREE.Vector3(-0.009, 0.36, 0.002),
  ]);
  const tip = stem.getPoint(1);
  const ink = new THREE.LineBasicMaterial({ color: 0xece8de, fog: false }); // full paper white, so the one-dot stem holds up
  stalk.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(stem.getPoints(24)), ink));
  /* the bare receptacle the seeds sit on, and the little bracts curled back under it */
  const receptacle = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 12, 8), new THREE.MeshLambertMaterial({ color: 0xd9d1b2 }));
  receptacle.position.copy(tip);
  stalk.add(receptacle);
  const bractMat = new THREE.MeshLambertMaterial({ color: 0x5f7a34 });
  for (let k = 0; k < 7; k += 1) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.0022, 0.02, 4), bractMat);
    const a = (k / 7) * Math.PI * 2;
    b.position.set(tip.x + Math.cos(a) * 0.006, tip.y - 0.01, tip.z + Math.sin(a) * 0.006);
    b.rotation.set(Math.sin(a) * 2.5, 0, -Math.cos(a) * 2.5, 'XYZ');
    stalk.add(b);
  }

  /* a rosette of toothed leaves flat on the boards round its foot */
  const leaves = new THREE.Group();
  {
    const leafShape = (len: number, wid: number) => {
      const s = new THREE.Shape();
      const lobes = 4;
      s.moveTo(0, 0);
      const side = (sign: number) => {
        const pts: [number, number][] = [];
        for (let k = 0; k < lobes; k += 1) {
          const t0 = k / lobes;
          const t1 = (k + 1) / lobes;
          const w = wid * Math.sin(Math.PI * Math.min(0.95, t1 * 0.9 + 0.05)) ** 0.7;
          pts.push([len * (t0 + 0.12 / lobes), w * 0.35 * sign]); // the notch
          pts.push([len * (t1 - 0.06 / lobes), w * sign]); // the tooth, pointing back toward the root
        }
        return pts;
      };
      side(1).forEach(([x, y]) => s.lineTo(x, y));
      s.lineTo(len, 0);
      side(-1)
        .reverse()
        .forEach(([x, y]) => s.lineTo(x, y));
      s.lineTo(0, 0);
      return s;
    };
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x55702f, side: THREE.DoubleSide });
    const r = rng(77);
    for (let k = 0; k < 6; k += 1) {
      const g = new THREE.ShapeGeometry(leafShape(0.12 + r() * 0.06, 0.022 + r() * 0.008));
      g.rotateX(-Math.PI / 2);
      const leaf = new THREE.Mesh(g, leafMat);
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = (k / 6) * Math.PI * 2 + r() * 0.5;
      leaf.rotation.z = 0.12 + r() * 0.12; // lifting a little off the floor toward the tip
      leaf.position.y = 0.002 + k * 0.0004;
      leaf.receiveShadow = true;
      leaves.add(leaf);
    }
  }
  leaves.userData.colourOnly = true; // edge on, on stage, they only read as spikes; they belong to the meadow
  group.add(leaves);

  /* something generous to click: the head's only a few dots across from back there */
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.25;
  hit.userData.dandelion = true;
  group.add(hit);

  /* ── the seeds ── */
  const r = rng(404);
  type Seed = {
    d: THREE.Vector3; // where it points out of the head
    delay: number; // the windward side lets go first
    away: THREE.Vector3; // which way it drifts, roughly downwind
    speed: number;
    lift: number;
    swirl: number;
    phase: number;
    spin: number;
  };
  const seeds: Seed[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < SEEDS; i += 1) {
    /* spread evenly over a sphere, less the cap underneath where the stem comes in (even steps in height are
       even steps in area on a sphere) */
    const y = 1 - ((i + 0.5) / SEEDS) * 1.78;
    const rad = Math.sqrt(1 - y * y);
    const d = new THREE.Vector3(Math.cos(golden * i) * rad, y, Math.sin(golden * i) * rad);
    const away = WIND.clone()
      .multiplyScalar(0.6)
      .add(new THREE.Vector3(d.x, 0, d.z).multiplyScalar(1.6))
      .normalize();
    seeds.push({
      d,
      delay: 0.22 * (1 - d.dot(WIND)) * 0.5 + r() * 0.06,
      away,
      speed: 0.5 + r() * 0.8,
      lift: 0.7 + r() * 0.7,
      swirl: 1.6 + r() * 2.4,
      phase: r() * Math.PI * 2,
      spin: r() * Math.PI * 2,
    });
  }
  const segs = SEEDS * (1 + FANS);
  const pos = new Float32Array(segs * 2 * 3);
  const col = new Float32Array(segs * 2 * 4);
  const seedGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage);
  seedGeo.setAttribute('position', posAttr);
  seedGeo.setAttribute('color', colAttr);
  const seedLines = new THREE.LineSegments(seedGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, fog: false }));
  seedLines.frustumCulled = false;
  seedLines.userData.colourToo = true; // drawn in the meadow as well, where they become its drifting fluff
  group.add(seedLines);

  /* the puff that stands in for the seeds while they're on the head. White everywhere with the picture in its
     alpha, so it filters down cleanly to a dozen dots */
  const PUFF = 128;
  const cover = clockCoverage(PUFF);
  const rgba = new Uint8Array(PUFF * PUFF * 4);
  for (let i = 0; i < PUFF * PUFF; i += 1) {
    rgba[i * 4] = 255;
    rgba[i * 4 + 1] = 255;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = cover[i];
  }
  const puffTex = new THREE.DataTexture(rgba, PUFF, PUFF);
  puffTex.generateMipmaps = true;
  puffTex.minFilter = THREE.LinearMipmapLinearFilter;
  puffTex.magFilter = THREE.LinearFilter;
  puffTex.needsUpdate = true;
  const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xffffff, transparent: true, depthWrite: false, fog: false }));
  group.add(puff);

  const headC = new THREE.Vector3();
  let headR = HEAD_R;
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const f = new THREE.Vector3();
  const side = new THREE.Vector3();

  /* where a seed's parachute is tau seconds after it let go (and, if asked, which way it faces): a pop off the head,
     then away downwind, rising and wandering, turning parachute-up as it goes */
  const place = (s: Seed, tau: number, out: THREE.Vector3, facing?: THREE.Vector3) => {
    out.copy(headC).addScaledVector(s.d, headR * 0.7);
    if (facing) facing.copy(s.d);
    if (tau <= 0) return out;
    out.addScaledVector(s.d, 0.3 * (1 - Math.exp(-tau * 3.2)));
    out.addScaledVector(s.away, s.speed * tau ** 1.25);
    out.y += (0.36 * tau + 0.1 * tau * tau) * s.lift + 0.05 * Math.sin(tau * s.swirl * 1.3 + s.phase) * Math.min(1, tau);
    const swing = 0.12 * Math.sin(tau * s.swirl + s.phase) * Math.min(1, tau);
    out.x -= s.away.z * swing;
    out.z += s.away.x * swing;
    if (facing) facing.lerp(UP, smooth(0, 0.8, tau)).normalize();
    return out;
  };

  const update: Dandelion['update'] = (seconds, grow, flight, shiver, idleFlight = 0, height = 1) => {
    group.visible = grow > 0.01;
    if (!group.visible) return;
    /* it sways on its stem, and shudders when a breeze goes through it */
    const t = seconds;
    stalk.rotation.z = 0.035 * Math.sin(t * 1.1) + 0.018 * Math.sin(t * 2.3 + 1) + shiver * 0.1 * Math.sin(t * 14);
    stalk.rotation.x = 0.025 * Math.sin(t * 0.8 + 2) + shiver * 0.05 * Math.sin(t * 11 + 1);
    /* growing: the stem rises out of the boards, the leaves unfurl, and the clock opens out at the top */
    const rise = 1 - (1 - smooth(0, 0.75, grow)) ** 2;
    stalk.scale.set(1, Math.max(0.001, rise) * height, 1);
    hit.scale.y = height;
    hit.position.y = 0.25 * height;
    leaves.scale.setScalar(0.3 + 0.7 * smooth(0, 0.6, grow));
    stalk.updateMatrix();
    headC.copy(stem.getPoint(1)).applyMatrix4(stalk.matrix);
    const open = smooth(0.45, 1, grow);
    const R = HEAD_R * (0.3 + 0.7 * open);
    headR = R;
    const spread = 0.15 + 0.8 * open; // how wide each parachute has opened

    seedLines.visible = flight < FLIGHT_END;
    puff.visible = seedLines.visible;
    if (!seedLines.visible) return;
    let onHead = 0;
    let p = 0;
    let c = 0;
    const put = (a: THREE.Vector3, b: THREE.Vector3, alpha: number) => {
      pos[p] = a.x;
      pos[p + 1] = a.y;
      pos[p + 2] = a.z;
      pos[p + 3] = b.x;
      pos[p + 4] = b.y;
      pos[p + 5] = b.z;
      p += 6;
      for (let k = 0; k < 2; k += 1) {
        col[c] = 0.94;
        col[c + 1] = 0.93;
        col[c + 2] = 0.9;
        col[c + 3] = alpha;
        c += 4;
      }
    };
    seeds.forEach((s, i) => {
      // One loose seed hints at the full gust without starting the colour transition.
      const tau = flight === 0 && i === 1 ? idleFlight : Math.max(0, flight - s.delay);
      /* where the parachute meets the beak, and which way the parachute faces */
      place(s, tau, at, dir);
      const solo = smooth(0, 0.35, tau); // how far it's a seed on its own rather than part of the puff
      const fade = 1 - smooth(2.4, 3.4, tau);
      /* the beak, back toward the receptacle */
      f.copy(at).addScaledVector(dir, -R * 0.62);
      onHead += 1 - solo;
      put(f, at, 0.8 * solo * fade);
      /* and the parachute: a fan of filaments round the beak's end */
      u.crossVectors(dir, Math.abs(dir.y) < 0.9 ? UP : side.set(1, 0, 0)).normalize();
      v.crossVectors(dir, u);
      const len = R * 0.36;
      const turn = s.spin + tau * 2.5;
      for (let k = 0; k < FANS; k += 1) {
        const th = turn + (k / FANS) * Math.PI * 2;
        f.copy(dir)
          .multiplyScalar(Math.cos(spread))
          .addScaledVector(u, Math.cos(th) * Math.sin(spread))
          .addScaledVector(v, Math.sin(th) * Math.sin(spread))
          .multiplyScalar(len)
          .add(at);
        put(at, f, solo * fade);
      }
    });
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    /* the puff sits where the seeds' parachutes are, and thins out as they leave */
    puff.position.copy(headC);
    puff.scale.setScalar((2 * R * 1.06) / CLOCK_RIM);
    puff.material.opacity = onHead / SEEDS;
  };

  /* the group sits straight on the floor, unturned, so the world is just its position away */
  const carrierAt = (k: number, flight: number, out: THREE.Vector3) => {
    const s = seeds[k * (SEEDS / CARRIERS)];
    return place(s, Math.max(0, flight - s.delay), out).add(group.position);
  };

  return { group, stalk, stem, hit, update, carrierAt };
};
