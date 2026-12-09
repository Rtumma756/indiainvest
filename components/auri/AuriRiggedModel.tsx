// components/auri/AuriRiggedModel.tsx — thin GLB loader for the v3 rig.
//
// Loads public/auri/auri-v3.glb (Draco, 240,840 B) with three's
// GLTFLoader via fiber's useLoader — NO drei (Phase 3 redesign,
// Phase 2 bundle lever: drei is no longer imported anywhere; the
// useGLTF convenience was its only use). The Draco decoder WASM lives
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

import { useEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import * as THREE from "three";
import type { AuriRigHandles } from "./AuriAnimationController";

const GLB_URL = "/auri/auri-v3.glb";
const DRACO_PATH = "/draco/";

const CHEST_BAR_NAMES = ["AuriChestBar_1", "AuriChestBar_2", "AuriChestBar_3", "AuriChestDisc"];

export function AuriRiggedModel({
  onReady,
}: {
  onReady: (handles: AuriRigHandles) => void;
}) {
  // The extension callback configures the Draco decoder on the loader
  // R3F creates for this URL. The decoder JS is inside this lazy
  // chunk; the WASM itself is fetched from /draco/ at load time.
  const { scene, animations } = useLoader(GLTFLoader, GLB_URL, (loader) => {
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_PATH);
    loader.setDRACOLoader(draco);
  });

  const handles = useMemo(() => {
    const disposables: { dispose(): void }[] = [];
    const clips = new Map<string, THREE.AnimationClip>();
    for (const clip of animations) clips.set(clip.name, clip);

    const mixer = new THREE.AnimationMixer(scene);

    let eyeL: THREE.Mesh | null = null;
    let eyeR: THREE.Mesh | null = null;
    let mouth: THREE.Mesh | null = null;
    let eyeMaterial: THREE.MeshBasicMaterial | null = null;
    const chestBarMaterials: THREE.MeshStandardMaterial[] = [];
    let antennaTipMaterial: THREE.MeshStandardMaterial | null = null;
    const fadeSeen = new Set<THREE.Material>();
    const fadeMaterials: { material: THREE.Material; baseOpacity: number }[] = [];

    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.name === "AuriEye_L") eyeL = obj;
      if (obj.name === "AuriEye_R") eyeR = obj;
      if (obj.name === "AuriMouth") mouth = obj;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!fadeSeen.has(m)) {
          fadeSeen.add(m);
          fadeMaterials.push({
            material: m,
            baseOpacity: (m as THREE.Material & { opacity?: number }).opacity ?? 1,
          });
        }
        // Eye material: unlit amber (KHR_materials_unlit) — toneMapped
        // false or Neutral tone mapping dulls it (Phase 1 D1). Both
        // eyes share the one material; brightness applies to both.
        if ((obj.name === "AuriEye_L" || obj.name === "AuriEye_R") && m instanceof THREE.MeshBasicMaterial) {
          m.toneMapped = false;
          eyeMaterial = m;
        }
        // One cloned emerald material per chest bar / disc, so the
        // controller can light them staggered in THINKING.
        if (CHEST_BAR_NAMES.includes(obj.name) && m instanceof THREE.MeshStandardMaterial) {
          const clone = m.clone();
          disposables.push(clone);
          obj.material = clone;
          chestBarMaterials.push(clone);
        }
        // Antenna tip: cloned bright-gold material for the thinking
        // pulse (the GLB shares AuriGoldBright with nothing else, but
        // cloning keeps the pulse local either way).
        if (obj.name === "AuriAntennaTip" && m instanceof THREE.MeshStandardMaterial) {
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

    const h: AuriRigHandles = {
      mixer,
      clips,
      morphMeshes: { eyeL, eyeR, mouth },
      eyeMaterial,
      chestBarMaterials,
      antennaTipMaterial,
      fadeMaterials,
    };
    return { handles: h, dispose: () => {
      for (const d of disposables) d.dispose();
      mixer.stopAllAction();
    } };
    // Rebuild only when the GLB (re)loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, animations]);

  useEffect(() => {
    onReady(handles.handles);
    return () => handles.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handles]);

  return <primitive object={scene} />;
}
