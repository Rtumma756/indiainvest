"use client";

/**
 * GenieFace — the Genie-first home hero (Dec 8, 2026).
 *
 * The face of the Genie that already exists: this component adds
 * ONLY the visual layer. It never calls a model, never reads app
 * data, never answers anything. Talking, listening, thinking and
 * speaking all happen in components/Genie.tsx; this hero just opens
 * that panel (via onMic / onText / onChip) and mirrors its state
 * through the `state` prop the parent feeds from Genie's
 * onStateChange callback.
 *
 * Mascot: AURI (components/auri/AuriCharacter.tsx), the investment
 * spirit — one Three.js model with states as parameter sets,
 * lazy-loaded, with an animated SVG tier as the fallback (reduced
 * motion / low-end / no-WebGL). The hero state comes from the parent
 * via the `state` prop, mapped GenieFaceState → AuriState in
 * lib/auri.ts. States are driven by the model, not CSS classes;
 * prefers-reduced-motion and the app's reduce-motion toggle use the
 * SVG tier (see AuriCharacter.tsx and globals.css).
 *
 * Expand / minimize (Phase 3 redesign, Phase 2, trigger widened
 * Dec 9, 2026 sizing fix): the mascot sits expanded in the hero
 * whenever the hero is on screen — browsing the home top, or in
 * conversation while at the top — and minimizes into a floating
 * assistant (76px, fixed bottom-right, above the Ask Genie fab)
 * only once the hero is scrolled out of view. Same canvas
 * instance, same GLB, only the wrapper's size/position changes,
 * so there is no reload and no greeting replay. The old trigger
 * (expanded only while a conversation was open) left the home
 * screen showing no AURI figure at all — just the 76px mini —
 * which is what the user saw as "small". In conversation on a
 * phone the figure compacts to 160px; measured Dec 10, the
 * bottom-sheet panel top sits at ~248px while the hero starts
 * ~197px down, so only the crown/antenna (~19px) peeks above
 * the sheet and the face sits just behind its top edge — the
 * compact keeps the figure from being fully hidden, it does
 * not put the face above the panel. On desktop it stays big
 * (the panel is a side sheet there). Tapping the minimized
 * assistant opens Genie and scrolls back to the top.
 *
 * No visible diagnostics on this path: the hero renders no renderer
 * readout or debug line (Phase 2 brief §6). The diagnostic readout
 * lives ONLY on /auri-v3-preview.
 *
 * Text input is a deliberate, user-directed exception to the
 * Talk-only rule for this home screen only (brief, Dec 8, 2026):
 * the typed text feeds the SAME Genie pipeline as voice — Live
 * text injection, or answerQuestion() on the browser fallback —
 * and Talk turns stay ephemeral (in-memory only, never persisted).
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useLang } from "./LanguageProvider";
import { mapGenieFaceStateToAuri } from "../lib/auri";

/** AURI loads lazily (ssr: false) so Three.js never touches the
 *  initial bundle; the host component imports three itself, inside
 *  its chunk. While the chunk loads, the mascot slot stays empty
 *  (fixed 160px, no layout shift) — the SVG tier inside
 *  AuriCharacter.tsx covers the loading and fallback states.
 *
 *  If the chunk import itself rejects, log it and render nothing for
 *  the mascot — the SVG tier never mounts without the chunk, so a
 *  failed chunk leaves an empty slot rather than a broken figure. */
const Auri = dynamic(
  () =>
    import("./auri/AuriCharacter").catch((e: unknown) => {
      console.error("[AURI] chunk import failed:", e);
      return { default: () => null };
    }),
  {
    ssr: false,
    loading: () => <span aria-hidden="true" />,
  },
);

export type GenieFaceState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "ready"
  | "denied";

export type GenieChipAction = "research" | "ask" | "app";

