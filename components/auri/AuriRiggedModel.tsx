// components/auri/AuriRiggedModel.tsx — thin GLB loader for the Phase 2 rig.
//
// Loads public/auri/auri.glb with GLTFLoader + DRACOLoader (NOT the
// Phase 0 minimal reader — this GLB is Draco-compressed). The Draco
// decoder WASM lives same-origin at public/draco/ and loads only with
// this lazy chunk. Granular drei import: only `useGLTF`.
//
// After load it hands the controller (AuriAnimationController) the
// handles: mixer, clips by name, the AuriHead morph mesh, one cloned
// gold material per circuit mesh (the GLB shares one AuriGold material,
// so THINKING's staggered illumination needs per-circuit clones), and
// the unlit eye material (toneMapped = false, Phase 1 D1).
//
// Procedural dot-nodes (RIG-NOTES: not in the GLB) are sampled from the
// circuit tube geometry and parented to the bones, so they follow the
// skeleton exactly.

import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { AuriRigHandles } from "./AuriAnimationController";

const GLB_URL = "/auri/auri.glb";
const DRACO_PATH = "/draco/";

const CIRCUIT_PREFIXES = ["AuriCircuit_", "AuriHeadCircuit_"];
const isCircuitMesh = (name: string): boolean =>
  CIRCUIT_PREFIXES.some((p) => name.startsWith(p));

/** Dot-node placement: which circuit meshes get a node, and which bone
 *  carries it (head circuits ride the Head bone, body circuits the
 *  SpineBase bone). The node sits on a sampled tube vertex. */
const DOT_NODES: { mesh: string; bone: string }[] = [
  { mesh: "AuriHeadCircuit_02", bone: "Head" },
  { mesh: "AuriHeadCircuit_05", bone: "Head" },
  { mesh: "AuriHeadCircuit_07", bone: "Head" },
  { mesh: "AuriCircuit_02", bone: "SpineBase" },
  { mesh: "AuriCircuit_04", bone: "SpineBase" },
  { mesh: "AuriCircuit_06", bone: "SpineBase" },
  { mesh: "AuriCircuit_07", bone: "SpineBase" },
];

export function AuriRiggedModel({
  onReady,
}: {
  onReady: (handles: AuriRigHandles) => void;
}) {
  const { scene, animations } = useGLTF(GLB_URL, DRACO_PATH);

  const handles = useMemo(() => {
    const disposables: { dispose(): void }[] = [];
    const clips = new Map<string, THREE.AnimationClip>();
    for (const clip of animations) clips.set(clip.name, clip);

    const mixer = new THREE.AnimationMixer(scene);

    let morphMesh: THREE.Mesh | null = null;
    let eyeMaterial: THREE.MeshBasicMaterial | null = null;
    const circuitMaterials: THREE.MeshStandardMaterial[] = [];
    const circuitMeshes: THREE.Mesh[] = [];

    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.name === "AuriHead") morphMesh = obj;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        // Eye material: unlit amber (KHR_materials_unlit) — toneMapped
        // false or Neutral tone mapping dulls it (Phase 1 D1).
        if (obj.name.startsWith("AuriEye_") && m instanceof THREE.MeshBasicMaterial) {
          m.toneMapped = false;
          eyeMaterial = m;
        }
        // One cloned gold material per circuit mesh, so the controller
        // can light them staggered in THINKING.
        if (isCircuitMesh(obj.name) && m instanceof THREE.MeshStandardMaterial) {
          const clone = m.clone();
          disposables.push(clone);
          obj.material = clone;
          circuitMaterials.push(clone);
          if (!circuitMeshes.includes(obj)) circuitMeshes.push(obj);
        }
      }
    });
    // Stagger order is the traversal order — the GLB node order is
    // AuriHeadCircuit_01..08 then AuriCircuit_01..07, which matches
    // the Phase 1 head-then-body stagger.
    if (!morphMesh) throw new Error("AURI rig: AuriHead mesh not found in auri.glb");

    // Procedural dot-nodes on sampled circuit vertices, parented to
    // the bones so they follow the skeleton.
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xc49a3f,
      metalness: 0.85,
      roughness: 0.3,
      emissive: 0xc49a3f,
      emissiveIntensity: 0.55,
    });
    disposables.push(goldMat);
    scene.updateMatrixWorld(true);
    const dotGeo = new THREE.SphereGeometry(0.032, 16, 12);
    disposables.push(dotGeo);
    const dots: THREE.Mesh[] = [];
    for (const { mesh: meshName, bone: boneName } of DOT_NODES) {
      const mesh = scene.getObjectByName(meshName);
      const bone = scene.getObjectByName(boneName);
      if (!(mesh instanceof THREE.Mesh) || !bone) continue;
      const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      if (!pos || pos.count === 0) continue;
      const mid = Math.floor(pos.count / 2);
      const p = new THREE.Vector3().fromBufferAttribute(pos, mid);
      // Geometry is in skin (armature) space; convert to bone-local.
      mesh.localToWorld(p);
      bone.worldToLocal(p);
      const dot = new THREE.Mesh(dotGeo, goldMat);
      dot.position.copy(p);
      bone.add(dot);
      dots.push(dot);
    }

    const h: AuriRigHandles = {
      mixer,
      clips,
      morphMesh,
      circuitMaterials,
      eyeMaterial,
    };
    return { handles: h, dispose: () => {
      for (const d of disposables) d.dispose();
      for (const dot of dots) dot.removeFromParent();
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

  // Host framing: the group.position.x = −0.5 offset is NOT baked into
  // the GLB (RIG-NOTES) — the app applies it, as in Phase 1.
  return <primitive object={scene} position={[-0.5, 0, 0]} />;
}
