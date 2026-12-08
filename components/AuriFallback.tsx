// AuriFallback.tsx — SVG tier for AURI (Phase 0, design lock).
//
// Same proportions as the 3D model (components/AuriModel.ts):
// head dome rx:ry ≈ 1.18:0.96, eyes at ±0.34 of the head half-width,
// antenna sweeping up-right from the head's top-right, comma/teardrop
// body below with a tail curling up-right. Same palette: pearl #F5F4F0,
// champagne gold #D8AD62, warm amber #FFBF69.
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

const PEARL = "#F5F4F0";
const GOLD = "#D8AD62";
const AMBER = "#FFBF69";
const AMBER_DEEP = "#FF9E2C";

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
            <stop offset="0%" stopColor="#FFE3A3" />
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
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#EDEBE4" />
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
          {/* Body: broad rounded top, narrowing tail sweeping down-right and curling up. */}
          <path
            d="M 100 122
               C 62 122, 40 148, 44 178
               C 47 202, 66 218, 92 220
               C 112 221, 128 214, 138 200
               C 146 188, 148 176, 156 168
               C 164 160, 176 160, 178 170
               C 180 180, 172 186, 164 182
               C 158 179, 158 170, 164 166
               C 150 172, 138 168, 132 156
               C 126 144, 122 132, 100 122 Z"
            fill="url(#auri-pearl)"
            stroke={GOLD}
            strokeWidth="1.2"
            strokeOpacity="0.55"
          />
          {/* Body circuits. */}
          <path d="M 52 160 C 70 150, 96 152, 112 168 C 122 178, 128 188, 126 198" stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 60 196 C 74 206, 96 210, 112 202" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="86" cy="176" r="2.6" fill={GOLD} />
          <circle cx="112" cy="196" r="2.2" fill={GOLD} />
          {/* Head: dome, wider than tall. */}
          <path
            d="M 100 14
               C 134 14, 156 38, 156 68
               C 156 98, 134 116, 100 116
               C 66 116, 44 98, 44 68
               C 44 38, 66 14, 100 14 Z"
            fill="url(#auri-pearl)"
            stroke={GOLD}
            strokeWidth="1.2"
            strokeOpacity="0.55"
          />
          {/* Head circuits. */}
          <path d="M 58 40 C 76 24, 122 22, 142 38" stroke={GOLD} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 148 52 C 154 68, 152 88, 142 100" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <path d="M 56 96 C 72 108, 128 108, 144 96" stroke={GOLD} strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="146" cy="82" r="2.6" fill={GOLD} />
          <circle cx="60" cy="58" r="2.2" fill={GOLD} />
          {/* Eyes: two vertical amber ovals, same spacing as the 3D model. */}
          <g className={animated ? "auri-svg-blink" : undefined}>
            <g className={animated ? "auri-svg-glow" : undefined} filter="url(#auri-eye-glow)">
              <ellipse cx="80" cy="68" rx="7" ry="13" fill="url(#auri-eye-grad)" />
              <ellipse cx="120" cy="68" rx="7" ry="13" fill="url(#auri-eye-grad)" />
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
            <stop offset="0%" stopColor="#FFE3A3" />
            <stop offset="55%" stopColor={AMBER} />
            <stop offset="100%" stopColor={AMBER_DEEP} />
          </radialGradient>
          <linearGradient id="auri-mark-pearl" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#EDEBE4" />
          </linearGradient>
        </defs>
        <path
          d="M 138 34 C 158 18, 182 12, 192 24 C 199 33, 194 44, 186 42 C 180 40, 180 32, 186 30"
          stroke="url(#auri-mark-pearl)"
          strokeWidth="11"
          strokeLinecap="round"
        />
        <circle cx="186" cy="41" r="5.5" fill={GOLD} />
        <path
          d="M 100 14
             C 134 14, 156 38, 156 68
             C 156 98, 134 116, 100 116
             C 66 116, 44 98, 44 68
             C 44 38, 66 14, 100 14 Z"
          fill="url(#auri-mark-pearl)"
          stroke={GOLD}
          strokeWidth="1.4"
          strokeOpacity="0.55"
        />
        <ellipse cx="80" cy="68" rx="7" ry="13" fill="url(#auri-mark-eye)" />
        <ellipse cx="120" cy="68" rx="7" ry="13" fill="url(#auri-mark-eye)" />
      </svg>
    </span>
  );
}

export default AuriSvg;
