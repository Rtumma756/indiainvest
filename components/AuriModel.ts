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
// FIX ITERATION 3 (Dec 8, 2026 — re-QA NO SHIP, defects D1–D10, MOTION, DOC):
//  D1 Eyes: the white-centred additive halo sprite laid OVER the core
//     clipped R and G to 255 and bleached the eye FACE to pale lemon
//     (#FFFF7F median, G≈R). Halo planes are GONE. The glow is now two
//     amber aura capsules sitting BEHIND each eye core (front 0.73 vs
//     core front 0.7475): the opaque core occludes the aura centre, so
//     only the amber rim bleeds onto the ceramic — nothing white ever
//     touches the core. applyEyeBrightness() now caps the core factor
//     at 1.0 (never above the authored #EAB254). Eyes are bigger
//     (r 0.115, len 0.28) and wider apart (spread 0.42). The eye-face
//     MEDIAN (not max) is the metric: target R−B ≥ ~140, G clearly < R.
//  D2 Body: lathe re-profiled to a true flowing comma — 3.15 tall
//     (2.02× the 1.56 head), denser/smoother profile (19 points, no
//     abrupt radius steps), 96 radial segments, plus a gentle C-bend
//     (bodyBend, max +0.38 at the base) applied to the lathe, circuits,
//     nodes and tail alike so everything stays on the surface. Tail
//     starts deeper (0.05,-0.95, inside body r≈0.68) with a 0.32 base.
//  D8 Circuits: body circuits re-routed as DENSE surface-flow curves
//     (7–8 samples each, angles tracked around the front) that bend
//     with the body; none terminates at the tail junction.
//  D4 Side view: tail Z-sweep 0.05→0.48, body rotation.y −0.5, antenna
//     Z-sweep (up to 0.38) so the comma survives at 90°; halo planes
//     removed, so no flat halo stripe can show at the head rim.
//  D3 Ceramic: flatter/warmer light (ambient 1.9, key 1.4, rim 0.5,
//     new warm under-fill 0.7) so the lower head stays pearl, not grey.
//     (Light changes live in app/auri-lookdev/page.tsx.)
//  D10 22px: see AuriFallback.tsx — darker gold, more saturated eyes.
//  MOTION: THINKING circuit sweep gated by reducedMotion (page.tsx).
//  DOC: AuriFallback header proportions corrected to the real model.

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
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.42,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.5, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  thinking: {
    eyeScaleX: 1.05, eyeScaleY: 0.55, eyeBrightness: 2.2, eyeSpread: 0.39,
    headTiltZ: 0.14, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.6, circuitProgress: 1,
    particleOpacity: 0.7, particleBurst: 0, particleSpeed: 0.25,
    floatAmp: 0.04, floatHz: 0.3,
  },
  speaking: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.6, eyeSpread: 0.42,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0.06, headBobHz: 2.2, headForwardZ: 0,
    circuitIntensity: 1.2, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.6,
  },
  happy: {
    eyeScaleX: 1.15, eyeScaleY: 1.15, eyeBrightness: 3.0, eyeSpread: 0.42,
    headTiltZ: 0, headLiftY: 0.18, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 2.0, circuitProgress: 1,
    particleOpacity: 0.9, particleBurst: 1, particleSpeed: 0.9,
    floatAmp: 0.05, floatHz: 0.5,
  },
  curious: {
    eyeScaleX: 1.1, eyeScaleY: 1.15, eyeBrightness: 2.6, eyeSpread: 0.44,
    headTiltZ: 0.17, headLiftY: 0.04, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 1.0, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.07, floatHz: 0.5,
  },
  reassuring: {
    eyeScaleX: 1, eyeScaleY: 0.95, eyeBrightness: 1.8, eyeSpread: 0.42,
    headTiltZ: 0, headLiftY: 0, headBobAmp: 0, headBobHz: 0, headForwardZ: 0,
    circuitIntensity: 0.8, circuitProgress: 1,
    particleOpacity: 0, particleBurst: 0, particleSpeed: 0.15,
    floatAmp: 0.03, floatHz: 0.25,
  },
  alert: {
    eyeScaleX: 1, eyeScaleY: 1, eyeBrightness: 2.4, eyeSpread: 0.42,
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
  /** Amber aura capsules behind the cores (move with eyeSpread). */
  auraL: THREE.Mesh;
  auraR: THREE.Mesh;
  /** Unlit eye core material (toneMapped:false — see D1). */
  eyeMaterial: THREE.MeshBasicMaterial;
  /** Shared additive amber-aura material for both eyes (D1, iter 3:
   *  the aura capsules sit BEHIND the cores — see buildAuriModel). */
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

// Head shrunk again vs iteration 2 (D7/D2, iter 3): head height 1.56,
// body lathe 3.15 tall (2.02× head), total figure ≈5.34 incl. antenna,
// so the head is ≈29% of the total height (target ~30%).
const HEAD_RX = 0.98;
const HEAD_RY = 0.78;
const HEAD_RZ = 0.78;
const HEAD_Y = 1.55;
const BODY_Y = -0.75;
const BODY_Z = 0.88;
const EYE_SPREAD = 0.42;

/**
 * Lathe profile of the body blob: [radius, y] from top to bottom.
 * Flowing comma (iter 3): broad rounded top, long gentle taper to a
 * rounded bottom cap — 19 points with small radius steps so no straight
 * lathe-segment facets show. The tail is a separate tube emerging from
 * the lower-right side (D2/D9).
 */
const BODY_PROFILE: [number, number][] = [
  [0.001, 1.15],
  [0.45, 1.13],
  [0.78, 1.06],
  [0.98, 0.92],
  [1.08, 0.72],
  [1.12, 0.48],
  [1.1, 0.22],
  [1.04, -0.05],
  [0.96, -0.32],
  [0.86, -0.58],
  [0.74, -0.83],
  [0.62, -1.06],
  [0.5, -1.27],
  [0.39, -1.46],
  [0.29, -1.63],
  [0.2, -1.78],
  [0.12, -1.9],
  [0.05, -1.98],
  [0.001, -2.0],
];
const BODY_TOP_Y = 1.15;
const BODY_BOTTOM_Y = -2.0;

/**
 * Comma bend (iter 3, D2): the lathe's lower half drifts +x so the
 * silhouette flows instead of hanging straight. Applied to the lathe
 * vertices AND to every circuit/node/tail point, so all of them stay
 * on the bent surface. t=0 at the top, 1 at the bottom.
 */
function bodyBend(y: number): number {
  const t = Math.max(0, Math.min(1, (BODY_TOP_Y - y) / (BODY_TOP_Y - BODY_BOTTOM_Y)));
  return 0.38 * t * t;
}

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
  // Iter 3 (D1): the core factor is CAPPED at 1.0 — the core never
  // renders brighter than its authored #EAB254, so R−B stays ≈150 and
  // the eye face cannot bleach to lemon. (The old 0.85–1.10 range let
  // the factor exceed 1 and, with the white halo on top, clipped R/G.)
  const n = Math.max(0, Math.min(1, (value - 1.8) / 1.2));
  const f = 0.88 + 0.12 * n;
  // Re-set from the authored hex each call (no drift from repeated scaling).
  model.eyeMaterial.color.setHex(AURI_COLORS.eyeCore).multiplyScalar(f);
  // Amber aura only — no white anywhere near the eye.
  model.eyeHaloMaterial.opacity = 0.22 + 0.18 * n;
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
  // D1 (iter 3): NO white-centred halo sprite, NO halo planes. The glow
  // is an amber aura capsule behind each core (built below): additive,
  // deep amber #FFB03C, low opacity. A flat plane at z≈0.83 stuck out
  // past the head silhouette from the side (the D4 halo stripe) and its
  // white centre bleached the core to lemon from the front. The aura
  // capsule is a 3D volume hugging the eye, so it has no flat edge from
  // any angle, and its centre is occluded by the opaque core.
  const eyeHaloMaterial = track(
    new THREE.MeshBasicMaterial({
      color: 0xffb03c,
      transparent: true,
      opacity: 0.31,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );

  const group = new THREE.Group();
  // Centre the asymmetric figure (antenna + tail both reach +x).
  group.position.set(-0.5, 0, 0);

  // ---- Head ---------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, HEAD_Y, 0);
  group.add(head);

  const headGeo = track(new THREE.SphereGeometry(1, 64, 48));
  const headMesh = new THREE.Mesh(headGeo, ceramic);
  headMesh.scale.set(HEAD_RX, HEAD_RY, HEAD_RZ);
  head.add(headMesh);

  // ---- Eyes (iter 3, D1): BIGGER vertical ovals, wider apart — the
  // reference eyes are big ovals. Capsule r 0.115, cyl length 0.28
  // (total height 0.51, width 0.23). The ellipsoid surface at
  // x=±0.42, y≈0 is z≈0.704, so the eye centre sits at z=0.69 with a
  // 0.0575 half-depth: the front of the capsule stands ~0.043 proud.
  const eyeGeo = track(new THREE.CapsuleGeometry(0.115, 0.28, 6, 16));
  const eyeZ = 0.69;
  const eyeL = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeL.position.set(-EYE_SPREAD, 0.02, eyeZ);
  eyeL.scale.set(1, 1, 0.5);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMaterial);
  eyeR.position.set(EYE_SPREAD, 0.02, eyeZ);
  eyeR.scale.set(1, 1, 0.5);
  head.add(eyeL, eyeR);

  // Amber aura capsules (iter 3, D1): slightly larger than the core
  // (r 0.14, len 0.34), centred BEHIND it (z=0.66, front 0.73 vs the
  // core's front 0.7475). The opaque core occludes the aura's centre
  // by depth test, so only the amber rim shows around the eye — the
  // glow reads on the ceramic without ever touching the core's face.
  const auraGeo = track(new THREE.CapsuleGeometry(0.14, 0.34, 6, 16));
  const auraL = new THREE.Mesh(auraGeo, eyeHaloMaterial);
  auraL.position.set(-EYE_SPREAD, 0.02, 0.66);
  auraL.scale.set(1, 1, 0.5);
  const auraR = new THREE.Mesh(auraGeo, eyeHaloMaterial);
  auraR.position.set(EYE_SPREAD, 0.02, 0.66);
  auraR.scale.set(1, 1, 0.5);
  head.add(auraL, auraR);

  // ---- Antenna (D6 + iter 3 D4): thin elegant tendril — base radius
  // 0.05 tapering to 0.02, lower arch, same tip curl + gold node. The
  // z-sweep (up to 0.38) gives the side view a visible curl instead of
  // a vertical white stalk.
  const antenna = new THREE.Group();
  head.add(antenna);
  const antennaPts = [
    new THREE.Vector3(0.42, 0.4, 0.12),
    new THREE.Vector3(0.82, 0.78, 0.28),
    new THREE.Vector3(1.18, 0.94, 0.38),
    new THREE.Vector3(1.46, 0.88, 0.34),
    new THREE.Vector3(1.58, 0.68, 0.22),
    new THREE.Vector3(1.52, 0.5, 0.14),
  ];
  const antennaGeo = track(
    taperedTube(THREE, antennaPts, (t) => 0.05 - 0.03 * t, 48, 10),
  );
  antenna.add(new THREE.Mesh(antennaGeo, ceramic));
  const tipNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 24, 18)), goldMat);
  tipNode.position.copy(antennaPts[antennaPts.length - 1]);
  antenna.add(tipNode);

  // ---- Body: lathe blob (iter 3, D2 — 3.15 tall, 2.02× the head) +
  // tapered tail sweeping DOWN-right with a small terminal hook. The
  // lathe carries the comma bend (bodyBend) and 96 radial segments so
  // no straight lathe-segment facets show. The whole body is rotated
  // −0.5 around Y so the tail's Z-sweep reads as a curve from the side
  // instead of a dangling bar (D4).
  const body = new THREE.Group();
  body.position.set(0, BODY_Y, 0);
  body.rotation.y = -0.5;
  group.add(body);

  const profile = BODY_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeo = track(new THREE.LatheGeometry(profile, 96));
  {
    // Comma bend: drift every lathe vertex +x with depth, then rebuild
    // smooth normals (a displaced lathe keeps its indexed topology, so
    // computeVertexNormals gives a smooth shaded surface, no facets).
    const pos = bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setX(i, pos.getX(i) + bodyBend(pos.getY(i)));
    }
    pos.needsUpdate = true;
    bodyGeo.computeVertexNormals();
  }
  const bodyMesh = new THREE.Mesh(bodyGeo, ceramic);
  bodyMesh.scale.set(1, 1, BODY_Z);
  body.add(bodyMesh);

  // The tail starts DEEP inside the body (iter 3, D9): its start
  // (0.05,−0.95) sits near the body's axis where the body radius is
  // ~0.68, with a 0.32 base — the tube emerges from the mass with no
  // crease. It sweeps down-right as a SLENDER appendage (base 0.32,
  // tip 0.05), thins, and ends in a small upward hook — the
  // reference's comma tail. The strong Z-sweep (0.05→0.48→0.08) plus
  // the bodyBend on every point gives the side view a visible curve
  // (D4). Tip capped with a sphere.
  const tailBase: [number, number, number][] = [
    [0.05, -0.95, 0.05],
    [0.45, -1.28, 0.18],
    [0.85, -1.52, 0.35],
    [1.25, -1.66, 0.48],
    [1.58, -1.64, 0.45],
    [1.82, -1.48, 0.32],
    [1.94, -1.28, 0.18],
    [1.96, -1.12, 0.08],
  ];
  const tailPts = tailBase.map(
    ([x, y, z]) => new THREE.Vector3(x + bodyBend(y), y, z),
  );
  const tailGeo = track(
    taperedTube(THREE, tailPts, (t) => 0.32 - 0.27 * t, 80, 16),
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
      // Angle a: 0 = +x (tail side), π/2 = +z (front), π = −x.
      // Every point carries the comma bend, so the tube hugs the bent
      // surface instead of cutting across it as a straight chord (D8).
      return [r * Math.cos(a) + bodyBend(y), y, r * Math.sin(a) * BODY_Z * 1.02] as [number, number, number];
    });
  // (1) Upper flow arc across the broad front top — dense samples so
  // the tube follows the surface curve instead of chord-ing across it.
  body.add(addCircuit(bodyCircuit([[0.98, 0.6], [0.98, 0.9], [0.98, 1.2], [0.98, 1.57], [0.98, 1.9], [0.98, 2.2], [0.98, 2.5]])));
  // (2) Left vertical flow, front-left down the body, bending with it.
  body.add(addCircuit(bodyCircuit([[0.6, 1.9], [0.3, 2.0], [0.0, 2.1], [-0.3, 2.2], [-0.6, 2.3], [-0.9, 2.4], [-1.15, 2.45]])));
  // (3) Right vertical flow, front-right down — stops at y=−0.95,
  // well above the tail junction, and never crosses it (D8).
  body.add(addCircuit(bodyCircuit([[0.7, 1.15], [0.4, 1.05], [0.1, 0.95], [-0.2, 0.85], [-0.5, 0.75], [-0.8, 0.65], [-0.95, 0.6]])));
  // (4) Lower sweep wrapping from the front around the left side.
  body.add(addCircuit(bodyCircuit([[-0.7, 2.5], [-0.85, 2.75], [-1.0, 3.0], [-1.1, 3.2]])));
  // (5) Short arc high on the right shoulder.
  body.add(addCircuit(bodyCircuit([[0.85, 0.3], [0.9, 0.6], [0.85, 0.9]])));
  // Tail line following the tail's upper edge — starts past the junction
  // (t=0.25) so it never crosses the body/tail seam (D8).
  {
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = 0.25 + (i / 10) * 0.75;
      const p = tailCurve.getPointAt(t);
      const r = 0.32 - 0.27 * t;
      pts.push([p.x, p.y + r + 0.012, p.z]);
    }
    body.add(addCircuit(pts));
  }
  // Tail underside line, shorter, for the comma flow.
  {
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = 0.35 + (i / 8) * 0.55;
      const p = tailCurve.getPointAt(t);
      const r = 0.32 - 0.27 * t;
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
      addNode(body, r * Math.cos(a) + bodyBend(y), y, r * Math.sin(a) * BODY_Z * 1.02);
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
    auraL,
    auraR,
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
