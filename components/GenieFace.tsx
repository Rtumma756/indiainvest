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
 * Expand / minimize (Phase 3 redesign, Phase 2): while a conversation
 * is open (`panelOpen`) the mascot sits expanded in the hero at
 * 160px; while browsing (panel closed) it minimizes into a floating
 * assistant (76px, fixed bottom-right, above the Ask Genie fab) —
 * same canvas instance, same GLB, only the wrapper's size/position
 * changes, so there is no reload and no greeting replay. Tapping the
 * minimized assistant opens Genie (same as the mic button).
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
import { useState } from "react";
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

export default function GenieFace(props: {
  state: GenieFaceState;
  /** True while a research turn has finished in-session and is
   *  waiting to be seen — the mascot shows a notification dot.
   *  There is no background job: research runs inside the voice
   *  session only. */
  ready: boolean;
  /** True while the Genie panel is open (in conversation). The
   *  mascot expands in the hero while true and minimizes into a
   *  floating assistant while false (browsing). */
  panelOpen: boolean;
  dataAsOf: string;
  onMic: () => void;
  onChip: (action: GenieChipAction) => void;
  onText: (text: string) => void;
}) {
  const { lang, setLang, t } = useLang();
  const [text, setText] = useState("");
  const { state, ready, panelOpen } = props;
  // Expand / minimize (Phase 3 redesign, Phase 2): browsing
  // (panel closed) → the mascot is a 76px floating assistant,
  // bottom-right above the Ask Genie fab; in conversation (panel
  // open) → the 160px hero figure. One canvas instance either way.
  const minimized = !panelOpen;

  const submitText = () => {
    const q = text.trim();
    if (!q) return;
    setText("");
    props.onText(q);
  };

  return (
    <section
      className="genie-home hero p-4 mb-3 text-center"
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
            onClick={minimized ? props.onMic : undefined}
            onKeyDown={
              minimized
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      props.onMic();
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
            <Auri state={mapGenieFaceStateToAuri(state)} size={minimized ? 76 : 160} />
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
