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
// COLOR-SCHEME ROUND (Dec 8, 2026 — landing is the Genie-first hero
// gradient, linear-gradient(135deg, #14532d → #1a6b3c → #f59e0b),
// theme-invariant; see LOOKDEV-NOTES.md "Color-scheme adaptation"):
//  - Pearl warmed/deepened #F5F4F0 → #F3EDDF: the old pearl (L≈0.90)
//    against the amber gradient end #f59e0b (L≈0.42) is only ~2:1, so
//    the silhouette edge went soft on the amber side; the warm ivory
//    separates a touch more and harmonises with the warm gradient.
//  - Gold deepened #D8AD62 → #C49A3F (the SVG tier's own outline gold,
//    proven in-family by the D10 legibility fix): old champagne gold
//    and amber #f59e0b share nearly identical luminance, so gold
//    elements that touch the gradient directly — orbital particles,
//    the antenna tip node — washed out on the amber end. Circuits sit
//    on pearl so they were never at risk, but the deeper gold reads
//    better on pearl too. Emissive stays gold; intensities unchanged.
//  - Eye core UNCHANGED #EAB254: the eyes sit on the pearl head and
//    never touch the gradient, so the amber-on-amber concern does not
//    apply; the #E4AD52 / R−B 146 identity is a verified QA number.
//  - Teal particles #79D6CC unchanged in colour (visible on green and
//    complementary on amber) but raised from ~6/40 to 10/40 — teal is
//    the particle colour that survives on the amber end, gold is not.
//  - Rim light retint lives in app/auri-lookdev/page.tsx (lighting is
//    stage-owned): cool blue #BFD8FF → soft leaf-green #A9D6B5,
//    echoing the hero's green end instead of fighting the warm gradient.
//
// BLENDER FALLBACK — BODY ONLY (Dec 8, 2026 — three procedural rounds
// ended NO SHIP on the body; the head/eyes/antenna/particles are verified
// and untouched). The body is ONE integrated flowing mass sculpted in
// Blender 4.5.3 LTS (free/open source) and shipped as a GLB:
//   - Script: docs/auri-lookdev/blender/build_auri_body.py
//     (Catmull-Rom spine + PCHIP radius profile keyed to arc length +
//     parallel-transport frames; broad rounded top, tail sweeping
//     down-right and curling into a small bulb tip — the tail is the
//     same tube as the body, so there is NO junction seam and NO
//     diagonal fold where a tail tube used to exit the lathe).
//   - Asset: public/auri/auri-body.glb (quantized — see below).
//   - Source: docs/auri-lookdev/blender/auri-body.blend (+ .py + previews).
//   - Circuits are tube geometry IN Blender, hugging the sculpted
//     surface: each circuit is a (t, theta) path over the spine, offset
//     along the surface normal (D8a — no more straight-chord scratches,
//     no circuit terminates at a junction because there is none).
//   - The GLB is post-processed by quantize_glb.py (same folder):
//     NORMALs stripped (recomputed at load with computeVertexNormals —
//     the mesh is indexed with shared vertices, so they stay smooth),
//     POSITION quantized float32 -> uint16 normalized (KHR_mesh_quantization
//     style), INDEX kept uint16. Raw export kept as auri-body-raw.glb.
//     Quantized GLB: 34,140 B / 18,952 B gzip-9 (raw was 58,480 B).
//   - Loading uses a minimal GLB reader below (loadBodyGeometries) —
//     NOT three's GLTFLoader — so the lazy chunk stays at the old size
//     (GLTFLoader would add ~10 KB gzip and break the <=200 KB budget).
//     It supports POSITION (float32 / uint16-normalized), INDEX
//     (uint16/uint32), node TRS/matrix, and computes normals when absent.
//   - buildAuriModel is therefore ASYNC (it fetches the GLB). The
//     returned AuriModel interface is unchanged (same named groups,
//     same params, same state machine); on fetch/parse failure it
//     THROWS and the host falls back to the SVG tier.
//   - Folded top edge: attempted as a normal-displacement bump in
//     Blender — rendered as a crumpled dumpling top, removed. The top
//     is a clean broad dome; the reference's folded edge is a known
//     limitation (see LOOKDEV-NOTES.md).
//   - Dot-nodes are NOT in the GLB (four UV spheres cost ~6 KB for
//     0.032-radius dots); their surface positions are printed by the
//     build script and hardcoded in BODY_NODE_POSITIONS below, built
//     as procedural spheres exactly as before.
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
  pearl: 0xf3eddf,
  pearlCss: "#F3EDDF",
  gold: 0xc49a3f,
  goldCss: "#C49A3F",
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

// Head (unchanged, verified): head height 1.56, total figure ≈5.34
// incl. antenna, head ≈29% of total height (target ~30%).
const HEAD_RX = 0.98;
const HEAD_RY = 0.78;
const HEAD_RZ = 0.78;
const HEAD_Y = 1.55;
const BODY_Y = -0.75;
const EYE_SPREAD = 0.42;

// ---- Body (Blender GLB) --------------------------------------------------
// The body + its circuits live in public/auri/auri-body.glb. The head,
// eyes, antenna and particles below are still procedural and unchanged.
const BODY_GLB_URL = "/auri/auri-body.glb";

/** Dot-node positions on the Blender body surface (body-local design
 *  space), printed by docs/auri-lookdev/blender/build_auri_body.py. */
const BODY_NODE_POSITIONS: [number, number, number][] = [
  [0.0686, 0.7562, 0.855],
  [-0.42, -0.9542, -0.0839],
  [1.2656, -0.876, 0.517],
  [1.787, -1.3527, 0.3942],
];

