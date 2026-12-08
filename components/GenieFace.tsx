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
 * Mascot: the existing Genie lamp (components/Genie.tsx GenieLamp)
 * given a face — same green/amber palette as the landing hero
 * (.hero gradient), friendly and professional, not childish.
 * States are CSS classes; prefers-reduced-motion and the app's
 * reduce-motion toggle turn every animation off (see globals.css).
 *
 * Text input is a deliberate, user-directed exception to the
 * Talk-only rule for this home screen only (brief, Dec 8, 2026):
 * the typed text feeds the SAME Genie pipeline as voice — Live
 * text injection, or answerQuestion() on the browser fallback —
 * and Talk turns stay ephemeral (in-memory only, never persisted).
 */
import { useState } from "react";
import { useLang } from "./LanguageProvider";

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
  dataAsOf: string;
  onMic: () => void;
  onChip: (action: GenieChipAction) => void;
  onText: (text: string) => void;
}) {
  const { lang, setLang, t } = useLang();
  const [text, setText] = useState("");
  const { state, ready } = props;

  const submitText = () => {
    const q = text.trim();
    if (!q) return;
    setText("");
    props.onText(q);
  };

  const faceClass =
    state === "listening"
      ? "genie-face-listening"
      : state === "thinking"
        ? "genie-face-thinking"
        : state === "speaking"
          ? "genie-face-speaking"
          : state === "denied"
            ? "genie-face-denied"
            : "genie-face-idle";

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

      <div className={`genie-face ${faceClass}`} role="img" aria-label={t("genieTitle")}>
        {ready && (
          <span className="genie-face-dot" data-testid="genie-ready-dot" title={t("genieResearchReady")} />
        )}
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {/* Lamp body — the existing Genie lamp, enlarged. */}
          <path
            d="M30 78c-7.5 0-12.5 5-12.5 11 0 4.5 3 8 7 9.5C28.5 101.5 35 103 45 103h37.5c14 0 22.5-8 22.5-18 0-9.5-8-16-18-16-1.5-11.5-8-21.5-17.5-27 .3-1 .5-2 .5-3.5C69.5 29 64 24 58.5 24S47.5 29 47.5 38.5c0 1.5.2 2.5.5 3.5C38.5 47.5 32 66.5 30 78Z"
            fill="#ffffff"
          />
          {/* Face: eyes that blink, a calm smile. */}
          <g className="genie-face-eyes" fill="#14532d">
            <ellipse cx="48" cy="72" rx="4.5" ry="5.5" />
            <ellipse cx="70" cy="72" rx="4.5" ry="5.5" />
          </g>
          <path
            className="genie-face-mouth"
            d="M50 84 Q59 91 68 84"
            stroke="#14532d"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          {/* Wisp — the lamp's steam, amber like the hero gradient. */}
          <path
            className="genie-face-wisp"
            d="M67 18c4-2 8.5-3 12.5-2M77 27c3 1.5 5 4.5 5.5 8"
            stroke="#f59e0b"
            strokeWidth="3.5"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
        {state === "listening" && (
          <span className="genie-face-ring" aria-hidden="true" />
        )}
        {state === "thinking" && (
          <span className="genie-face-orbit" aria-hidden="true" />
        )}
      </div>

      <h1 className="h4 mb-1">{t("genieHomeGreeting")}</h1>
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
