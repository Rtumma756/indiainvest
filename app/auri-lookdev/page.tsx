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

import { useEffect, useRef, useState } from "react";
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

type View = "front" | "side" | "three-quarter";
const VIEWS: { id: View; label: string }[] = [
  { id: "front", label: "Front 0°" },
  { id: "side", label: "Side 90°" },
  { id: "three-quarter", label: "Three-quarter 45°" },
];

function readParams() {
  if (typeof window === "undefined")
    return { state: "idle" as AuriState, view: "front" as View, bg: "dark", mode: "stage", size: 480, motionFull: false, theme: "light" };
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
  stateRef.current = state;
  viewRef.current = view;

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
// Page
// ---------------------------------------------------------------------------
export default function AuriLookdevPage() {
  const [params] = useState(readParams);
  const [state, setState] = useState<AuriState>(params.state);
  const [view, setView] = useState<View>(params.view);
  const [bg, setBg] = useState<"dark" | "light" | "hero">(params.bg as "dark" | "light" | "hero");
  const [theme, setTheme] = useState<"light" | "dark">(params.theme as "light" | "dark");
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
