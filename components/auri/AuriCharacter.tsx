// components/auri/AuriCharacter.tsx — plain-three.js Canvas host
// (Phase 3 redesign, Phase 3 bundle trim: @react-three/fiber is gone;
// the host creates a WebGLRenderer + AuriStage directly and drives
// the requestAnimationFrame loop itself).
// Owns: tier switching, first-frame SVG cover, DPR caps, pause
// offscreen/hidden, context-lost fallback.
//
// Tiers (same as Phase 1):
//   1. 3D canvas — WebGL available + not reduced-motion.
//   2. Animated SVG AURI (components/AuriFallback.tsx) — WebGL
//      unavailable, or reduced-motion, or a lost WebGL context. A lost
//      context NEVER shows a black box.
//   3. While the lazy chunk / GLB is still loading, the SVG tier shows
//      under the (transparent) canvas and is swapped out the moment the
//      first 3D frame is ready.
//
// Lazy loading: this component is loaded from GenieFace with
// next/dynamic({ ssr: false }), and `three` is imported only inside
// this chunk — nothing 3D in the initial bundle. The GLB fetches only
// when the chunk mounts. (drei was dropped in Phase 2, fiber in
// Phase 3 — the v3 loader uses plain GLTFLoader.)
//
// NO visible diagnostics: the hero/production path renders no
// renderer diagnostics or debug information (Phase 2 brief §6). Tier
// and startup failures are logged to the console only; the
// diagnostic readout lives ONLY on /auri-v3-preview.

"use client";

import { useEffect, useRef, useState } from "react";
import { AuriStage } from "./AuriScene";
import type { AuriAnimationController } from "./AuriAnimationController";
import { AuriSvg } from "../AuriFallback";
import type { AuriState } from "../../lib/auri";

/** Hero stage size (px). The hero figure is viewport-scaled by
 *  GenieFace (Dec 9, 2026 sizing fix: ~304px at 390px wide, up to
 *  460px on desktop); 160 is only the SSR/fallback default. The
 *  minimized floating assistant renders at 76px and the
 *  diagnostic page at 480px — both pass `size` explicitly. */
export const AURI_HERO_SIZE = 160;

/** The app's single source of truth for reduced motion is the
 *  `data-reduce-motion` attribute on <html>, set pre-hydration by the
 *  layout inline script and kept in sync by `applyMotionPreference()`
 *  (components/design-system/use-reduced-motion.ts): stored "on" wins,
 *  stored "off" overrides the OS query, otherwise the OS media query
 *  decides. Read ONLY the attribute here.
 *
 *  Do NOT OR in a raw `matchMedia("(prefers-reduced-motion: reduce)")`
 *  check: that bypasses the stored "off" override. Third-diagnosis
 *  round, Dec 9, 2026 — the live UAT showed the flat SVG tier with
 *  the Reduce-motion toggle OFF, because localStorage was "off" while
 *  the browser reported reduce: the toggle/hook/attribute all said
 *  motion ON, but this raw media-query check forced the SVG tier
 *  anyway (probe `ls-off-mm-reduce`: toggle not pressed,
 *  data-reduce-motion "false", tier svg-reduced-motion, no canvas,
 *  zero /auri requests). The attribute and getReducedMotion() agree
 *  in every case (the script implements the same priority order), so
 *  the attribute alone is the whole signal. */
function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-reduce-motion") === "true";
}

