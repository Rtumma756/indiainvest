// components/auri/AuriScene.tsx — R3F scene: lights, camera, the rigged
// model, procedural particles. No Genie imports — the controller is the
// only bridge, and it speaks only the event bus (lib/auri-events.ts).
//
// Lighting is stage-owned, carried from Phase 1 (Auri.tsx) and
// rebalanced in fix8 (Dec 9, 2026): ambient cut 1.9 → 0.7 and
// exposure 1.25 → 1.0 so the ceramic shades instead of washing to
// uniform cream; rim is leaf-green #A9D6B5, echoing the hero's green
// end. Dot-nodes and orbital teal particles stay procedural here —
// they are not in the GLB (RIG-NOTES).

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AuriRiggedModel } from "./AuriRiggedModel";
import {
  AuriAnimationController,
  type AuriRigHandles,
} from "./AuriAnimationController";
import type { AuriState } from "../../lib/auri";

// Palette (same design-lock values as Phase 1 — inlined here so the
// new chunk never pulls in the superseded AuriModel.ts module).
const GOLD = 0xc49a3f;
const TEAL = 0x79d6cc;

function CameraSetup() {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    // Hero framing (fix8 F4): z 10 → 9.7 so the figure fills the stage.
    // (z=8 clipped the antenna/tail — the full figure is ~5.35 u tall
    // with antenna, not the 4.1 u body the fix7 diagnosis used, so
    // 9.7 lands ~90% fill with float headroom. Verified by pixels.)
    // The idle turntable (F5, user-approved Dec 9, 2026) overrides
    // the old "front view only" note — the controller now sways the
    // model ±12° on Y in idle so the comma body's depth reads.
    camera.position.set(0, 0.2, 9.7);
    camera.lookAt(0, 0.05, 0);
  }, [camera]);
  return null;
}

/** Orbital particles: gold + teal, capped at 40 (Phase 1 count).
 *  Opacity/speed follow the controller (idle 0.5, thinking 0.7,
 *  success burst). */
function AuriParticles({ controller }: { controller: AuriAnimationController | null }) {
  const ref = useRef<THREE.Points>(null);
  const { geometry, material } = useMemo(() => {
    const COUNT = 40;
    const pos = new Float32Array(COUNT * 3);
    const col = new Float32Array(COUNT * 3);
    const gold = new THREE.Color(GOLD);
    const teal = new THREE.Color(TEAL);
    for (let i = 0; i < COUNT; i++) {
      const angle = Math.random() * Math.PI * 2;
      // Orbit radius 1.8–2.5 u (fix8 iter3): the 2.3–3.0 u ring sat
      // mostly outside the 160 px stage at the closer camera, so
      // almost no particles were ever in frame. This ring hugs the
      // figure — visible, still clearly orbital.
      const radius = 1.8 + Math.random() * 0.7;
      const y = -1.9 + Math.random() * 4.6;
      pos[i * 3] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(angle) * radius;
      // ~10 of 40 are teal "insight" particles; the rest gold.
      const c = i % 4 === 3 ? teal : gold;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(col, 3));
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
    const material = new THREE.PointsMaterial({
      size: 0.18, // fix8 iter3: 0.14 read as dust at 160 px
      map: new THREE.CanvasTexture(c),
      transparent: true,
      opacity: 0,
      vertexColors: true,
      depthWrite: false,
      sizeAttenuation: true,
    });
    return { geometry, material };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, dt) => {
    if (!ref.current) return;
    const burst = controller?.particleBurstPublic ?? 0;
    const dissolve = controller?.dissolve ?? 0;
    // Goodbye dissolve: the orbital particles are the gold the figure
    // dissolves INTO, so they flare with the burst — then fade with
    // the figure as the dissolve completes.
    const opacity = controller
      ? Math.max(controller.particleOpacity, burst * 0.9) * (1 - dissolve * 0.85)
      : 0;
    material.opacity = opacity;
    const speed = 0.15 + burst * 1.2;
    ref.current.rotation.y += dt * speed;
    ref.current.scale.setScalar(1 + burst * 0.25);
  });

  return (
    <points ref={ref} geometry={geometry}>
      <primitive object={material} attach="material" />
    </points>
  );
}

/** Drives the controller once per frame and forwards the prop state. */
function ControllerDriver({
  controller,
  propState,
  onFirstFrame,
}: {
  controller: AuriAnimationController | null;
  propState: AuriState;
  onFirstFrame: () => void;
}) {
  const fired = useRef(false);
  const prevProp = useRef<AuriState>(propState);
  useFrame((_, dt) => {
    if (!controller) return;
    if (prevProp.current !== propState) {
      prevProp.current = propState;
      controller.setPropState(propState);
    }
    controller.update(Math.min(dt, 0.05));
    if (!fired.current) {
      fired.current = true;
      onFirstFrame();
    }
  });
  return null;
}

export function AuriScene({
  propState,
  onFirstFrame,
  onController,
  onGlbReady,
}: {
  propState: AuriState;
  onFirstFrame: () => void;
  /** Lookdev probe only — GenieFace never passes this. */
  onController?: (c: AuriAnimationController | null) => void;
  /** Preview diagnostic: fires once the GLB has loaded and the
   *  controller handles are built (AuriRiggedModel onReady). */
  onGlbReady?: () => void;
}) {
  const [controller, setController] = useState<AuriAnimationController | null>(null);

  useEffect(() => {
    onController?.(controller);
  }, [controller, onController]);

  const handleReady = (handles: AuriRigHandles) => {
    const c = new AuriAnimationController(handles);
    c.setPropState(propState);
    c.attach();
    // Start the initial clip (the prop floor alone never starts one)
    // so the first frame is posed and the idle bob runs from load.
    c.start();
    c.update(0);
    setController(c);
    onGlbReady?.();
  };

  useEffect(() => {
    return () => {
      controller?.dispose();
    };
  }, [controller]);

  return (
    <>
      <CameraSetup />
      {/* Lighting (stage-owned, Phase 1 values, rebalanced fix8 F2:
          ambient 1.9 → 0.40 and front fills cut so the ceramic shades
          instead of washing to uniform cream; rim strengthened
          0.6 → 1.0; warm key 1.4 → 1.7 for a stronger directional
          gradient across the front face). */}
      <ambientLight intensity={0.4} />
      <directionalLight color={0xfff2dd} intensity={1.7} position={[3, 4, 5]} />
      <directionalLight color={0xa9d6b5} intensity={1.0} position={[-4, 2, -3]} />
      <directionalLight color={0xffffff} intensity={0.35} position={[-2, -1, 4]} />
      <directionalLight color={0xfff6e8} intensity={0.5} position={[4, -0.5, -2]} />
      <directionalLight color={0xfff6e8} intensity={0.2} position={[0, -3, 4]} />
      <Suspense fallback={null}>
        <AuriRiggedModel onReady={handleReady} />
        <AuriParticles controller={controller} />
      </Suspense>
      <ControllerDriver controller={controller} propState={propState} onFirstFrame={onFirstFrame} />
    </>
  );
}
