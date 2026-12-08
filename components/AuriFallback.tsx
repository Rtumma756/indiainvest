// AuriFallback.tsx — SVG tier for AURI (Phase 0, design lock).
//
// Same proportions as the 3D model (components/AuriModel.ts):
// head dome rx:ry ≈ 0.98:0.78, eyes at ±0.42 of the head half-width,
// antenna sweeping up-right from the head's top-right, comma/teardrop
// body below with a tail curling up-right. Same palette: pearl #F3EDDF,
// champagne gold #C49A3F, warm amber #FFBF69.
//
// COLOR-SCHEME ROUND (Dec 8, 2026 — matches AuriModel.ts): pearl
// #F5F4F0 → #F3EDDF and gold #D8AD62 → #C49A3F, same reasons as the
// 3D model (silhouette separation on the hero's amber gradient end;
// gold-on-amber washout). Eyes unchanged (#EAB254 family via the
// AMBER gradient). OUTLINE was already #C49A3F, so it now equals GOLD.
//
// FIX ITERATION 3 (Dec 8, 2026 — re-QA NO SHIP):
//  DOC — the header above previously said head rx:ry 1.18:0.96 (stale
//     vs the 1.04:0.85 model, now 0.98:0.78); corrected here.
//  D10 — 22px mark on white was a faint speck at true size: the mark
//     now uses a darker gold outline (#A87F2D, 3px), deeper/more
//     saturated eye gradient, and a stronger gold antenna underlay.
//  D2 (SVG) — the full-figure body was an upright oval, visibly
//     different from the 3D tilted leaf: the whole body group is now
//     rotated −14° about the body centre, matching the 3D comma tilt.
//
// Two exports:
//  - <AuriSvg>   — full figure, animated (bob + blink + eye glow). Used when
//                  WebGL is unavailable, on low-end / reduced-motion devices,
//                  and at small sizes where 3D earns nothing.
//  - <AuriMark>  — static mark: head + eyes + antenna only, for 22px
//                  placements (FAB, panel header). Body and circuits vanish
//                  at that size, by design.
// Under reduced motion the animation classes are killed by the app's
// existing `[data-reduce-motion="true"]` rule pattern (see globals.css
// `.genie-face` precedent) — the inline <style> below honours it too.

import type { CSSProperties } from "react";

const PEARL = "#F3EDDF";
const GOLD = "#C49A3F";
const OUTLINE = "#C49A3F"; // darker gold for head/body outlines (D10 — legibility on white)
const OUTLINE_DEEP = "#A87F2D"; // darkest gold, 22px mark outline
const AMBER = "#FFBF69";
const AMBER_DEEP = "#E8890C"; // deeper, more saturated eye edge (D10)

function AuriStyle() {
  return (
    <style>{`
      .auri-svg-bob { animation: auri-bob 4s ease-in-out infinite; transform-origin: 100px 130px; }
      @keyframes auri-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
      .auri-svg-blink { animation: auri-blink 5s ease-in-out infinite; transform-origin: 100px 68px; }
      @keyframes auri-blink { 0%, 92%, 100% { transform: scaleY(1); } 94%, 96% { transform: scaleY(0.12); } }
      .auri-svg-glow { animation: auri-glow 3s ease-in-out infinite; }
      @keyframes auri-glow { 0%,100% { opacity: 0.85; } 50% { opacity: 1; } }
      [data-reduce-motion="true"] .auri-svg-bob,
      [data-reduce-motion="true"] .auri-svg-blink,
      [data-reduce-motion="true"] .auri-svg-glow { animation: none; }
    `}</style>
  );
}

