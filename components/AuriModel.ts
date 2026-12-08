// AuriModel.ts — AURI, the IndiaInvest mascot (Phase 0, design lock).
//
// ONE procedural scene graph. There is exactly one model in this file.
// The seven states are parameter sets (AURI_STATE_PARAMS) on that single
// scene graph — never seven separate models. The canvas host lerps the
// current parameters toward the target state's parameters in rAF.
//
// The `three` module is passed in by the caller (dynamically imported).
// This file itself imports `three` as a TYPE only, so importing it never
// puts three into any bundle.
//
// Reference: docs/auri-reference.jpg — glossy pearl-white ceramic figure:
// rounded dome head (wider than tall), two vertical glowing amber oval
// eyes, no mouth/brows/nose, a curved antenna tendril from the top-right
// of the head sweeping up-right and curling at the tip with a gold node,
// a separate floating comma/teardrop body below (no neck), fine
// champagne-gold circuit lines with small gold dot-nodes.
// Palette: pearl #F5F4F0, champagne gold #D8AD62, warm amber #FFBF69,
// midnight navy #111B2C, soft teal #79D6CC (teal ONLY for orbital particles).

import type * as THREE from "three";

export type AuriState =
  | "idle"
  | "thinking"
  | "speaking"
  | "happy"
  | "curious"
  | "reassuring"
  | "alert";

export const AURI_STATES: AuriState[] = [
  "idle",
  "thinking",
  "speaking",
  "happy",
  "curious",
  "reassuring",
  "alert",
];

export const AURI_STATE_LABELS: Record<AuriState, string> = {
  idle: "Idle",
  thinking: "Thinking",
  speaking: "Speaking",
  happy: "Happy / Success",
  curious: "Curious",
  reassuring: "Reassuring",
  alert: "Alert",
};

/** Every animatable property of the single model, as one parameter set. */
export interface AuriStateParams {
  /** Eye scale (1 = base). Blink multiplies eyeScaleY separately. */
  eyeScaleX: number;
  eyeScaleY: number;
  /** Eye emissive intensity. */
  eyeBrightness: number;
  /** Eye half-spacing from centre (base 0.40; smaller = focused inward). */
  eyeSpread: number;
  /** Head roll, radians (+ = tilt to AURI's left). */
  headTiltZ: number;
  /** Head lift, world units (+ = up). */
  headLiftY: number;
  /** Speaking bob amplitude, world units. */
  headBobAmp: number;
  /** Speaking bob frequency, Hz. */
  headBobHz: number;
  /** Head forward shift, world units (+ = toward viewer). */
  headForwardZ: number;
  /** Circuit emissive intensity. */
  circuitIntensity: number;
  /** Fraction of circuits illuminated (0..1); staggered per circuit. */
  circuitProgress: number;
  /** Orbital particle opacity (0..1). */
  particleOpacity: number;
  /** Particle burst amount (0..1); decays after HAPPY. */
  particleBurst: number;
  /** Particle orbit speed, rad/s. */
  particleSpeed: number;
  /** Idle float amplitude, world units (±6px ≈ 0.07 at hero scale). */
  floatAmp: number;
  /** Idle float frequency, Hz. */
  floatHz: number;
}

export const AURI_STATE_PARAMS: Record<AuriState, AuriStateParams> = {
  idle: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.4,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.5, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  thinking: {
    eyeScaleX: 1.05, eyeScaleY: 0.55, eyeBrightness: 2.2, eyeSpread: 0.36,
    headTiltZ: 0.14, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.6, circuitProgress: 1,
    particleOpacity: 0.7, particleBurst: 0, particleSpeed: 0.25,
    floatAmp: 0.04, floatHz: 0.3,
  },
  speaking: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.6, eyeSpread: 0.4,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0.06, headBobHz: 2.2, headForwardZ: 0,
    circuitIntensity: 1.2, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.6,
  },
  happy: {
    eyeScaleX: 1.15, eyeScaleY: 1.15, eyeBrightness: 3.0, eyeSpread: 0.4,
    headTiltZ: 0, headLiftY: 0.18, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 2.0, circuitProgress: 1,
    particleOpacity: 0.9, particleBurst: 1, particleSpeed: 0.9,
    floatAmp: 0.05, floatHz: 0.5,
  },
  curious: {
    eyeScaleX: 1.1, eyeScaleY: 1.15, eyeBrightness: 2.6, eyeSpread: 0.42,
    headTiltZ: 0.17, headLiftY: 0.04, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.0, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  reassuring: {
    eyeScaleX: 1, eyeScaleY: 0.95, eyeBrightness: 1.8, eyeSpread: 0.4,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.8, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.03, floatHz: 0.25,
  },
  alert: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.4,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0.15,
    circuitIntensity: 1.4, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0, floatHz: 0,
  },
};

