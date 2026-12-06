import * as THREE from 'three';

/* ──────────────────────────────────────────────────────────────────────────
   The rig. A lead trails out from under the bass end of the piano, its plug lying loose on the boards, and a few
   steps off sits a stage box with one socket on top. Push the plug home and the house light drops, and a backline
   comes up out of the floor under a light of its own: two tall speaker cabinets with a mixing desk bridged between
   their tops, leads hanging off it. The cones pump and the desk's meters run with whatever's playing (the levels
   come from DitherPiano, read off the music itself). Pull the plug and it all goes back down.

   It's stage-only: the meadow has no lead, box or rig in it (colourRoom.ts hides anything marked stageOnly).
   ────────────────────────────────────────────────────────────────────────── */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/* the lead comes out at the foot of the bass-side front leg; its plug starts out lying on the boards off the bass
   end, in the pool of light and clear of the bench */
const LEAD_FROM = V(-0.68, 0.004, -0.05);
const PLUG_REST = V(-1.22, 0, -0.12);
const REACH = 1.35; // how far from the leg the plug can be pulled
/* the stage box, and how near its socket the plug has to be let go to go in */
const BOX_AT = V(-1.7, 0, 0.05);
const BOX = { w: 0.2, h: 0.09, d: 0.15 };
const SOCKET = V(BOX_AT.x, BOX.h, BOX_AT.z);
const SEAT_R = 0.17;
/* the plug, tip to tail along its own +y: a metal tip, the barrel, and the boot the lead goes into */
const PLUG_LEN = 0.125;

/* the backline: off past the bass end of the piano, turned a little toward the front of the stage */
export const RIG_AT = V(-2.5, 0, -0.78);
export const RIG_TURN = 0.32;
const RIG_FRONT = V(Math.sin(RIG_TURN), 0, Math.cos(RIG_TURN));
/* what the camera looks at once it's up: about halfway up the cabinets, so the whole rig sits in the middle */
export const RIG_MID = RIG_AT.clone().add(V(0, 0.58, 0));
const CAB = { w: 0.42, h: 1.12, d: 0.42, x: 0.63 };
const DESK = { w: 0.88, h: 0.2, d: 0.5 };
const SINK = 1.3; // how far under the boards it waits

export type Levels = { bass: number; mid: number; high: number };

export type Rig = {
  /* everything on the stage (lead, plug, box, backline), and the backline's own light */
  group: THREE.Group;
  light: THREE.SpotLight;
  /* what the pointer has to land on to pick the plug up */
  hit: THREE.Mesh;
  /* the plug, held up over a point on the floor while it's dragged */
  holdAt: (p: THREE.Vector3) => void;
  /* let go: true if it went into the socket */
  letGo: () => boolean;
  /* out of the socket and back onto the boards beside the box (leaving by a key rather than by pulling it) */
  popOut: () => void;
  seated: () => boolean;
  /* rise 0..1 (0 under the boards, 1 standing); levels 0..1 */
  update: (now: number, rise: number, lv: Levels) => void;
};

const flat = (color: number) => {
  const m = new THREE.MeshLambertMaterial({ color });
  m.polygonOffset = true;
  m.polygonOffsetFactor = 1;
  m.polygonOffsetUnits = 1;
  return m;
};

