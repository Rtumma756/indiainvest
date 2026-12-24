"use client";

/**
 * IndiaInvest Genie — TALK ONLY (voice, no typing), since Nov 29, 2026
 * by the user's direction: "Genie is TALK ONLY — voice, no typing —
 * in every app."
 *
 * One mode: a live call. The panel opens straight into Talk. Continuous
 * recognition with interim results; the user's turn ends on ~1.8s of
 * silence after speech started, then Genie answers out loud (the reply
 * is also shown as text) and listening resumes. While Genie speaks,
 * recognition is PAUSED — it never listens to its own voice. Chrome
 * ends recognition on its own (~60s / onend), so Talk auto-restarts
 * listening while active. Errors show a short friendly note and retry
 * instead of dying silently. One big "End" button hangs up: cancels
 * speech, aborts recognition, ends the session and closes the panel.
 *
 * Voice is Gemini Live first (lib/genie-live.ts, free tier, ephemeral
 * token from /api/genie-live-token — the key never reaches the
 * browser), falling back to the Web Speech API when Live is not set
 * up, busy, or fails — and the panel always says which path is active,
 * in plain words. There is NO typing fallback inside this panel: the
 * home screen's text input (Dec 8, 2026, user-directed exception)
 * lives in components/GenieFace.tsx and feeds the same pipeline from
 * outside the panel (textRequest prop → Live sendText / browser
 * answerQuestion), so Talk itself stays voice-first and ephemeral.
 * A typed question shows at once as a pending user message and is
 * never dropped silently: if Live is out (no key, mic denied,
 * unsupported) it falls back to the browser answer, which needs no
 * mic; if delivery ultimately fails the panel says so with a retry.
 *
 * Talk is ephemeral: turns live in memory only for the session and
 * are wiped when it ends (End button, 60s idle auto-end, mic-denied
 * end, panel close) — nothing is ever written to storage, so one
 * person's Talk conversation can never be read back by the next
 * person on this device. A language toggle drops the old-language
 * turn entirely and restarts the Live session fresh in the new
 * language.
 *
 * Grounding: the Live session is seeded with the app's live snapshot
 * (market, top signals, Today's Market Summary, today's key news, sectors,
 * backtests, paper balance) and the model has tools — getFundamentals,
 * getComparison, screenStocks, getSector, getPaperPortfolio, getNews,
 * getMarketSnapshot — all reading the app's live data. It answers
 * most trader questions from those, never invents numbers, signals
 * only, never a buy/sell recommendation. Research mode (Phase 4)
 * adds the research sections to the snapshot (portfolio risk, holding
 * health, theses, watchlists, fired alerts) and three more tools —
 * getCompanyHealth, getPortfolioRisk, getThesisStatus — and the
 * browser-Talk path answers the same questions from live app state.
 *
 * Real voice quality can only be confirmed on the user's own phone.
 */
import { useEffect, useRef, useState } from "react";
import { useLang } from "./LanguageProvider";
import {
  answerQuestion,
  buildComparisonData,
  buildLiveSnapshot,
  buildLiveSystemInstruction,
  detectLang,
  executeCompanyHealth,
  executeMarketSnapshot,
  executePaperPortfolio,
  executePortfolioRisk,
  executeScreenStocks,
  executeSector,
  executeThesisStatus,
  findStock,
  findUniverseStock,
  formatFundamentals,
  stockTechnicals,
  type GenieContext,
} from "../lib/genie";
import {
  fetchFundamentalsCached,
  listCachedFundamentals,
} from "../lib/fundamentals-client";
import { fetchMarketNewsCached } from "../lib/market-news-client";
import type { MarketNewsResult } from "../lib/market-news";
import { hasVoiceFor, pickVoice, speechLang } from "../lib/voice";
import { toSpeakableChunks } from "../lib/speakable";
import { playPcmAudio } from "../lib/audio-playback";
import { emitAuriEvent } from "../lib/auri-events";
import {
  GenieLiveSession,
  liveTools,
  type LiveFailureKind,
  type LiveVoiceState,
} from "../lib/genie-live";
import { LANGS, translate, type Lang } from "../lib/i18n";
import {
  gestureExpiryNote,
  isIOSWebKit,
  isSessionCurrent,
  logVoiceDiag,
  mapRecognitionError,
  primeMic,
  RECOGNITION_WATCHDOG_MS,
  restartAction,
  userActivationActive,
  type PrimeMicResult,
} from "../lib/genie-voice";
import {
  deriveAnswerLinks,
  summarizeReply,
  type AnswerLink,
  type AnswerLinkView,
} from "../lib/genie-links";

/** Mascot state mirrored to the Genie-first home hero (Dec 8, 2026).
 *  The hero is a face only — Genie itself still owns every state. */
export type GenieFaceState =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "ready"
  | "denied";

/** Pre-redesign chat keys — nothing is persisted any more (Talk is
 * ephemeral), so any stored chat from the old Type mode is deleted on
 * first load and never read again. */
const STORAGE_KEY = "indiainvest-genie-chat-v2";
const LEGACY_STORAGE_KEY = "indiainvest-genie-chat";
const MAX_MESSAGES = 50;
/** Silence after speech started that ends the user's turn in Talk mode. */
const SILENCE_MS = 1800;
/** Delay before restarting recognition after it ends on its own. */
const RESTART_MS = 400;
/** Consecutive recognition errors before auto-retry stops (tap the circle to retry). */
const MAX_AUTO_RETRIES = 3;
/** Typed-question delivery (Dec 8, 2026 fix): retry cadence, how long
 *  to wait for a Live session to appear before answering from the
 *  browser fallback instead, and how long a live session may hold a
 *  question unsent before the panel admits failure with a retry. */
const TEXT_RETRY_MS = 500;
const TEXT_NO_SESSION_FALLBACK_MS = 10000;
const TEXT_LIVE_STUCK_MS = 60000;
/** How long the browser fallback waits for the dashboard data load
 *  to settle before answering from whatever data exists (see
 *  deliverPendingText). The load takes ~15–20 s; a stock question
 *  answered from an empty universe would be a generic explainer
 *  instead of the stock's score. */
const TEXT_DATA_WAIT_MS = 25000;
/** Longer bound for a question naming one stock whose data hasn't
 *  arrived yet: its figures are the answer, and the batch carrying
 *  it can trail the rest of the load. Only while the named stock is
 *  still missing and the load is still running — a hung load still
 *  answers at this cap (labelled unavailable by answerQuestion when
 *  the stock never arrives). */
const TEXT_STOCK_DATA_WAIT_MS = 45000;

interface Msg {
  id: number;
  role: "user" | "genie";
  text: string;
  lang: Lang;
  /** Talk turn — in-memory only for the session, never persisted. */
  talk?: boolean;
  /** Typed home-screen question not yet delivered into the pipeline
   *  (Dec 8, 2026 fix): shown at once with a "Sending…" state so a
   *  slow Live connect can never make the question vanish. Cleared
   *  when delivery is confirmed. */
  pending?: boolean;
  /** Delivery ultimately failed (see textError): the question stays
   *  visible with a retry instead of being dropped silently. */
  failed?: boolean;
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string; isFinal: boolean }>>;
}

type RecognitionCtor = new () => RecognitionLike;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/* iOS WebKit detection, error mapping, mic priming, the 15s
 * silent-hang watchdog and diagnostics live in lib/genie-voice.ts
 * (Dec 20, 2026 audit vs the standing iOS voice rules): iOS Talk is
 * push-to-talk, recognition.start() only from a user gesture, a
 * timer-restart refusal is never reported as a blocked mic. */

/**
 * Voices load async — on iOS getVoices() is often empty on the first
 * call, so a reply must not conclude "no voice for this language"
 * until voiceschanged has had a chance to deliver the list.
 */
function getVoicesReady(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !window.speechSynthesis) return Promise.resolve([]);
  const have = window.speechSynthesis.getVoices();
  if (have.length) return Promise.resolve(have);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    const onChange = () => finish();
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    setTimeout(finish, 1500);
  });
}

function GenieLamp() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 15c-1.5 0-2.5 1-2.5 2.2 0 .9.6 1.6 1.4 1.9C5.7 19.7 7 20 9 20h7.5c2.8 0 4.5-1.6 4.5-3.6 0-1.9-1.6-3.2-3.6-3.2-.3-2.3-1.6-4.3-3.5-5.4.3-.5.5-1.1.5-1.8 0-1.7-1.3-3-3-3s-3 1.3-3 3c0 .6.2 1.2.5 1.7C7.3 9.4 6.3 12 6 15Z"
        fill="currentColor"
      />
      <path d="M13.5 3.5c.8-.4 1.7-.6 2.5-.4M15.5 5.5c.6.3 1 .9 1.1 1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** Which voice path is actually talking right now. Shown in the Talk
 * screen in plain words, so the user always knows what he is talking
 * to: "live" = Gemini Live, "browser" = the device voice. */
type VoicePath = "live" | "browser";

/** Keys for the Talk state messages. The note is stored as a key, never as
 * a rendered string — it is re-derived from the current language on every
 * render, so switching language mid-Talk re-translates it instead of
 * leaving the old language behind. */
type TalkNoteKey =
  | "micDenied"
  | "gestureExpired"
  | "dictationOff"
  | "langNotSupported"
  | "retry"
  | "stopped"
  | "unsupported"
  | "cloudVoiceUnavailable"
  | "fallbackNoKey"
  | "fallbackRateLimited"
  | "fallbackFailed"
  | "network"
  | "micUnavailable"
  | "fallbackTapMic";
const TALK_NOTE_KEYS: Record<TalkNoteKey, string> = {
  micDenied: "genieMicDenied",
  gestureExpired: "genieGestureExpired",
  dictationOff: "genieDictationOff",
  langNotSupported: "genieLangNotSupported",
  retry: "genieTalkRetry",
  stopped: "genieTalkStopped",
  unsupported: "genieTalkUnsupported",
  cloudVoiceUnavailable: "genieCloudVoiceUnavailable",
  fallbackNoKey: "genieLiveFallbackNoKey",
  fallbackRateLimited: "genieLiveFallbackRateLimited",
  fallbackFailed: "genieLiveFallbackFailed",
  network: "genieNetworkError",
  micUnavailable: "genieMicUnavailable",
  fallbackTapMic: "genieFallbackTapMic",
};

/** Native name of a language, for the "{lang}" slot in the no-voice note. */
function nativeLangName(code: Lang): string {
  return code === "te" ? "తెలుగు" : code === "gu" ? "ગુજરાતી" : "English";
}

