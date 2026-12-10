// components/auri/AuriRiggedModel.tsx — thin GLB loader for the v3 rig.
//
// Loads public/auri/auri-v3.glb (Draco, 240,840 B) with plain three.js
// GLTFLoader — NO @react-three/fiber (Phase 3 bundle trim: fiber +
// react-reconciler are gone; the loader is a plain async function the
// AuriStage calls, not a React component). The Draco decoder WASM lives
// same-origin at public/draco/ and is fetched lazily, only when this
// chunk mounts and the GLB loads — never in the initial bundle.
//
// After load it hands the controller (AuriAnimationController) the
// handles: mixer, clips by name, the three morph meshes (eyes L/R,
// mouth), the unlit eye material (toneMapped = false, Phase 1 D1),
// one cloned emerald material per chest bar + disc (THINKING's
// staggered illumination needs per-mesh clones — the GLB shares one
// AuriEmerald material), the cloned antenna-tip material (thinking
// pulse), and every unique scene material with its base opacity (the
// goodbye dissolve fades them all).
//
// The v3 rig has no circuit tubes and no dot-nodes (the Phase 2
// AuriCircuit_* meshes do not exist in auri-v3.glb); the chest bars +
// disc are their equivalent. The holo panel (AuriHoloPanel) is
// clip-driven — every clip keys its scale — so the controller does
// not own it. Framing is baked into the GLB build transform
// (Phase 1 BUILD-REPORT), so the model sits at the origin with no
// host offset.
//
// Named three imports only — `import * as THREE` blocks the
// tree-shaker and pulls the whole three module into the lazy chunk.

import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import {
  AnimationClip,
  AnimationMixer,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Material,
  type Object3D,
} from "three";
import type { AuriRigHandles } from "./AuriAnimationController";

const GLB_URL = "/auri/auri-v3.glb";
const DRACO_PATH = "/draco/";

const CHEST_BAR_NAMES = ["AuriChestBar_1", "AuriChestBar_2", "AuriChestBar_3", "AuriChestDisc"];

export interface AuriRigLoad {
  handles: AuriRigHandles;
  /** The GLB scene — the stage adds it to its own scene. */
  scene: Object3D;
  /** Disposes the mixer, the cloned materials and the GLB scene. */
  dispose: () => void;
}

/** Loads the v3 GLB and builds the controller handles. One call per
 *  stage mount; the caller owns the returned dispose. */
export async function loadAuriRig(): Promise<AuriRigLoad> {
  const draco = new DRACOLoader();
  draco.setDecoderPath(DRACO_PATH);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const { scene, animations } = await loader.loadAsync(GLB_URL);

  // USER DIRECTION (Dec 10, 2026): remove the genie tail — keep the
  // upper body. AuriTail is a separable skinned mesh (mesh 41, node
  // "AuriTail", bones TailA/TailB/TailC), so it is removed here at
  // load time, BEFORE the traverse below — its material never enters
  // fadeMaterials and no controller handle ever sees it. The clips
  // still key the tail bones, which is harmless with no mesh skinned
  // to them.
  const tailMesh = scene.getObjectByName("AuriTail");
  if (tailMesh instanceof Mesh) {
    tailMesh.removeFromParent();
    tailMesh.geometry.dispose();
    const tailMats = Array.isArray(tailMesh.material) ? tailMesh.material : [tailMesh.material];
    for (const m of tailMats) m.dispose();
  }

  const disposables: { dispose(): void }[] = [];
  const clips = new Map<string, AnimationClip>();
  for (const clip of animations) clips.set(clip.name, clip);

  const mixer = new AnimationMixer(scene);

  let eyeL: Mesh | null = null;
  let eyeR: Mesh | null = null;
  let mouth: Mesh | null = null;
  let eyeMaterial: MeshBasicMaterial | null = null;
  const chestBarMaterials: MeshStandardMaterial[] = [];
  let antennaTipMaterial: MeshStandardMaterial | null = null;
  const fadeSeen = new Set<Material>();
  const fadeMaterials: { material: Material; baseOpacity: number }[] = [];

  scene.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    if (obj.name === "AuriEye_L") eyeL = obj;
    if (obj.name === "AuriEye_R") eyeR = obj;
    if (obj.name === "AuriMouth") mouth = obj;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!fadeSeen.has(m)) {
        fadeSeen.add(m);
        fadeMaterials.push({
          material: m,
          baseOpacity: (m as Material & { opacity?: number }).opacity ?? 1,
        });
      }
      // Eye material: unlit amber (KHR_materials_unlit) — toneMapped
      // false or Neutral tone mapping dulls it (Phase 1 D1). Both
      // eyes share the one material; brightness applies to both.
      if ((obj.name === "AuriEye_L" || obj.name === "AuriEye_R") && m instanceof MeshBasicMaterial) {
        m.toneMapped = false;
        eyeMaterial = m;
      }
      // One cloned emerald material per chest bar / disc, so the
      // controller can light them staggered in THINKING.
      if (CHEST_BAR_NAMES.includes(obj.name) && m instanceof MeshStandardMaterial) {
        const clone = m.clone();
        disposables.push(clone);
        obj.material = clone;
        chestBarMaterials.push(clone);
      }
      // Antenna tip: cloned bright-gold material for the thinking
      // pulse (the GLB shares AuriGoldBright with nothing else, but
      // cloning keeps the pulse local either way).
      if (obj.name === "AuriAntennaTip" && m instanceof MeshStandardMaterial) {
        const clone = m.clone();
        disposables.push(clone);
        obj.material = clone;
        antennaTipMaterial = clone;
      }
    }
  });
  if (!eyeL || !eyeR || !mouth) {
    throw new Error("AURI rig: morph meshes AuriEye_L/AuriEye_R/AuriMouth not found in auri-v3.glb");
  }

  const handles: AuriRigHandles = {
    mixer,
    clips,
    morphMeshes: { eyeL, eyeR, mouth },
    eyeMaterial,
    chestBarMaterials,
    antennaTipMaterial,
    fadeMaterials,
  };

  return {
    handles,
    scene,
    dispose: () => {
      for (const d of disposables) d.dispose();
      mixer.stopAllAction();
      scene.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      });
      draco.dispose();
    },
  };
}
