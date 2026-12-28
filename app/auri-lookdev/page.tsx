// app/auri-lookdev/page.tsx — AURI Phase 0 lookdev sandbox (DESIGN LOCK ONLY).
//
// Standalone sandbox page, reachable ONLY by direct URL (/auri-lookdev).
// No links to it from any app screen; no app code reads it. It is not part
// of the product — it exists so the user can judge the procedural model
// against docs/auri-reference.jpg before any integration (Phase 1).
//
// - State switcher: all 7 states (one model, parameter sets only).
// - View controls: front 0° / side 90° / three-quarter 45°.
// - Light/dark background toggle (navy #111B2C and white), plus the
//   ACTUAL landing background: the Genie-first hero gradient
//   (14532d → 1a6b3c → f59e0b) with light/dark app-theme page chrome
//   around it (?bg=hero&theme=light|dark). The hero gradient is
//   theme-invariant on screen, so the stage is identical in both
//   themes — only the surrounding page chrome changes.
// - Size previews: SVG tier at 22/48px, 3D at 132/240px.
// - Query params for scripted screenshots: ?state=idle&view=front&bg=dark
//   &mode=stage|sizes&size=480
// - three is dynamically imported (never in the initial bundle); the canvas
//   is client-only. GPU discipline: powerPreference low-power, DPR capped
//   at 2 (1.5 on small screens), rAF paused offscreen (IntersectionObserver)
//   and when the tab is hidden, webglcontextlost falls back to the SVG tier.

"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AURI_STATES,
  AURI_STATE_LABELS,
  AURI_STATE_PARAMS,
  applyEyeBrightness,
  createStateParams,
  lerpStateParams,
  buildAuriModel,
  type AuriModel,
  type AuriState,
  type AuriStateParams,
} from "@/components/AuriModel";
import { AuriSvg, AuriMark } from "@/components/AuriFallback";
import {
  AURI_STATES as AURI_STATES_V2,
  AURI_STATE_LABELS as AURI_STATE_LABELS_V2,
  type AuriState as AuriStateV2,
} from "@/lib/auri";
import { emitAuriEvent, type AuriAssistantEvent } from "@/lib/auri-events";
import type { AuriAnimationController } from "@/components/auri/AuriAnimationController";

/** Phase 2 rig probe (design doc §8): the production AuriCharacter
 *  with state + event controls. Lazy, like the hero. */
const AuriCharacterProbe = dynamic(() => import("@/components/auri/AuriCharacter"), {
  ssr: false,
  loading: () => <span aria-hidden="true" />,
});

type View = "front" | "side" | "three-quarter";
const VIEWS: { id: View; label: string }[] = [
  { id: "front", label: "Front 0°" },
  { id: "side", label: "Side 90°" },
  { id: "three-quarter", label: "Three-quarter 45°" },
];

function readParams() {
  if (typeof window === "undefined")
    return { state: "idle" as AuriState, view: "front" as View, bg: "dark", mode: "stage", size: 480, motionFull: false, theme: "light", rig: "1" };
  const q = new URLSearchParams(window.location.search);
  const state = q.get("state");
  const view = q.get("view");
  const bg = q.get("bg");
  const mode = q.get("mode");
  const size = Number(q.get("size") || 480);
  const theme = q.get("theme");
  return {
    state: (AURI_STATES as string[]).includes(state || "") ? (state as AuriState) : "idle",
    view: (["front", "side", "three-quarter"] as string[]).includes(view || "")
      ? (view as View)
      : "front",
    bg: bg === "light" ? "light" : bg === "hero" ? "hero" : "dark",
    mode: mode === "sizes" ? "sizes" : "stage",
    size: Number.isFinite(size) && size >= 96 && size <= 800 ? size : 480,
    theme: theme === "dark" ? "dark" : "light",
    // ?rig=2 renders the Phase 2 production character (rigged GLB +
    // event-driven controller) instead of the Phase 1 procedural model.
    rig: q.get("rig") === "2" ? "2" : "1",
    // Lookdev-only override (QA verification gap, Dec 8): headless
    // Chromium reports hardwareConcurrency 4, so the app's low-end rule
    // sets data-reduce-motion=true and float/bob never animate live.
    // ?motion=full bypasses the reduced-motion rule for THIS canvas only.
    motionFull: q.get("motion") === "full",
  };
}

