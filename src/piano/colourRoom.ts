import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { buildMeadow, MEADOW_LAYER } from './meadow';
import { canvas, grain, hsl, rng, tex } from './paint';

/* ──────────────────────────────────────────────────────────────────────────
   The piano with the house lights on, out in a summer meadow. The 1-bit stage is drawn for the dither: flat
   Phong, outlines, a black void. None of that survives being seen in colour, so the colour pass swaps in a second
   dressing of the same scene: physically based materials reflecting the sky, rounded edges, textures painted on
   canvases at load, a properly built camera, and round the piano a field of long grass under a big summer sky
   (meadow.ts). enter() and leave() wrap every colour render, so the stage never sees any of it.
   ────────────────────────────────────────────────────────────────────────── */

/* ── painted textures ── */

/* straight-grained wood: spruce for the soundboard, walnut for the metronome and the shelves */
const woodTexture = (h: number, s: number, l: number, lines: number, seed: number, vertical = true) => {
  const S = 512;
  const [c, g] = canvas(S, S);
  g.fillStyle = hsl(h, s, l);
  g.fillRect(0, 0, S, S);
  const r = rng(seed);
  for (let i = 0; i < lines; i += 1) {
    const p = r() * S;
    const ph = r() * 6;
    g.strokeStyle = `hsla(${h} ${s}% ${l - 14 - r() * 10}% / ${0.12 + r() * 0.3})`;
    g.lineWidth = 0.5 + r() * 2.2;
    g.beginPath();
    for (let q = 0; q <= S; q += 8) {
      const w = p + Math.sin(q * 0.012 + ph) * 3 + Math.sin(q * 0.05 + ph) * 0.8;
      if (vertical) g.lineTo(w, q);
      else g.lineTo(q, w);
    }
    g.stroke();
  }
  grain(g, S, S, 10, seed + 3);
  return tex(c, { repeat: [1, 1] });
};

/* a bump map of little bumps: pebbled leatherette, or the weave of book cloth */
const pebbleTexture = (seed: number, dots = 2600, size = 3) => {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  const r = rng(seed);
  for (let i = 0; i < dots; i += 1) {
    const x = r() * S;
    const y = r() * S;
    const gr = g.createRadialGradient(x, y, 0, x, y, size);
    gr.addColorStop(0, `rgba(${r() < 0.6 ? 255 : 0},${r() < 0.6 ? 255 : 0},255,0.5)`);
    gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr;
    g.fillRect(x - size, y - size, size * 2, size * 2);
  }
  return tex(c, { repeat: [3, 3], srgb: false });
};

/* fine ridges round a ring, for the knurled grips on the lens and dials */
const knurlTexture = (n: number) => {
  const [c, g] = canvas(512, 8);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 8);
  g.fillStyle = '#fff';
  const w = 512 / n;
  for (let i = 0; i < n; i += 1) g.fillRect(i * w, 0, w * 0.5, 8);
  return tex(c, { srgb: false });
};

export type ColourRefs = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  piano: THREE.Group;
  bench: THREE.Group;
  cam: THREE.Group;
  metronome: THREE.Group;
  /* the dandelion's swaying stalk, and its stem's curve within it */
  dandelion: { stalk: THREE.Group; stem: THREE.Curve<THREE.Vector3> };
  /* the middle of the room, on the floor */
  centre: THREE.Vector3;
  /* the piano's outline from above: x across, y from the keyboard toward the tail */
  outline: THREE.Vector2[];
  legs: [number, number][];
  stringPositions: ArrayLike<number>;
  bassStrings: number;
  inkLine: THREE.Material;
  /* stage materials, and a few particular meshes, to dress differently */
  mats: Record<
    | 'lacquer' | 'lid' | 'ivory' | 'whiteKeys' | 'ebony' | 'blackKeys' | 'plate' | 'board' | 'brass' | 'walnut' | 'paper'
    | 'silver' | 'cover' | 'name' | 'rug' | 'roleBars',
    THREE.Material
  >;
  seat: THREE.Mesh;
  lights: {
    spot: THREE.SpotLight;
    hemi: THREE.HemisphereLight;
    rim: THREE.DirectionalLight;
    bounce: THREE.PointLight;
    house: THREE.AmbientLight;
  };
};