export default function Genie({ ctx, onOpenChange, researchRequest, openRequest, closeRequest, textRequest, readyDot, onStateChange, onNavigate, onResearchReady }: {
  ctx: GenieContext;
  onOpenChange?: (open: boolean) => void;
  /** Bumped by the parent (AI Research screen) to open Genie straight
   *  into research mode. Talk-only is unchanged — this only picks the
   *  mode the voice session starts in. */
  researchRequest?: number;
  /** Bumped by the Genie-first home hero (Dec 8, 2026) to open the
   *  panel — the hero mic button. Same open path as the FAB. */
  openRequest?: number;
  /** Bumped by the parent when a link card is tapped, so the panel
   *  closes and the destination screen is visible. */
  closeRequest?: number;
  /** Typed question from the home hero's text input (Dec 8, 2026) —
   *  a user-directed exception to Talk-only for the home screen
   *  only. Feeds the same pipeline as voice: Live sendText when a
   *  Live session is up, the browser answerQuestion() path once Live
   *  has definitively failed (no key / mic denied / unsupported) or
   *  no session appears in time. The question shows at once as a
   *  pending user message and is retried until one path takes it —
   *  never answered twice, never dropped silently (see
   *  deliverPendingText). Talk stays ephemeral. */
  textRequest?: { text: string; tick: number } | null;
  /** Research-done dot (in-memory boolean only — no Talk text is
   *  ever persisted): shown on the FAB while a research turn's
   *  answer waits to be seen. Cleared by the parent on open. */
  readyDot?: boolean;
  /** Mirror of the Talk state for the home hero mascot. */
  onStateChange?: (state: GenieFaceState) => void;
  /** A link card was tapped: navigate to an existing screen
   *  (view + optional stock symbol); the parent closes the panel. */
  onNavigate?: (view: AnswerLinkView, symbol?: string) => void;
  /** A research-mode turn finished — parent shows the dot. */
  onResearchReady?: () => void;
}) {
  const { lang, setLang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  /** Research mode (Phase 4): the Live snapshot gains the research
   *  sections (portfolio risk, holding health, theses, watchlists,
   *  fired alerts) and the model gets the research tools. The offline
   *  Talk path answers the same questions from live app state. */
  const [researchMode, setResearchMode] = useState(false);
  const researchModeRef = useRef(false);
  /** Talk turns for the CURRENT session only — in-memory, never
   * persisted. Talk is ephemeral: when the session ends (End button,
   * idle auto-end, mic-denied end, panel close, unmount) this list is
   * wiped, so a Talk conversation can never be read back by the next
   * person who opens Genie on this device. */
  const [talkMessages, setTalkMessages] = useState<Msg[]>([]);
  /** Answer link cards for the last finished turn (in-memory only,
   *  like the Talk turns — wiped when the session ends). Derived
   *  from the turn's text + the app's loaded stocks, never from a
   *  model invention: a card only points at an existing screen. */
  const [answerLinks, setAnswerLinks] = useState<AnswerLink[]>([]);
  const [answerSource, setAnswerSource] = useState<"app" | "general">("app");
  /** Condensed 2–3-line summary of the last finished reply, shown on
   *  the answer card (Dec 8, 2026 fix — the full reply stays above
   *  it). In-memory only, like the turns themselves. */
  const [answerSummary, setAnswerSummary] = useState("");
  /** A typed question whose delivery ultimately failed: shown with a
   *  retry button instead of being dropped silently. */
  const [textError, setTextError] = useState<{ msgId: number; text: string } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [talkUnsupported, setTalkUnsupported] = useState(false);
  // `lang` records which language a no-voice note is about (the reply
  // language), so the "{lang}" slot still names the right language after
  // a switch. All other keys need no extra data.
  const [talkNote, setTalkNote] = useState<{ key: TalkNoteKey; lang?: Lang } | null>(null);
  const [micDenied, setMicDenied] = useState(false);
  const [langUnsupported, setLangUnsupported] = useState(false);
  const [voicePath, setVoicePath] = useState<VoicePath>("live");
  const [liveFreeExpanded, setLiveFreeExpanded] = useState(false);
  /** Live is configured (server key present), from a lightweight GET
   * on Talk entry that mints no token. The free-tier note shows
   * whenever this is true in Talk — even before mic permission is
   * granted, and even after a fallback to the browser voice. */
  const [liveConfigured, setLiveConfigured] = useState(false);
  /** Text-only answer mode (QA M2, Dec 12, 2026): a TYPED question
   *  must never auto-open the mic. When a typed request arrives with
   *  no voice session running, the panel opens text-only — the reply
   *  is written, not spoken, nothing listens, and recognition/Live
   *  start only when the user taps the mic circle (the iOS gesture
   *  rule: recognition.start() only from a user gesture). A typed
   *  question during a mic-initiated session keeps the old path. */
  const [textOnly, setTextOnly] = useState(false);
  const textOnlyRef = useRef(false);
  function setTextOnlyMode(v: boolean) {
    textOnlyRef.current = v;
    setTextOnly(v);
  }

  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const langRef = useRef(lang);
  langRef.current = lang;
  const liveSessionRef = useRef<GenieLiveSession | null>(null);
  /** AURI event feed (Phase 2, design doc §2): two refs only, no
   *  business logic. `auriSessionOpenedRef` marks that this session
   *  already emitted `session.opened` (startLiveTalk emits for Live;
   *  the first browser startListening() emits for the browser path).
   *  `auriLiveSpeakingRef` tracks the Live speaking edge so
   *  `model-speech.started/ended` fire exactly on transitions.
   *  `auriEndReasonRef` lets onIdleEnd report the real end reason
   *  through endTalk() without changing its signature. */
  const auriSessionOpenedRef = useRef(false);
  const auriLiveSpeakingRef = useRef(false);
  const auriEndReasonRef = useRef<"user" | "idle" | null>(null);
  /** Which Talk engine is in use: "live" while a Live session is being
   * attempted or is running, "browser" after a Live fallback. The
   * mic-circle retry follows it — Live retries the Live session,
   * browser restarts recognition. */
  const talkEngineRef = useRef<"live" | "browser" | null>(null);
  /** Stop function for a cloud-TTS (Hear reply) playback in progress. */
  const cloudAudioStopRef = useRef<(() => void) | null>(null);
  /** Accumulated Live transcripts for the current turn — flushed to the
   * chat as messages when the model finishes the turn (or on End). */
  const liveUserTextRef = useRef("");
  const liveModelTextRef = useRef("");
  /** Last snapshot pushed to the Live session, so dashboard refreshes
   * only push when the data actually changed. */
  const lastSnapshotRef = useRef("");
  /** Latest fetched market news (for the snapshot). The dashboard
   * fetches the same feed through the same module-level cache. */
  const newsRef = useRef<{ data: MarketNewsResult | null; state: "loading" | "ready" | "unavailable" }>({
    data: null,
    state: "loading",
  });
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakTokenRef = useRef(0);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 15s silent-hang watchdog for one recognition pass (iOS rule). */
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True while an iOS mic-prime + recognition start is in flight,
   *  so a double tap cannot start two passes. */
  const startingRef = useRef(false);
  /** Generation of the in-flight mic prime (see sessionGenRef): a
   *  stale prime resolving must not clear a newer prime's flag. */
  const startingGenRef = useRef(0);
  /** Whether the current recognition pass was started from a user
   *  tap — decides how a not-allowed error is reported on iOS. */
  const startFromGestureRef = useRef(false);
  /** How the mic prime before the current pass went, and how long it
   *  took — distinguishes iOS gesture-expiry (slow Allow, permission
   *  granted, start() refused) from a true mic denial. */
  const primeResultRef = useRef<PrimeMicResult | undefined>(undefined);
  const primeElapsedRef = useRef<number | undefined>(undefined);
  /** Talk session generation (QA HIGH, Dec 20 fix round): bumped by
   *  End/close (stopAll), entering Talk, and language switch. Every
   *  async voice start captures it and re-checks isSessionCurrent
   *  before starting the mic/Live/playback, so nothing can start
   *  after End/close — or into a newer session. */
  const sessionGenRef = useRef(0);
  /** A no-connection note is showing: restart/onend/resume paths on
   *  iOS must preserve it instead of replacing it with "tap the mic"
   *  (airplane mode). Cleared by the next deliberate mic tap, a pass
   *  actually starting, a finished turn, entering Talk, or End. */
  const networkNoteRef = useRef(false);
  const finalRef = useRef("");
  const interimRef = useRef("");
  const heardRef = useRef(false);
  const finalizingRef = useRef(false);
  const speakingRef = useRef(false);
  const micDeniedRef = useRef(false);
  const langUnsupportedRef = useRef(false);
  /** Mirror of talkUnsupported for use inside recognition callbacks
   * (state reads stale there). Set wherever setTalkUnsupported is. */
  const talkUnsupportedRef = useRef(false);
  const errCountRef = useRef(0);
  /** Consecutive gesture-expiry ("tap again") refusals. NOT reset
   * by a mic tap — that would defeat the cap: if Dictation is off,
   * every tap refuses the same way and tap-again would loop
   * forever. Reset by heard speech, entering Talk, End/close, or
   * a language switch; past the cap the note becomes Dictation /
   * mic settings guidance (lib/genie-voice gestureExpiryNote). */
  const gestureCountRef = useRef(0);
  /** The no-voice note is sticky: it must survive the listening resume
   * that follows a text-only reply, and clear only on the next finished
   * turn, entering Talk, or End. (Without this, startListening cleared
   * it the moment it was set and the user never saw it.) */
  const stickyNoteRef = useRef(false);
  /** Which standing fallback notice applies this session (Live failed,
   * Talk is on the browser voice), if any. A transient note (e.g. the
   * language-not-supported note) may cover it for a while, but the
   * fallback notice comes back when that detour ends — it is the
   * session's standing explanation for why Talk fell back, sticky
   * until the next finished turn. Set in handleLiveFailure, cleared
   * in enterTalk. */
  const liveFallbackRef = useRef<TalkNoteKey | null>(null);
  const idRef = useRef(1);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Warm the TTS voice list (client-only; keeps the server prerender
  // and the first client render in agreement).
  useEffect(() => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      const onVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener("voiceschanged", onVoices);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
    }
    return undefined;
  }, []);

  // Talk is ephemeral and nothing is persisted any more: delete any
  // chat stored by the old Type mode so it can never be read back.
  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      /* storage unavailable — nothing to clean */
    }
  }, []);

  // Dashboard data refreshed mid-conversation (Live Talk): push the
  // new snapshot into the session — only when the data actually
  // changed, so a re-render never spams the model.
  useEffect(() => {
    const live = liveSessionRef.current;
    if (!live) return;
    const snapshot = buildLiveSnapshot(ctx, langRef.current, newsRef.current.data, newsRef.current.state, researchModeRef.current);
    if (snapshot !== lastSnapshotRef.current) {
      lastSnapshotRef.current = snapshot;
      live.pushSnapshot(snapshot);
    }
  }, [ctx]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [talkMessages, thinking, liveTranscript]);

  // Stop everything on unmount.
  useEffect(() => () => stopAll(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mirror of `open` for the research-request effect (the effect only
  // runs when the request counter changes, so it must not read a stale
  // closure).
  const openRef = useRef(false);
  useEffect(() => { openRef.current = open; }, [open]);

  /** True only while the captured session is still the live one and
   *  the panel is open — the guard every async voice start checks. */
  function sessionCurrent(generation: number): boolean {
    return isSessionCurrent(generation, sessionGenRef.current, openRef.current);
  }

  // The AI Research screen asks Genie to open in research mode: set
  // the mode first (the session seeds from it), then open — or restart
  // the live session if the panel is already open.
  const prevResearchReq = useRef(0);
  useEffect(() => {
    if (!researchRequest || researchRequest === prevResearchReq.current) return;
    prevResearchReq.current = researchRequest;
    researchModeRef.current = true;
    setResearchMode(true);
    if (!openRef.current) {
      openPanel();
    } else if (liveSessionRef.current) {
      stopAll();
      enterTalk();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [researchRequest]);

  // The Genie-first home hero asks Genie to open (mic button / chips)
  // — same open path as the FAB, no session logic touched.
  const prevOpenReq = useRef(0);
  useEffect(() => {
    if (!openRequest || openRequest === prevOpenReq.current) return;
    prevOpenReq.current = openRequest;
    if (!openRef.current) openPanel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  // A link card was tapped: close the panel so the destination
  // screen (navigated by the parent) is visible.
  const prevCloseReq = useRef(0);
  useEffect(() => {
    if (!closeRequest || closeRequest === prevCloseReq.current) return;
    prevCloseReq.current = closeRequest;
    if (openRef.current) closePanel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeRequest]);

  // Typed question from the home hero (Dec 8, 2026 — the
  // user-directed Talk-only exception for the home screen). The
  // panel opens first, then the text is delivered into the same
  // pipeline voice uses: Live sendText when a Live session is up,
  // the browser answerQuestion() path once Talk has fallen back.
  // Delivery retries briefly because the Live session starts async
  // after openPanel(); a text is never answered twice.
  const prevTextTick = useRef(0);
  const textRetryRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** Live has definitively failed this session (any kind: no key,
   *  rate-limited, unavailable, mic-denied, unsupported) — set in
   *  handleLiveFailure, cleared when a fresh session is attempted.
   *  A typed question must not wait on a dead Live path. */
  const liveFailedRef = useRef(false);
  /** Typed questions owed an answer, in order. Each is already shown
   *  as a pending user message; the delivery loop takes the head until
   *  it is delivered (Live sendText or the browser fallback) or the
   *  stuck timer admits failure with a visible retry. */
  const pendingTextsRef = useRef<Array<{ text: string; msgId: number; enqueuedAt: number }>>([]);

  /** Mark a pending user message delivered — its "Sending…" state
   *  clears. The question itself stays visible. */
  function markTextDelivered(msgId: number) {
    setTalkMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, pending: false } : m)));
  }

  /** Deliver one queued question through the browser fallback
   *  (rule-based answerQuestion — needs no mic, no Live session, no
   *  recognition). The reply is spoken the same way, and the answer
   *  card (source + summary + links) is derived the same way. */
  function deliverTextViaBrowser(item: { text: string; msgId: number }) {
    markTextDelivered(item.msgId);
    pendingTextsRef.current = pendingTextsRef.current.filter((p) => p.msgId !== item.msgId);
    setTextError((prev) => (prev?.msgId === item.msgId ? null : prev));
    // Text-only (typed, no mic tap): written answer only — no TTS,
    // and answer() therefore never resumes listening after it.
    answer(item.text, !textOnlyRef.current);
  }

  /** One delivery tick for the head of the queue. Live first when a
   *  session is up; the browser fallback the moment Live has
   *  definitively failed, or when no session has appeared within the
   *  window (a slow connect must not starve the question) — held
   *  briefly while the dashboard data is still loading, so the
   *  fallback answers from real figures instead of an empty universe;
   *  a visible error + retry if a live session holds the question
   *  unsent past the stuck timer. Never a silent drop. */
  function deliverPendingText() {
    const item = pendingTextsRef.current[0];
    if (!item) {
      if (textRetryRef.current) {
        clearInterval(textRetryRef.current);
        textRetryRef.current = null;
      }
      return;
    }
    const live = liveSessionRef.current;
    if (live && live.sendText(item.text)) {
      markTextDelivered(item.msgId);
      pendingTextsRef.current = pendingTextsRef.current.filter((p) => p.msgId !== item.msgId);
      setTextError((prev) => (prev?.msgId === item.msgId ? null : prev));
      return;
    }
    const age = Date.now() - item.enqueuedAt;
    // A browser answer is only as good as the data behind it: while
    // the dashboard is still loading, a stock question would answer
    // from an empty universe — a generic explainer instead of the
    // stock's score — and a signals question from an empty list.
    // Hold the fallback until the load settles, bounded so a hung
    // load still answers. (Live delivery is unaffected: the model has
    // tools that read live state when they run.) The pending state
    // keeps the wait visible. A question naming one stock waits
    // longer for that stock while it is still missing — its figures
    // are the answer, and its batch can trail the rest of the load.
    // Once the named stock has arrived, the normal bound applies.
    const namedStock = findUniverseStock(item.text);
    const namedStockMissing =
      namedStock !== null && !ctxRef.current.stocks.some((s) => s.symbol === namedStock.symbol);
    const waitMs = namedStockMissing ? TEXT_STOCK_DATA_WAIT_MS : TEXT_DATA_WAIT_MS;
    const waitingForData = ctxRef.current.loading && age < waitMs;
    if (textOnlyRef.current) {
      // Typed question, no mic tap (QA M2): answer in text from the
      // browser path once data settles. No Live session is started,
      // no recognition, no mic — ever — on this path.
      if (waitingForData) return;
      deliverTextViaBrowser(item);
      return;
    }
    if (liveFailedRef.current || talkEngineRef.current === "browser") {
      if (waitingForData) return;
      deliverTextViaBrowser(item);
      return;
    }
    if (!live && age >= TEXT_NO_SESSION_FALLBACK_MS) {
      if (waitingForData) return;
      // No Live session after 10 s (still connecting, token slow, or
      // the session died without a failure callback): answer from the
      // browser rather than let the question starve. The Live session
      // stays up for voice if it connects later — the question is
      // already answered, so it is never sent twice.
      deliverTextViaBrowser(item);
      return;
    }
    if (live && age >= TEXT_LIVE_STUCK_MS) {
      // A live session exists but has held the question unsent for a
      // full minute (e.g. stuck speaking): admit it visibly. The
      // question stays on screen; retry re-attempts delivery.
      if (textRetryRef.current) {
        clearInterval(textRetryRef.current);
        textRetryRef.current = null;
      }
      setTalkMessages((prev) => prev.map((m) => (m.id === item.msgId ? { ...m, pending: false, failed: true } : m)));
      setTextError({ msgId: item.msgId, text: item.text });
    }
    // Otherwise Live is still connecting, or the model is speaking —
    // keep waiting; the next tick retries.
  }

  function startTextDeliveryLoop() {
    if (textRetryRef.current) return;
    textRetryRef.current = setInterval(deliverPendingText, TEXT_RETRY_MS);
  }

  /** Retry a failed typed question (error-block button): the question
   *  is already on screen, so re-queue it and run the delivery loop
   *  again — Live first, browser fallback if Live is out. */
  function retryTextDelivery() {
    if (!textError) return;
    const { msgId, text } = textError;
    setTextError(null);
    setTalkMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, pending: true, failed: false } : m)));
    pendingTextsRef.current = pendingTextsRef.current.filter((p) => p.msgId !== msgId);
    pendingTextsRef.current.unshift({ text, msgId, enqueuedAt: Date.now() });
    startTextDeliveryLoop();
  }

  /** Suggestion chip (voice sheet): sends its prompt into the SAME
   * pipeline as a typed question — pending user message, delivery
   * loop, Live sendText first, browser answer fallback. No new
   * audio/mic behaviour: tapping a chip never starts the mic. */
  function sendChipPrompt(prompt: string) {
    const msgId = pushTalkMsg("user", prompt, detectLang(prompt, langRef.current), { pending: true });
    pendingTextsRef.current.push({ text: prompt, msgId, enqueuedAt: Date.now() });
    startTextDeliveryLoop();
    deliverPendingText();
  }

  useEffect(() => {
    if (!textRequest || textRequest.tick === prevTextTick.current) return;
    prevTextTick.current = textRequest.tick;
    if (!openRef.current) {
      // Typed ≠ mic tap (QA M2): open text-only, never Listening.
      openPanel({ textOnly: true });
    } else if (!liveSessionRef.current && !recognitionRef.current && !talkEngineRef.current) {
      setTextOnlyMode(true);
    }
    // Show the question at once, as a pending user message — it stays
    // visible until the turn finishes, so a slow Live connect (or a
    // dead one) can never make it vanish. Delivery runs in the loop:
    // Live sendText first, browser answerQuestion fallback. A text is
    // never answered twice: it leaves the queue the moment one path
    // takes it.
    const msgId = pushTalkMsg("user", textRequest.text, detectLang(textRequest.text, langRef.current), { pending: true });
    pendingTextsRef.current.push({ text: textRequest.text, msgId, enqueuedAt: Date.now() });
    startTextDeliveryLoop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textRequest]);

  // Mirror the Talk state to the home hero mascot.
  useEffect(() => {
    if (!onStateChange) return;
    const s: GenieFaceState = !open
      ? readyDot
        ? "ready"
        : "idle"
      : micDenied
        ? "denied"
        : thinking
          ? "thinking"
          : speaking
            ? "speaking"
            : listening
              ? "listening"
              : "idle";
    onStateChange(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, listening, speaking, thinking, micDenied, readyDot]);

  /** Switch Ask / Research mode. A live session restarts so the new
   *  mode's snapshot and instruction seed it from the start. */
  function switchMode(next: boolean) {
    if (next === researchModeRef.current) return;
    researchModeRef.current = next;
    setResearchMode(next);
    if (openRef.current && liveSessionRef.current) {
      stopAll();
      enterTalk();
    }
  }

  // The app language switcher (topbar) changes the shared provider
  // language: Genie must restart Talk cleanly in the new language too,
  // exactly as its own language buttons do — otherwise the old-language
  // Talk turns would stay visible in the panel (the old Type mode hid
  // this by re-deriving replies on render; Talk turns are state).
  const prevAppLangRef = useRef(lang);
  useEffect(() => {
    if (prevAppLangRef.current !== lang && open) {
      prevAppLangRef.current = lang;
      switchLanguage(lang);
    } else {
      prevAppLangRef.current = lang;
    }
  }, [lang, open]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Talk turns for the current session, kept in memory and wiped
   * when the session ends. Never persisted. */
  function pushTalkMsg(role: Msg["role"], text: string, msgLang: Lang, opts?: { pending?: boolean }) {
    const id = idRef.current++;
    setTalkMessages((prev) => [
      ...prev.slice(-(MAX_MESSAGES - 1)),
      { id, role, text, lang: msgLang, talk: true, pending: opts?.pending },
    ]);
    return id;
  }

  /** Flush accumulated Live transcripts into the current Talk
   * session's in-memory list (user turn first, then Genie's spoken
   * reply) — so the user still sees what was said during the call.
   * In-memory only: never into persisted chat (there is none). The
   * list is wiped when the Talk session ends. No-op in browser Talk
   * mode, where turns already push messages directly. */
  function flushLiveTurn() {
    const user = liveUserTextRef.current.trim();
    const model = liveModelTextRef.current.trim();
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    if (user) pushTalkMsg("user", user, detectLang(user, langRef.current));
    if (model) pushTalkMsg("genie", model, langRef.current);
    if (user || model) finishTurnLinks(user, model);
  }

  /** After a turn finishes, derive its link cards from the turn's
   *  own text + live app state (lib/genie-links). Source label:
   *  "From IndiaInvest" when the turn touched app data (a stock, a
   *  signal/score/paper/results question, or research mode), else
   *  "General answer". In-memory only, like the turns themselves. */
  function finishTurnLinks(userText: string, modelText: string) {
    const currentCtx = ctxRef.current;
    const { links } = deriveAnswerLinks(userText, modelText, currentCtx.stocks, researchModeRef.current);
    setAnswerLinks(links);
    setAnswerSummary(summarizeReply(modelText));
    const appData =
      researchModeRef.current ||
      /signal|score|portfolio|paper|result|backtest|sector|health|risk|thesis|watchlist|alert/i.test(
        `${userText} ${modelText}`,
      ) ||
      links.some((l) => l.symbol);
    setAnswerSource(appData ? "app" : "general");
    if (researchModeRef.current) onResearchReady?.();
    // AURI (Phase 2): the turn really finished — the mascot's success
    // flash and any groundedness-driven presentation follow this, not
    // a timer. research-ready is the same real event that fires the
    // panel callback above.
    emitAuriEvent({ type: "turn.complete", grounded: appData });
    if (researchModeRef.current) emitAuriEvent({ type: "research-ready" });
  }

  /** Cancel speech AND abort recognition, clear every voice timer. One tap ends all voice.
   *  A session restart (research mode switch, mode toggle) keeps a
   *  typed question still owed an answer — its delivery loop restarts
   *  with the new session instead of dropping it. Ending or closing
   *  (dropPending) abandons it with the session, as voice turns are. */
  function stopAll(opts?: { dropPending?: boolean }) {
    // Invalidate every async voice start captured before now (news
    // fetch, mic prime, restart/language timers, Live callbacks,
    // cloud-TTS fetch): none may start the mic after End/close, and
    // a restart's new session must not inherit a stale start.
    sessionGenRef.current += 1;
    networkNoteRef.current = false;
    startingRef.current = false;
    startingGenRef.current = sessionGenRef.current; // stale prime can't clear a new flag
    gestureCountRef.current = 0;
    primeResultRef.current = undefined;
    primeElapsedRef.current = undefined;
    // End of a Talk session: discard any un-flushed Live transcript
    // text and wipe the session's in-memory Talk turns. Talk is
    // ephemeral — nothing from it may survive into persisted chat
    // or be visible to the next person who opens Genie.
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    if (opts?.dropPending) {
      pendingTextsRef.current = [];
      setTextError(null);
      setTalkMessages([]);
    } else {
      setTalkMessages((prev) => prev.filter((m) => m.pending));
    }
    setAnswerLinks([]);
    setAnswerSummary("");
    if (textRetryRef.current) {
      clearInterval(textRetryRef.current);
      textRetryRef.current = null;
    }
    liveSessionRef.current?.end();
    liveSessionRef.current = null;
    talkEngineRef.current = null;
    setTextOnlyMode(false);
    auriSessionOpenedRef.current = false;
    auriLiveSpeakingRef.current = false;
    setVoicePath("live");
    setLiveFreeExpanded(false);
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    setListening(false);
    setSpeaking(false);
    setMicDenied(false);
    micDeniedRef.current = false;
    setLangUnsupported(false);
    langUnsupportedRef.current = false;
    setLiveTranscript("");
    setTalkNote(null);
    stickyNoteRef.current = false;
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    finalizingRef.current = false;
    speakingRef.current = false;
    errCountRef.current = 0;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
    }
    utteranceRef.current = null;
    speakTokenRef.current++; // invalidate any in-flight chunk chain
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    for (const ref of [timerRef, speakTimerRef, silenceTimerRef, restartTimerRef, watchdogRef]) {
      if (ref.current) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    }
    setThinking(false);
  }

  /** Resume listening after a turn/timer — never on iOS, where a
   *  non-gesture start() is refused: ask for a mic tap instead
   *  (push-to-talk), in plain words, never as "mic denied". */
  function resumeListening() {
    if (!openRef.current) return; // End/close won the race — no mic
    if (textOnlyRef.current) return; // typed answer never reopens the mic
    if (isIOSWebKit()) {
      // Push-to-talk: ask for a tap — but never clobber a just-set
      // no-connection note (airplane mode) with "tap the mic".
      if (!networkNoteRef.current) setTalkNote({ key: "stopped" });
      return;
    }
    startListening();
  }

  function scheduleRestart(ms: number) {
    const action = restartAction({
      ios: isIOSWebKit(),
      hasSpeech: !!(finalRef.current.trim() || interimRef.current.trim()),
      networkNoteShowing: networkNoteRef.current,
    });
    if (action !== "restart") {
      // iOS: preserve-note (network error just explained itself),
      // none (heard speech finalizes via the silence timer), or
      // tap-mic (nothing heard, wait for the next mic tap).
      if (action === "tap-mic") setTalkNote({ key: "stopped" });
      return;
    }
    if (restartTimerRef.current) return;
    const generation = sessionGenRef.current;
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (!sessionCurrent(generation)) return; // ended/closed meanwhile
      startListening();
    }, ms);
  }

  /**
   * Cloud voice (Gemini TTS, server-side route /api/genie-tts): the
   * fallback when the device has no voice for the reply's language.
   * The key never reaches the browser — the route returns audio only.
   * If the cloud voice is also unavailable (no key / 429), say so
   * plainly in that language and tell the user how to add the voice
   * on his phone (iOS Settings > Accessibility > Spoken Content >
   * Voices). When a native voice DOES exist, this is never called.
   */
  function speakViaCloud(text: string, replyLang: Lang, onDone?: () => void, onNoVoice?: () => void) {
    const generation = sessionGenRef.current;
    const token = speakTokenRef.current;
    const speakable = toSpeakableChunks(text, replyLang).join(" ");
    fetch("/api/genie-tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: speakable, lang: replyLang }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`tts-${res.status}`);
        const data = (await res.json()) as { audio?: unknown; sampleRate?: unknown };
        if (typeof data?.audio !== "string" || !data.audio) throw new Error("tts-no-audio");
        // End/close (or a new session) while the fetch was in flight:
        // no playback, and onDone must not resume the mic.
        if (!sessionCurrent(generation) || token !== speakTokenRef.current) return;
        setSpeaking(true);
        speakingRef.current = true;
        // AURI (Phase 2): real cloud-TTS playback starts — the mouth
        // follows the analyser tap in playPcmAudio from here.
        emitAuriEvent({ type: "model-speech.started", path: "cloud-tts" });
        const stop = playPcmAudio(
          data.audio,
          typeof data.sampleRate === "number" ? data.sampleRate : 24000,
          () => {
            if (!sessionCurrent(generation) || token !== speakTokenRef.current) return;
            setSpeaking(false);
            speakingRef.current = false;
            cloudAudioStopRef.current = null;
            emitAuriEvent({ type: "model-speech.ended", path: "cloud-tts" });
            onDone?.();
          },
        );
        if (!stop) {
          setSpeaking(false);
          speakingRef.current = false;
          emitAuriEvent({ type: "model-speech.ended", path: "cloud-tts" });
          onDone?.();
          return;
        }
        cloudAudioStopRef.current = stop;
        if (typeof window !== "undefined") {
          (window as unknown as { __GENIE_CLOUD_TTS__?: unknown }).__GENIE_CLOUD_TTS__ = {
            played: true,
            lang: replyLang,
          };
        }
      })
      .catch(() => {
        if (!sessionCurrent(generation) || token !== speakTokenRef.current) return;
        stickyNoteRef.current = true;
        setTalkNote({ key: "cloudVoiceUnavailable", lang: replyLang });
        // AURI (Phase 2): the cloud voice really is unavailable — the
        // warning one-shot plays over the current state.
        emitAuriEvent({ type: "warning", kind: "no-voice" });
        onNoVoice?.();
        onDone?.();
      });
  }

  /**
   * Speak a reply naturally: the written bubble keeps the full answer,
   * but the spoken version is first made speakable (numbers, %, ₹/crore
   * and tickers expanded into words in the reply's own language), then
   * spoken sentence by sentence as separate utterances with a short
   * pause between them, at a slightly slower rate (~0.9, 0.85 for
   * Gujarati). The best voice for the language is picked per utterance
   * (Natural/Enhanced/Premium first) — a Telugu/Gujarati reply is never
   * spoken through an English voice. If the device has no voice at all
   * for the reply language, the cloud voice is tried first (speakViaCloud
   * — Gemini TTS, server-side); only if that is also unavailable does
   * the panel say so honestly (in that language) and the reply stays
   * text-only. End/Stop invalidates the chunk token, so the chain stops
   * cleanly mid-reply.
   */
  function speak(text: string, replyLang: Lang, onDone?: () => void, onNoVoice?: () => void) {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      onDone?.();
      return;
    }
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    if (speakTimerRef.current) {
      clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    const chunks = toSpeakableChunks(text, replyLang);
    const token = ++speakTokenRef.current;
    // Voices may still be loading (on iOS getVoices() is often empty
    // at first) — wait for them before deciding the device has none.
    // If End/Stop lands while waiting, the token is stale and nothing speaks.
    void getVoicesReady().then((voices) => {
      if (token !== speakTokenRef.current) return; // stopped while waiting
      if (!hasVoiceFor(voices, replyLang)) {
        // No native voice for this language (seen on the user's iPhone:
        // no gu-IN voice, so a Gujarati reply played nothing).
        // Fall back to the cloud voice — never fail silently.
        speakViaCloud(text, replyLang, onDone, onNoVoice);
        return;
      }
      const rate = replyLang === "gu" ? 0.85 : 0.9;
      let idx = 0;
      setSpeaking(true);
      speakingRef.current = true;
      // AURI (Phase 2): real speech-synthesis speech starts — the
      // mouth follows word-boundary envelopes from here (no audio
      // signal exists on this path; the browser owns the output).
      emitAuriEvent({ type: "model-speech.started", path: "speech-synthesis" });
    const finish = () => {
      if (speakTimerRef.current) {
        clearTimeout(speakTimerRef.current);
        speakTimerRef.current = null;
      }
      setSpeaking(false);
      speakingRef.current = false;
      utteranceRef.current = null;
      emitAuriEvent({ type: "model-speech.ended", path: "speech-synthesis" });
      onDone?.();
    };
    const speakNext = () => {
      if (token !== speakTokenRef.current) return; // stopped / superseded
      if (idx >= chunks.length) {
        finish();
        return;
      }
      const chunk = chunks[idx++];
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = speechLang(replyLang);
      const voice = pickVoice(voices, replyLang);
      if (voice) {
        try {
          utter.voice = voice;
        } catch {
          /* a foreign voice object (e.g. a test stub) is rejected — the
             utterance still speaks in the right language without it */
        }
      }
      utter.rate = rate;
      utter.pitch = 1;
      // AURI (Phase 2): word boundaries drive the mouth + visemes on
      // the speech-synthesis path. Some browsers/devices never fire
      // this — the controller then falls back to its labelled
      // time-based envelope (TIME_ENVELOPE_FALLBACK).
      utter.onboundary = (e) => {
        emitAuriEvent({ type: "word-boundary", charIndex: e.charIndex, text: chunk });
      };
      utteranceRef.current = utter;
      const startedAt = Date.now();
      let done = false;
      const next = () => {
        if (done) return;
        done = true;
        if (speakTimerRef.current) {
          clearTimeout(speakTimerRef.current);
          speakTimerRef.current = null;
        }
        // Short pause between sentences, then the next chunk.
        speakTimerRef.current = setTimeout(speakNext, 250);
      };
      // Safety timer: if the browser never fires onend (headless, or no
      // voice installed), move on after an estimated duration instead of
      // hanging the Talk loop. An onend/onerror within half a second of
      // starting is ignored as spurious.
      const estimateMs = Math.min(30000, Math.max(2000, (chunk.length / 12) * 1000));
      speakTimerRef.current = setTimeout(next, estimateMs);
      utter.onend = () => {
        if (Date.now() - startedAt < 500) return;
        next();
      };
      utter.onerror = () => {
        if (Date.now() - startedAt < 500) return;
        next();
      };
      try {
        window.speechSynthesis.speak(utter);
      } catch {
        next();
      }
    };
    speakNext();
    });
  }

  /** Stop any reply being spoken right now (used by Clear and by
   * entering Talk). Does not end the session — stopAll does that. */
  function cancelSpeech() {
    speakTokenRef.current++; // invalidate any in-flight chunk chain
    utteranceRef.current = null;
    // Capture which path was speaking before clearing the stop ref:
    // cloud-TTS sets it, the speech-synthesis chain does not.
    const wasCloudTts = cloudAudioStopRef.current !== null;
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    // AURI (Phase 2): speech was really cut off — close the mouth.
    // Guarded: cancelSpeech also runs on session entry, when nothing
    // is speaking, and must not emit a spurious ended event then.
    if (speakingRef.current) {
      emitAuriEvent({
        type: "model-speech.ended",
        path: wasCloudTts ? "cloud-tts" : "speech-synthesis",
      });
    }
    setSpeaking(false);
    speakingRef.current = false;
  }

  /**
   * Answer a heard turn (browser-voice Talk path): the rule-based
   * answer from lib/genie.ts, spoken aloud, then listening resumes.
   * The Live path answers through the model instead and never calls
   * this. The 450ms timer keeps the "thinking" beat visible; Clear
   * cancels it so a reply can never land after the conversation was
   * cleared.
   */
  function answer(text: string, speakReply: boolean) {
    const currentCtx = ctxRef.current;
    setThinking(true);
    // AURI (Phase 2): the browser path really is answering — this is
    // the existing setThinking(true) site, nothing else changes.
    emitAuriEvent({ type: "thinking.started", reason: "answering" });
    timerRef.current = setTimeout(() => {
      // End/close/language-switch/Clear all clear this timer; the
      // open check is the belt to that braces. (No generation check:
      // tapping the mic after a typed answer enters Talk and bumps
      // the generation, and must not drop the typed reply landing.)
      if (!openRef.current) return;
      const { text: reply, lang: outLang } = answerQuestion(text, currentCtx, langRef.current);
      setThinking(false);
      finalizingRef.current = false;
      networkNoteRef.current = false;
      setTalkNote(null); // any stale voice note is done once the reply lands
      pushTalkMsg("genie", reply, outLang);
      finishTurnLinks(text, reply);
      if (speakReply) {
        speak(reply, outLang, () => {
          // Talk loop: once the reply finishes, listen for the next turn
          // (iOS: push-to-talk — resumeListening asks for a mic tap).
          resumeListening();
        });
      }
    }, 450);
  }

  function clearWatchdog() {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }

  /** Start one listening pass in Talk mode. Recognition is paused
   *  while Genie speaks. `fromGesture` must be true only when this
   *  call comes directly from a mic tap: on iOS recognition.start()
   *  is honoured only from a user gesture, and the mic is primed
   *  with getUserMedia first (iOS 18 grant-abort). A non-gesture
   *  start on iOS never reaches recognition at all — it asks for a
   *  mic tap instead (push-to-talk), in plain words. */
  function startListening(opts?: { fromGesture?: boolean }) {
    if (!openRef.current) return; // mic never starts after End/close
    if (textOnlyRef.current) return; // mic only on a mic tap (QA M2)
    if (recognitionRef.current || startingRef.current) return;
    if (micDeniedRef.current) return;
    if (langUnsupportedRef.current) return;
    const fromGesture = opts?.fromGesture === true;
    if (fromGesture) networkNoteRef.current = false; // deliberate retry
    if (isIOSWebKit() && !fromGesture) {
      logVoiceDiag("rec.start.blocked-non-gesture");
      if (!networkNoteRef.current) setTalkNote({ key: "stopped" });
      return;
    }
    if (isIOSWebKit() && fromGesture) {
      const generation = sessionGenRef.current;
      const primeStartedAt = Date.now();
      startingRef.current = true;
      startingGenRef.current = generation;
      void primeMic().then((result) => {
        // Only the prime that owns the flag may clear it — a stale
        // prime resolving into a newer session must not unlock a
        // second concurrent start there.
        if (startingGenRef.current === generation) startingRef.current = false;
        logVoiceDiag("mic.prime", result);
        // End/close (or a restart/language switch) while the prime
        // prompt was up: the mic must not start now.
        if (!sessionCurrent(generation)) return;
        primeResultRef.current = result;
        primeElapsedRef.current = Date.now() - primeStartedAt;
        if (result === "denied") {
          micDeniedRef.current = true;
          setMicDenied(true);
          emitAuriEvent({ type: "warning", kind: "mic-denied" });
          if (!stickyNoteRef.current) setTalkNote({ key: "micDenied" });
          return;
        }
        startRecognitionPass(true);
      });
      return;
    }
    primeResultRef.current = undefined;
    primeElapsedRef.current = undefined;
    startRecognitionPass(fromGesture);
  }

  function startRecognitionPass(fromGesture: boolean) {
    if (!openRef.current) return; // mic never starts after End/close
    if (textOnlyRef.current || recognitionRef.current) return;
    if (micDeniedRef.current || langUnsupportedRef.current) return;
    const generation = sessionGenRef.current;
    startFromGestureRef.current = fromGesture;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      talkUnsupportedRef.current = true;
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
      return;
    }
    const rec: RecognitionLike = new Ctor();
    rec.lang = speechLang(langRef.current);
    rec.interimResults = true;
    rec.continuous = !isIOSWebKit(); // iOS ignores continuous: push-to-talk
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;
    setListening(true);
    // AURI (Phase 2): the browser path really is listening. The first
    // startListening() of a browser session also opens the session
    // (the Live attempt opens its own in startLiveTalk).
    emitAuriEvent({ type: "listening.started", engine: "browser" });
    if (!auriSessionOpenedRef.current && talkEngineRef.current === "browser") {
      auriSessionOpenedRef.current = true;
      emitAuriEvent({ type: "session.opened", engine: "browser" });
    }
    // A sticky note (no voice for this language) survives the resume;
    // a transient note (e.g. the retry note) clears once listening is
    // live again.
    if (!stickyNoteRef.current) setTalkNote(null);
    networkNoteRef.current = false; // a pass is live; the note is done
    // 15s watchdog: if recognition silently hangs (no result with
    // speech, error or end — seen after audio playback, WebKit
    // 321436), recover visibly instead of sitting on "Listening…"
    // forever. Re-armed by an empty result (below): clearing it on
    // any result event left a pass that only ever produced empty
    // results with no watchdog at all.
    const armWatchdog = () => {
      clearWatchdog();
      watchdogRef.current = setTimeout(() => {
        watchdogRef.current = null;
        if (recognitionRef.current !== rec) return;
        if (!sessionCurrent(generation)) return; // ended/closed meanwhile
        logVoiceDiag("rec.watchdog");
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try { rec.abort(); } catch { /* already stopped */ }
        setListening(false);
        errCountRef.current += 1;
        if (!isIOSWebKit() && errCountRef.current < MAX_AUTO_RETRIES) {
          setTalkNote({ key: "retry" });
          scheduleRestart(1000);
        } else if (!networkNoteRef.current) {
          setTalkNote({ key: "stopped" });
        }
      }, RECOGNITION_WATCHDOG_MS);
    };
    rec.onresult = (e) => {
      if (!sessionCurrent(generation)) return; // stale session's pass
      if (recognitionRef.current && recognitionRef.current !== rec) return;
      let newFinal = "";
      let newInterim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const transcript = r[0]?.transcript ?? "";
        if (!transcript) continue;
        if (r[0]?.isFinal) newFinal += transcript;
        else newInterim += transcript;
      }
      if (newFinal) {
        finalRef.current = (finalRef.current + " " + newFinal).trim();
        errCountRef.current = 0;
      }
      if (newInterim) interimRef.current = newInterim;
      if (newFinal || newInterim) {
        gestureCountRef.current = 0; // recognition works — tap-again budget resets
        clearWatchdog(); // speech arrived — no silent hang; the
        // silence timer below owns the turn from here.
        heardRef.current = true;
        errCountRef.current = 0;
        setLiveTranscript((finalRef.current + " " + interimRef.current).trim());
        // Reset the silence clock on every bit of speech — the turn ends
        // only after SILENCE_MS with nothing heard.
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          if (sessionCurrent(generation)) finalizeTurn();
        }, SILENCE_MS);
      } else {
        // Empty result: not speech, not an end — the pass can still
        // hang silently, so re-arm the watchdog instead of leaving
        // it cleared.
        armWatchdog();
      }
    };
    rec.onerror = (e) => {
      if (!sessionCurrent(generation)) return; // stale session's pass
      if (recognitionRef.current && recognitionRef.current !== rec) return;
      clearWatchdog();
      recognitionRef.current = null;
      setListening(false);
      const mapped = mapRecognitionError(e.error, {
        ios: isIOSWebKit(),
        fromGesture: startFromGestureRef.current,
        primeResult: primeResultRef.current,
        primeElapsedMs: primeElapsedRef.current,
      });
      logVoiceDiag("rec.error", `${e.error}:${mapped.note}`);
      if (mapped.note === "ignore") return; // our own Stop/End
      if (mapped.note === "micDenied") {
        micDeniedRef.current = true;
        setMicDenied(true);
        emitAuriEvent({ type: "warning", kind: "mic-denied" });
        // A sticky fallback notice (Live failed, Talk is on the browser
        // voice) must survive: the status line already says the mic is
        // denied, and wiping the note would hide why Talk fell back.
        if (!stickyNoteRef.current) setTalkNote({ key: "micDenied" });
        return;
      }
      if (mapped.note === "langNotSupported") {
        // The phone cannot recognise this language (seen on iPhone in
        // Telugu/Gujarati) — say so plainly in that language and offer
        // Talk in English instead of retrying a dead end.
        langUnsupportedRef.current = true;
        setLangUnsupported(true);
        setTalkNote({ key: "langNotSupported" });
        return;
      }
      if (mapped.terminal) {
        // stopped (iOS non-gesture refusal — tap the mic, never
        // "mic denied"), gestureExpired (slow Allow: permission is
        // on, tap again), or micUnavailable (audio-capture).
        // Gesture-expiry is capped: if Dictation is off every tap
        // refuses identically, so after the tap-again budget the
        // note switches to Dictation/mic settings guidance instead
        // of looping "tap again" forever.
        networkNoteRef.current = false;
        if (mapped.note === "gestureExpired") {
          gestureCountRef.current += 1;
          logVoiceDiag("rec.gesture-expiry", String(gestureCountRef.current));
        }
        setTalkNote({
          key:
            mapped.note === "micUnavailable"
              ? "micUnavailable"
              : mapped.note === "gestureExpired"
                ? gestureExpiryNote(gestureCountRef.current)
                : "stopped",
        });
        return;
      }
      // network / no-speech: plain words, keep Talk alive within the
      // retry budget. Once spent, say Talk stopped instead of
      // "listening again", which would be untrue. Tapping the mic
      // retries with a fresh budget.
      errCountRef.current += 1;
      // Set BEFORE scheduleRestart/onend run: on iOS they must
      // preserve the no-connection note, not replace it with
      // "tap the mic" (airplane mode).
      networkNoteRef.current = mapped.note === "network";
      if (errCountRef.current < MAX_AUTO_RETRIES) {
        setTalkNote({ key: mapped.note === "network" ? "network" : "retry" });
        scheduleRestart(1000);
      } else {
        setTalkNote({ key: mapped.note === "network" ? "network" : "stopped" });
      }
    };
    rec.onend = () => {
      if (!sessionCurrent(generation)) return; // stale session's pass
      if (recognitionRef.current && recognitionRef.current !== rec) return;
      clearWatchdog();
      recognitionRef.current = null;
      setListening(false);
      // Chrome ends recognition on its own — restart while Talk is active,
      // unless we are mid-turn (speaking) or finalizing a turn, the voice
      // path is terminally unsupported, or the retry budget is spent.
      // Without the last two guards, onend fires after every onerror and
      // restarts recognition forever — bypassing MAX_AUTO_RETRIES and
      // wiping the terminal "not supported" notice (the restart clears
      // the note while the flag still forces the status to show it).
      if (
        !speakingRef.current &&
        !finalizingRef.current &&
        !micDeniedRef.current &&
        !langUnsupportedRef.current &&
        !talkUnsupportedRef.current &&
        errCountRef.current < MAX_AUTO_RETRIES
      ) {
        scheduleRestart(RESTART_MS);
      }
    };
    try {
      rec.start();
      logVoiceDiag("rec.start", fromGesture ? "gesture" : "auto");
      armWatchdog();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      // start() throwing counts against the retry budget too — without
      // this the path restarts forever and the note never turns terminal.
      errCountRef.current += 1;
      if (errCountRef.current < MAX_AUTO_RETRIES) {
        setTalkNote({ key: "retry" });
        scheduleRestart(1000);
      } else {
        setTalkNote({ key: "stopped" });
      }
    }
  }

  /** Silence ended the user's turn: send what was heard to Genie. */
  function finalizeTurn() {
    if (!openRef.current) return; // ended/closed — no turn, no mic
    networkNoteRef.current = false;
    clearWatchdog();
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    const q = (finalRef.current + " " + interimRef.current).trim();
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    setLiveTranscript("");
    setTalkNote(null); // a finished turn clears any stale voice note
    stickyNoteRef.current = false;
    liveFallbackRef.current = null; // the sticky fallback period ends with the turn
    if (!q) {
      // Silence with no speech: just keep listening (iOS: mic tap).
      if (!speakingRef.current) resumeListening();
      return;
    }
    finalizingRef.current = true;
    // Stop recognition before Genie speaks — it must not hear its own voice.
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        /* ignore */
      }
    }
    setListening(false);
    pushTalkMsg("user", q, detectLang(q, langRef.current));
    // AURI (Phase 2): the user's turn really finished — thinking
    // follows in answer() (thinking.started, reason "answering").
    emitAuriEvent({ type: "user-turn.final", text: q });
    answer(q, true);
  }

  /** Mint a Live token from the server route. The engine maps the
   * machine-readable error to its failure kinds. The key never
   * reaches the browser — the route returns a token only. */
  async function fetchLiveToken(model: string): Promise<{ token?: string; error?: string }> {
    try {
      const res = await fetch("/api/genie-live-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!res.ok) {
        if (res.status === 503) return { error: "no-key" };
        if (res.status === 429) return { error: "rate-limited" };
        return { error: "unavailable" };
      }
      const data = (await res.json()) as { token?: unknown };
      if (typeof data?.token !== "string" || !data.token) return { error: "unavailable" };
      return { token: data.token };
    } catch {
      return { error: "unavailable" };
    }
  }

  /** Live session failed (or the key isn't set up): say so plainly in
   * the current language and fall back to the browser voice — never a
   * silent downgrade. If the browser can't listen either, Talk says
   * that instead. There is no typing fallback any more. */
  function handleLiveFailure(kind: LiveFailureKind, generation: number) {
    // A failure arriving after End/close (or into a newer session)
    // must not fall back to browser recognition — that would start
    // the mic after the user hung up.
    if (!sessionCurrent(generation)) return;
    // Live is definitively out for this attempt — a typed question
    // waiting on it must fall through to the browser fallback at the
    // next delivery tick instead of retrying a dead session until
    // the window expires (Dec 8, 2026 fix: that was the silent drop
    // — mic-denied left talkEngineRef "live" and the browser branch
    // unreachable, so the question vanished after 10 s).
    liveFailedRef.current = true;
    liveSessionRef.current = null;
    // AURI (Phase 2): the Live session really failed. The warning
    // one-shot plays over the current state; the session ends as
    // failed (the browser fallback below opens a new session).
    emitAuriEvent({ type: "session.ended", reason: "failed" });
    emitAuriEvent({
      type: "warning",
      kind:
        kind === "mic-denied"
          ? "mic-denied"
          : kind === "rate-limited"
            ? "rate-limited"
            : "live-failure",
    });
    if (kind === "mic-denied") {
      micDeniedRef.current = true;
      setMicDenied(true);
      // Keep a sticky fallback notice if one is showing — the status
      // line already says the mic is denied.
      if (!stickyNoteRef.current) setTalkNote({ key: "micDenied" });
      return; // talkEngineRef stays "live" — the circle retries Live
    }
    if (kind === "unsupported") {
      talkEngineRef.current = null;
      talkUnsupportedRef.current = true;
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
      return;
    }
    talkEngineRef.current = "browser";
    setVoicePath("browser");
    const noteKey =
      kind === "no-key"
        ? "fallbackNoKey"
        : kind === "rate-limited"
          ? "fallbackRateLimited"
          : "fallbackFailed";
    // The fallback notice must survive startListening() below (which
    // clears transient notes) — like the no-voice note, it is sticky
    // until the next finished turn. Without this the user never sees
    // why Talk is on the browser voice. Remember which one it is, so
    // a transient note (e.g. language-not-supported) can cover it for
    // a while and it still comes back when that detour ends.
    stickyNoteRef.current = true;
    liveFallbackRef.current = noteKey;
    logVoiceDiag("live.failure", kind);
    if (getRecognitionCtor() && isIOSWebKit()) {
      // iOS: recognition.start() outside a user gesture is refused
      // and was misreported as a blocked mic. Wait for a mic tap.
      setTalkNote({ key: "fallbackTapMic" });
    } else if (getRecognitionCtor()) {
      setTalkNote({ key: noteKey });
      startListening();
    } else {
      talkUnsupportedRef.current = true;
      setTalkUnsupported(true);
      setTalkNote({ key: "unsupported" });
    }
  }

  /** Start a Gemini Live Talk session. Failures surface through
   * onFailure -> handleLiveFailure (plain-language fallback). */
  function startLiveTalk() {
    if (!openRef.current) return; // Live never starts after End/close
    if (textOnlyRef.current) return; // mic only on a mic tap (QA M2)
    const generation = sessionGenRef.current;
    liveFailedRef.current = false;
    talkEngineRef.current = "live";
    setVoicePath("live");
    // AURI (Phase 2): the Live session really opens. (The design doc
    // names enterTalk() as the emit site, but the engine is not known
    // there — talkEngineRef is still null — so the emit lives at the
    // two real entries: here for Live, first browser startListening()
    // for the browser path.)
    auriSessionOpenedRef.current = true;
    emitAuriEvent({ type: "session.opened", engine: "live" });
    const lang = langRef.current;
    const snapshot = buildLiveSnapshot(ctxRef.current, lang, newsRef.current.data, newsRef.current.state, researchModeRef.current);
    lastSnapshotRef.current = snapshot;
    const session = new GenieLiveSession({
      fetchToken: fetchLiveToken,
      lang,
      systemInstruction: buildLiveSystemInstruction(snapshot, lang, researchModeRef.current),
      tools: liveTools(),
      onToolCall: async (name, args) => {
        if (!sessionCurrent(generation)) return { error: "session ended" };
        const currentCtx = ctxRef.current;
        // AURI (Phase 2): the model really called a tool — EXPLAINING
        // holds while the result is awaited (Live only; the browser
        // path has no tool calls). `finished` fires on both paths via
        // finally, so a failed tool never leaves AURI explaining.
        emitAuriEvent({ type: "thinking.started", reason: "tool-call" });
        emitAuriEvent({ type: "tool-call.started", name });
        try {
          switch (name) {
            case "getMarketSnapshot":
              return executeMarketSnapshot(currentCtx, args);
            case "getFundamentals": {
              const ticker = typeof args.ticker === "string" ? args.ticker : "";
              const stock = findStock(ticker, currentCtx.stocks);
              if (!stock) return { found: false, ticker, reason: "not_in_universe" };
              const fund = await fetchFundamentalsCached(stock.yahoo, stock.name);
              return {
                found: true,
                ...stockTechnicals(stock, currentCtx.dataAsOf),
                fundamentals: formatFundamentals(fund),
                fundamentalsLoaded: fund !== null,
              };
            }
            case "getComparison": {
              const a =
                typeof args.tickerA === "string" ? findStock(args.tickerA, currentCtx.stocks) : null;
              const b =
                typeof args.tickerB === "string" ? findStock(args.tickerB, currentCtx.stocks) : null;
              if (!a || !b) {
                return {
                  found: false,
                  missing: [!a ? args.tickerA : null, !b ? args.tickerB : null].filter(Boolean),
                };
              }
              const [fundA, fundB] = await Promise.all([
                fetchFundamentalsCached(a.yahoo, a.name),
                fetchFundamentalsCached(b.yahoo, b.name),
              ]);
              return buildComparisonData(currentCtx, a, b, fundA, fundB);
            }
            case "screenStocks":
              return executeScreenStocks(currentCtx, args, listCachedFundamentals());
            case "getSector": {
              const sector = typeof args.sector === "string" ? args.sector : "";
              return executeSector(currentCtx, sector);
            }
            case "getPaperPortfolio":
              return executePaperPortfolio(currentCtx);
            case "getCompanyHealth": {
              const ticker = typeof args.ticker === "string" ? args.ticker : "";
              const stock = findStock(ticker, currentCtx.stocks);
              if (!stock) return { found: false, ticker, reason: "not_in_universe" };
              const fund = await fetchFundamentalsCached(stock.yahoo, stock.name);
              return executeCompanyHealth(currentCtx, ticker, fund);
            }
            case "getPortfolioRisk":
              return executePortfolioRisk(currentCtx);
            case "getThesisStatus":
              return executeThesisStatus(currentCtx);
            case "getNews": {
              const newsData = await fetchMarketNewsCached();
              if (!newsData) return { state: "unavailable", items: [] };
              return { state: "ready", items: newsData.items };
            }
            default:
              return { error: "unknown_tool" };
          }
        } catch {
          return { error: "tool failed" };
        } finally {
          // AURI (Phase 2): see the emits above the try.
          emitAuriEvent({ type: "tool-call.finished", name });
        }
      },
      callbacks: {
        onState: (s: LiveVoiceState) => {
          if (!sessionCurrent(generation)) return;
          if (s === "listening") {
            setListening(true);
            setSpeaking(false);
          } else if (s === "speaking") {
            setSpeaking(true);
            setListening(false);
          } else {
            setListening(false);
            setSpeaking(false);
          }
          // AURI (Phase 2): real Live state edges. Listening starts a
          // turn; speaking starts/stops the Live voice path (the mouth
          // follows the Live analyser tap from here).
          if (s === "listening") {
            emitAuriEvent({ type: "listening.started", engine: "live" });
          }
          if (s === "speaking" && !auriLiveSpeakingRef.current) {
            auriLiveSpeakingRef.current = true;
            emitAuriEvent({ type: "model-speech.started", path: "live" });
          } else if (s !== "speaking" && auriLiveSpeakingRef.current) {
            auriLiveSpeakingRef.current = false;
            emitAuriEvent({ type: "model-speech.ended", path: "live" });
          }
        },
        onUserTranscript: (text, isFinal) => {
          if (!sessionCurrent(generation)) return;
          liveUserTextRef.current = text;
          setLiveTranscript(text);
          // AURI (Phase 2): the final user transcript is a real event
          // — Live THINKING is derived from it (design doc §3): it
          // ends on the first model audio chunk (model-speech.started
          // above). Interim transcripts emit nothing.
          if (isFinal) {
            emitAuriEvent({ type: "user-turn.final", text });
            emitAuriEvent({ type: "thinking.started", reason: "answering" });
          }
        },
        onModelTranscript: (text) => {
          if (!sessionCurrent(generation)) return;
          liveModelTextRef.current = text;
        },
        onTurnComplete: (userText, modelText) => {
          if (!sessionCurrent(generation)) return;
          // The turn is done: the accumulated transcripts become chat
          // messages (user first, then Genie's spoken reply).
          liveUserTextRef.current = userText;
          liveModelTextRef.current = modelText;
          setLiveTranscript("");
          setTalkNote(null);
          flushLiveTurn();
        },
        onFailure: (kind) => {
          handleLiveFailure(kind, generation);
        },
        onIdleEnd: () => {
          if (!sessionCurrent(generation)) return;
          // ~60 s of silence: the session ended itself. Hang up — an
          // open mic bills input, so staying in Talk is not an option.
          // AURI (Phase 2): the session really ended for silence —
          // the mascot sleeps on the hero (SLEEPING, Live only).
          auriEndReasonRef.current = "idle";
          endTalk();
        },
      },
    });
    liveSessionRef.current = session;
    void session.start();
  }

  /** Language toggle. A toggle abandons the old-language Talk turn:
   * every trace of it is dropped, because Talk turns are transcripts
   * — they cannot be re-derived the way text replies could, so they
   * go away instead of showing stale-language text in the new
   * language's UI. In Live Talk the session is ended and restarted
   * fresh in the new language (the model keeps no old-language turns
   * in context). In browser Talk, recognition restarts in the new
   * language. */
  function switchLanguage(code: Lang) {
    // New language = new session generation: every async start
    // captured in the old language (mic prime, restart timer, Live
    // callbacks, news fetch) is stale and must not start anything.
    sessionGenRef.current += 1;
    const generation = sessionGenRef.current;
    // A mic prime may be in flight in the old language: release
    // startingRef or the new language's resume is blocked by a
    // stale prime (which then resolves into a dead generation and
    // never restarts). The sentinel stops that stale prime from
    // clearing a newer prime's flag. Fresh error budgets too.
    startingRef.current = false;
    startingGenRef.current = generation;
    errCountRef.current = 0;
    gestureCountRef.current = 0;
    primeResultRef.current = undefined;
    primeElapsedRef.current = undefined;
    langRef.current = code; // restarts below read the new language
    setLang(code);
    // Drop the old-language Talk turn: the live transcript line, the
    // accumulated turn text, the in-memory Talk history, and anything
    // in flight (a reply on its timer, a turn in its silence window,
    // speech in progress). Nothing in the old language may remain
    // visible anywhere in the panel after the toggle.
    setLiveTranscript("");
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    finalRef.current = "";
    interimRef.current = "";
    heardRef.current = false;
    setTalkMessages([]);
    // A language toggle drops the old-language turn — including a
    // typed question still in flight, which was asked in the old
    // language. Its delivery loop stops with it.
    if (textRetryRef.current) {
      clearInterval(textRetryRef.current);
      textRetryRef.current = null;
    }
    pendingTextsRef.current = [];
    setTextError(null);
    // Fresh greeting in the new language — the panel is never left
    // empty after a toggle (the old-language turns are gone, not
    // re-derived). translate() takes the language explicitly: the
    // closure's t() still reads the old language at this point.
    pushTalkMsg("genie", translate(code, "genieGreeting"), code);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (speakTimerRef.current) {
      clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }
    finalizingRef.current = false;
    setThinking(false);
    speakTokenRef.current += 1;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
    cloudAudioStopRef.current?.();
    cloudAudioStopRef.current = null;
    utteranceRef.current = null;
    setSpeaking(false);
    speakingRef.current = false;
    // NOTE: the Talk note is deliberately NOT cleared here. It is
    // stored as a key and re-derived in the current language on every
    // render, so a fallback/mic-denied note survives the toggle and
    // re-translates (clearing it would wipe the notice instead).
    const live = liveSessionRef.current;
    if (live) {
      // End the old-language session and start a fresh one in the new
      // language — no old-language turns linger in the model's context.
      // end() fires no callbacks, so nothing races the restart.
      live.end();
      liveSessionRef.current = null;
      startLiveTalk();
      return;
    }
    if (talkEngineRef.current === "browser") {
      const rec = recognitionRef.current;
      if (rec) {
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.abort();
        } catch {
          /* ignore */
        }
      }
      setListening(false);
      setTimeout(() => {
        // End/close (or another switch) within the 300ms: no resume.
        if (!sessionCurrent(generation)) return;
        if (talkEngineRef.current === "browser") resumeListening();
      }, 300);
    }
  }

  /** Enter Talk: fresh session, greeting shown, Live first (Gemini,
   * free tier) with the browser voice as fallback. Today's news is
   * fetched first (bounded at 5s, usually a cache hit) so the Live
   * session is seeded with the headlines. */
  function enterTalk() {
    if (!openRef.current) return; // Talk never starts after End/close
    if (liveSessionRef.current) return; // already in a Live session
    // Fresh generation for this session: async starts captured by a
    // previous session (still-resolving news/prime) are stale.
    sessionGenRef.current += 1;
    const generation = sessionGenRef.current;
    networkNoteRef.current = false;
    // Prime the mic NOW, while the tap's user activation is live:
    // the Live session's getUserMedia happens after async news +
    // token fetches, by which time iOS may refuse the prompt and
    // the failure looks like a denied mic. Priming grants first.
    if (userActivationActive()) {
      void primeMic().then((result) => {
        if (sessionCurrent(generation)) logVoiceDiag("mic.prime.enter", result);
      });
    }
    logVoiceDiag("talk.enter");
    setTextOnlyMode(false); // entering Talk is a deliberate voice entry
    cancelSpeech();
    liveFailedRef.current = false;
    setTalkNote(null);
    stickyNoteRef.current = false;
    liveFallbackRef.current = null;
    talkUnsupportedRef.current = false;
    setTalkUnsupported(false);
    micDeniedRef.current = false;
    setMicDenied(false);
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    errCountRef.current = 0;
    gestureCountRef.current = 0;
    liveUserTextRef.current = "";
    liveModelTextRef.current = "";
    setLiveTranscript("");
    // Every Talk session starts fresh — except a typed question still
    // owed an answer, which survives a session restart (research-chip
    // mode switch, mode toggle) with its pending state, so the restart
    // can never silently drop it. The greeting leads.
    setTalkMessages((prev) => {
      const pend = prev.filter((m) => m.pending);
      return [
        { id: idRef.current++, role: "genie" as const, text: t("genieGreeting"), lang: langRef.current, talk: true },
        ...pend,
      ];
    });
    // A typed question still owed an answer survives a session
    // restart — but its delivery loop does not: stopAll() clears the
    // interval, and nothing restarts it, so the 10 s / data-wait /
    // 60 s fallbacks can never fire and the question stalls on
    // "Sending…" forever (Dec 8, 2026 re-QA HIGH — mode toggle
    // while pending). Restart the loop here: enterTalk is the one
    // funnel every restart passes through (mode toggle, research
    // request, panel open). No-op when the loop is already running,
    // and the text-request effect starts it again after enqueueing,
    // so this cannot double-start it. Deliberate abandonments
    // (End/close, language toggle) clear the queue first, so they
    // are unaffected.
    if (pendingTextsRef.current.length > 0) startTextDeliveryLoop();
    // Lightweight configured check (GET mints no token): the free-tier
    // note shows whenever Live is configured, even before the mic is
    // granted — a mic-denied browser must still see the Live path.
    setLiveConfigured(false);
    fetch("/api/genie-live-token", { method: "GET" })
      .then((r) => r.json())
      .then((d) => {
        if (!sessionCurrent(generation)) return;
        setLiveConfigured((d as { configured?: unknown }).configured === true);
      })
      .catch(() => undefined);
    // News for the snapshot: the dashboard fetches the same feed
    // through the same module-level cache, so this is usually a hit.
    let newsTimedOut = false;
    void Promise.race([
      fetchMarketNewsCached(),
      new Promise<null>((res) => setTimeout(() => { newsTimedOut = true; res(null); }, 5000)),
    ]).then((newsData) => {
      // End/close while news was loading (up to 5s): do not start
      // Live — the mic must never open after the user hung up.
      if (!sessionCurrent(generation)) return;
      newsRef.current = {
        data: newsData,
        state: newsData ? "ready" : newsTimedOut ? "loading" : "unavailable",
      };
      // Live first (Gemini, free tier). If the key isn't set up, the
      // free tier is busy, or the session fails, Talk falls back to the
      // browser voice and says so plainly — never a silent downgrade.
      if (!liveSessionRef.current) startLiveTalk();
    });
  }

  /** The phone cannot listen in this language — switch to English Talk. */
  function talkInEnglish() {
    langUnsupportedRef.current = false;
    setLangUnsupported(false);
    // The language note goes away — but a standing fallback notice
    // (Live failed, Talk is on the browser voice) comes back: it is
    // the session's standing explanation, sticky until the next
    // finished turn, and the language detour must not wipe it (before
    // this, the note was cleared here while sticky stayed set, so a
    // later mic-denied error showed no note at all).
    if (liveFallbackRef.current) {
      stickyNoteRef.current = true;
      setTalkNote({ key: liveFallbackRef.current });
    } else {
      stickyNoteRef.current = false;
      setTalkNote(null);
    }
    errCountRef.current = 0;
    switchLanguage("en");
  }

  /** End the call: hang up and close the panel. The session's
   * in-memory turns are wiped by stopAll — nothing survives. */
  function endTalk() {
    // AURI (Phase 2): the session really ends. The reason is "user"
    // for a deliberate hang-up; onIdleEnd sets "idle" (sleep) first.
    emitAuriEvent({ type: "session.ended", reason: auriEndReasonRef.current ?? "user" });
    auriEndReasonRef.current = null;
    stopAll({ dropPending: true });
    openRef.current = false;
    setOpen(false);
    onOpenChange?.(false);
  }

  function openPanel(opts?: { textOnly?: boolean }) {
    // Set the mirror synchronously: the text/research effects read
    // openRef in the same commit that opens the panel, and a stale
    // false would double-enter Talk (second greeting + news fetch).
    openRef.current = true;
    setOpen(true);
    // AURI (Phase 2): opening the panel wakes the mascot (clears
    // SLEEPING); the session itself opens in enterTalk/startLiveTalk.
    emitAuriEvent({ type: "wake" });
    // The compare tray hides while the Genie panel is open, so the
    // two fixed layers can never sit dimmed under another layer or
    // cover the Genie panel.
    onOpenChange?.(true);
    setMinimized(false);
    if (opts?.textOnly) {
      // Typed question (QA M2): panel shows the written answer only.
      // No enterTalk, no Live, no recognition — the mic starts only
      // if the user taps the mic circle.
      setTextOnlyMode(true);
      setListening(false);
      setSpeaking(false);
      return;
    }
    enterTalk();
  }

  function closePanel() {
    stopAll({ dropPending: true });
    openRef.current = false;
    setOpen(false);
    onOpenChange?.(false);
  }

  const langNative = LANGS.find((l) => l.code === lang)?.native ?? "English";
  // The Talk note is derived from the current language on every render:
  // switching language while a note is showing re-translates it. The
  // no-voice note names the language it is about (the reply language),
  // not the UI language.
  const talkNoteText = !talkNote
    ? ""
    : talkNote.key === "cloudVoiceUnavailable"
      ? t("genieCloudVoiceUnavailable").replace("{lang}", nativeLangName(talkNote.lang ?? lang))
      : t(TALK_NOTE_KEYS[talkNote.key]);
  // When the mic is denied, or the phone cannot recognise the current
  // language, the status must say so — it used to keep saying
  // "Listening…" while the red banner said otherwise.
  const talkStatus = talkUnsupported
    ? talkNoteText
    : micDenied
      ? t("genieMicDeniedStatus")
      : langUnsupported
        ? t("genieLangNotSupportedStatus")
        : thinking
          ? t("genieThinking")
          : textOnly
            ? t("genieTextOnlyStatus")
            : speaking
            ? `${t("genieTalkSpeaking")} · ${langNative}`
            : `${t("genieListening")} · ${langNative}`;
  // Voice-sheet orb labels (reference): big state + small hint.
  const orbTitle = talkUnsupported || micDenied || langUnsupported || thinking
    ? talkStatus
    : speaking
      ? t("genieTalkSpeaking")
      : listening
        ? t("genieListening")
        : t("genieTapToTalk");
  const orbSub = speaking
    ? t("genieTapToInterrupt")
    : listening || textOnly
      ? t("genieTapToTalk")
      : langNative;

  return (
    <>
      {!open && (
        <button
          type="button"
          className="genie-fab no-print"
          onClick={() => openPanel()}
          aria-label={t("genieAsk")}
          data-testid="genie-fab"
        >
          <GenieLamp />
          {readyDot && <span className="genie-fab-dot" data-testid="genie-fab-dot" aria-label={t("genieResearchReady")} />}
          <span>{t("genieAsk")}</span>
        </button>
      )}

      {open && (
        <section
          className={`genie-panel genie-sheet no-print ${minimized ? "genie-minimized" : ""}`}
          role="dialog"
          aria-label={t("genieTitle")}
          data-testid="genie-panel"
          data-text-only={textOnly ? "true" : "false"}
        >
          <div className="genie-sheet-top">
            <span className="genie-drag-handle" aria-hidden="true" />
            <span className="genie-sheet-top-actions">
              <button
                type="button"
                className="genie-sheet-icon-btn genie-sheet-icon-btn-ghost"
                data-testid="genie-clear"
                onClick={() => {
                  // Clear chat: remove the conversation — and stop any
                  // reply or turn still in flight, or it lands after
                  // the clear and the conversation visibly comes back.
                  // (The pending reply timer, a Talk turn in its 1.8s
                  // silence window, and un-flushed Live transcript
                  // text are all cancelled here.) A fresh greeting is
                  // shown so the panel is never empty. This does NOT
                  // end the session: Talk keeps listening. End does
                  // that, and also wipes the session's Talk turns.
                  // (In browser Talk, a reply cancelled by Clear would
                  // otherwise leave Talk silent — recognition was
                  // aborted when the turn finalized and only the
                  // reply's end would have restarted it — so Clear
                  // restarts listening itself. In Live Talk the session
                  // keeps running and its own state machine owns
                  // listening. Clearing mid-turn needs no restart:
                  // recognition is still live and startListening is a
                  // no-op while it is.)
                  cancelSpeech();
                  if (timerRef.current) {
                    clearTimeout(timerRef.current);
                    timerRef.current = null;
                  }
                  if (silenceTimerRef.current) {
                    clearTimeout(silenceTimerRef.current);
                    silenceTimerRef.current = null;
                  }
                  setThinking(false);
                  finalizingRef.current = false;
                  finalRef.current = "";
                  interimRef.current = "";
                  heardRef.current = false;
                  setLiveTranscript("");
                  liveUserTextRef.current = "";
                  liveModelTextRef.current = "";
                  // Live turn in flight: suppress its remaining
                  // transcripts/audio in the engine, or turnComplete
                  // re-pushes the cleared conversation into the panel.
                  liveSessionRef.current?.discardCurrentTurn();
                  setTalkMessages([]);
                  setAnswerLinks([]);
                  setAnswerSummary("");
                  // A typed question still in flight is abandoned by an
                  // explicit Clear, like the turn it belongs to.
                  if (textRetryRef.current) {
                    clearInterval(textRetryRef.current);
                    textRetryRef.current = null;
                  }
                  pendingTextsRef.current = [];
                  setTextError(null);
                  pushTalkMsg("genie", t("genieGreeting"), langRef.current);
                  if (talkEngineRef.current === "browser" && !micDeniedRef.current && !langUnsupportedRef.current) {
                    startListening({ fromGesture: true });
                  }
                }}
                aria-label={t("genieClear")}
                title={t("genieClear")}
              >
                ⟲
              </button>
              <button
                type="button"
                className="genie-sheet-icon-btn genie-sheet-icon-btn-ghost"
                onClick={() => setMinimized((m) => !m)}
                aria-label={minimized ? t("genieExpand") : t("genieMinimize")}
                data-testid="genie-minimize"
              >
                {minimized ? "▢" : "—"}
              </button>
              <button
                type="button"
                className="genie-sheet-icon-btn genie-sheet-close"
                onClick={closePanel}
                aria-label={t("genieClose")}
                data-testid="genie-close"
              >
                ✕
              </button>
            </span>
          </div>

          {!minimized && (
            <>
              <div className="genie-sheet-header">
                <div className="genie-sheet-brand">
                  <span className="genie-sheet-title">
                    <svg className="genie-sparkle" width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.7 6.1L20 10l-6.3 1.9L12 18l-1.7-6.1L4 10l6.3-1.9L12 2z"/><path d="M19 15l.8 2.7L22.5 18.5l-2.7.8L19 22l-.8-2.7-2.7-.8 2.7-.8L19 15z"/></svg>
                    {t("genieTitle")}
                  </span>
                  <span className="genie-voice-path" data-testid="genie-voice-path">
                    <span className={`genie-live-dot ${voicePath === "live" && !textOnly ? "genie-live-dot-on" : ""}`} aria-hidden="true" />
                    {textOnly ? t("genieVoicePathText") : voicePath === "live" ? t("genieLiveVoicePowered") : t("genieVoicePathBrowser")}
                  </span>
                </div>
                <div className="genie-lang-pill" role="group" aria-label={t("genieLanguage")}>
                  {LANGS.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      data-testid="genie-lang"
                      className={`genie-lang-btn ${lang === l.code ? "genie-lang-btn-active" : ""}`}
                      onClick={() => switchLanguage(l.code)}
                      aria-pressed={lang === l.code}
                    >
                      {l.code === "en" ? (<><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" style={{verticalAlign:"-3px",marginRight:4}}><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z"/></svg>EN <span aria-hidden="true">▾</span></>) : l.native}
                    </button>
                  ))}
                </div>
              </div>
              <div className="genie-mode-row">
                <div className="genie-mode-switch" role="group" aria-label={t("genieMode")}>
                  <button
                    type="button"
                    data-testid="genie-mode-ask"
                    className={`genie-mode-btn ${!researchMode ? "genie-mode-btn-active" : ""}`}
                    onClick={() => switchMode(false)}
                  >
                    {t("genieAskMode")}
                  </button>
                  <button
                    type="button"
                    data-testid="genie-mode-research"
                    className={`genie-mode-btn ${researchMode ? "genie-mode-btn-active" : ""}`}
                    onClick={() => switchMode(true)}
                  >
                    {t("genieResearchMode")}
                  </button>
                </div>
              </div>
              {researchMode && (
                <div className="genie-live-note px-3 pt-1" data-testid="genie-research-note">
                  {t("genieResearchNote")}
                </div>
              )}

              <div className="genie-talk-status" data-testid="genie-talk-status">
                <div className={`genie-orb-wrap ${listening ? "genie-orb-listening" : speaking ? "genie-orb-speaking" : thinking ? "genie-orb-thinking" : ""}`}>
                  <svg className="genie-orb-waves" viewBox="0 0 560 200" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M0 100 C70 55 120 145 190 100 C250 62 310 138 370 100 C430 62 490 145 560 100" fill="none" stroke="rgba(20,184,166,.45)" strokeWidth="2"/>
                    <path d="M0 100 C80 130 140 70 210 100 C270 126 330 74 400 100 C460 122 510 78 560 100" fill="none" stroke="rgba(16,185,129,.35)" strokeWidth="2"/>
                    <path d="M0 100 C60 82 150 118 220 100 C290 82 360 118 430 100 C480 88 520 112 560 100" fill="rgba(45,212,191,.14)" stroke="rgba(45,212,191,.25)" strokeWidth="1.5"/>
                  </svg>
                  <span className="genie-orb-ring genie-orb-ring-1" aria-hidden="true" />
                  <span className="genie-orb-ring genie-orb-ring-2" aria-hidden="true" />
                <button
                  type="button"
                  className={`genie-listen-circle ${listening ? "genie-listening-on" : speaking ? "genie-speaking-on" : micDenied ? "genie-mic-denied" : ""}`}
                  onClick={() => {
                    if (textOnlyRef.current) {
                      // The one way voice starts after a typed answer:
                      // a deliberate mic tap (user gesture, iOS rule).
                      enterTalk();
                      return;
                    }
                    if (speaking) {
                      // Tap while Genie speaks = interrupt on purpose:
                      // stop its reply and open the mic so the user
                      // takes the turn. (In browser Talk there is
                      // nothing to interrupt — recognition is already
                      // paused while the reply speaks — so this is
                      // Live only.)
                      if (talkEngineRef.current === "live" && liveSessionRef.current) {
                        liveSessionRef.current.interruptByUser();
                      }
                      return;
                    }
                    if (micDeniedRef.current || langUnsupportedRef.current) {
                      // Tapping the circle retries the mic: clear the
                      // denied / unsupported flags and start listening
                      // again. If the browser still refuses, onerror
                      // fires and the state comes back with its note.
                      // In Live mode the retry re-starts the Live
                      // session; after a Live fallback it restarts
                      // browser recognition.
                      micDeniedRef.current = false;
                      setMicDenied(false);
                      langUnsupportedRef.current = false;
                      setLangUnsupported(false);
                      errCountRef.current = 0;
                      if (talkEngineRef.current === "live") {
                        startLiveTalk();
                      } else {
                        startListening({ fromGesture: true });
                      }
                      return;
                    }
                    if (talkUnsupportedRef.current) {
                      // Deliberate retry after a terminal failure: clear
                      // the flag first, or the status would go blank
                      // (startListening clears the note while the flag
                      // still forces the status to show it). If the
                      // browser has no voice path either, startListening
                      // puts the notice straight back — and the onend
                      // guard refuses to restart once it is set again,
                      // so this cannot loop.
                      talkUnsupportedRef.current = false;
                      setTalkUnsupported(false);
                      errCountRef.current = 0;
                      startListening({ fromGesture: true });
                      return;
                    }
                    if (talkEngineRef.current === "live") {
                      if (!liveSessionRef.current) startLiveTalk();
                      return;
                    }
                    // A deliberate tap is a fresh attempt: reset the
                    // error count, or a tap after the retry budget was
                    // spent ("Talk stopped") would show "stopped" again
                    // on the very next error with no retries at all.
                    if (!listening) {
                      errCountRef.current = 0;
                      startListening({ fromGesture: true });
                    }
                  }}
                  aria-label={talkStatus}
                  data-testid="genie-listen-circle"
                >
                  <svg className="genie-orb-mic" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>
                  <span className="genie-talk-state">{orbTitle}</span>
                  <span className="genie-orb-sub">{orbSub}</span>
                </button>
                </div>
                <div className="genie-transcript" data-testid="genie-transcript">
                  {liveTranscript ? `${t("genieHeard")}: “${liveTranscript}”` : " "}
                </div>
                {talkNoteText && !talkUnsupported && (
                  <div className="genie-talk-note" data-testid="genie-talk-note">
                    {talkNoteText}
                  </div>
                )}
                {langUnsupported && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary"
                    onClick={talkInEnglish}
                    data-testid="genie-talk-english"
                  >
                    {t("genieTalkInEnglish")}
                  </button>
                )}
              </div>

              <div className="genie-messages" data-testid="genie-messages">
                {talkMessages.map((m) => (
                  <div key={m.id} className={`genie-msg ${m.role === "user" ? "genie-msg-user" : "genie-msg-genie"}`}>
                    <div className="genie-msg-text">{m.text}</div>
                    {m.pending && (
                      <div className="genie-msg-pending" data-testid="genie-text-pending">
                        {t("genieTextSending")}
                      </div>
                    )}
                  </div>
                ))}
                {thinking && (
                  <div className="genie-msg genie-msg-genie" data-testid="genie-thinking">
                    <div className="genie-msg-text">
                      <span className="genie-dots">
                        <span>.</span>
                        <span>.</span>
                        <span>.</span>
                      </span>{" "}
                      {t("genieThinking")}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {textError && (
                <div className="genie-text-error" data-testid="genie-text-error">
                  {t("genieTextFailed")}{" "}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger"
                    onClick={retryTextDelivery}
                    data-testid="genie-text-retry"
                  >
                    {t("genieTextRetry")}
                  </button>
                </div>
              )}

              <div className="genie-sheet-chips" data-testid="genie-sheet-chips">
                <button type="button" className="genie-sheet-chip" data-testid="genie-chip-watch" onClick={() => sendChipPrompt(t("genieChipWatchPrompt"))}>✨ {t("genieChipWatch")}</button>
                <button type="button" className="genie-sheet-chip" data-testid="genie-chip-sectors" onClick={() => sendChipPrompt(t("genieChipSectorsPrompt"))}>📈 {t("genieChipSectors")}</button>
                <button type="button" className="genie-sheet-chip" data-testid="genie-chip-gtt" onClick={() => sendChipPrompt(t("genieChipGttPrompt"))}>📊 {t("genieChipGtt")}</button>
                <button type="button" className="genie-sheet-chip" data-testid="genie-chip-paper" onClick={() => sendChipPrompt(t("genieChipPaperPrompt"))}>🔄 {t("genieChipPaper")}</button>
              </div>

              {answerLinks.length > 0 && (
                <div className="genie-answer-links" data-testid="genie-answer-links">
                  <div className="genie-answer-source">
                    {answerSource === "app" ? t("genieAnswerFrom") : t("genieAnswerGeneral")}
                    {ctx.dataAsOf ? ` · ${t("asOf")} ${ctx.dataAsOf}` : ""}
                  </div>
                  {answerSummary && (
                    <div className="genie-answer-summary" data-testid="genie-answer-summary">
                      <span className="genie-answer-summary-label">{t("genieAnswerSummary")}</span> {answerSummary}
                    </div>
                  )}
                  <div className="small text-secondary">{t("genieAnswerLinks")}</div>
                  <div className="d-flex flex-wrap gap-2 mt-1">
                    {answerLinks.map((l) => (
                      <button
                        key={`${l.view}-${l.symbol ?? ""}`}
                        type="button"
                        className="btn btn-sm btn-outline-success"
                        onClick={() => onNavigate?.(l.view, l.symbol)}
                      >
                        {t(l.labelKey)}
                        {l.symbol ? ` · ${l.symbol}` : ""}
                      </button>
                    ))}
                  </div>
                  <div className="genie-answer-disclaimer">{t("genieHomeDisclaimer")}</div>
                </div>
              )}

              <div className="genie-sheet-foot">
                <button
                  type="button"
                  className="genie-end"
                  onClick={endTalk}
                  data-testid="genie-end"
                >
                  <span className="genie-end-square" aria-hidden="true" /> {t("genieEndCall")}
                </button>
                <div className="genie-sheet-footer" data-testid="genie-sheet-footer">
                  {t("genieSheetFooter")}
                  {!textOnly && liveConfigured && (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="genie-live-more"
                        onClick={() => setLiveFreeExpanded((v) => !v)}
                        aria-expanded={liveFreeExpanded}
                        data-testid="genie-live-free-more"
                      >
                        {t("genieLiveFreeMore")}
                      </button>
                    </>
                  )}
                </div>
                {!textOnly && liveConfigured && (
                  <div className="genie-live-note" data-testid="genie-live-free-note">
                    {t("genieLiveFreeNote")}
                    {liveFreeExpanded && (
                      <div className="genie-live-details" data-testid="genie-live-free-detail">
                        {t("genieLiveFreeDetails")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
