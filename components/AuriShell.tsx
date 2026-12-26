"use client";

/**
 * Auri mascot-first shell (Dec 12, 2026).
 *
 * Single-page conversational experience: the landing matches the user's
 * reference mockup exactly (owl on frosted pedestal, ask bar, four pills,
 * floating badge on desktop; on phones the chat bar is pinned to the
 * bottom, chips scroll sideways in one row, and the floating badge is
 * dropped on home — the big owl is already there; the badge returns in
 * conversation/deep states); everything else is hidden behind conversation — queries
 * and pills open dynamic cards inside the same page, never separate
 * navigation. The owl/portrait are photorealistic crops from the mockup
 * itself (public/assets/auri-owl.png, auri-portrait.png) — no SVG/cartoon
 * substitute. The 3D GLB Auri remains in the codebase untouched.
 *
 * Voice: the mic hooks the existing Genie/Talk path (components/Genie.tsx)
 * via onMic — recognition.start() only ever fires from that user gesture,
 * iOS push-to-talk + interim text + plain-language errors live in Genie.
 */

import { useEffect, useRef, useState } from "react";
import { AURI_PILLS, sipFutureValue, type SipParams } from "../lib/auri-intent";
import { useLang } from "./LanguageProvider";

export type AuriMood = "idle" | "listening" | "thinking" | "speaking";

/* ---------------- icons (inline SVG, slate stroke) ---------------- */

const ic = {
  fill: "none", stroke: "currentColor", strokeWidth: 1.7,
  strokeLinecap: "round", strokeLinejoin: "round",
} as const;

export function LogoMark() {
  return (
    <svg width="27" height="27" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M14 2 25 8v12L14 26 3 20V8Z" fill="#0e7c86" opacity="0.92" />
      <path d="M14 2 25 8 14 14 3 8Z" fill="#37b8a5" />
      <path d="M7 17.5 11.5 13l3 2.6L20 10.5" {...ic} stroke="#f5c542" strokeWidth={2.1} />
    </svg>
  );
}
const HistoryIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...ic} aria-hidden="true">
    <path d="M3.5 12a8.5 8.5 0 1 1 2.5 6" /><path d="M3.5 12H7M3.5 12l.6-3.4" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
const BellIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...ic} aria-hidden="true">
    <path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 3h-15Z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" />
  </svg>
);
const ProfileIcon = () => (
  <svg width="23" height="23" viewBox="0 0 24 24" {...ic} aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="10" r="3.2" />
    <path d="M5.8 19.2a7.5 7.5 0 0 1 12.4 0" />
  </svg>
);
const MicIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" {...ic} aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </svg>
);
const ClipIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" {...ic} aria-hidden="true">
    <path d="m20 12.5-8.6 8.6a5.2 5.2 0 0 1-7.4-7.4L12.4 5.3a3.5 3.5 0 0 1 5 5l-8.2 8.2a1.8 1.8 0 0 1-2.5-2.5l7.3-7.3" />
  </svg>
);
const SendIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M4.5 12 20 4.8 14.6 20l-2.7-5.6Z" />
  </svg>
);

/* Transparent owl/portrait: WebP first, PNG fallback (Dec 12 addendum).
   Layered Rive states are planned — see docs/auri-assets-manifest.md;
   nothing here fakes a .riv. */
export function AuriOwlPicture() {
  return (
    <picture>
      <source srcSet="/assets/auri-owl.webp" type="image/webp" />
      <img src="/assets/auri-owl.png" alt="" draggable={false} />
    </picture>
  );
}
export function AuriPortraitPicture() {
  return (
    <picture>
      <source srcSet="/assets/auri-portrait.webp" type="image/webp" />
      <img src="/assets/auri-portrait.png" alt="" draggable={false} />
    </picture>
  );
}

/* ---------------- owl with micro-motion ---------------- */

export function AuriOwl({ mood, size = "hero" }: { mood: AuriMood; size?: "hero" | "mini" }) {
  return (
    <div className={`auri-owl auri-owl-${size} auri-mood-${mood}`} data-testid="auri-owl" aria-hidden="true">
      {mood === "listening" && (<><span className="auri-ring r1" /><span className="auri-ring r2" /></>)}
      <AuriOwlPicture />
      <span className="auri-blink" />
      <span className="auri-shimmer" />
      <span className="auri-owl-shadow" />
    </div>
  );
}

/* ---------------- ask bar ---------------- */