/** Fresh copy of a state's parameters (the mutable "current" set). */
export function createStateParams(state: AuriState): AuriStateParams {
  return { ...AURI_STATE_PARAMS[state] };
}

/** Lerp `current` toward `target` by `t` (0..1), in place. */
export function lerpStateParams(
  current: AuriStateParams,
  target: AuriStateParams,
  t: number,
): AuriStateParams {
  const keys = Object.keys(target) as (keyof AuriStateParams)[];
  for (const k of keys) current[k] += (target[k] - current[k]) * t;
  return current;
}

// ---------------------------------------------------------------------------
// Palette (single source of truth for the character's colours)
// ---------------------------------------------------------------------------
export const AURI_COLORS = {
  pearl: 0xf5f4f0,
  pearlCss: "#F5F4F0",
  gold: 0xd8ad62,
  goldCss: "#D8AD62",
  amber: 0xffbf69,
  amberCss: "#FFBF69",
  amberDeep: 0xff9e2c,
  navy: 0x111b2c,
  navyCss: "#111B2C",
  teal: 0x79d6cc,
  tealCss: "#79D6CC",
} as const;

// ---------------------------------------------------------------------------
// Model construction
// ---------------------------------------------------------------------------

export interface AuriModel {
  /** Root group (whole figure). Position/scale this, never rebuild it. */
  group: THREE.Group;
  head: THREE.Group;
  body: THREE.Group;
  antenna: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  eyeMaterial: THREE.MeshStandardMaterial;
  /** One material instance per circuit, so THINKING can light them staggered. */
  circuitMaterials: THREE.MeshStandardMaterial[];
  circuits: THREE.Mesh[];
  nodes: THREE.Mesh[];
  particles: THREE.Points;
  particleMaterial: THREE.PointsMaterial;
  /** Dispose geometries/materials/textures created here. */
  dispose: () => void;
}

const HEAD_RX = 1.18;
const HEAD_RY = 0.96;
const HEAD_RZ = 0.94;
const HEAD_Y = 1.78;
const BODY_Y = -0.55;
const EYE_SPREAD = 0.4;

/** Lathe profile of the body blob: [radius, y] from top to bottom. */
const BODY_PROFILE: [number, number][] = [
  [0.001, 1.02],
  [0.45, 1.0],
  [0.82, 0.88],
  [1.02, 0.62],
  [1.08, 0.3],
  [1.04, -0.02],
  [0.92, -0.32],
  [0.72, -0.6],
  [0.5, -0.82],
  [0.3, -0.95],
  [0.28, -1.0],
  [0.15, -1.06],
  [0.001, -1.08], // rounded bottom cap (was an open hole at r=0.28)
];

/** Radius of the body surface at height y (linear interp of the profile). */
function bodyRadiusAt(y: number): number {
  const p = BODY_PROFILE;
  if (y >= p[0][1]) return p[0][0];
  for (let i = 0; i < p.length - 1; i++) {
    const [r0, y0] = p[i];
    const [r1, y1] = p[i + 1];
    if (y <= y0 && y >= y1) {
      const t = (y0 - y) / (y0 - y1 || 1);
      return r0 + (r1 - r0) * t;
    }
  }
  return p[p.length - 1][0];
}

/** Point on the head ellipsoid. theta = azimuth around Y (0 = +Z/front), phi = polar from +Y. */
function headPoint(theta: number, phi: number, lift = 1.015): [number, number, number] {
  const s = Math.sin(phi);
  return [
    HEAD_RX * s * Math.sin(theta) * lift,
    HEAD_RY * Math.cos(phi) * lift,
    HEAD_RZ * s * Math.cos(theta) * lift,
  ];
}

