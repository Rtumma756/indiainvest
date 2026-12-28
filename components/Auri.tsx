// components/Auri.tsx — AURI canvas host (Phase 1, dashboard hero).
//
// The stage-owned half of the character: `components/AuriModel.ts` is the
// single model (geometry + state parameters); this file owns the renderer,
// the lighting, the state machine, the fallback switching and the GPU
// discipline. The GLB body (public/auri/auri-body.glb) is FROZEN — this
// file never re-sculpts or regenerates it.
//
// Tiers (same proportions spec, proposal §3):
//   1. 3D canvas — WebGL available + not reduced-motion + not low-end.
//   2. Animated SVG AURI (components/AuriFallback.tsx) — WebGL
//      unavailable, or reduced-motion / low-end / save-data (all folded
//      into the existing `data-reduce-motion` flag by app/layout.tsx),
//      or a lost WebGL context. A lost context NEVER shows a black box.
//   3. While the lazy chunk / GLB is still loading, the SVG tier shows
//      under the (transparent) canvas and is swapped out the moment the
//      first 3D frame is ready.
//
// Lazy loading: this component is loaded from GenieFace with
// next/dynamic({ ssr: false }), and `three` itself is imported inside
// the effect with `await import("three")` — so neither this file nor
// Three.js ever touches the initial bundle or SSR. No GLTFLoader and
// no new dependency: three 0.187.0 is already installed (lookdev), and
// AuriModel.ts carries its own minimal GLB reader.
//
// Stage requirements (stage-owned — carried here, not in the model):
//   - Leaf-green rim light #A9D6B5 (0.6) — the cool-blue rim fought
//     the warm green→amber hero gradient; leaf-green echoes the hero's
//     green end. (Lookdev color-scheme round.)
//   - The hero drop shadow `drop-shadow(0 20px 30px rgba(10,45,25,0.55))`
//     lives on the hero PANEL (.genie-home.hero in globals.css), NOT on
//     this canvas: it frames the panel, it does not shadow the figure's
//     own silhouette — the figure's amber-end separation comes from the
//     ceramic itself (QA correction, color-scheme report §1).
//
// GPU discipline: powerPreference "low-power", DPR capped at 2 (1.5 on
// mobile <768px), rAF paused offscreen (IntersectionObserver) and when
// the tab is hidden (visibilitychange), hero particles ~40 (model-owned
// count). Under reduced motion the canvas never mounts at all.
//
// HAPPY is brief: when the `happy` state arrives (research-ready), it
// shows for ~2.5 s and then decays back to idle while the prop stays
// `happy` — the ready-dot, not the mascot, is the persistent signal.

"use client";

import { useEffect, useRef, useState } from "react";
import {
  AURI_STATE_PARAMS,
  applyEyeBrightness,
  buildAuriModel,
  createStateParams,
  lerpStateParams,
  type AuriModel,
  type AuriState,
  type AuriStateParams,
} from "./AuriModel";
import { AuriSvg } from "./AuriFallback";

/** Hero stage size (px). Desktop AURI column is ~160px; mobile keeps
 *  the centred stack with AURI above the greeting at the same size. */
export const AURI_HERO_SIZE = 160;