export const createRig = (): Rig => {
  const group = new THREE.Group();
  group.userData.stageOnly = true;

  const lightLine = new THREE.LineBasicMaterial({ color: 0xd9d5cc });
  const darkLine = new THREE.LineBasicMaterial({ color: 0x1a1a1a });
  const pale = flat(0xc9c5bd);
  const grey = flat(0x6f6b66);
  const dark = flat(0x242225);
  const chrome = new THREE.MeshPhongMaterial({ color: 0xd2d2d2, specular: 0xffffff, shininess: 70 });

  const box = (w: number, h: number, d: number, mat: THREE.Material, edges?: 'light' | 'dark') => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edges === 'light' ? lightLine : darkLine));
    return m;
  };

  /* ── the stage box: dark, edged in light, a ring round its socket and a lamp that comes on when it's live ── */
  const stageBox = box(BOX.w, BOX.h, BOX.d, dark, 'light');
  stageBox.position.copy(BOX_AT).setY(BOX.h / 2);
  stageBox.rotation.y = 0.5;
  group.add(stageBox);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.024, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xd9d5cc }));
  ring.position.set(0, BOX.h / 2 + 0.001, 0);
  stageBox.add(ring);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x2a2829 });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.004), lampMat);
  lamp.position.set(BOX.w / 2 - 0.03, 0.012, BOX.d / 2 + 0.002);
  stageBox.add(lamp);

  /* ── the plug ── */
  const plug = new THREE.Group();
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.032, 10), chrome);
  tip.position.y = 0.016;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 0.07, 14), chrome);
  barrel.position.y = 0.067;
  const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.012, 0.024, 10), dark);
  boot.position.y = 0.114;
  [tip, barrel, boot].forEach((m) => {
    m.castShadow = true;
    plug.add(m);
  });
  group.add(plug);
  /* a generous invisible ball round it, so it's easy to get hold of */
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  group.add(hit);

  /* ── the lead: one line, a dot wide, re-laid every frame from the leg to the back of the plug ── */
  const LEAD_PTS = 40;
  const leadGeo = new THREE.BufferGeometry();
  leadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LEAD_PTS * 3), 3));
  const lead = new THREE.Line(leadGeo, lightLine);
  lead.frustumCulled = false;
  group.add(lead);

  /* where the plug is: lying on the boards, held up, or home */
  let state: 'loose' | 'held' | 'seated' = 'loose';
  const at = PLUG_REST.clone(); // where its tip is, on the floor
  let lift = 0; // eased toward 1 while it's held

  const reach = (p: THREE.Vector3) => {
    const d = V(p.x - LEAD_FROM.x, 0, p.z - LEAD_FROM.z);
    if (d.length() > REACH) d.setLength(REACH);
    return V(LEAD_FROM.x + d.x, 0, LEAD_FROM.z + d.z);
  };
  const nearSocket = () => Math.hypot(at.x - SOCKET.x, at.z - SOCKET.z) < SEAT_R;

  /* ── the backline ── */
  const rig = new THREE.Group();
  rig.position.copy(RIG_AT);
  rig.rotation.y = RIG_TURN;
  group.add(rig);
  const body = new THREE.Group();
  body.position.y = -SINK;
  rig.add(body);

  type Driver = { cone: THREE.Mesh; z: number; r: number; kick: number };
  const drivers: Driver[] = [];
  const driver = (x: number, y: number, r: number, kick: number) => {
    const z = CAB.d / 2 + 0.002;
    const surround = new THREE.Mesh(new THREE.RingGeometry(r, r * 1.28, 28), dark);
    surround.position.set(x, y, z);
    const cone = new THREE.Mesh(new THREE.CircleGeometry(r, 28), grey);
    cone.position.set(x, y, z + 0.001);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(r * 0.32, 18), pale);
    cap.position.z = 0.002;
    cone.add(cap);
    body.add(surround, cone);
    drivers.push({ cone, z: z + 0.001, r, kick });
  };
  [-1, 1].forEach((s) => {
    const cab = box(CAB.w, CAB.h, CAB.d, pale, 'dark');
    cab.position.set(s * CAB.x, CAB.h / 2, 0);
    body.add(cab);
    /* a port slot near the floor and a seam under the top, as the cover's cabinets have panel lines */
    const port = box(CAB.w * 0.6, 0.03, 0.01, dark);
    port.position.set(s * CAB.x, 0.08, CAB.d / 2);
    body.add(port);
    driver(s * CAB.x, 0.36, 0.115, 1);
    driver(s * CAB.x, 0.69, 0.06, 0.6);
    driver(s * CAB.x, 0.92, 0.03, 0.3);
  });

  /* the desk, bridged between the cabinets' tops, its face tipped up toward whoever's at it */
  const deskY = CAB.h - DESK.h / 2;
  const desk = box(DESK.w, DESK.h, DESK.d, grey, 'light');
  desk.position.set(0, deskY, 0.03);
  body.add(desk);
  const face = new THREE.Group();
  face.position.set(0, CAB.h + 0.004, 0.03);
  face.rotation.x = 0.1;
  body.add(face);
  const panel = box(DESK.w - 0.06, 0.012, DESK.d - 0.06, dark, 'light');
  face.add(panel);
  /* two rows of knobs along the back, faders along the front */
  const knobGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.022, 12);
  const knobs: THREE.Mesh[] = [];
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < 8; i += 1) {
      const k = new THREE.Mesh(knobGeo, pale);
      k.position.set(-0.33 + i * 0.094, 0.016, -0.17 + row * 0.07);
      k.castShadow = true;
      face.add(k);
      knobs.push(k);
    }
  }
  const caps: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const slot = box(0.008, 0.004, 0.16, new THREE.MeshBasicMaterial({ color: 0x111111 }));
    slot.position.set(-0.27 + i * 0.108, 0.008, 0.07);
    face.add(slot);
    const cap = box(0.03, 0.018, 0.02, pale);
    cap.position.set(slot.position.x, 0.016, 0.07);
    face.add(cap);
    caps.push(cap);
  }
  /* the meters across the front edge: two rows of lamps that light from the left with the level */
  const meters: THREE.MeshBasicMaterial[][] = [[], []];
  for (let row = 0; row < 2; row += 1) {
    for (let i = 0; i < 12; i += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x2a2829 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.004), mat);
      m.position.set(-0.29 + i * 0.053, deskY + 0.035 - row * 0.04, 0.03 + DESK.d / 2 + 0.003);
      body.add(m);
      meters[row].push(mat);
    }
  }
  /* leads hanging off the front of the desk to the floor, swinging a little with the music */
  const HANG_PTS = 18;
  const hangs = [-0.34, -0.08, 0.27].map((x, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(HANG_PTS * 3), 3));
    const line = new THREE.Line(geo, lightLine);
    line.frustumCulled = false;
    body.add(line);
    return { line, geo, x, phase: i * 1.7, out: 0.18 + (i % 2) * 0.14, wander: i === 1 ? -0.09 : 0.07 };
  });
  /* and the multicore from the stage box over to it, on the floor, once it's up */
  const snakeGeo = new THREE.BufferGeometry().setFromPoints(
    new THREE.CubicBezierCurve3(
      V(BOX_AT.x - 0.08, 0.004, BOX_AT.z - 0.05),
      V(BOX_AT.x - 0.5, 0.004, BOX_AT.z - 0.1),
      RIG_AT.clone().add(V(0.5, 0.004, 0.65)),
      RIG_AT.clone().add(RIG_FRONT.clone().multiplyScalar(0.28)).setY(0.004),
    ).getPoints(30),
  );
  const snake = new THREE.Line(snakeGeo, lightLine);
  snake.visible = false;
  group.add(snake);

  /* its light: high over the front, aimed down at the desk, so it stands in a pool in the dark the way the cover's
     does. No shadows: a second shadow map isn't worth it on a phone, and the pool reads without */
  const light = new THREE.SpotLight(0xffffff, 0, 0, 0.36, 0.5, 2);
  light.position.copy(RIG_AT).addScaledVector(RIG_FRONT, 1.5).setY(4.4);
  light.target.position.copy(RIG_AT).setY(0.55);

  /* ── laying the lead ── */
  const pos = leadGeo.attributes.position as THREE.BufferAttribute;
  const curve = new THREE.CubicBezierCurve3(V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0));
  const tail = V(0, 0, 0);
  const axis = V(0, 1, 0);
  const pt = V(0, 0, 0);
  const lay = () => {
    if (state === 'seated') {
      /* upright in the socket, tip down in it */
      axis.copy(UP);
      plug.position.set(SOCKET.x, SOCKET.y - 0.026, SOCKET.z);
    } else {
      /* lying on its side along the lead, or held up and tipped toward the floor */
      axis.set(LEAD_FROM.x - at.x, 0, LEAD_FROM.z - at.z).normalize();
      axis.lerp(UP, 0.75 * lift).normalize();
      plug.position.set(at.x, 0.016 * (1 - lift) + 0.15 * lift, at.z);
    }
    plug.quaternion.setFromUnitVectors(UP, axis);
    tail.copy(plug.position).addScaledVector(axis, PLUG_LEN);
    hit.position.copy(plug.position).addScaledVector(axis, PLUG_LEN / 2);
    /* out from the leg toward the bass end, then round into the back of the plug */
    curve.v0.copy(LEAD_FROM);
    curve.v1.copy(LEAD_FROM).add(V(-0.28, 0, 0.08));
    curve.v2.copy(tail).addScaledVector(axis, state === 'seated' ? 0.22 : 0.28);
    curve.v2.y = Math.max(0.004, curve.v2.y);
    curve.v3.copy(tail);
    for (let i = 0; i < LEAD_PTS; i += 1) {
      curve.getPoint(i / (LEAD_PTS - 1), pt);
      pos.setXYZ(i, pt.x, Math.max(0.004, pt.y), pt.z);
    }
    pos.needsUpdate = true;
  };
  lay();

  /* the meadow leaves all of it out, children and all */
  group.traverse((o) => {
    o.userData.stageOnly = true;
  });

  let lastNow = performance.now();
  const env: Levels = { bass: 0, mid: 0, high: 0 };

  return {
    group,
    light,
    hit,
    holdAt(p) {
      state = 'held';
      at.copy(reach(p));
    },
    letGo() {
      if (state !== 'held') return state === 'seated';
      state = nearSocket() ? 'seated' : 'loose';
      if (state === 'seated') at.set(SOCKET.x, 0, SOCKET.z);
      return state === 'seated';
    },
    popOut() {
      if (state !== 'seated') return;
      state = 'loose';
      at.copy(SOCKET).add(V(0.12, 0, -0.16)).setY(0);
    },
    seated: () => state === 'seated',
    update(now, rise, lv) {
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      lift += ((state === 'held' ? 1 : 0) - lift) * Math.min(1, dt * 14);
      lay();
      lampMat.color.setHex(state === 'seated' ? 0xf0ece4 : 0x2a2829);

      /* up out of the floor, slowing as it lands; everything under the boards is left out altogether */
      const e = 1 - (1 - rise) ** 3;
      body.position.y = -SINK * (1 - e);
      body.visible = rise > 0;
      /* the light stays in the scene at nothing rather than coming and going: a light appearing would make every
         material in the scene recompile, right as the rig comes up */
      light.intensity = 150 * Math.min(1, rise * 1.6);
      snake.visible = rise > 0.15;

      /* a kick: straight up with the level, falling away over a tenth of a second or so */
      const fall = (prev: number, v: number, k: number) => Math.max(v, prev * Math.exp(-dt * k));
      env.bass = fall(env.bass, lv.bass, 9);
      env.mid = fall(env.mid, lv.mid, 6);
      env.high = fall(env.high, lv.high, 8);
      drivers.forEach((d) => {
        const push = (d.kick === 1 ? env.bass : d.kick > 0.5 ? env.mid : env.high) * d.kick;
        d.cone.position.z = d.z + push * 0.028;
        d.cone.scale.setScalar(1 + push * 0.05);
      });
      const t = now / 1000;
      caps.forEach((c, i) => {
        const v = i < 2 ? env.bass : i < 4 ? env.mid : env.high;
        c.position.z = 0.13 - v * 0.12 + Math.sin(t * 0.7 + i) * 0.004;
      });
      knobs.forEach((k, i) => {
        k.rotation.y = Math.sin(t * 0.3 + i * 0.9) * 0.4 + env.mid * 0.3;
      });
      [env.bass * 0.9 + env.mid * 0.3, env.mid * 0.7 + env.high * 0.6].forEach((v, row) => {
        const lit = Math.round(Math.min(1, v) * 12);
        meters[row].forEach((m, i) => m.color.setHex(i < lit ? 0xf0ece4 : 0x2a2829));
      });
      hangs.forEach((h) => {
        const p = h.geo.attributes.position as THREE.BufferAttribute;
        const sway = Math.sin(t * 1.3 + h.phase) * 0.02 + env.bass * 0.025;
        const top = V(h.x, deskY - DESK.h / 2 + 0.02, 0.03 + DESK.d / 2);
        for (let i = 0; i < HANG_PTS; i += 1) {
          const u = i / (HANG_PTS - 1);
          /* slack: it bellies out toward the front as it drops, wanders sideways, and its last stretch lies along
             the boards */
          const y = Math.max(0.004, top.y * (1 - u * 1.2));
          const z = top.z + h.out * Math.sin(u * Math.PI * 0.6) + sway * Math.sin(Math.PI * u);
          const x = h.x + h.wander * Math.sin(u * Math.PI) + sway * 0.4 * u;
          p.setXYZ(i, x, y, z);
        }
        p.needsUpdate = true;
      });
    },
  };
};