/** Hero mascot size (Dec 9, 2026 — user: "AURI preview is small,
 *  make it occupy the space"): the expanded hero figure is no
 *  longer a fixed 160px — it scales with the viewport so the
 *  canvas occupies the hero instead of sitting small inside it.
 *  Mobile (<768px, centred stack): 78% of the viewport width,
 *  capped by 42% of the viewport height and 480px, floor 200px —
 *  at 390×844 that is 304px, with the greeting + controls still
 *  fitting in the full-viewport hero. Desktop (row layout):
 *  30% of the viewport width, 260–460px, capped by 60% of the
 *  viewport height. The minimized floating assistant stays 76px.
 *  The state starts at the old 160px so server and first client
 *  render agree; the effect corrects it on mount (the canvas
 *  mounts client-side only, ssr: false, and AuriCharacter resizes
 *  the same stage on size change — no reload, no GLB reload). */
function computeHeroMascotSize(panelOpen: boolean): number {
  if (typeof window === "undefined") return 160;
  const w = window.innerWidth;
  const h = window.innerHeight;
  // In conversation on a phone the Genie panel is a bottom sheet
  // (max-height 78vh) covering the hero: a big figure would sit
  // almost entirely behind it, only the antenna showing.
  // Compact 160px keeps the crown/antenna peeking above the
  // sheet (measured Dec 10: figure top ~229px, panel top ~248px
  // — only ~19px clears it, the face sits just behind the panel
  // edge). Putting the face fully above the sheet would need a
  // shorter panel, which is a UX call, not a sizing fix.
  // On desktop the panel is a side sheet that never covers the
  // hero, so the figure stays big there too.
  if (panelOpen && w < 768) return 160;
  if (w < 768) {
    return Math.round(Math.max(200, Math.min(w * 0.78, h * 0.42, 480)));
  }
  return Math.round(Math.max(260, Math.min(w * 0.3, h * 0.6, 460)));
}

