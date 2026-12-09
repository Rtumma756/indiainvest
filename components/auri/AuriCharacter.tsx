// components/auri/AuriCharacter.tsx — R3F Canvas host (Phase 2).
// Replaces Auri.tsx as the hero host. Owns: tier switching, first-frame
// SVG cover, DPR caps, pause offscreen/hidden, context-lost fallback.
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
// next/dynamic({ ssr: false }), and `three`, `@react-three/fiber` and
// `@react-three/drei` are imported only inside this chunk — nothing 3D
// in the initial bundle. The GLB fetches only when the chunk mounts.

"use client";

import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { AuriScene } from "./AuriScene";
import type { AuriAnimationController } from "./AuriAnimationController";
import { AuriSvg } from "../AuriFallback";
import type { AuriState } from "../../lib/auri";
import { setAuriDiagLine } from "../../lib/auri-diag";

/** Truncate an error message to fit the visible readout line. */
function truncErr(msg: string): string {
  return msg.length > 80 ? `${msg.slice(0, 77)}...` : msg;
}

/** Hero stage size (px). Desktop AURI column is ~160px; mobile keeps
 *  the centred stack with AURI above the greeting at the same size. */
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

/** A renderer-creation failure (no WebGL, context loss at startup)
 *  throws out of <Canvas> — the boundary swaps in the SVG tier. */
class AuriErrorBoundary extends Component<{
  fallback: ReactNode;
  onError: (error: Error) => void;
  children: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(error: Error): void {
    // Log the cause: without this, a canvas failure degrades to the SVG
    // tier silently and a UAT cannot tell why (Phase 2 fix round, Dec 9,
    // 2026 — the live Preview showed no canvas and no error anywhere).
    // Preview diagnostic (Dec 9, 2026): also hand the message to the
    // visible readout via onError, so a phone screenshot carries it.
    console.error("[AURI] canvas failed, falling back to SVG tier:", error);
    this.props.onError(error);
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function AuriCharacter({
  state,
  size = "hero",
  onController,
}: {
  state: AuriState;
  size?: "hero";
  /** Lookdev probe only — GenieFace never passes this. */
  onController?: (c: AuriAnimationController | null) => void;
}) {
  const stageSize = { hero: AURI_HERO_SIZE }[size];
  // Reduced motion is decided once, before any WebGL work: the SVG
  // tier takes over and the canvas never mounts.
  const [reducedMotion] = useState(readReducedMotion);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(true);
  // Preview diagnostic (Dec 9, 2026): the phone shows the flat SVG
  // after 80 s while raw WebGL passes 8/8 on that device, so the
  // readout must show WHERE the app's own startup stalls — renderer
  // created? GLB loaded? last error? These flags feed the visible
  // readout in GenieFace via lib/auri-diag (no behaviour change).
  const [rendererCreated, setRendererCreated] = useState(false);
  const [glb, setGlb] = useState<"loading" | "ready">("loading");
  const [lastError, setLastError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Tier diagnostics (Phase 2 fix round): the rendered tier + reason is
  // logged once per change and exposed as data-auri-tier, so a UAT can
  // tell "SVG because reduced-motion" apart from "SVG because the canvas
  // failed" from the DOM alone. Before this fix the low-end gate could
  // silently swap in the SVG tier with no signal anywhere.
  const tier = reducedMotion ? "svg-reduced-motion" : failed ? "svg-failed" : "canvas";
  const tierRef = useRef<string | null>(null);
  useEffect(() => {
    if (tierRef.current === tier) return;
    tierRef.current = tier;
    console.info(`[AURI] tier=${tier}`);
  }, [tier]);

  // Visible readout (Preview diagnostic): mirror the tier + startup
  // flags into lib/auri-diag, which GenieFace renders as a text line
  // under the figure. The bus dedupes identical lines.
  useEffect(() => {
    const glbDisp = tier === "canvas" ? glb : "n/a";
    const diag =
      `AURI tier=${tier} ready=${ready ? 1 : 0} glb=${glbDisp} ` +
      `vis=${visible ? 1 : 0} renderer=${rendererCreated ? 1 : 0} ` +
      `chunk=loaded err=${lastError ? truncErr(lastError) : "—"}`;
    setAuriDiagLine(diag);
    console.info(`[AURI] diag ${diag}`);
  }, [tier, ready, glb, visible, rendererCreated, lastError]);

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

  const svgTier = (
    <div
      data-auri-tier={tier}
      style={{ width: stageSize, height: stageSize, display: "grid", placeItems: "center" }}
      role="img"
      aria-label="AURI"
    >
      <AuriSvg size={132} animated={!reducedMotion} />
    </div>
  );

  // SVG tier: reduced-motion, WebGL failure, or a lost context.
  // Same figure, same proportions, same palette.
  if (reducedMotion || failed) return svgTier;

  const isSmall = typeof window !== "undefined" && window.innerWidth < 768;
  const dpr = Math.min(
    typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    isSmall ? 1.5 : 2,
  );

  return (
    <div
      ref={wrapRef}
      data-auri-tier={tier}
      style={{ width: stageSize, height: stageSize, position: "relative" }}
      role="img"
      aria-label="AURI"
    >
      <AuriErrorBoundary
        fallback={svgTier}
        onError={(e) => {
          setFailed(true);
          setLastError(e instanceof Error ? e.message : String(e));
        }}
      >
        <Canvas
          dpr={dpr}
          frameloop={visible ? "always" : "never"}
          gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
          camera={{ fov: 34, position: [0, 0.2, 9.7] }}
          onCreated={({ gl }) => {
            setRendererCreated(true);
            gl.toneMapping = THREE.NeutralToneMapping; // preserves amber saturation better than ACES
            gl.toneMappingExposure = 1.0; // fix8 F2: 1.25 washed the pearl to uniform cream
            // A lost context falls back to the SVG tier — never a black box.
            gl.domElement.addEventListener("webglcontextlost", (e) => {
              e.preventDefault();
              setFailed(true);
              setLastError("webglcontextlost");
            });
          }}
          style={{ width: stageSize, height: stageSize, display: "block", position: "relative", zIndex: 1 }}
        >
          <AuriScene
            propState={state}
            onFirstFrame={() => setReady(true)}
            onController={onController}
            onGlbReady={() => setGlb("ready")}
          />
        </Canvas>
      </AuriErrorBoundary>
      {/* Loading cover: animates (bob + blink + glow) so the 19–33 s
          cold-load window reads as "loading/alive", not "flat/broken".
          This path only renders when reducedMotion is false (the
          early return above takes the static SVG tier otherwise), so
          the cover never animates against a motion preference. */}
      {!ready && (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }} aria-hidden="true">
          <AuriSvg size={132} animated={true} />
        </div>
      )}
    </div>
  );
}
