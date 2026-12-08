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
//
// FIX ITERATION (Dec 8, 2026 — QA NO SHIP, defects D1–D9, D11):
//  D1 Eyes: unlit MeshBasicMaterial (toneMapped:false) so the amber core
//     renders at its authored hex instead of being washed out by tone
//     mapping, PLUS an additive halo plane per eye for the reference's
//     soft bloom. Brightness is driven by applyEyeBrightness().
//  D2 Body: longer lathe (2.33 tall) + tail re-profiled to sweep DOWN-
//     right, thinning to a small terminal hook — no more upward trunk.
//  D4 Side view: tail carries a gentle Z-sweep and the body is rotated
//     slightly, so the side silhouette shows a curve, not a dangling bar.
//  D5 The low head "equator" circuit is split into two side arcs — it
//     no longer crosses the face centre like a mouth.
//  D6 Antenna radius cut ~45% and the arch lowered.
//  D7 Head shrunk ~12% (rx 1.18→1.04, ry 0.96→0.85) against the longer body.
//  D8 Circuits: more paths, finer radius (0.014→0.009), following the
//     body's flow; the tail line starts past the junction, not across it.
//  D9 Tail starts deeper inside the body with a matched radius so the
//     junction has no crease.
//  D11 circuitProgress is now a real, driven parameter: lerpStateParams
//     deliberately does NOT lerp it — the host drives it 0→1 while
//     THINKING (staggered circuit illumination) and it rests at 1.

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
  /** Eye brightness (1.8–3.0). Drives core colour + halo opacity. */
  eyeBrightness: number;
  /** Eye half-spacing from centre (base 0.36; smaller = focused inward). */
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
  /**
   * Fraction of circuits illuminated (0..1); staggered per circuit.
   * NOT lerped by lerpStateParams — the host drives it: 0→1 over ~1.6 s
   * while THINKING, 1 otherwise. (D11: was dead at 1 in every state.)
   */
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
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.36,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.5, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  thinking: {
    eyeScaleX: 1.05, eyeScaleY: 0.55, eyeBrightness: 2.2, eyeSpread: 0.33,
    headTiltZ: 0.14, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.6, circuitProgress: 1,
    particleOpacity: 0.7, particleBurst: 0, particleSpeed: 0.25,
    floatAmp: 0.04, floatHz: 0.3,
  },
  speaking: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.6, eyeSpread: 0.36,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0.06, headBobHz: 2.2, headForwardZ: 0,
    circuitIntensity: 1.2, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.6,
  },
  happy: {
    eyeScaleX: 1.15, eyeScaleY: 1.15, eyeBrightness: 3.0, eyeSpread: 0.36,
    headTiltZ: 0, headLiftY: 0.18, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 2.0, circuitProgress: 1,
    particleOpacity: 0.9, particleBurst: 1, particleSpeed: 0.9,
    floatAmp: 0.05, floatHz: 0.5,
  },
  curious: {
    eyeScaleX: 1.1, eyeScaleY: 1.15, eyeBrightness: 2.6, eyeSpread: 0.38,
    headTiltZ: 0.17, headLiftY: 0.04, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.0, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  reassuring: {
    eyeScaleX: 1, eyeScaleY: 0.95, eyeBrightness: 1.8, eyeSpread: 0.36,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.8, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.03, floatHz: 0.25,
  },
  alert: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.36,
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

/**
 * Lerp `current` toward `target` by `t` (0..1), in place.
 * circuitProgress is deliberately excluded: the host drives it manually
 * (THINKING stagger), so a generic lerp would fight that drive. (D11)
 */
export function lerpStateParams(
  current: AuriStateParams,
  target: AuriStateParams,
  t: number,
): AuriStateParams {
  const keys = Object.keys(target) as (keyof AuriStateParams)[];
  for (const k of keys) {
    if (k === "circuitProgress") continue;
    current[k] += (target[k] - current[k]) * t;
  }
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
  /** Eye core: authored to land on the reference's #E7B350–#EFBD5E. */
  eyeCore: 0xeab254,
  eyeCoreCss: "#EAB254",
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
  /** Unlit eye core material (toneMapped:false — see D1). */
  eyeMaterial: THREE.MeshBasicMaterial;
  /** Shared additive halo material for both eyes (D1). */
  eyeHaloMaterial: THREE.MeshBasicMaterial;
  /** One material instance per circuit, so THINKING can light them staggered. */
  circuitMaterials: THREE.MeshStandardMaterial[];
  circuits: THREE.Mesh[];
  nodes: THREE.Mesh[];
  particles: THREE.Points;
  particleMaterial: THREE.PointsMaterial;
  /** Dispose geometries/materials/textures created here. */
  dispose: () => void;
}

// Head shrunk ~12% vs the first build (D7): head height 1.70, body+tail
// below it spans ~3.2, so the head is now ≈ ⅓ of the total height.
const HEAD_RX = 1.04;
const HEAD_RY = 0.85;
const HEAD_RZ = 0.83;
const HEAD_Y = 1.78;
const BODY_Y = -0.62;
const BODY_Z = 0.88;
const EYE_SPREAD = 0.36;

/**
 * Lathe profile of the body blob: [radius, y] from top to bottom.
 * Broad rounded top, long taper to a rounded bottom cap. The tail is a
 * separate tube emerging from the lower-right side (D2/D9).
 */
const BODY_PROFILE: [number, number][] = [
  [0.001, 1.05],
  [0.5, 1.03],
  [0.9, 0.92],
  [1.08, 0.68],
  [1.12, 0.38],
  [1.08, 0.05],
  [0.98, -0.28],
  [0.82, -0.58],
  [0.62, -0.85],
  [0.42, -1.05],
  [0.26, -1.18],
  [0.12, -1.26],
  [0.001, -1.28],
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
function headPoint(theta: number, phi: number, lift = 1.008): [number, number, number] {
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

export function applyEyeBrightness(model: AuriModel, value: number): void {
  const f = 0.85 + 0.25 * Math.max(0, Math.min(1, (value - 1.8) / 1.2));
  // Re-set from the authored hex each call (no drift from repeated scaling).
  model.eyeMaterial.color.setHex(AURI_COLORS.eyeCore).multiplyScalar(f);
  model.eyeHaloMaterial.opacity =
    0.3 + 0.3 * Math.max(0, Math.min(1, (value - 1.8) / 1.2));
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
  // D1: unlit core — MeshBasicMaterial with toneMapped:false renders the
  // authored amber hex instead of letting Neutral tone mapping wash it
  // to pale warm-grey. Lighting/exposure changes can no longer dim it.
  const eyeMaterial = track(
    new THREE.MeshBasicMaterial({
      color: AURI_COLORS.eyeCore,
      toneMapped: false,
    }),
  );
  // D1: additive halo planes, one per eye, sitting just proud of the
  // head surface. Depth-tested (hidden from the side, like a real glow
  // on the surface) and additive so they bloom into the ceramic.
  const haloTex = track(radialSprite(THREE));
  const eyeHaloMaterial = track(
    new THREE.MeshBasicMaterial({
      map: haloTex,
      color: AURI_COLORS.amber,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );

  const group = new THREE.Group();
  // Centre the asymmetric figure (antenna + tail both reach +x).
  group.position.set(-0.5, -0.3, 0);

  // ---- Head ---------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, HEAD_Y, 0);
  group.add(head);

  const headGeo = track(new THREE.SphereGeometry(1, 64, 48));
  const headMesh = new THREE.Mesh(headGeo, ceramic);
  headMesh.scale.set(HEAD_RX, HEAD_RY, HEAD_RZ);
  head.add(headMesh);

  // ---- Eyes: two flattened vertical emissive capsules, embedded in the
  // head. The ellipsoid surface at x=±0.36, y≈0 is z≈0.778, so the eye
  // centre sits at z=0.76 with a 0.048 half-depth: the front of the
  // capsule stands ~0.03 proud of the surface.
  const eyeGeo = track(new THREE.CapsuleGeometry(0.095, 0.22, 6, 16));
  const eyeZ = 0.76;
  const eyeL = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeL.position.set(-EYE_SPREAD, 0.02, eyeZ);
  eyeL.scale.set(1, 1, 0.5);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeR.position.set(EYE_SPREAD, 0.02, eyeZ);
  eyeR.scale.set(1, 1, 0.5);
  head.add(eyeL, eyeR);

  // Halo planes: centred on each eye, just in front of the eye front
  // face (0.807) so the glow reads over the capsule edge and bleeds
  // onto the surrounding ceramic. Plane (not sprite) so the glow stays
  // fixed to the face and is occluded from behind/side by depth test.
  const haloGeo = track(new THREE.PlaneGeometry(0.95, 1.35));
  const haloL = new THREE.Mesh(haloGeo, eyeHaloMaterial);
  haloL.position.set(-EYE_SPREAD, 0.02, 0.83);
  const haloR = new THREE.Mesh(haloGeo, eyeHaloMaterial);
  haloR.position.set(EYE_SPREAD, 0.02, 0.83);
  head.add(haloL, haloR);

  // ---- Antenna (D6): thin elegant tendril — base radius 0.05 tapering
  // to 0.02 (~45% thinner than the first build), lower arch, same tip
  // curl + gold node.
  const antenna = new THREE.Group();
  head.add(antenna);
  const antennaPts = [
    new THREE.Vector3(0.42, 0.4, 0.12),
    new THREE.Vector3(0.82, 0.78, 0.08),
    new THREE.Vector3(1.18, 0.94, 0.04),
    new THREE.Vector3(1.46, 0.88, 0.0),
    new THREE.Vector3(1.58, 0.68, 0.0),
    new THREE.Vector3(1.52, 0.5, 0.0),
  ];
  const antennaGeo = track(
    taperedTube(THREE, antennaPts, (t) => 0.05 - 0.03 * t, 48, 10),
  );
  antenna.add(new THREE.Mesh(antennaGeo, ceramic));
  const tipNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 24, 18)), goldMat);
  tipNode.position.copy(antennaPts[antennaPts.length - 1]);
  antenna.add(tipNode);

  // ---- Body: lathe blob (D2 — longer, ~2.33 tall) + tapered tail
  // sweeping DOWN-right with a small terminal hook (D2). The whole body
  // is rotated slightly around Y so the tail's gentle Z-sweep reads as
  // a curve from the side instead of a dangling bar (D4).
  const body = new THREE.Group();
  body.position.set(0, BODY_Y, 0);
  body.rotation.y = -0.2;
  group.add(body);

  const profile = BODY_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeo = track(new THREE.LatheGeometry(profile, 56));
  const bodyMesh = new THREE.Mesh(bodyGeo, ceramic);
  bodyMesh.scale.set(1, 1, BODY_Z);
  body.add(bodyMesh);

  // The tail starts deep inside the body (D9): its start radius (0.30)
  // is well inside the body's radius at that height (~0.60 at y=-0.85),
  // so the tube emerges from the mass with no crease. It sweeps
  // down-right as a SLENDER appendage (base 0.30, tip 0.05 — the first
  // build's 0.48 base read as a trunk), thins, and ends in a small
  // upward hook — the reference's comma tail. The gentle Z-sweep
  // (0.02→0.20→0.0) gives the side view a visible curve (D4). Tip
  // capped with a sphere.
  const tailPts = [
    new THREE.Vector3(0.25, -0.85, 0.02),
    new THREE.Vector3(0.65, -1.12, 0.1),
    new THREE.Vector3(1.05, -1.3, 0.18),
    new THREE.Vector3(1.42, -1.36, 0.2),
    new THREE.Vector3(1.7, -1.26, 0.14),
    new THREE.Vector3(1.88, -1.1, 0.06),
    new THREE.Vector3(1.92, -0.98, 0.0),
  ];
  const tailGeo = track(
    taperedTube(THREE, tailPts, (t) => 0.3 - 0.25 * t, 56, 12),
  );
  body.add(new THREE.Mesh(tailGeo, ceramic));
  const tailTip = new THREE.Mesh(track(new THREE.SphereGeometry(0.05, 20, 14)), ceramic);
  tailTip.position.copy(tailPts[tailPts.length - 1]);
  body.add(tailTip);

  // ---- Circuit lines (D8): finer (r 0.009) and more numerous, flowing
  // along the body's curves. The low head band that read as a mouth is
  // gone — replaced by two side arcs that never cross the face centre (D5).
  const circuits: THREE.Mesh[] = [];
  const circuitMaterials: THREE.MeshStandardMaterial[] = [];
  const addCircuit = (pts: [number, number, number][]) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const geo = track(new THREE.TubeGeometry(curve, 40, 0.009, 6, false));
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
  // Second crown arc, further back.
  head.add(addCircuit(headCircuit([[-0.8, 0.28], [-0.3, 0.2], [0.3, 0.24], [0.8, 0.36]])));
  // Right cheek arc, sweeping down the side.
  head.add(addCircuit(headCircuit([[0.55, 1.05], [0.95, 1.2], [1.35, 1.45], [1.6, 1.75]])));
  // Left cheek arc.
  head.add(addCircuit(headCircuit([[-0.55, 1.1], [-0.95, 1.3], [-1.25, 1.55]])));
  // Left temple arc.
  head.add(addCircuit(headCircuit([[-1.9, 0.9], [-1.55, 1.15], [-1.35, 1.5]])));
  // Small arc near the antenna base.
  head.add(addCircuit(headCircuit([[0.55, 0.75], [0.8, 0.85], [1.0, 1.0]])));
  // D5: low side arcs — never crossing the face centre, so no mouth read.
  head.add(addCircuit(headCircuit([[-1.7, 1.85], [-1.45, 1.95], [-1.15, 1.9]])));
  head.add(addCircuit(headCircuit([[1.15, 1.9], [1.45, 1.95], [1.7, 1.85]])));

  const bodyCircuit = (samples: [number, number][]): [number, number, number][] =>
    samples.map(([y, a]) => {
      const r = bodyRadiusAt(y) * 1.02;
      return [r * Math.cos(a), y, r * Math.sin(a) * BODY_Z * 1.02] as [number, number, number];
    });
  // Long S-curve down the front of the body.
  body.add(addCircuit(bodyCircuit([[0.85, -0.6], [0.55, -0.1], [0.15, 0.45], [-0.25, 1.0], [-0.6, 1.5]])));
  // Second S-curve, parallel, offset to the right.
  body.add(addCircuit(bodyCircuit([[0.9, -0.1], [0.6, 0.4], [0.2, 0.85], [-0.2, 1.3], [-0.55, 1.8]])));
  // Lower sweep on the left side.
  body.add(addCircuit(bodyCircuit([[-0.1, 2.4], [-0.45, 1.9], [-0.75, 1.4]])));
  // Curve wrapping from the front toward the tail junction, following
  // the body's flow down the right side.
  body.add(addCircuit(bodyCircuit([[0.3, 1.9], [-0.1, 2.3], [-0.5, 2.6], [-0.85, 2.9]])));
  // High arc across the body's broad top.
  body.add(addCircuit(bodyCircuit([[0.95, 2.0], [1.0, 1.4], [0.95, 0.8], [0.85, 0.2]])));
  // Tail line following the tail's upper edge — starts past the junction
  // (t=0.18) so it never crosses the body/tail seam awkwardly (D8).
  {
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = 0.18 + (i / 10) * 0.82;
      const p = tailCurve.getPointAt(t);
      const r = 0.3 - 0.25 * t;
      pts.push([p.x, p.y + r + 0.012, p.z]);
    }
    body.add(addCircuit(pts));
  }
  // Tail underside line, shorter, for the comma flow.
  {
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = 0.3 + (i / 8) * 0.6;
      const p = tailCurve.getPointAt(t);
      const r = 0.3 - 0.25 * t;
      pts.push([p.x, p.y - r - 0.012, p.z]);
    }
    body.add(addCircuit(pts));
  }

  // ---- Dot-nodes: small gold spheres on the circuits ----------------------
  const nodes: THREE.Mesh[] = [];
  const addNode = (parent: THREE.Group, x: number, y: number, z: number) => {
    const n = new THREE.Mesh(track(new THREE.SphereGeometry(0.032, 16, 12)), goldMat);
    n.position.set(x, y, z);
    parent.add(n);
    nodes.push(n);
  };
  {
    const [x, y, z] = headPoint(1.45, 1.5);
    addNode(head, x, y, z);
    const [x2, y2, z2] = headPoint(-1.15, 1.05);
    addNode(head, x2, y2, z2);
    const [x3, y3, z3] = headPoint(0.35, 1.35);
    addNode(head, x3, y3, z3);
  }
  {
    const placeBodyNode = (y: number, a: number) => {
      const r = bodyRadiusAt(y) * 1.02;
      addNode(body, r * Math.cos(a), y, r * Math.sin(a) * BODY_Z * 1.02);
    };
    placeBodyNode(0.55, 0.9);
    placeBodyNode(-0.45, -0.8);
    placeBodyNode(-0.2, 1.3);
    placeBodyNode(0.95, 1.4);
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
    eyeHaloMaterial,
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