/** HAPPY flash length (ms) before decaying back to idle. */
const HAPPY_MS = 2500;

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  return (
    document.documentElement.getAttribute("data-reduce-motion") === "true" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export default function Auri({
  state,
  size = "hero",
}: {
  state: AuriState;
  size?: "hero";
}) {
  const stageSize = { hero: AURI_HERO_SIZE }[size];
  // Reduced motion is decided once, before any three import: the SVG
  // tier takes over and the canvas never mounts.
  const [reducedMotion] = useState(readReducedMotion);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // HAPPY is a brief flash: expire it back to idle after HAPPY_MS.
  const [happyExpired, setHappyExpired] = useState(false);
  // Reset the expiry whenever the state changes, adjusted during
  // render instead of in the effect so a re-entered "happy" never
  // paints as already-expired idle for a frame.
  const [prevState, setPrevState] = useState(state);
  if (prevState !== state) {
    setPrevState(state);
    setHappyExpired(false);
  }
  useEffect(() => {
    if (state !== "happy") return;
    const t = window.setTimeout(() => setHappyExpired(true), HAPPY_MS);
    return () => window.clearTimeout(t);
  }, [state]);
  const effectiveState: AuriState = state === "happy" && happyExpired ? "idle" : state;
  const stateRef = useRef<AuriState>(effectiveState);
  // Latest-ref sync in an effect, not during render (Dec 28 lint
  // round, 16 -> 12; same pattern as the lookdev stage, Dec 27).
  // stateRef is read only inside the rAF loop below, and the effect
  // runs after every render, before the next animation frame in
  // practice, so the loop still reads the current state (at most
  // one frame behind on a state change, which the parameter lerp
  // already smooths over).
  useEffect(() => {
    stateRef.current = effectiveState;
  });

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let cancelled = false;
    let raf = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let model: AuriModel | null = null;
    let visible = true;
    let observer: IntersectionObserver | null = null;

    const onVis = () => {
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVis);

    // A lost context falls back to the SVG tier — never a black box.
    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);

    (async () => {
      const THREE = await import("three");
      if (cancelled) return;
      const isSmall = window.innerWidth < 768;
      const dpr = Math.min(window.devicePixelRatio || 1, isSmall ? 1.5 : 2);
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
      renderer.setPixelRatio(dpr);
      renderer.setSize(stageSize, stageSize, false);
      renderer.toneMapping = THREE.NeutralToneMapping; // preserves amber saturation better than ACES
      renderer.toneMappingExposure = 1.25; // D3: brighter ceramic — pearl, not grey

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      // Front view only for the hero (side is the weakest angle).
      camera.position.set(0, 0.2, 10.0);
      camera.lookAt(0, 0.05, 0);

      // Lighting (stage-owned, same as the lookdev hero stage):
      // flatter, warmer, brighter light so the ceramic reads pearl
      // from every side. Rim is soft leaf-green #A9D6B5 — it echoes
      // the hero's green end instead of fighting the warm gradient.
      scene.add(new THREE.AmbientLight(0xffffff, 1.9));
      const key = new THREE.DirectionalLight(0xfff2dd, 1.4);
      key.position.set(3, 4, 5);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xa9d6b5, 0.6);
      rim.position.set(-4, 2, -3);
      scene.add(rim);
      const fill = new THREE.DirectionalLight(0xffffff, 0.8);
      fill.position.set(-2, -1, 4);
      scene.add(fill);
      const fillR = new THREE.DirectionalLight(0xfff6e8, 0.5);
      fillR.position.set(4, -0.5, -2);
      scene.add(fillR);
      const under = new THREE.DirectionalLight(0xfff6e8, 0.7);
      under.position.set(0, -3, 4);
      scene.add(under);

      // Async: fetches the frozen GLB; throws on failure -> SVG tier.
      model = await buildAuriModel(THREE);
      if (cancelled) {
        model.dispose();
        return;
      }
      scene.add(model.group);

      const current: AuriStateParams = createStateParams(stateRef.current);
      let last = performance.now();
      let elapsed = 0;
      let blinkAt = 3.2; // first blink ~3s in
      let blinking = 0; // remaining blink time, seconds
      let burst = 0; // HAPPY particle burst, decays
      let prevState = stateRef.current;

      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (!visible || !renderer || !model) return;
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        elapsed += dt;
        const target = AURI_STATE_PARAMS[stateRef.current];
        if (stateRef.current !== prevState) {
          if (stateRef.current === "happy") burst = 1;
          // D11: circuitProgress is driven, not lerped — reset on
          // entering THINKING so the staggered illumination replays.
          if (stateRef.current === "thinking") current.circuitProgress = 0;
          prevState = stateRef.current;
        }
        // Lerp ~250–400ms.
        const k = 1 - Math.exp(-dt / 0.12);
        lerpStateParams(current, target, k);
        burst = Math.max(0, burst - dt * 0.8);

        // Blink (idle + reassuring only): every ~5s, 120ms shut.
        if (stateRef.current === "idle" || stateRef.current === "reassuring") {
          if (elapsed > blinkAt && blinking <= 0) {
            blinking = 0.12;
            blinkAt = elapsed + 4.5 + Math.random() * 1.5;
          }
        }
        if (blinking > 0) blinking -= dt;
        const blinkScale = blinking > 0 ? 0.12 : 1;

        // THINKING: circuits illuminate progressively, staggered.
        if (stateRef.current === "thinking") {
          current.circuitProgress = Math.min(1, current.circuitProgress + dt / 1.6);
        } else {
          current.circuitProgress = 1;
        }
        const n = model.circuitMaterials.length;
        model.circuitMaterials.forEach((m, i) => {
          const lit = Math.max(0, Math.min(1, current.circuitProgress * n - i));
          m.emissiveIntensity = current.circuitIntensity * (0.25 + 0.75 * lit);
        });

        // Eyes (D1, iter 3): unlit core + amber aura capsules behind
        // it, driven by applyEyeBrightness. Aura x follows eyeSpread.
        const eyeSY = current.eyeScaleY * blinkScale;
        model.eyeL.scale.set(current.eyeScaleX, eyeSY, 0.5);
        model.eyeR.scale.set(current.eyeScaleX, eyeSY, 0.5);
        model.eyeL.position.x = -current.eyeSpread;
        model.eyeR.position.x = current.eyeSpread;
        model.auraL.position.x = -current.eyeSpread;
        model.auraR.position.x = current.eyeSpread;
        const eyePulse =
          stateRef.current === "speaking"
            ? 1 + 0.08 * Math.sin(elapsed * Math.PI * 2 * current.headBobHz)
            : 1;
        applyEyeBrightness(model, current.eyeBrightness * eyePulse);

        // Head: tilt + lift + speaking bob + idle sway.
        const bob =
          current.headBobAmp * Math.sin(elapsed * Math.PI * 2 * current.headBobHz) +
          current.floatAmp * 0.35 * Math.sin(elapsed * Math.PI * 2 * 0.9);
        model.head.rotation.z = current.headTiltZ;
        model.head.position.y = 1.55 + current.headLiftY + bob;
        model.head.position.z = current.headForwardZ;
        // Whole-figure float.
        model.group.position.y = current.floatAmp * Math.sin(elapsed * Math.PI * 2 * current.floatHz);
        // Slow sway on the head (idle).
        model.head.rotation.y = 0.04 * Math.sin(elapsed * Math.PI * 2 * 0.22);

        // Particles: slow orbit; HAPPY burst brightens + speeds them, then fades.
        const pOpacity = Math.max(current.particleOpacity, burst * 0.9);
        model.particleMaterial.opacity = pOpacity;
        const speed = current.particleSpeed + burst * 1.2;
        model.particles.rotation.y += dt * speed;
        const pScale = 1 + burst * 0.25;
        model.particles.scale.setScalar(pScale);

        renderer.render(scene, camera);
      };
      raf = requestAnimationFrame(tick);
      setReady(true);

      observer = new IntersectionObserver((entries) => {
        visible = entries[0]?.isIntersecting !== false && !document.hidden;
        last = performance.now();
      });
      observer.observe(wrap);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("webglcontextlost", onLost);
      observer?.disconnect();
      model?.dispose();
      renderer?.dispose();
    };
    // Rebuild only when the stage size changes; state is a ref.
  }, [stageSize, reducedMotion]);

  // SVG tier: reduced-motion / low-end / save-data, WebGL failure, or
  // a lost context. Same figure, same proportions, same palette.
  if (reducedMotion || failed) {
    return (
      <div
        ref={wrapRef}
        style={{ width: stageSize, height: stageSize, display: "grid", placeItems: "center" }}
        role="img"
        aria-label="AURI"
      >
        <AuriSvg size={132} animated={!reducedMotion} />
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      style={{ width: stageSize, height: stageSize, position: "relative" }}
      role="img"
      aria-label="AURI"
    >
      <canvas
        ref={canvasRef}
        width={stageSize}
        height={stageSize}
        style={{ width: stageSize, height: stageSize, display: "block", position: "relative", zIndex: 1 }}
      />
      {!ready && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }} aria-hidden="true">
          <AuriSvg size={132} animated={false} />
        </div>
      )}
    </div>
  );
}