// ---------------------------------------------------------------------------
// 3D stage — one canvas, one model, states as lerped parameters.
// ---------------------------------------------------------------------------
function AuriStage({
  state,
  view,
  size,
  bg,
  motionFull = false,
}: {
  state: AuriState;
  view: View;
  size: number;
  bg: "dark" | "light" | "hero";
  motionFull?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const stateRef = useRef<AuriState>(state);
  const viewRef = useRef<View>(view);
  // Latest-ref sync in an effect, not during render (Dec 27 lint
  // round, 19 -> 16; sandbox route only). The effect runs after
  // every render, before the next animation frame, so the rAF loop
  // below still reads the current state/view.
  useEffect(() => {
    stateRef.current = state;
    viewRef.current = view;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    let cancelled = false;
    let raf = 0;
    let renderer: import("three").WebGLRenderer | null = null;
    let model: AuriModel | null = null;
    let visible = true;
    let observer: IntersectionObserver | null = null;

    const reducedMotion =
      !motionFull &&
      typeof window !== "undefined" &&
      (document.documentElement.getAttribute("data-reduce-motion") === "true" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    const onVis = () => {
      visible = !document.hidden;
    };
    document.addEventListener("visibilitychange", onVis);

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
      renderer.setSize(size, size, false);
      renderer.toneMapping = THREE.NeutralToneMapping; // preserves amber saturation better than ACES
      renderer.toneMappingExposure = 1.25; // D3: brighter ceramic — pearl, not grey

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      const setCamera = (v: View) => {
        const d = 10.0; // figure is taller after the iter-3 D2 re-profile
        if (v === "front") camera.position.set(0, 0.2, d);
        else if (v === "side") camera.position.set(d, 0.2, 0);
        else camera.position.set(d * 0.7071, 0.7, d * 0.7071);
        camera.lookAt(0, 0.05, 0);
      };
      setCamera(viewRef.current);

      // D3 (iter 3): flatter, warmer, brighter light so the ceramic
      // reads pearl-white from every side — strong ambient + fills, a
      // modest key, and a warm under-fill so the lower head never goes
      // grey. The eyes are unlit (D1) so this cannot trade eye amber
      // for ceramic.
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

      // The Blender body GLB loads here (buildAuriModel is async and
      // throws on fetch/parse failure -> caught below -> SVG fallback).
      model = await buildAuriModel(THREE);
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
        // Lerp ~250–400ms; under reduced motion, snap instantly, no
        // float / particles / pulse.
        const k = reducedMotion ? 1 : 1 - Math.exp(-dt / 0.12);
        lerpStateParams(current, target, k);
        if (reducedMotion) {
          current.floatAmp = 0;
          current.headBobAmp = 0;
          current.particleOpacity = 0;
          current.particleBurst = 0;
        }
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
        // circuitProgress is the driven parameter (D11): it advances
        // 0→1 over ~1.6 s while THINKING and rests at 1 otherwise.
        // MOTION (iter 3): under reduced motion the sweep is gated —
        // circuits snap to fully lit, no progressive illumination.
        if (reducedMotion) {
          current.circuitProgress = 1;
        } else if (stateRef.current === "thinking") {
          current.circuitProgress = Math.min(1, current.circuitProgress + dt / 1.6);
        } else {
          current.circuitProgress = 1;
        }
        const n = model.circuitMaterials.length;
        model.circuitMaterials.forEach((m, i) => {
          const lit = Math.max(0, Math.min(1, current.circuitProgress * n - i));
          let intensity = current.circuitIntensity * (0.25 + 0.75 * lit);
          // ALERT: subtle amber pulse — slow, never red, never fast.
          if (stateRef.current === "alert" && !reducedMotion) {
            intensity *= 1 + 0.3 * Math.sin(elapsed * Math.PI * 2 * 0.8);
          }
          m.emissiveIntensity = intensity;
        });

        // Eyes (D1, iter 3): unlit core + amber aura capsules behind
        // it, driven by applyEyeBrightness — no emissiveIntensity on a
        // MeshStandardMaterial any more. Aura x follows eyeSpread.
        const eyeSY = current.eyeScaleY * blinkScale;
        model.eyeL.scale.set(current.eyeScaleX, eyeSY, 0.5);
        model.eyeR.scale.set(current.eyeScaleX, eyeSY, 0.5);
        model.eyeL.position.x = -current.eyeSpread;
        model.eyeR.position.x = current.eyeSpread;
        model.auraL.position.x = -current.eyeSpread;
        model.auraR.position.x = current.eyeSpread;
        const eyePulse =
          stateRef.current === "speaking" && !reducedMotion
            ? 1 + 0.08 * Math.sin(elapsed * Math.PI * 2 * current.headBobHz)
            : 1;
        applyEyeBrightness(model, current.eyeBrightness * eyePulse);

        // Head: tilt + lift + speaking bob + idle sway.
        const bob = reducedMotion
          ? 0
          : current.headBobAmp * Math.sin(elapsed * Math.PI * 2 * current.headBobHz) +
            current.floatAmp * 0.35 * Math.sin(elapsed * Math.PI * 2 * 0.9);
        model.head.rotation.z = current.headTiltZ;
        model.head.position.y = 1.55 + current.headLiftY + bob;
        model.head.position.z = current.headForwardZ;
        // Whole-figure float (base 0.0 centres the taller iter-3 figure).
        model.group.position.y =
          0.0 +
          (reducedMotion ? 0 : current.floatAmp * Math.sin(elapsed * Math.PI * 2 * current.floatHz));
        // Slow sway on the head (idle).
        model.head.rotation.y = reducedMotion
          ? 0
          : 0.04 * Math.sin(elapsed * Math.PI * 2 * 0.22);

        // Particles: slow orbit; HAPPY burst brightens + speeds them, then fades.
        const pOpacity = Math.max(current.particleOpacity, burst * 0.9);
        model.particleMaterial.opacity = reducedMotion ? 0 : pOpacity;
        const speed = current.particleSpeed + burst * 1.2;
        if (!reducedMotion) model.particles.rotation.y += dt * speed;
        const pScale = 1 + burst * 0.25;
        model.particles.scale.setScalar(pScale);

        setCamera(viewRef.current);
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
    // Rebuild only when the stage size changes; state/view are refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  if (failed) {
    return (
      <div
        ref={wrapRef}
        style={{ width: size, height: size, display: "grid", placeItems: "center" }}
        role="img"
        aria-label="AURI (SVG fallback — WebGL unavailable)"
      >
        <AuriSvg size={Math.round(size * 0.62)} />
      </div>
    );
  }

  // Color-scheme round (Dec 8, 2026): the rim light was cool blue
  // #BFD8FF, which fought the warm green→amber hero gradient; it is
  // now soft leaf-green #A9D6B5, echoing the hero's green end and
  // defining the silhouette edge on the amber side. (The Phase 1 host
  // must carry this same lighting — it is stage-owned, not model-owned.)
  return (
    <div
      ref={wrapRef}
      style={{
        width: size,
        height: size,
        position: "relative",
        // Hero gradient = the real .hero background from globals.css
        // (theme-invariant on screen). The deep-green drop shadow is
        // the silhouette's separation from the amber gradient end,
        // where pearl-on-amber is only ~2:1 — stronger and greener
        // than the navy/white shadows.
        background:
          bg === "hero"
            ? "linear-gradient(135deg, #14532d 0%, #1a6b3c 45%, #f59e0b 100%)"
            : undefined,
        borderRadius: bg === "hero" ? "1rem" : undefined,
        filter:
          bg === "hero"
            ? "drop-shadow(0 20px 30px rgba(10,45,25,0.55))"
            : bg === "light"
              ? "drop-shadow(0 18px 24px rgba(17,27,44,0.20))"
              : "drop-shadow(0 18px 28px rgba(0,0,0,0.45))",
      }}
    >
      <canvas ref={canvasRef} width={size} height={size} style={{ width: size, height: size, display: "block" }} />
      {!ready && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            color: bg === "dark" ? "#F5F4F0" : "#111B2C",
            fontSize: 14,
          }}
        >
          Loading AURI…
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Phase 2 rig probe (?rig=2) — the production AuriCharacter with state +
// event controls. The buttons below emit the SAME real events Genie
// emits (lib/auri-events.ts); the only probe-only timing is the
// word-boundary sequence in the speak probe, which stands in for a
// speechSynthesis utterance so the mouth/viseme layer can be inspected
// without a microphone. Nothing here ships in the product.
// ---------------------------------------------------------------------------
const SPEAK_PROBE_TEXT = "Reliance is showing a strong uptrend today";

// Probe-only motion override as an external store (Dec 28 lint
// round, 16 -> 12): subscribing clears data-reduce-motion and
// notifies, so the snapshot flip re-renders Rig2Probe with the
// character gate open — the same mount-after-clear ordering the
// old useState+effect gate gave, without setState in an effect.
function subscribeMotionOverride(onChange: () => void) {
  document.documentElement.setAttribute("data-reduce-motion", "false");
  onChange();
  return () => {};
}

function Rig2Probe() {
  const [propState, setPropState] = useState<AuriStateV2>("idle");
  const [log, setLog] = useState<string[]>([]);
  const [debug, setDebug] = useState<string>("—");
  const controllerRef = useRef<AuriAnimationController | null>(null);
  const speakTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Headless Chromium reports hardwareConcurrency 4, so the app's
  // layout script sets data-reduce-motion=true and the character
  // would (correctly) take the SVG tier. The probe forces full motion
  // for THIS page only — same precedent as the Phase 1 page's
  // ?motion=full — and only mounts the character after the flag is
  // cleared, so its first render reads the override.
  // Snapshot reads the flag itself: already "false" on a normal
  // device (gate open on first render, character reads the same
  // value); "true" under headless/reduced-motion until the
  // subscription above clears it and notifies. Server snapshot
  // false — Rig2Probe only ever mounts client-side (parent
  // mounted gate), so there is no hydration mismatch.
  const motionOk = useSyncExternalStore(
    subscribeMotionOverride,
    () => document.documentElement.getAttribute("data-reduce-motion") === "false",
    () => false,
  );

  const emit = (e: AuriAssistantEvent) => {
    emitAuriEvent(e);
    setLog((prev) => [`${new Date().toLocaleTimeString()} ${e.type}`, ...prev].slice(0, 12));
  };

  // Headless probe hook (this page only, never the product): lets a
  // script drive events and read clip/morph state.
  useEffect(() => {
    (window as unknown as { __AURI_PROBE__?: unknown }).__AURI_PROBE__ = {
      emit: (e: AuriAssistantEvent) => emit(e),
      get debug() {
        return controllerRef.current?.debugInfo ?? null;
      },
    };
    return () => {
      delete (window as unknown as { __AURI_PROBE__?: unknown }).__AURI_PROBE__;
    };
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      const d = controllerRef.current?.debugInfo;
      setDebug(d ? JSON.stringify(d, null, 2) : "controller not ready");
    }, 500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    return () => {
      for (const t of speakTimers.current) clearTimeout(t);
    };
  }, []);

  const speakProbe = () => {
    for (const t of speakTimers.current) clearTimeout(t);
    speakTimers.current = [];
    emit({ type: "model-speech.started", path: "speech-synthesis" });
    // Word boundaries, one per word, at the controller's own
    // chars-per-second estimate — the probe stands in for the
    // utterance.onboundary handler in Genie speak().
    let at = 0;
    let idx = 0;
    for (const word of SPEAK_PROBE_TEXT.split(" ")) {
      const charIndex = idx;
      const durMs = Math.max(150, (word.length / 12) * 1000);
      speakTimers.current.push(
        setTimeout(() => emit({ type: "word-boundary", charIndex, text: SPEAK_PROBE_TEXT }), at),
      );
      at += durMs + 60;
      idx += word.length + 1;
    }
    speakTimers.current.push(
      setTimeout(() => emit({ type: "model-speech.ended", path: "speech-synthesis" }), at + 300),
    );
  };

  const btn: React.CSSProperties = {
    padding: "6px 12px",
    borderRadius: 999,
    border: "1px solid rgba(245,244,240,0.3)",
    background: "transparent",
    color: "#F5F4F0",
    fontSize: 13,
    cursor: "pointer",
  };
  const group = (label: string, children: React.ReactNode) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, letterSpacing: "0.1em", textTransform: "uppercase", color: "#D8AD62", marginBottom: 6 }}>
        {label}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{children}</div>
    </div>
  );

  return (
    <main style={{ background: "#111B2C", color: "#F5F4F0", minHeight: "100vh", padding: "24px 16px 48px", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <p style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: "#D8AD62", margin: 0 }}>
          Phase 2 · Production rig · Sandbox only
        </p>
        <h1 style={{ fontSize: 26, margin: "6px 0 4px" }}>AURI rig probe</h1>
        <p style={{ color: "rgba(245,244,240,0.65)", fontSize: 14, margin: "0 0 20px", maxWidth: 640 }}>
          The production character (<code>components/auri/</code>) on the rigged GLB. State buttons drive the
          prop floor; event buttons emit the same events Genie emits. Judge the clips against the
          design doc §3. Not part of the app — reachable only by direct URL (?rig=2).
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
          <figure style={{ margin: 0 }}>
            {motionOk ? (
              <AuriCharacterProbe state={propState} onController={(c) => { controllerRef.current = c; }} />
            ) : (
              <span aria-hidden="true" />
            )}
            <figcaption style={{ color: "rgba(245,244,240,0.65)", fontSize: 12, marginTop: 8, textAlign: "center" }}>
              160px hero stage · prop state: <strong style={{ color: "#F5F4F0" }}>{propState}</strong>
            </figcaption>
          </figure>
          <div style={{ flex: 1, minWidth: 320 }}>
            {group("Prop state (floor)", AURI_STATES_V2.map((s) => (
              <button key={s} type="button" onClick={() => setPropState(s)} style={{ ...btn, background: propState === s ? "#D8AD62" : "transparent", color: propState === s ? "#111B2C" : "#F5F4F0" }}>
                {AURI_STATE_LABELS_V2[s]}
              </button>
            )))}
            {group("Session", (<>
              <button type="button" onClick={() => emit({ type: "session.opened", engine: "live" })} style={btn}>session.opened (live)</button>
              <button type="button" onClick={() => emit({ type: "session.opened", engine: "browser" })} style={btn}>session.opened (browser)</button>
              <button type="button" onClick={() => emit({ type: "session.ended", reason: "user" })} style={btn}>session.ended (user)</button>
              <button type="button" onClick={() => emit({ type: "session.ended", reason: "idle" })} style={btn}>session.ended (idle → sleep)</button>
              <button type="button" onClick={() => emit({ type: "session.ended", reason: "failed" })} style={btn}>session.ended (failed)</button>
              <button type="button" onClick={() => emit({ type: "wake" })} style={btn}>wake</button>
            </>))}
            {group("Turn flow (Live)", (<>
              <button type="button" onClick={() => emit({ type: "listening.started", engine: "live" })} style={btn}>listening.started</button>
              <button type="button" onClick={() => { emit({ type: "user-turn.final", text: "How is Reliance doing?" }); emit({ type: "thinking.started", reason: "answering" }); }} style={btn}>user-turn.final → thinking</button>
              <button type="button" onClick={() => { emit({ type: "thinking.started", reason: "tool-call" }); emit({ type: "tool-call.started", name: "getFundamentals" }); }} style={btn}>tool-call.started</button>
              <button type="button" onClick={() => emit({ type: "tool-call.finished", name: "getFundamentals" })} style={btn}>tool-call.finished</button>
              <button type="button" onClick={() => emit({ type: "turn.complete", grounded: true })} style={btn}>turn.complete</button>
              <button type="button" onClick={() => emit({ type: "research-ready" })} style={btn}>research-ready (success flash)</button>
            </>))}
            {group("Speech", (<>
              <button type="button" onClick={() => emit({ type: "model-speech.started", path: "live" })} style={btn}>speech started (live)</button>
              <button type="button" onClick={() => emit({ type: "model-speech.ended", path: "live" })} style={btn}>speech ended (live)</button>
              <button type="button" onClick={() => emit({ type: "model-speech.started", path: "cloud-tts" })} style={btn}>speech started (cloud-tts)</button>
              <button type="button" onClick={() => emit({ type: "model-speech.ended", path: "cloud-tts" })} style={btn}>speech ended (cloud-tts)</button>
              <button type="button" onClick={speakProbe} style={btn}>speak probe (speech-synthesis + word boundaries)</button>
            </>))}
            {group("Warning one-shot", (<>
              <button type="button" onClick={() => emit({ type: "warning", kind: "mic-denied" })} style={btn}>mic-denied</button>
              <button type="button" onClick={() => emit({ type: "warning", kind: "live-failure" })} style={btn}>live-failure</button>
              <button type="button" onClick={() => emit({ type: "warning", kind: "rate-limited" })} style={btn}>rate-limited</button>
              <button type="button" onClick={() => emit({ type: "warning", kind: "no-voice" })} style={btn}>no-voice</button>
            </>))}
            <h2 style={{ fontSize: 15, margin: "18px 0 8px" }}>Controller (live)</h2>
            <pre style={{ fontSize: 12, lineHeight: 1.55, background: "rgba(245,244,240,0.07)", padding: 12, borderRadius: 8, margin: "0 0 12px", overflow: "auto", maxHeight: 320 }}>
              {debug}
            </pre>
            <h2 style={{ fontSize: 15, margin: "0 0 8px" }}>Event log</h2>
            <pre style={{ fontSize: 12, lineHeight: 1.55, background: "rgba(245,244,240,0.07)", padding: 12, borderRadius: 8, margin: 0, overflow: "auto", maxHeight: 200 }}>
              {log.length ? log.join("\n") : "—"}
            </pre>
          </div>
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------
export default function AuriLookdevPage() {
  const [params] = useState(readParams);
  // The rig=2 branch must wait for mount: the server prerenders the
  // Phase 1 UI (rig defaults to "1"), so rendering the probe on the
  // first client pass would be a hydration mismatch (React error
  // #418). After mount the query param is safe to honour.
  // Hydration-safe mounted flag: server snapshot false (matches the
  // prerendered Phase 1 UI), client snapshot true after hydration.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  // All hooks MUST run before the early return below (Rules of Hooks:
  // an early return before useState calls renders fewer hooks).
  const [state, setState] = useState<AuriState>(params.state);
  const [view, setView] = useState<View>(params.view);
  const [bg, setBg] = useState<"dark" | "light" | "hero">(params.bg as "dark" | "light" | "hero");
  const [theme, setTheme] = useState<"light" | "dark">(params.theme as "light" | "dark");
  if (mounted && params.rig === "2") return <Rig2Probe />;
  const dark = bg === "dark";
  const hero = bg === "hero";
  // Hero mode: the page chrome is the app theme's page colour
  // (design-system tokens: light #f6f8f5 / dark #0b1410) around the
  // gradient hero; the hero itself is identical in both themes.
  const pageBg = hero ? (theme === "dark" ? "#0b1410" : "#f6f8f5") : dark ? "#111B2C" : "#FFFFFF";
  const pageFg = hero ? (theme === "dark" ? "#e2e8f0" : "#0f172a") : dark ? "#F5F4F0" : "#111B2C";
  const bgCss = pageBg;
  const fgCss = pageFg;
  const mutedCss =
    hero
      ? theme === "dark"
        ? "rgba(226,232,240,0.65)"
        : "rgba(15,23,42,0.65)"
      : dark
        ? "rgba(245,244,240,0.65)"
        : "rgba(17,27,44,0.65)";
  const bgLabel = hero ? `Hero gradient · ${theme} theme chrome` : dark ? "Navy #111B2C" : "White";

  const btn = (active: boolean): React.CSSProperties => ({
    padding: "6px 12px",
    borderRadius: 999,
    border: `1px solid ${active ? "#D8AD62" : dark ? "rgba(245,244,240,0.3)" : "rgba(17,27,44,0.3)"}`,
    background: active ? "#D8AD62" : "transparent",
    color: active ? "#111B2C" : fgCss,
    fontSize: 13,
    fontWeight: active ? 700 : 400,
    cursor: "pointer",
  });

  if (params.mode === "sizes") {
    // Clean screenshot mode: size grid only, no controls.
    return (
      <main style={{ background: bgCss, minHeight: "100vh", padding: 32, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ display: "flex", gap: 48, alignItems: "flex-end", justifyContent: "center" }}>
          <figure style={{ margin: 0, textAlign: "center" }}>
            <AuriMark size={22} />
            <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 10 }}>SVG mark · 22px</figcaption>
          </figure>
          <figure style={{ margin: 0, textAlign: "center" }}>
            <AuriMark size={48} />
            <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 10 }}>SVG mark · 48px</figcaption>
          </figure>
          <figure style={{ margin: 0, textAlign: "center" }}>
            <AuriStage state={state} view="front" size={132} bg={bg} motionFull={params.motionFull} />
            <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 10 }}>3D · 132px</figcaption>
          </figure>
          <figure style={{ margin: 0, textAlign: "center" }}>
            <AuriStage state={state} view="front" size={240} bg={bg} motionFull={params.motionFull} />
            <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 10 }}>3D · 240px</figcaption>
          </figure>
        </div>
        <p style={{ color: mutedCss, fontSize: 12, textAlign: "center", marginTop: 28 }}>
          AURI size tiers — {state} · {bg} background
        </p>
      </main>
    );
  }

  return (
    <main
      style={{
        background: bgCss,
        color: fgCss,
        minHeight: "100vh",
        padding: "24px 16px 48px",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <p style={{ fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: "#D8AD62", margin: 0 }}>
          Phase 0 · Design lock · Sandbox only
        </p>
        <h1 style={{ fontSize: 26, margin: "6px 0 4px" }}>AURI lookdev</h1>
        <p style={{ color: mutedCss, fontSize: 14, margin: "0 0 20px", maxWidth: 640 }}>
          One procedural model, seven states as parameter sets. Judge against{" "}
          <code>docs/auri-reference.jpg</code>. Not part of the app — reachable only by direct URL.
        </p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          {AURI_STATES.map((s) => (
            <button key={s} type="button" onClick={() => setState(s)} aria-pressed={state === s} style={btn(state === s)}>
              {AURI_STATE_LABELS[s]}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8, alignItems: "center" }}>
          {VIEWS.map((v) => (
            <button key={v.id} type="button" onClick={() => setView(v.id)} aria-pressed={view === v.id} style={btn(view === v.id)}>
              {v.label}
            </button>
          ))}
          <span style={{ width: 16 }} />
          <button
            type="button"
            onClick={() => setBg(dark ? "light" : bg === "light" ? "hero" : "dark")}
            aria-pressed={!dark}
            style={btn(false)}
          >
            {dark ? "Light background" : bg === "light" ? "Hero gradient" : "Dark background"}
          </button>
          {hero && (
            <button type="button" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} style={btn(false)}>
              {theme === "dark" ? "Light theme chrome" : "Dark theme chrome"}
            </button>
          )}
          <span style={{ color: mutedCss, fontSize: 13, marginLeft: 8 }}>
            State: <strong style={{ color: fgCss }}>{AURI_STATE_LABELS[state]}</strong> · View:{" "}
            {VIEWS.find((v) => v.id === view)?.label} · {bgLabel}
          </span>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start", marginTop: 16 }}>
          <figure style={{ margin: 0 }}>
            <AuriStage state={state} view={view} size={params.size} bg={bg} motionFull={params.motionFull} />
            <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 8, textAlign: "center" }}>
              3D procedural model · {params.size}px stage
              {params.motionFull ? " · motion override: FULL (bypasses low-end reduced-motion rule)" : ""}
            </figcaption>
          </figure>
          <div>
            <h2 style={{ fontSize: 15, margin: "0 0 10px" }}>SVG tier — same proportions</h2>
            <div style={{ display: "flex", gap: 24, alignItems: "flex-end" }}>
              <figure style={{ margin: 0, textAlign: "center" }}>
                <AuriSvg size={132} />
                <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 6 }}>Animated SVG · 132px</figcaption>
              </figure>
              <figure style={{ margin: 0, textAlign: "center" }}>
                <AuriMark size={48} />
                <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 6 }}>Mark · 48px</figcaption>
              </figure>
              <figure style={{ margin: 0, textAlign: "center" }}>
                <AuriMark size={22} />
                <figcaption style={{ color: mutedCss, fontSize: 12, marginTop: 6 }}>Mark · 22px</figcaption>
              </figure>
            </div>
            <p style={{ color: mutedCss, fontSize: 13, maxWidth: 340, lineHeight: 1.5 }}>
              The SVG tier is the fallback when WebGL is unavailable and the small-size tier below
              48px. At 22px only the dome, eyes and antenna read — the body and circuits are
              allowed to vanish.
            </p>
            <h2 style={{ fontSize: 15, margin: "18px 0 8px" }}>State parameters (this state)</h2>
            <pre
              style={{
                fontSize: 12,
                lineHeight: 1.55,
                background: dark ? "rgba(245,244,240,0.07)" : "rgba(17,27,44,0.06)",
                padding: 12,
                borderRadius: 8,
                margin: 0,
                overflow: "auto",
              }}
            >
              {JSON.stringify(AURI_STATE_PARAMS[state], null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </main>
  );
}