/**
 * Minimal GLB reader — just enough for the AURI body asset (one mesh per
 * node, POSITION + optional NORMAL + INDEX, node TRS/matrix). Deliberately
 * NOT three's GLTFLoader: that would add ~10 KB gzip to the lazy chunk
 * and break the <=200 KB budget. Supports float32 and uint16-normalized
 * (KHR_mesh_quantization) POSITIONs; computes smooth normals when the
 * GLB carries none. Throws on fetch/parse failure — the host falls back
 * to the SVG tier.
 */
async function loadBodyGeometries(
  THREE: typeof import("three"),
): Promise<Map<string, THREE.BufferGeometry>> {
  const res = await fetch(BODY_GLB_URL);
  if (!res.ok) throw new Error(`AURI body GLB fetch failed: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("AURI body: not a GLB file");
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const off = 20 + jsonLen;
  const binLen = dv.getUint32(off, true);
  const bin = new Uint8Array(buf, off + 8, binLen);

  const ncomp = (type: string): number =>
    ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[type] ?? 0;
  const readAccessor = (idx: number): { values: ArrayLike<number>; count: number } => {
    const acc = json.accessors[idx];
    const bv = json.bufferViews[acc.bufferView];
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const n = acc.count * ncomp(acc.type);
    if (acc.componentType === 5126) {
      return { values: new Float32Array(bin.buffer, bin.byteOffset + start, n), count: acc.count };
    }
    if (acc.componentType === 5123) {
      const raw = new Uint16Array(bin.buffer, bin.byteOffset + start, n);
      if (acc.normalized) {
        // KHR_mesh_quantization: dequantize with the accessor min/max.
        const out = new Float32Array(n);
        const comps = ncomp(acc.type);
        for (let i = 0; i < acc.count; i++) {
          for (let k = 0; k < comps; k++) {
            out[i * comps + k] =
              acc.min[k] + (raw[i * comps + k] / 65535) * (acc.max[k] - acc.min[k]);
          }
        }
        return { values: out, count: acc.count };
      }
      return { values: raw, count: acc.count };
    }
    if (acc.componentType === 5125) {
      return { values: new Uint32Array(bin.buffer, bin.byteOffset + start, n), count: acc.count };
    }
    throw new Error(`AURI body: unsupported accessor componentType ${acc.componentType}`);
  };

  const out = new Map<string, THREE.BufferGeometry>();
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const mesh = json.meshes[node.mesh];
    for (const prim of mesh.primitives) {
      const geo = new THREE.BufferGeometry();
      const pos = readAccessor(prim.attributes.POSITION);
      geo.setAttribute("position", new THREE.BufferAttribute(pos.values as Float32Array, 3));
      if (prim.attributes.NORMAL !== undefined) {
        const nor = readAccessor(prim.attributes.NORMAL);
        geo.setAttribute("normal", new THREE.BufferAttribute(nor.values as Float32Array, 3));
      }
      if (prim.indices !== undefined) {
        const idx = readAccessor(prim.indices);
        geo.setIndex(new THREE.BufferAttribute(idx.values as Uint16Array | Uint32Array, 1));
      }
      if (prim.attributes.NORMAL === undefined) geo.computeVertexNormals();
      if (node.matrix) {
        geo.applyMatrix4(new THREE.Matrix4().fromArray(node.matrix));
      } else if (node.translation || node.rotation || node.scale) {
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
          new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
        );
        geo.applyMatrix4(m);
      }
      out.set(mesh.name ?? `mesh-${node.mesh}`, geo);
    }
  }
  if (!out.has("AuriBody")) throw new Error("AURI body: GLB has no AuriBody mesh");
  return out;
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

export async function buildAuriModel(THREE: typeof import("three")): Promise<AuriModel> {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };

  // The Blender body GLB loads first; on failure this throws and the
  // host falls back to the SVG tier (the head is never shown half-built).
  const bodyGeos = await loadBodyGeometries(THREE);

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

  // ---- Body: Blender GLB (ONE integrated mass — no lathe, no tail tube,
  // no junction). The z-scale (0.88) and the comma flow are baked into
  // the exported geometry; the group keeps its position/rotation so the
  // figure's framing is unchanged. (D2/D9: the old lathe + tail tube
  // and its diagonal fold are gone.)
  const body = new THREE.Group();
  body.position.set(0, BODY_Y, 0);
  body.rotation.y = -0.5;
  group.add(body);

  const bodyGeo = track(bodyGeos.get("AuriBody")!);
  body.add(new THREE.Mesh(bodyGeo, ceramic));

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

  // Body circuits come from the GLB (tube geometry hugging the sculpted
  // surface — D8a). Sorted by name so the THINKING stagger order is
  // deterministic; they follow the 8 head circuits in circuitMaterials,
  // exactly as the old procedural body circuits did.
  {
    const names = [...bodyGeos.keys()].filter((n) => n.startsWith("AuriCircuit_")).sort();
    for (const name of names) {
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
      const mesh = new THREE.Mesh(track(bodyGeos.get(name)!), mat);
      circuits.push(mesh);
      body.add(mesh);
    }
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
    // Body dot-nodes: hardcoded surface positions (see BODY_NODE_POSITIONS).
    for (const [x, y, z] of BODY_NODE_POSITIONS) {
      addNode(body, x, y, z);
    }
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
    // ~10 of 40 are teal "insight" particles; the rest gold.
    // (Color-scheme round: raised from ~6/40 — teal is the particle
    // colour that survives on the hero's amber gradient end, where
    // gold-on-amber washes out.)
    const c = i % 4 === 3 ? teal : gold;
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