export type ColourWorld = { enter: (camera: THREE.Camera) => void; leave: () => void };

/* The colour world is built a slice at a time (scene.ts runs the slices in idle moments after the intro), so the
   meadow costs nothing up front. Two things happen before the first slice, because the stage must look the same before
   and after the build: the sun joins the scene now (so the stage's set of lights never changes mid-visit and its
   materials never need rebuilding), and anything meant only for the meadow is hidden from the stage straight away. */
export function* buildColourWorld(o: ColourRefs): Generator<void, ColourWorld, void> {
  const { scene, mats } = o;
  const C = o.centre;

  /* the sun, the only light that throws shadows out here. It stays in the scene for good, dark on the stage, so
     both passes see the same set of lights; its shadow map is only drawn on colour frames. Coloured and placed once
     the meadow says where the sun is */
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.target.position.copy(C);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -4.5;
  sc.right = 4.5;
  sc.top = 4.5;
  sc.bottom = -4.5;
  sc.near = 1;
  sc.far = 45;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);
  scene.traverse((obj) => {
    if (obj.userData.colourOnly) obj.visible = false;
  });
  yield;

  /* the field round the piano, lighter on small screens */
  const small = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 900;
  const meadowRun = buildMeadow({
    centre: C,
    outline: o.outline,
    legs: o.legs,
    spot: {
      position: o.lights.spot.position.clone(),
      target: o.lights.spot.target.position.clone(),
      angle: o.lights.spot.angle,
      penumbra: o.lights.spot.penumbra,
    },
    quality: small ? 0.45 : 1,
    renderer: o.renderer,
  });
  let meadowStep = meadowRun.next();
  while (!meadowStep.done) {
    yield;
    meadowStep = meadowRun.next();
  }
  const meadow = meadowStep.value;

  /* reflections: the meadow's sky and field, with the sun in it. Black lacquer is only ever as good as what it
     reflects; out here it carries the blue overhead and the green below */
  const pmrem = new THREE.PMREMGenerator(o.renderer);
  const envTex = pmrem.fromScene(meadow.envScene, 0.03).texture;
  yield;
  /* but mirroring the sunlit green at full strength turned the piano the colour of the grass, so at a glancing
     angle it looked see-through. The black finishes get their own: the same sky and sun over a much darker
     field, closer to how dim grass really is beside the sky. Upward faces still carry the blue, and the sides and
     the lid seen edge-on stay black */
  const field = meadow.envGround.color.clone();
  meadow.envGround.color.multiplyScalar(0.16);
  const glossEnv = pmrem.fromScene(meadow.envScene, 0.03).texture;
  meadow.envGround.color.copy(field);
  pmrem.dispose();
  yield;

  const leather = pebbleTexture(3, 3400, 2.4);
  const cloth = pebbleTexture(8, 5000, 1.4);
  const knurl = knurlTexture(90);
  const fine = knurlTexture(160);
  yield;

  /* ── the colour materials ── */
  const lacquer = new THREE.MeshPhysicalMaterial({
    color: 0x0a0a0b,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.035,
    envMap: glossEnv,
    envMapIntensity: 0.85,
  });
  /* the keys take the same warm off-white as the 1-bit page (#ece8de); the notebook's paper, the cards' near-white */
  const ivory = new THREE.MeshPhysicalMaterial({ color: 0xece8de, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.18 });
  const ebony = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0b, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2, envMap: glossEnv });
  const gold = new THREE.MeshStandardMaterial({ color: 0xb48f4c, metalness: 0.85, roughness: 0.36 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8b26a, metalness: 1, roughness: 0.2 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdcdcd6, metalness: 1, roughness: 0.22 });
  const satin = new THREE.MeshStandardMaterial({ color: 0xc9c8c2, metalness: 1, roughness: 0.38, bumpMap: fine, bumpScale: 0.6 });
  const blackMetal = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.6, roughness: 0.42 });
  const spruce = new THREE.MeshStandardMaterial({ map: woodTexture(36, 50, 56, 160, 2), roughness: 0.55 });
  yield;
  const walnut = new THREE.MeshStandardMaterial({ map: woodTexture(22, 38, 26, 120, 6), roughness: 0.42 });
  yield;
  const paper = new THREE.MeshStandardMaterial({ color: 0xfaf8f4, roughness: 0.92 });
  /* near-black cloth, so the red EPFL on the cover stands out the way it does on the real thing */
  const bookCloth = new THREE.MeshStandardMaterial({ color: 0x1e1e21, roughness: 0.9, bumpMap: cloth, bumpScale: 0.5 });
  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x121112,
    roughness: 0.55,
    bumpMap: leather,
    bumpScale: 0.35,
    clearcoat: 0.25,
    clearcoatRoughness: 0.5,
  });
  /* the name, engraved and gold-filled: smooth lettering from its own fine texture when the scene gives one, so
     its edges are soft rather than cut off at a threshold */
  const engraved = mats.name.userData.colourMap as THREE.Texture | undefined;
  const nameGold = new THREE.MeshStandardMaterial({
    map: engraved ?? (mats.name as THREE.MeshBasicMaterial).map,
    color: 0xf0cf86,
    metalness: 1,
    roughness: 0.28,
    transparent: true,
    alphaTest: engraved ? 0.02 : 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.3 });
  [lacquer, ivory, ebony, gold, brass, walnut, paper, bookCloth, leatherMat, spruce, chrome].forEach((m) => {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 1;
    m.polygonOffsetUnits = 1;
  });

  const byStage = new Map<THREE.Material, THREE.Material>([
    [mats.lacquer, lacquer],
    [mats.lid, lacquer],
    [mats.ivory, ivory],
    [mats.whiteKeys, ivory],
    [mats.ebony, ebony],
    [mats.blackKeys, ebony],
    [mats.plate, gold],
    [mats.board, spruce],
    [mats.brass, brass],
    [mats.walnut, walnut],
    [mats.paper, paper],
    [mats.silver, chrome],
    [mats.cover, bookCloth],
    [mats.name, nameGold],
    [mats.roleBars, steel],
  ]);
  /* the cushion's piping is covered in the same leather as the cushion */
  byStage.set(o.seat.userData.baseMat as THREE.Material, leatherMat);
  const byMesh = new Map<THREE.Object3D, THREE.Material>([
    [o.seat, leatherMat],
  ]);
  /* anything else keeps its colour and picture, and gets a plain, fairly matt surface */
  const converted = new Map<THREE.Material, THREE.Material>();
  const convert = (m: THREE.Material) => {
    if (!converted.has(m)) {
      const src = m as THREE.MeshLambertMaterial;
      if (src.type === 'MeshBasicMaterial') converted.set(m, m);
      else {
        const n = new THREE.MeshStandardMaterial({
          color: src.color,
          map: src.map,
          roughness: 0.75,
          side: src.side,
          transparent: src.transparent,
          alphaTest: src.alphaTest,
        });
        n.polygonOffset = src.polygonOffset;
        n.polygonOffsetFactor = src.polygonOffsetFactor;
        n.polygonOffsetUnits = src.polygonOffsetUnits;
        converted.set(m, n);
      }
    }
    return converted.get(m)!;
  };

  /* boxes get softened edges, the way nothing real is ever knife-sharp */
  const rounded = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const roundOf = (g: THREE.BufferGeometry) => {
    if (!rounded.has(g)) {
      const p = (g as THREE.BoxGeometry).parameters;
      const r = Math.min(0.012, Math.min(p.width, p.height, p.depth) * 0.16);
      rounded.set(g, r > 0.0008 ? new RoundedBoxGeometry(p.width, p.height, p.depth, 3, r) : g);
    }
    return rounded.get(g)!;
  };

  yield;
  /* ── sort the stage into what's swapped, what's hidden, what's left alone ── */
  type Swap = { m: THREE.Mesh; stageMat: THREE.Material | THREE.Material[]; mat: THREE.Material; stageGeo: THREE.BufferGeometry; geo: THREE.BufferGeometry };
  const swaps: Swap[] = [];
  const hidden: THREE.Object3D[] = [];
  const colourOnly: THREE.Object3D[] = [];
  scene.traverse((obj) => {
    if (obj.userData.stageOnly) {
      hidden.push(obj);
      return;
    }
    /* drawn just the same in both, like the dandelion's seeds */
    if (obj.userData.colourToo) return;
    /* only out in the meadow, like the dandelion's leaves (what's inside still gets its colour materials) */
    if (obj.userData.colourOnly) colourOnly.push(obj);
    /* no rug out in the field */
    if ((obj as THREE.Mesh).isMesh && ((obj as THREE.Mesh).material === mats.rug || obj.userData.baseMat === mats.rug)) {
      hidden.push(obj);
      return;
    }
    const line = obj as THREE.Line;
    if (line.isLine || (obj as THREE.Points).isPoints) {
      if (line.material !== o.inkLine) hidden.push(obj);
      return;
    }
    const m = obj as THREE.Mesh;
    if (!m.isMesh || obj.type === 'Sprite') return;
    const stageMat = m.material as THREE.Material;
    if (Array.isArray(m.material) || stageMat.visible === false) return;
    const base = (m.userData.baseMat as THREE.Material) ?? stageMat;
    /* a mesh can carry its own colour-pass material, like the logo printed on the notebook */
    const own = m.userData.colourMat as THREE.Material | undefined;
    const mat = own ?? byMesh.get(m) ?? byStage.get(base) ?? byStage.get(stageMat) ?? convert(stageMat);
    const geo = (m.userData.colourGeo as THREE.BufferGeometry) ?? (m.geometry.type === 'BoxGeometry' ? roundOf(m.geometry) : m.geometry);
    if (mat !== stageMat || geo !== m.geometry) swaps.push({ m, stageMat, mat, stageGeo: m.geometry, geo });
  });

  yield;
  /* everything only the colour pass sees */
  const world = new THREE.Group();
  world.visible = false;
  scene.add(world);
  const onlyIn = (parent: THREE.Object3D, ...objs: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.visible = false;
    g.add(...objs);
    parent.add(g);
    attached.push(g);
    return g;
  };
  const attached: THREE.Object3D[] = [];
  colourOnly.forEach((obj) => {
    obj.visible = false;
    attached.push(obj);
  });
  const shadowed = <T extends THREE.Mesh>(m: T, cast = true) => {
    m.castShadow = cast;
    m.receiveShadow = true;
    return m;
  };

  /* ── the meadow, and the sun over it ── */
  world.add(meadow.group);
  /* the sun (added to the scene at the start) takes the meadow's colour and position */
  sun.color.copy(meadow.sunColour);
  sun.position.copy(C).addScaledVector(meadow.sunDir, 20);

  /* ── the piano's own extras ── */
  /* brass caster cups under the legs */
  const casters = o.legs.map(([x, z]) => {
    const g = new THREE.Group();
    const cup = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.03, 28), brass));
    cup.position.y = 0.015;
    const ferrule = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 24), brass));
    ferrule.position.y = 0.055;
    g.add(cup, ferrule);
    g.position.set(x, 0, z);
    return g;
  });
  /* strings in steel, the bass ones copper-wound */
  const stringGeo = new THREE.BufferGeometry();
  stringGeo.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(o.stringPositions), 3));
  const segs = o.stringPositions.length / 6;
  const cols: number[] = [];
  for (let i = 0; i < segs; i += 1) {
    const c = i >= segs - o.bassStrings ? [0.72, 0.45, 0.25] : [0.82, 0.81, 0.78];
    cols.push(...c, ...c);
  }
  stringGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const strings = new THREE.LineSegments(stringGeo, new THREE.LineBasicMaterial({ vertexColors: true }));
  onlyIn(o.piano, strings, ...casters);

  yield;
  /* ── the camera: a rangefinder, properly built ── */
  {
    const g = new THREE.Group();
    const add = (m: THREE.Mesh, x: number, y: number, z: number) => {
      shadowed(m);
      m.position.set(x, y, z);
      g.add(m);
      return m;
    };
    add(new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.058, 0.04, 3, 0.009), leatherMat), 0, -0.004, 0);
    add(new THREE.Mesh(new RoundedBoxGeometry(0.133, 0.022, 0.043, 3, 0.007), satin), 0, 0.034, 0);
    add(new THREE.Mesh(new RoundedBoxGeometry(0.133, 0.011, 0.043, 3, 0.004), satin), 0, -0.035, 0);
    /* rangefinder and viewfinder windows, and the frame-line window between them */
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1116, roughness: 0.04, metalness: 0, clearcoat: 1, envMapIntensity: 2 });
    add(new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.012, 0.004, 2, 0.002), glass), -0.045, 0.034, 0.0215);
    add(new THREE.Mesh(new RoundedBoxGeometry(0.016, 0.012, 0.004, 2, 0.002), glass), 0.044, 0.034, 0.0215);
    add(new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.008, 0.003, 2, 0.0015), new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.3 })), 0.024, 0.034, 0.0215);
    /* the lens: mount, focus ring with its tab, aperture ring, a hood, and the glass */
    const lensG = new THREE.Group();
    lensG.rotation.x = Math.PI / 2;
    lensG.position.set(0, -0.002, 0.02);
    const ring = (rTop: number, rBot: number, h: number, y: number, mat: THREE.Material) => {
      const m = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 48), mat));
      m.position.y = y;
      lensG.add(m);
    };
    const knurled = new THREE.MeshStandardMaterial({ color: 0x0f0f0f, metalness: 0.5, roughness: 0.45, bumpMap: knurl, bumpScale: 2 });
    ring(0.027, 0.027, 0.006, 0.003, chrome);
    ring(0.024, 0.024, 0.012, 0.012, blackMetal);
    ring(0.0255, 0.0255, 0.009, 0.0225, knurled);
    ring(0.023, 0.023, 0.006, 0.03, chrome);
    ring(0.024, 0.024, 0.008, 0.037, knurled);
    ring(0.026, 0.022, 0.014, 0.048, blackMetal);
    const tab = shadowed(new THREE.Mesh(new RoundedBoxGeometry(0.008, 0.005, 0.012, 2, 0.002), chrome));
    tab.position.set(0, 0.022, -0.026);
    lensG.add(tab);
    const front = new THREE.Mesh(new THREE.SphereGeometry(0.03, 32, 12, 0, Math.PI * 2, 0, 0.6), glass);
    front.scale.set(0.62, 0.25, 0.62);
    front.position.y = 0.05;
    lensG.add(front);
    /* the coated element inside, catching a faint violet-green */
    const coat = new THREE.Mesh(new THREE.CircleGeometry(0.016, 32), new THREE.MeshPhysicalMaterial({ color: 0x1c1430, roughness: 0.05, iridescence: 1, iridescenceIOR: 1.8, clearcoat: 1 }));
    coat.rotation.x = -Math.PI / 2;
    coat.position.y = 0.0485;
    lensG.add(coat);
    g.add(lensG);
    /* on top: shutter dial, release with its collar, advance lever, rewind knob, the accessory shoe */
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.007, 36), new THREE.MeshStandardMaterial({ color: 0xd2d1cb, metalness: 1, roughness: 0.3, bumpMap: knurl, bumpScale: 1.5 })), 0.033, 0.0485, -0.004);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0055, 0.006, 20), chrome), 0.051, 0.048, 0.008);
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.004, 12), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 })), 0.051, 0.0525, 0.008);
    const lever = add(new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.003, 0.008, 2, 0.0012), chrome), 0.05, 0.0485, -0.014);
    lever.rotation.y = 0.5;
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 30), new THREE.MeshStandardMaterial({ color: 0xd2d1cb, metalness: 1, roughness: 0.3, bumpMap: knurl, bumpScale: 1.5 })), -0.046, 0.05, -0.004);
    add(new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.004, 0.018, 2, 0.0015), chrome), -0.008, 0.047, -0.002);
    /* strap lugs, and a small red badge */
    [-1, 1].forEach((s) => {
      const lug = add(new THREE.Mesh(new THREE.TorusGeometry(0.004, 0.0013, 8, 16), chrome), s * 0.0675, 0.026, 0);
      lug.rotation.y = Math.PI / 2;
    });
    const badge = add(new THREE.Mesh(new THREE.CircleGeometry(0.0042, 20), new THREE.MeshStandardMaterial({ color: 0xc2232b, roughness: 0.3 })), -0.024, 0.033, 0.02155);
    badge.castShadow = false;
    g.position.y = 0.004;
    onlyIn(o.cam, g);
  }

  yield;
  /* ── the dandelion: on stage its stem is a line; out here it's a green stalk ── */
  {
    const stalkMat = new THREE.MeshStandardMaterial({ color: 0x7d9a47, roughness: 0.55 });
    const stalk = new THREE.Mesh(new THREE.TubeGeometry(o.dandelion.stem, 40, 0.0026, 6), stalkMat);
    stalk.castShadow = true;
    onlyIn(o.dandelion.stalk, stalk);
  }

  /* ── switching ── */
  const L = o.lights;
  let saved: {
    bg: THREE.Color | THREE.Texture | null;
    fogNear: number;
    fogFar: number;
    fogColour: THREE.Color;
    camera: THREE.PerspectiveCamera | null;
    viewer: THREE.Camera;
    far: number;
    spot: number;
    hemi: number;
    hemiSky: THREE.Color;
    hemiGround: THREE.Color;
    rim: number;
    bounce: number;
    house: number;
    vis: boolean[];
  } | null = null;
  const camPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const t0 = performance.now();

  return {
    enter(camera) {
      const fog = scene.fog as THREE.Fog;
      const persp = (camera as THREE.PerspectiveCamera).isPerspectiveCamera ? (camera as THREE.PerspectiveCamera) : null;
      saved = {
        bg: scene.background,
        fogNear: fog.near,
        fogFar: fog.far,
        fogColour: fog.color.clone(),
        camera: persp,
        viewer: camera,
        far: persp ? persp.far : 0,
        spot: L.spot.intensity,
        hemi: L.hemi.intensity,
        hemiSky: L.hemi.color.clone(),
        hemiGround: L.hemi.groundColor.clone(),
        rim: L.rim.intensity,
        bounce: L.bounce.intensity,
        house: L.house.intensity,
        vis: hidden.map((h) => h.visible),
      };
      scene.background = meadow.haze;
      scene.environment = envTex;
      /* the air: the far plain and the mountains fade a little into the haze at the horizon. The mountains are a
         long way off, so the camera sees much further than it does on the stage, and it sees the grass and
         flowers, which live on their own layer so the water's reflection can leave them out */
      fog.color.copy(meadow.haze);
      fog.near = 60;
      fog.far = 1400;
      if (persp) {
        persp.far = 1400;
        persp.updateProjectionMatrix();
      }
      camera.layers.enable(MEADOW_LAYER);
      L.spot.intensity = 0;
      L.spot.shadow.autoUpdate = false;
      L.hemi.intensity = 1.25;
      L.hemi.color.set(0xa8cdf2);
      L.hemi.groundColor.set(0x6a7f3c);
      L.rim.intensity = 0.25;
      L.bounce.intensity = 0.5;
      L.house.intensity = 0.08;
      sun.intensity = 3;
      sun.shadow.needsUpdate = true;
      swaps.forEach((s) => {
        s.m.material = s.mat;
        s.m.geometry = s.geo;
      });
      hidden.forEach((h) => (h.visible = false));
      attached.forEach((a) => (a.visible = true));
      world.visible = true;
      camera.getWorldPosition(camPos);
      camera.getWorldDirection(camDir);
      meadow.update((performance.now() - t0) / 1000, camPos, camDir);
    },
    leave() {
      if (!saved) return;
      const fog = scene.fog as THREE.Fog;
      scene.background = saved.bg;
      scene.environment = null;
      fog.near = saved.fogNear;
      fog.far = saved.fogFar;
      fog.color.copy(saved.fogColour);
      if (saved.camera) {
        saved.camera.far = saved.far;
        saved.camera.updateProjectionMatrix();
      }
      saved.viewer.layers.disable(MEADOW_LAYER);
      L.spot.intensity = saved.spot;
      L.spot.shadow.autoUpdate = true;
      L.hemi.intensity = saved.hemi;
      L.hemi.color.copy(saved.hemiSky);
      L.hemi.groundColor.copy(saved.hemiGround);
      L.rim.intensity = saved.rim;
      L.bounce.intensity = saved.bounce;
      L.house.intensity = saved.house;
      sun.intensity = 0;
      swaps.forEach((s) => {
        s.m.material = s.stageMat;
        s.m.geometry = s.stageGeo;
      });
      const vis = saved.vis;
      hidden.forEach((h, i) => (h.visible = vis[i]));
      attached.forEach((a) => (a.visible = false));
      world.visible = false;
      saved = null;
    },
  };
}

/* all at once */
export const createColourWorld = (o: ColourRefs): ColourWorld => {
  const run = buildColourWorld(o);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
};