export function AuriAskBar(props: {
  onSubmit: (q: string) => void;
  onMic: () => void;
  listening: boolean;
  interim?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  id?: string;
}) {
  const { t } = useLang();
  const [value, setValue] = useState("");
  const localRef = useRef<HTMLInputElement>(null);
  const ref = props.inputRef ?? localRef;
  useEffect(() => { if (props.autoFocus) ref.current?.focus(); }, [props.autoFocus, ref]);
  const submit = () => {
    const q = value.trim();
    if (!q) return;
    setValue("");
    props.onSubmit(q);
  };
  return (
    <div className="auri-ask-wrap">
      <div className={`auri-ask ${props.listening ? "auri-ask-listening" : ""}`} role="search">
        <button
          type="button" className="auri-ask-mic" onClick={props.onMic}
          aria-label={props.listening ? "Listening — tap to stop" : "Talk to Auri"}
          aria-pressed={props.listening} data-testid="auri-mic"
        >
          <MicIcon />
        </button>
        <input
          ref={ref} id={props.id} className="auri-ask-input" type="text"
          value={props.listening && props.interim ? props.interim : value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          placeholder="Ask about signals, sectors or paper trading..."
          aria-label="Ask Auri about signals, sectors or paper trading"
          data-testid="auri-ask-input" autoComplete="off" enterKeyHint="send"
        />
        <button
          type="button" className="auri-ask-clip" aria-label="Attach (coming soon)"
          title="Attachments are coming soon" data-testid="auri-clip"
          onClick={() => ref.current?.focus()}
        >
          <ClipIcon />
        </button>
        <button
          type="button" className="auri-ask-send" onClick={submit}
          aria-label="Send" data-testid="auri-send" disabled={!value.trim()}
        >
          <SendIcon />
        </button>
      </div>
      {props.listening && (
        <div className="auri-listening-note" role="status">
          {props.interim ? `${t("genieHeard")}: “${props.interim}”` : t("genieListening")}
        </div>
      )}
    </div>
  );
}

/* ---------------- floating badge (State C) ---------------- */

export function AuriFloatingBadge(props: { onClick: () => void; mood: AuriMood; variant?: "landing" | "workspace" }) {
  return (
    <button
      type="button"
      className={`auri-badge auri-badge-${props.variant ?? "workspace"} auri-mood-${props.mood}`}
      onClick={props.onClick} aria-label="Ask Auri" data-testid="auri-floating-badge"
    >
      <span className="auri-badge-portrait">
        <AuriPortraitPicture />
      </span>
      <span className="auri-badge-label">Auri</span>
    </button>
  );
}

/* ---------------- landing (State A — exact vs reference) ---------------- */

export function AuriLanding(props: {
  mood: AuriMood;
  listening: boolean;
  onSubmit: (q: string) => void;
  onMic: () => void;
  onHistory: () => void;
  onBell: () => void;
  onProfile: () => void;
  history: string[];
  alertsCount: number;
  askRef: React.RefObject<HTMLInputElement | null>;
  profileExtra?: React.ReactNode;
}) {
  const [panel, setPanel] = useState<"history" | "bell" | "profile" | null>(null);
  const toggle = (p: typeof panel) => setPanel((cur) => (cur === p ? null : p));
  return (
    <div className="auri-landing" data-testid="auri-landing">
      <header className="auri-header">
        <div className="auri-brand"><LogoMark /><span>IndiaInvest</span></div>
        <div className="auri-header-icons">
          <button type="button" aria-label="History" data-testid="auri-history-btn"
            onClick={() => { toggle("history"); props.onHistory(); }}><HistoryIcon /></button>
          <button type="button" aria-label="Notifications" data-testid="auri-bell-btn"
            onClick={() => { toggle("bell"); props.onBell(); }}>
            <BellIcon />
            {props.alertsCount > 0 && <span className="auri-bell-dot">{props.alertsCount}</span>}
          </button>
          <button type="button" aria-label="Profile" data-testid="auri-profile-btn"
            onClick={() => { toggle("profile"); props.onProfile(); }}><ProfileIcon /></button>
        </div>
        {panel && (
          <div className="auri-header-panel" role="dialog" aria-label={panel}>
            {panel === "history" && (
              props.history.length
                ? props.history.slice(0, 8).map((h, i) => (
                  <button key={i} type="button" className="auri-panel-item"
                    onClick={() => { setPanel(null); props.onSubmit(h); }}>{h}</button>
                ))
                : <p className="auri-panel-empty">Nothing asked yet — try “How is the market today?”</p>
            )}
            {panel === "bell" && (
              <p className="auri-panel-empty">
                {props.alertsCount > 0
                  ? `${props.alertsCount} alert${props.alertsCount === 1 ? "" : "s"} fired — ask Auri “show my watchlist”.`
                  : "No alerts yet. Ask Auri to add a stock to your watchlist."}
              </p>
            )}
            {panel === "profile" && (<>
              <p className="auri-panel-empty">
                Paper trading only — no broker, no live orders. Signals and research,
                never investment advice. Ask Auri “show my portfolio”.
              </p>
              {props.profileExtra}
            </>)}
          </div>
        )}
      </header>

      <main className="auri-landing-main">
        <AuriOwl mood={props.mood} />
        <h1 className="auri-title">Hi, I&rsquo;m <span className="auri-title-accent">Auri.</span></h1>
        <p className="auri-subtitle">Your market-screening companion — signals and paper trading only, never advice.</p>
        {/* Phone: this dock pins to the bottom (chat bar + sideways
            chips). Desktop: static centred column, exact vs reference. */}
        <div className="auri-landing-dock" data-testid="auri-landing-dock">
          <AuriAskBar
            onSubmit={props.onSubmit} onMic={props.onMic}
            listening={props.listening} inputRef={props.askRef} id="auri-ask-landing"
          />
          <div className="auri-pills" role="group" aria-label="Suggestions">
            {AURI_PILLS.map((p) => (
              <button key={p.label} type="button" className="auri-pill"
                data-testid={`auri-pill-${p.label.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => props.onSubmit(p.query)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {/* Premium Batch 2 trust strip (presentation only): every item
            is an existing product truth — signals/research, paper-only,
            never advice, NSE & BSE only. No new claim. */}
        <ul className="auri-trust-strip" aria-label="How IndiaInvest works">
          <li>Beta</li>
          <li>Signals &amp; research</li>
          <li>Paper trading only</li>
          <li>Never investment advice</li>
          <li>NSE &amp; BSE</li>
        </ul>
      </main>

      <AuriFloatingBadge
        variant="landing" mood={props.mood}
        onClick={() => props.askRef.current?.focus()}
      />
    </div>
  );
}

/* ---------------- workspace header (State B) ---------------- */

export function AuriWorkspaceHeader(props: { prompt: string; onHome: () => void; mood: AuriMood }) {
  return (
    <header className="auri-ws-header">
      <button type="button" className="auri-ws-id" onClick={props.onHome}
        aria-label="Back to Auri home" data-testid="auri-ws-home">
        <span className="auri-ws-portrait">
          <AuriPortraitPicture />
        </span>
        <span className="auri-ws-name">Auri <span className="auri-ws-dot">·</span> <span className="auri-ws-sub">Investment intelligence</span></span>
      </button>
      {props.prompt && <div className="auri-prompt-bubble" data-testid="auri-active-prompt">{props.prompt}</div>}
    </header>
  );
}

/* ---------------- SIP / lumpsum simulator card ---------------- */

const inrFmt = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

export function AuriSipCard({ initial }: { initial: SipParams }) {
  const [p, setP] = useState<SipParams>(initial);
  // Follow a new prompt's params, adjusted during render instead of in
  // an effect so the previous prompt's numbers never paint for a frame.
  // Editing the fields does not change `initial`, so edits are kept.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial) {
    setPrevInitial(initial);
    setP(initial);
  }
  const r = sipFutureValue(p);
  const num = (label: string, value: number, set: (n: number) => void, step = 500) => (
    <label className="auri-sip-field">
      <span>{label}</span>
      <input type="number" value={value} step={step} min={0}
        onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))} />
    </label>
  );
  return (
    <section className="auri-card auri-sip" data-testid="auri-sip-card" aria-label="SIP simulator">
      <div className="auri-card-head">
        <h2>{p.mode === "sip" ? "SIP simulator" : "Lumpsum simulator"}</h2>
        <div className="auri-sip-toggle" role="group" aria-label="Mode">
          {(["sip", "lumpsum"] as const).map((m) => (
            <button key={m} type="button" className={p.mode === m ? "active" : ""}
              onClick={() => setP({ ...p, mode: m })}>{m === "sip" ? "SIP" : "Lumpsum"}</button>
          ))}
        </div>
      </div>
      <div className="auri-sip-grid">
        {num(p.mode === "sip" ? "Monthly amount (₹)" : "One-time amount (₹)", p.amount, (n) => setP({ ...p, amount: n }))}
        {num("Years", p.years, (n) => setP({ ...p, years: Math.min(40, n) }), 1)}
        {num("Assumed return (% / year)", p.annualRatePct, (n) => setP({ ...p, annualRatePct: Math.min(30, n) }), 0.5)}
      </div>
      <div className="auri-sip-results">
        <div><span>Invested</span><strong>{inrFmt(r.invested)}</strong></div>
        <div><span>Hypothetical value</span><strong>{inrFmt(r.value)}</strong></div>
        <div><span>Hypothetical gain</span><strong>{inrFmt(r.gain)}</strong></div>
      </div>
      <p className="auri-card-note">
        Hypothetical illustration on your inputs at an assumed {p.annualRatePct}% a year —
        not a promise, projection of any product, or investment advice. Markets fall as well as rise.
      </p>
    </section>
  );
}

/* ---------------- confirmation card (mutation gate) ---------------- */

export function AuriConfirmCard(props: {
  title: string;
  lines: string[];
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="auri-confirm-backdrop" role="presentation">
      <section className="auri-card auri-confirm" role="alertdialog" aria-modal="true"
        aria-label={props.title} data-testid="auri-confirm-card">
        <div className="auri-confirm-id">
          <span className="auri-ws-portrait">
            <AuriPortraitPicture />
          </span>
          <h2>{props.title}</h2>
        </div>
        {props.lines.map((l, i) => <p key={i} className="auri-confirm-line">{l}</p>)}
        <div className="auri-confirm-actions">
          <button type="button" className="auri-btn-ghost" onClick={props.onCancel}
            data-testid="auri-confirm-cancel">Cancel</button>
          <button type="button" className="auri-btn-primary" onClick={props.onConfirm}
            data-testid="auri-confirm-ok">{props.confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}