/** Full animated SVG AURI. viewBox 0 0 200 260; head centre (100, 68). */
export function AuriSvg({
  size = 132,
  animated = true,
  label = "AURI",
  style,
}: {
  size?: number;
  animated?: boolean;
  label?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      role="img"
      aria-label={label}
      style={{ display: "inline-block", width: size, height: (size * 260) / 200, lineHeight: 0, ...style }}
    >
      <AuriStyle />
      <svg
        width={size}
        height={(size * 260) / 200}
        viewBox="0 0 200 260"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="auri-eye-grad" cx="50%" cy="42%" r="65%">
            <stop offset="0%" stopColor="#FFD97A" />
            <stop offset="55%" stopColor={AMBER} />
            <stop offset="100%" stopColor={AMBER_DEEP} />
          </radialGradient>
          <filter id="auri-eye-glow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="auri-pearl" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFDF6" />
            <stop offset="100%" stopColor="#EAE2CE" />
          </linearGradient>
        </defs>
        <g className={animated ? "auri-svg-bob" : undefined}>
          {/* Antenna: from the head's top-right, sweeping up-right, curling down at the tip. */}
          <path
            d="M 138 34 C 158 18, 182 12, 192 24 C 199 33, 194 44, 186 42 C 180 40, 180 32, 186 30"
            stroke="url(#auri-pearl)"
            strokeWidth="11"
            strokeLinecap="round"
          />
          <path
            d="M 138 34 C 158 18, 182 12, 192 24 C 199 33, 194 44, 186 42 C 180 40, 180 32, 186 30"
            stroke={GOLD}
            strokeWidth="11"
            strokeLinecap="round"
            opacity="0.25"
          />
          <circle cx="186" cy="41" r="5.5" fill={GOLD} />
          {/* Body group tilted −14° about the body centre (iter 3, D2):
              the 3D body is a tilted comma leaf, not an upright oval. */}
          <g transform="rotate(-14 100 175)">
          {/* Body: broad rounded top, long taper; tail is a separate
              stroked sweep down-right with a small hook at the tip
              (mirrors the 3D re-profile, D2). */}
          <path
            d="M 100 122
               C 64 122, 44 146, 48 176
               C 51 204, 70 224, 100 226
               C 130 224, 148 204, 150 178
               C 152 152, 136 122, 100 122 Z"
            fill="url(#auri-pearl)"
            stroke={OUTLINE}
            strokeWidth="1.6"
            strokeOpacity="0.9"
          />
          {/* Tail: pearl stroke over a gold underlay (same trick as the antenna). */}
          <path
            d="M 136 192 C 152 202, 168 206, 180 200 C 188 195, 187 185, 179 186 C 173 187, 174 194, 180 194"
            stroke={GOLD}
            strokeWidth="15"
            strokeLinecap="round"
            opacity="0.5"
          />
          <path
            d="M 136 192 C 152 202, 168 206, 180 200 C 188 195, 187 185, 179 186 C 173 187, 174 194, 180 194"
            stroke="url(#auri-pearl)"
            strokeWidth="13"
            strokeLinecap="round"
          />
          {/* Body circuits. */}
          <path d="M 54 158 C 72 148, 98 150, 112 166 C 124 178, 130 190, 128 202" stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 62 200 C 76 210, 98 214, 114 206" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M 138 150 C 148 168, 148 186, 140 200" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M 148 198 C 162 204, 174 204, 182 196" stroke={GOLD} strokeWidth="1.2" strokeLinecap="round" />
          <circle cx="86" cy="176" r="2.6" fill={GOLD} />
          <circle cx="112" cy="196" r="2.2" fill={GOLD} />
          <circle cx="132" cy="178" r="2.2" fill={GOLD} />
          </g>
          {/* Head: dome, wider than tall (rx:ry 0.98:0.78, like the 3D head). */}
          <path
            d="M 100 16
               C 138 16, 158 40, 158 68
               C 158 96, 138 114, 100 114
               C 62 114, 42 96, 42 68
               C 42 40, 62 16, 100 16 Z"
            fill="url(#auri-pearl)"
            stroke={OUTLINE}
            strokeWidth="1.6"
            strokeOpacity="0.9"
          />
          {/* Head circuits. */}
          <path d="M 58 40 C 76 24, 122 22, 142 38" stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 148 52 C 154 68, 152 88, 142 100" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          {/* Low side arcs only — the old full-width band read as a mouth (D5). */}
          <path d="M 56 96 C 62 102, 70 106, 78 107" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M 122 107 C 130 106, 138 102, 144 96" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="146" cy="82" r="2.6" fill={GOLD} />
          <circle cx="60" cy="58" r="2.2" fill={GOLD} />
          {/* Eyes: two vertical amber ovals, same spacing as the 3D model (±0.42). */}
          <g className={animated ? "auri-svg-blink" : undefined}>
            <g className={animated ? "auri-svg-glow" : undefined} filter="url(#auri-eye-glow)">
              <ellipse cx="76" cy="68" rx="8" ry="14" fill="url(#auri-eye-grad)" />
              <ellipse cx="124" cy="68" rx="8" ry="14" fill="url(#auri-eye-grad)" />
            </g>
          </g>
        </g>
      </svg>
    </span>
  );
}

/** Static mark: head + eyes + antenna only. viewBox 0 0 200 130. */
export function AuriMark({
  size = 22,
  label = "AURI",
  style,
}: {
  size?: number;
  label?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      role="img"
      aria-label={label}
      style={{ display: "inline-block", width: size, height: (size * 130) / 200, lineHeight: 0, ...style }}
    >
      <svg
        width={size}
        height={(size * 130) / 200}
        viewBox="0 0 200 130"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="auri-mark-eye" cx="50%" cy="42%" r="65%">
            <stop offset="0%" stopColor="#FFD97A" />
            <stop offset="55%" stopColor={AMBER} />
            <stop offset="100%" stopColor={AMBER_DEEP} />
          </radialGradient>
          <linearGradient id="auri-mark-pearl" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFDF6" />
            <stop offset="100%" stopColor="#EAE2CE" />
          </linearGradient>
        </defs>
        {/* Antenna: gold underlay (D10 — the pearl stroke alone is
            invisible on white at 22px) + pearl stroke. Underlay
            strengthened in iter 3 (opacity 0.9, width 14). */}
        <path
          d="M 138 34 C 158 18, 182 12, 192 24 C 199 33, 194 44, 186 42 C 180 40, 180 32, 186 30"
          stroke={GOLD}
          strokeWidth="14"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M 138 34 C 158 18, 182 12, 192 24 C 199 33, 194 44, 186 42 C 180 40, 180 32, 186 30"
          stroke="url(#auri-mark-pearl)"
          strokeWidth="11"
          strokeLinecap="round"
        />
        <circle cx="186" cy="41" r="5.5" fill={GOLD} />
        <path
          d="M 100 16
             C 138 16, 158 40, 158 68
             C 158 96, 138 114, 100 114
             C 62 114, 42 96, 42 68
             C 42 40, 62 16, 100 16 Z"
          fill="url(#auri-mark-pearl)"
          stroke={OUTLINE_DEEP}
          strokeWidth="3"
          strokeOpacity="1"
        />
        <ellipse cx="76" cy="68" rx="8.5" ry="15" fill="url(#auri-mark-eye)" stroke={OUTLINE_DEEP} strokeWidth="1.5" />
        <ellipse cx="124" cy="68" rx="8.5" ry="15" fill="url(#auri-mark-eye)" stroke={OUTLINE_DEEP} strokeWidth="1.5" />
      </svg>
    </span>
  );
}

export default AuriSvg;