function useHeroMascotSize(minimized: boolean, panelOpen: boolean): number {
  const [size, setSize] = useState<number>(160);
  useEffect(() => {
    if (minimized) return;
    const onResize = () => setSize(computeHeroMascotSize(panelOpen));
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [minimized, panelOpen]);
  return minimized ? 76 : size;
}

export default function GenieFace(props: {
  state: GenieFaceState;
  /** True while a research turn has finished in-session and is
   *  waiting to be seen — the mascot shows a notification dot.
   *  There is no background job: research runs inside the voice
   *  session only. */
  ready: boolean;
  /** True while the Genie panel is open (in conversation). The
   *  mascot is expanded in the hero while true, or while the hero
   *  is on screen; it minimizes into a floating assistant only
   *  once the hero is scrolled out of view. */
  panelOpen: boolean;
  dataAsOf: string;
  onMic: () => void;
  onChip: (action: GenieChipAction) => void;
  onText: (text: string) => void;
}) {
  const { lang, setLang, t } = useLang();
  const [text, setText] = useState("");
  const { state, ready, panelOpen } = props;
  // Expand / minimize (see the header comment): expanded while
  // a conversation is open OR the hero is on screen; minimized
  // only once the hero is scrolled out of view. One canvas
  // instance either way.
  const heroRef = useRef<HTMLElement | null>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => setHeroVisible(entry?.isIntersecting ?? true),
      { threshold: 0.3 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  const minimized = !panelOpen && !heroVisible;
  const mascotSize = useHeroMascotSize(minimized, panelOpen);
  // Tapping the minimized assistant opens Genie and scrolls back
  // to the top, so the expanded figure is visible above the panel
  // instead of sitting in the scrolled-away hero.
  const openFromMini = () => {
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    props.onMic();
  };
  // Hero alignment (Dec 9, 2026 sizing fix): browsing → the
  // content is centred in the full-viewport hero. In conversation
  // → top-aligned, so the expanded mascot sits near the top of
  // the viewport and stays visible above the fixed bottom-sheet
  // Genie panel (mobile: bottom 12px, max-height 78vh) instead of
  // being centred behind it.

  const submitText = () => {
    const q = text.trim();
    if (!q) return;
    setText("");
    props.onText(q);
  };

  return (
    <section
      ref={heroRef}
      className="genie-home hero p-4 mb-3 text-center"
      style={{ justifyContent: panelOpen ? "flex-start" : "center" }}
      data-testid="genie-home"
      aria-label={t("genieTitle")}
    >
      <div className="d-flex justify-content-end">
        <div
          className="btn-group btn-group-sm genie-home-lang"
          role="group"
          aria-label={t("language")}
        >
          {(
            [
              { code: "en", native: "English" },
              { code: "te", native: "తెలుగు" },
              { code: "gu", native: "ગુજરાતી" },
            ] as const
          ).map((l) => (
            <button
              key={l.code}
              type="button"
              className={`btn ${lang === l.code ? "btn-light" : "btn-outline-light"}`}
              onClick={() => setLang(l.code)}
              aria-pressed={lang === l.code}
            >
              {l.native}
            </button>
          ))}
        </div>
      </div>

      <div className="genie-hero-row">
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <div
            className={minimized ? "genie-hero-mascot genie-hero-mascot-mini" : "genie-hero-mascot"}
            style={{ width: mascotSize, height: mascotSize }}
            onClick={minimized ? openFromMini : undefined}
            onKeyDown={
              minimized
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openFromMini();
                    }
                  }
                : undefined
            }
            role={minimized ? "button" : undefined}
            tabIndex={minimized ? 0 : undefined}
            aria-label={minimized ? t("genieHomeTalk") : undefined}
            data-testid="genie-hero-mascot"
          >
            {ready && (
              <span className="genie-face-dot" data-testid="genie-ready-dot" title={t("genieResearchReady")} />
            )}
            <Auri state={mapGenieFaceStateToAuri(state)} size={mascotSize} />
          </div>
        </div>

        <div className="genie-hero-copy">
          <h1 className="h4 mb-1">{t("auriGreeting")}</h1>
          <p className="genie-home-sub mb-3">{t("genieHomeSub")}</p>

          <div className="d-flex flex-column align-items-center gap-2">
            <button
              type="button"
              className="btn btn-light btn-lg genie-home-mic"
              onClick={props.onMic}
              data-testid="genie-home-mic"
              aria-label={t("genieHomeTalk")}
            >
              🎙️ {t("genieHomeTalk")}
            </button>
            <div className="genie-home-text input-group">
              <input
                type="text"
                className="form-control"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitText();
                }}
                placeholder={t("genieTextPlaceholder")}
                aria-label={t("genieTextPlaceholder")}
                data-testid="genie-home-text"
              />
              <button
                type="button"
                className="btn btn-outline-light"
                onClick={submitText}
                disabled={!text.trim()}
                data-testid="genie-home-text-send"
              >
                {t("genieTextSend")}
              </button>
            </div>
          </div>

          <div className="genie-home-chips d-flex flex-wrap justify-content-center gap-2 mt-3">
            <button
              type="button"
              className="btn btn-outline-light"
              onClick={() => props.onChip("research")}
              data-testid="genie-chip-research"
            >
              {t("genieChipResearch")}
            </button>
            <button
              type="button"
              className="btn btn-outline-light"
              onClick={() => props.onChip("ask")}
              data-testid="genie-chip-ask"
            >
              {t("genieChipAsk")}
            </button>
            <button
              type="button"
              className="btn btn-outline-light"
              onClick={() => props.onChip("app")}
              data-testid="genie-chip-app"
            >
              {t("genieChipGoToApp")}
            </button>
          </div>
        </div>
      </div>

      {ready && (
        <p className="genie-home-ready mt-3 mb-0" data-testid="genie-home-ready">
          {t("genieResearchReady")}
        </p>
      )}

      <p className="genie-home-note mt-3 mb-1">{t("genieHomeNote")}</p>
      <p className="genie-home-disclaimer mb-0">
        {t("genieHomeDisclaimer")}
        {props.dataAsOf ? ` · ${t("asOf")} ${props.dataAsOf}` : ""}
      </p>
    </section>
  );
}