/** Build a tube of varying radius along a Catmull-Rom curve. */
function taperedTube(
  THREE: typeof import("three"),
  points: THREE.Vector3[],
  radiusAt: (t: number) => number,
  tubularSegments = 48,
  radialSegments = 10,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, P);
    const r = radiusAt(t);
    const n = frames.normals[Math.min(i, tubularSegments - 1)];
    const b = frames.binormals[Math.min(i, tubularSegments - 1)];
    for (let j = 0; j <= radialSegments; j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const sin = Math.sin(v);
      const cos = -Math.cos(v);
      N.set(cos * n.x + sin * b.x, cos * n.y + sin * b.y, cos * n.z + sin * b.z).normalize();
      positions.push(P.x + r * N.x, P.y + r * N.y, P.z + r * N.z);
      normals.push(N.x, N.y, N.z);
      uvs.push(t, j / radialSegments);
    }
  }
  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = (radialSegments + 1) * i + j;
      const b = (radialSegments + 1) * (i + 1) + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function radialSprite(THREE: typeof import("three")): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function buildAuriModel(THREE: typeof import("three")): AuriModel {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  const ceramic = track(
    new THREE.MeshPhysicalMaterial({
      color: AURI_COLORS.pearl,
      roughness: 0.15,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.25,
      envMapIntensity: 0.9,
    }),
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: AURI_COLORS.gold,
      metalness: 0.85,
      roughness: 0.3,
      emissive: AURI_COLORS.gold,
      emissiveIntensity: 0.55,
    }),
  );
  const eyeMaterial = track(
    new THREE.MeshStandardMaterial({
      color: AURI_COLORS.amber,
      emissive: AURI_COLORS.amberDeep,
      emissiveIntensity: 2.0,
      roughness: 0.4,
    }),
  );

  const group = new THREE.Group();
  // Centre the asymmetric figure (antenna reaches +x, tail reaches +x).
  group.position.set(-0.42, -0.55, 0);

  // ---- Head ---------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, HEAD_Y, 0);
  group.add(head);

  const headGeo = track(new THREE.SphereGeometry(1, 64, 48));
  const headMesh = new THREE.Mesh(headGeo, ceramic);
  headMesh.scale.set(HEAD_RX, HEAD_RY, HEAD_RZ);
  head.add(headMesh);

  // ---- Eyes: two flattened vertical emissive capsules, embedded in the
  // head. The ellipsoid surface at x=±0.40 is z≈0.884, so the eye centre
  // sits at z=0.87 with a 0.05 half-depth: the front of the capsule stands
  // ~0.036 proud of the surface (earlier z=0.84 buried all but a sliver).
  const eyeGeo = track(new THREE.CapsuleGeometry(0.1, 0.24, 6, 16));
  const eyeZ = 0.87; // just inside the ellipsoid surface at x=±0.40
  const eyeL = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeL.position.set(-EYE_SPREAD, 0.02, eyeZ);
  eyeL.scale.set(1, 1, 0.5);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeR.position.set(EYE_SPREAD, 0.02, eyeZ);
  eyeR.scale.set(1, 1, 0.5);
  head.add(eyeL, eyeR);

  // ---- Antenna: tapered tube sweeping up-right, curling down at the tip
  const antenna = new THREE.Group();
  head.add(antenna);
  const antennaPts = [
    new THREE.Vector3(0.5, 0.5, 0.12),
    new THREE.Vector3(1.02, 1.02, 0.08),
    new THREE.Vector3(1.52, 1.26, 0.04),
    new THREE.Vector3(1.92, 1.16, 0.0),
    new THREE.Vector3(2.06, 0.86, 0.0),
    new THREE.Vector3(1.96, 0.6, 0.0),
  ];
  const antennaGeo = track(
    taperedTube(THREE, antennaPts, (t) => 0.085 - 0.035 * t, 48, 10),
  );
  antenna.add(new THREE.Mesh(antennaGeo, ceramic));
  const tipNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 24, 18)), goldMat);
  tipNode.position.copy(antennaPts[antennaPts.length - 1]);
  antenna.add(tipNode);

  // ---- Body: lathe blob + tapered tail sweeping down-right, curling up ----
  const body = new THREE.Group();
  body.position.set(0, BODY_Y, 0);
  group.add(body);

  const profile = BODY_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeo = track(new THREE.LatheGeometry(profile, 56));
  const bodyMesh = new THREE.Mesh(bodyGeo, ceramic);
  bodyMesh.scale.set(1, 1, 0.82);
  body.add(bodyMesh);

  // The tail starts deep inside the body (radius matched to the body's
  // radius at that height) so the junction reads as one continuous mass,
  // not a tube stuck on. Tip is capped with a sphere — taperedTube has
  // open ends.
  const tailPts = [
    new THREE.Vector3(0.15, -0.72, 0),
    new THREE.Vector3(0.6, -1.08, 0),
    new THREE.Vector3(1.08, -1.22, 0),
    new THREE.Vector3(1.5, -1.02, 0),
    new THREE.Vector3(1.74, -0.68, 0),
    new THREE.Vector3(1.76, -0.36, 0),
  ];
  const tailGeo = track(
    taperedTube(THREE, tailPts, (t) => 0.4 - 0.31 * t, 48, 12),
  );
  body.add(new THREE.Mesh(tailGeo, ceramic));
  const tailTip = new THREE.Mesh(track(new THREE.SphereGeometry(0.09, 20, 14)), ceramic);
  tailTip.position.copy(tailPts[tailPts.length - 1]);
  body.add(tailTip);

  // ---- Circuit lines: thin emissive gold tubes just above the surface -----
  const circuits: THREE.Mesh[] = [];
  const circuitMaterials: THREE.MeshStandardMaterial[] = [];
  const addCircuit = (pts: [number, number, number][]) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const geo = track(new THREE.TubeGeometry(curve, 40, 0.014, 6, false));
    const mat = track(
      new THREE.MeshStandardMaterial({
        color: AURI_COLORS.gold,
        metalness: 0.7,
        roughness: 0.35,
        emissive: AURI_COLORS.gold,
        emissiveIntensity: 0.5,
      }),
    );
    circuitMaterials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    circuits.push(mesh);
    return mesh;
  };
  const headCircuit = (angles: [number, number][]): [number, number, number][] =>
    angles.map(([theta, phi]) => headPoint(theta, phi));

  // Crown arc over the top of the head (front).
  head.add(addCircuit(headCircuit([[-0.95, 0.55], [-0.45, 0.38], [0, 0.32], [0.5, 0.42], [0.95, 0.62]])));
  // Right cheek arc, sweeping down the side.
  head.add(addCircuit(headCircuit([[0.55, 1.05], [0.95, 1.2], [1.35, 1.45], [1.6, 1.75]])));
  // Low band across the front bottom of the head.
  head.add(addCircuit(headCircuit([[-1.5, 1.8], [-0.8, 1.95], [0, 2.0], [0.8, 1.9], [1.4, 1.75]])));
  // Left temple arc.
  head.add(addCircuit(headCircuit([[-1.9, 0.9], [-1.55, 1.15], [-1.35, 1.5]])));

  const bodyCircuit = (samples: [number, number][]): [number, number, number][] =>
    samples.map(([y, a]) => {
      const r = bodyRadiusAt(y) * 1.03;
      return [r * Math.cos(a), y, r * Math.sin(a) * 0.82 * 1.03] as [number, number, number];
    });
  // Long S-curve down the front of the body.
  body.add(addCircuit(bodyCircuit([[0.85, -0.6], [0.55, -0.1], [0.15, 0.45], [-0.25, 1.0], [-0.6, 1.5]])));
  // Lower sweep on the left side.
  body.add(addCircuit(bodyCircuit([[-0.1, 2.4], [-0.45, 1.9], [-0.75, 1.4]])));
  // Tail-top line following the tail curl.
  {
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const p = tailCurve.getPointAt(t);
      const r = 0.4 - 0.31 * t;
      pts.push([p.x, p.y + r + 0.015, p.z]);
    }
    body.add(addCircuit(pts));
  }

  // ---- Dot-nodes: small gold spheres on the circuits ----------------------
  const nodes: THREE.Mesh[] = [];
  const addNode = (parent: THREE.Group, x: number, y: number, z: number) => {
    const n = new THREE.Mesh(track(new THREE.SphereGeometry(0.035, 16, 12)), goldMat);
    n.position.set(x, y, z);
    parent.add(n);
    nodes.push(n);
  };
  {
    const [x, y, z] = headPoint(1.45, 1.5);
    addNode(head, x, y, z);
    const [x2, y2, z2] = headPoint(-1.15, 1.05);
    addNode(head, x2, y2, z2);
  }
  {
    const y = 0.55;
    const a = 0.9;
    const r = bodyRadiusAt(y) * 1.03;
    addNode(body, r * Math.cos(a), y, r * Math.sin(a) * 0.82 * 1.03);
    const y2 = -0.45;
    const a2 = -0.8;
    const r2 = bodyRadiusAt(y2) * 1.03;
    addNode(body, r2 * Math.cos(a2), y2, r2 * Math.sin(a2) * 0.82 * 1.03);
  }

  // ---- Orbital particles: gold + a few teal, capped at 40 -----------------
  const COUNT = 40;
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const gold = new THREE.Color(AURI_COLORS.gold);
  const teal = new THREE.Color(AURI_COLORS.teal);
  for (let i = 0; i < COUNT; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 2.3 + Math.random() * 0.7;
    const y = -1.9 + Math.random() * 4.6;
    pos[i * 3] = Math.cos(angle) * radius;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = Math.sin(angle) * radius;
    // ~6 of 40 are teal "insight" particles; the rest gold.
    const c = i % 7 === 3 ? teal : gold;
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  const particleGeo = track(new THREE.BufferGeometry());
  particleGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  particleGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const sprite = track(radialSprite(THREE));
  const particleMaterial = track(
    new THREE.PointsMaterial({
      size: 0.14,
      map: sprite,
      transparent: true,
      opacity: 0,
      vertexColors: true,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
  const particles = new THREE.Points(particleGeo, particleMaterial);
  group.add(particles);

  return {
    group,
    head,
    body,
    antenna,
    eyeL,
    eyeR,
    eyeMaterial,
    circuitMaterials,
    circuits,
    nodes,
    particles,
    particleMaterial,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