export default function AuriCharacter({
  state,
  size = AURI_HERO_SIZE,
  onController,
}: {
  state: AuriState;
  /** Stage size in px (hero viewport-scaled, SSR fallback 160;
   *  minimized floating assistant 76, diagnostic page 480). The
   *  canvas resizes with its wrapper. */
  size?: number;
  /** Lookdev probe only — GenieFace never passes this. */
  onController?: (c: AuriAnimationController | null) => void;
}) {
  const stageSize = size;
  // Reduced motion is decided once, before any WebGL work: the SVG
  // tier takes over and the canvas never mounts.
  const [reducedMotion] = useState(readReducedMotion);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<AuriStage | null>(null);
  const stateRef = useRef(state);
  const onControllerRef = useRef(onController);
  // Latest-ref sync in an effect, not during render (Dec 28 lint
  // round, 16 -> 12; same pattern as the lookdev stage, Dec 27).
  // Declared before every other effect in this component, so on
  // mount it runs before the stage-creation effect reads
  // stateRef.current for the stage's initial propState;
  // onControllerRef is read only from stage callbacks, after
  // commit. Behaviour is unchanged.
  useEffect(() => {
    stateRef.current = state;
    onControllerRef.current = onController;
  });

  // Tier diagnostics: the rendered tier + reason is logged once per
  // change (console only — no visible readout on the hero path) and
  // exposed as data-auri-tier, so a UAT can tell "SVG because
  // reduced-motion" apart from "SVG because the canvas failed" from
  // the DOM alone.
  const tier = reducedMotion ? "svg-reduced-motion" : failed ? "svg-failed" : "canvas";
  const tierRef = useRef<string | null>(null);
  useEffect(() => {
    if (tierRef.current === tier) return;
    tierRef.current = tier;
    console.info(`[AURI] tier=${tier}`);
  }, [tier]);

  // Pause rendering offscreen (IntersectionObserver) and when the tab
  // is hidden (visibilitychange) — the Phase 1 GPU discipline, as
  // <Canvas frameloop="never">.
  useEffect(() => {
    if (reducedMotion) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    const observer = new IntersectionObserver((entries) => {
      setVisible(entries[0]?.isIntersecting !== false && !document.hidden);
    });
    observer.observe(wrap);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      observer.disconnect();
    };
  }, [reducedMotion]);

  // Create the plain-three stage once the mount node exists.
  // Renderer-creation failure (no WebGL) throws here — the catch
  // swaps in the SVG tier, same as the old R3F error boundary.
  useEffect(() => {
    if (reducedMotion || failed) return;
    const mount = mountRef.current;
    if (!mount) return;
    const isSmall = typeof window !== "undefined" && window.innerWidth < 768;
    const dpr = Math.min(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      isSmall ? 1.5 : 2,
    );
    let stage: AuriStage | null = null;
    try {
      stage = new AuriStage({
        container: mount,
        size: stageSize,
        dpr,
        propState: stateRef.current,
        onFirstFrame: () => setReady(true),
        onController: (c) => onControllerRef.current?.(c),
        onStageFailed: () => {
          console.error("[AURI] canvas failed, falling back to SVG tier");
          setFailed(true);
        },
      });
    } catch (e) {
      console.error("[AURI] canvas failed, falling back to SVG tier:", e);
      setFailed(true);
      return;
    }
    stageRef.current = stage;
    return () => {
      stageRef.current = null;
      stage?.dispose();
    };
    // Stage is created once per mount; size/state/visibility flow
    // through the effects below. Re-creating on every size change
    // would reload the GLB (the old Canvas never did either).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion, failed]);

  // Hero expand / minimize resizes the same canvas — no reload.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const isSmall = typeof window !== "undefined" && window.innerWidth < 768;
    const dpr = Math.min(
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
      isSmall ? 1.5 : 2,
    );
    stage.setSize(stageSize, dpr);
  }, [stageSize]);

  // Prop state is the floor the controller falls back to.
  useEffect(() => {
    stageRef.current?.setPropState(state);
  }, [state]);

  // Pause the loop offscreen / hidden.
  useEffect(() => {
    stageRef.current?.setRunning(visible);
  }, [visible]);

  const svgTier = (
    <div
      data-auri-tier={tier}
      style={{ width: stageSize, height: stageSize, display: "grid", placeItems: "center" }}
      role="img"
      aria-label="AURI"
    >
      <AuriSvg size={Math.max(48, stageSize - 28)} animated={!reducedMotion} />
    </div>
  );

  // SVG tier: reduced-motion, WebGL failure, or a lost context.
  // Same figure, same proportions, same palette.
  if (reducedMotion || failed) return svgTier;

  return (
    <div
      ref={wrapRef}
      data-auri-tier={tier}
      style={{ width: stageSize, height: stageSize, position: "relative" }}
      role="img"
      aria-label="AURI"
    >
      <div ref={mountRef} style={{ width: stageSize, height: stageSize }} />
      {/* Loading cover: animates (bob + blink + glow) so the 19–33 s
          cold-load window reads as "loading/alive", not "flat/broken".
          This path only renders when reducedMotion is false (the
          early return above takes the static SVG tier otherwise), so
          the cover never animates against a motion preference. */}
      {!ready && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }} aria-hidden="true">
          <AuriSvg size={Math.max(48, stageSize - 28)} animated={true} />
        </div>
      )}
    </div>
  );
}
