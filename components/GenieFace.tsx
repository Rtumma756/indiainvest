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
 * Mascot: AURI (components/Auri.tsx), the investment spirit — one
 * Three.js model with states as parameter sets, lazy-loaded, with an
 * animated SVG tier as the fallback (reduced motion / low-end /
 * no-WebGL). The hero state comes from the parent via the `state`
 * prop, mapped GenieFaceState → AuriState in lib/auri.ts. States are
 * driven by the model, not CSS classes; prefers-reduced-motion and
 * the app's reduce-motion toggle use the SVG tier (see Auri.tsx and
 * globals.css).
 *
 * Text input is a deliberate, user-directed exception to the
 * Talk-only rule for this home screen only (brief, Dec 8, 2026):
 * the typed text feeds the SAME Genie pipeline as voice — Live
 * text injection, or answerQuestion() on the browser fallback —
 * and Talk turns stay ephemeral (in-memory only, never persisted).
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useLang } from "./LanguageProvider";
import { mapGenieFaceStateToAuri } from "../lib/auri";
import {
  getAuriDiagLine,
  setAuriDiagLine,
  subscribeAuriDiag,
} from "../lib/auri-diag";

/** AURI loads lazily (ssr: false) so Three.js never touches the
 *  initial bundle; the host component imports three itself, inside
 *  its chunk. While the chunk loads, the mascot slot stays empty
 *  (fixed 160px, no layout shift) — the SVG tier inside
 *  AuriCharacter.tsx covers the loading and fallback states.
 *
 *  Preview diagnostic (Dec 9, 2026): if the chunk import itself
 *  rejects, record it on the diag bus and render nothing for the
 *  mascot — the visible readout in GenieFace below still shows the
 *  failure, so a phone screenshot carries the cause instead of a
 *  blank slot. The branch is Preview-only and never merges. */
const Auri = dynamic(
  () =>
    import("./auri/AuriCharacter").catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      setAuriDiagLine(`AURI chunk=FAILED tier=— ready=0 glb=n/a vis=1 renderer=0 err=${msg.slice(0, 80)}`);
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
  dataAsOf: string;
  onMic: () => void;
  onChip: (action: GenieChipAction) => void;
  onText: (text: string) => void;
}) {
  const { lang, setLang, t } = useLang();
  const [text, setText] = useState("");
  const { state, ready } = props;
  // Preview diagnostic (Dec 9, 2026): visible AURI startup readout —
  // tier / ready / GLB / visibility / renderer / chunk / last error —
  // rendered under the figure in every tier, so a phone screenshot
  // carries the cause. AuriCharacter reports via lib/auri-diag; the
  // bus starts at "chunk=loading" until the chunk reports in.
  const [auriDiag, setAuriDiag] = useState(() => getAuriDiagLine());
  useEffect(() => subscribeAuriDiag(setAuriDiag), []);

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
        {/* Preview diagnostic (Dec 9, 2026): the readout lives in its
            own column-flex wrapper under the fixed 160px mascot box —
            NOT inside it. QA D-1 (fix6): inside the fixed-height box
            the ~63px readout overflowed downward and covered the hero
            greeting at 390px. In flow here, it pushes the copy down
            instead of overlapping it, on mobile and desktop. */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <div className="genie-hero-mascot">
            {ready && (
              <span className="genie-face-dot" data-testid="genie-ready-dot" title={t("genieResearchReady")} />
            )}
            <Auri state={mapGenieFaceStateToAuri(state)} size="hero" />
          </div>
          {/* Preview diagnostic readout (Dec 9, 2026): tiny startup
              line under the figure — tier / ready / GLB / visibility /
              renderer / chunk / last error. Renders in every tier so
              a phone screenshot always shows it. Preview-only. */}
          <div
            data-testid="auri-diag"
            aria-label="AURI diagnostic"
            style={{
              fontSize: 11,
              fontFamily: "monospace",
              lineHeight: 1.35,
              color: "#fff",
              background: "rgba(0,0,0,0.45)",
              padding: "2px 6px",
              borderRadius: 4,
              marginTop: 4,
              maxWidth: 200,
              overflowWrap: "anywhere",
              textAlign: "center",
            }}
          >
            {auriDiag}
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
