#!/usr/bin/env node
/**
 * IndiaInvest regression smoke suite.
 *
 * Covers every item in QUALITY-BAR.md that can be checked without the
 * user's phone. Two halves:
 *
 *   1. STATIC — invariants read from the repo (weights agreement,
 *      trust rule, disclaimers, Talk-only, pre-market thresholds, nav,
 *      paper-only). No build, no network, no deps.
 *   2. LIVE — smoke checks against a running deployment (default
 *      https://indiainvest.vercel.app, override with BASE_URL).
 *      Homepage 200 + key flows reachable. Live data may be
 *      unavailable (Yahoo 401s, market closed) — the checks assert
 *      shape and honest labelling, never a particular price.
 *
 * Usage:
 *   npm run test:regression            # static + live (default base)
 *   BASE_URL=http://localhost:3000 npm run test:regression
 *   SKIP_LIVE=1 npm run test:regression  # static only (offline)
 *
 * Exit 0 = all checks passed (or live skipped). Exit 1 = any FAIL.
 * Items that need his phone are NOT in this script — they live in
 * tests/regression-checklist.md and are never marked green here.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = (process.env.BASE_URL || "https://indiainvest.vercel.app").replace(/\/$/, "");
const SKIP_LIVE = process.env.SKIP_LIVE === "1";

let pass = 0;
let fail = 0;
const failures = [];

function read(rel) {
  return readFileSync(join(ROOT, rel), "utf8");
}
function check(id, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  PASS ${id}`);
  } else {
    fail++;
    failures.push(id);
    console.log(`  FAIL ${id}${detail ? ` — ${detail}` : ""}`);
  }
}
function has(rel, needle) {
  try {
    return read(rel).includes(needle);
  } catch {
    return false;
  }
}
function count(rel, needle) {
  try {
    return read(rel).split(needle).length - 1;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- static
console.log("STATIC — repo invariants (QUALITY-BAR.md)");

const i18n = read("lib/i18n.ts");
const genie = read("lib/genie.ts");
const engine = read("lib/engine.ts");
const explain = read("lib/explain.ts");
const premarket = read("lib/premarket.ts");
const genieTsx = read("components/Genie.tsx");
const page = read("app/app/page.tsx");
const hero = read("app/page.tsx");
const genieLive = read("lib/genie-live.ts");

// Scoring: one weight set everywhere (Momentum 30 / Value 20 / Quality 20 / S&D 30)
check("weights-i18n-en", i18n.includes("Momentum 30%, Value 20%, Quality 20%, S&D setup 30%"));
check("weights-i18n-te", i18n.includes("మొమెంటం 30%, విలువ 20%, నాణ్యత 20%, S&D సెటప్ 30%"));
check("weights-i18n-gu", i18n.includes("મોમેન્ટમ 30%, મૂલ્ય 20%, ગુણવત્તા 20%, S&D સેટઅપ 30%"));
check("weights-genie", genie.includes("Momentum 30, Value 20, Quality 20"));
check("weights-engine", engine.includes("export function scoreStock"));
check(
  "weights-compare-labelled",
  i18n.includes("Compare uses a different composite") &&
    i18n.includes("Value 30%, Quality 25%, Momentum 25%, S&D setup 20%") &&
    genie.includes("value (30%), quality (25%), momentum (25%)"),
  "Compare composite must stay labelled as its own set",
);

// Data trust: hard rule + zone wording
check("trust-withheld-sample", explain.includes("if (args.sampleMode) return \"withheld\""));
check("trust-withheld-half", explain.includes("Math.ceil(total / 2)"));
check("zone-near-pct-3", explain.includes("NEAR_ZONE_PCT = 3"));
check(
  "zone-reliance-wording",
  explain.includes("RELIANCE") && explain.includes("12%"),
  "the RELIANCE 12%-above case is pinned in lib/explain.ts",
);

// Never advice / paper-only
check(
  "disclaimer-text",
  i18n.includes("Not investment advice") &&
    i18n.includes("Paper trading only — no live orders, no broker connected."),
);
check("disclaimer-on-pages", count("app/app/page.tsx", "<Disclaimer") >= 5, `found ${count("app/app/page.tsx", "<Disclaimer")} <Disclaimer uses`);
check("paper-cash-10lakh", engine.includes("PAPER_START_CASH = 1000000"));
check("universe-200", read("lib/universe.ts").includes("200 NSE-listed stocks"));
check("no-kite-backbone", read("lib/yahoo.ts").includes("No Zerodha/Kite dependency"));

// Pre-market card: fixed thresholds, chip cap is structural (4 chip ids)
check("premarket-thresholds", premarket.includes("VERDICT_UP = 0.5") && premarket.includes("VERDICT_DOWN = -0.5"));
check(
  "premarket-chips-max-4",
  premarket.includes('id: "fii" | "vix" | "brent" | "us"'),
  "exactly the four chips FII/VIX/Brent/US",
);
check("premarket-asof", premarket.includes("asOf") && premarket.includes("baseClose"));
check("premarket-card-leads", has("components/PremarketCard.tsx", 'data-testid="premarket-card"'));

// Genie Talk-only + ephemeral + grounded
check("genie-talk-only", genieTsx.includes("TALK ONLY"));
check(
  "genie-no-typing-fallback",
  !genieTsx.includes("<textarea") && !/<input[^>]*type="text"/.test(genieTsx),
  "no text input may exist in Genie.tsx",
);
check("genie-ephemeral", genieTsx.toLowerCase().includes("ephemeral"));
check("genie-live-model", genieLive.includes('LIVE_MODEL = "gemini-4-live"'));
check(
  "genie-live-fallback-model",
  genieLive.includes('LIVE_FALLBACK_MODEL = "gemini-3.8-live"') &&
    genieLive.includes("connectFallback") &&
    genieLive.includes("ThinkingLevel.MINIMAL") &&
    read("app/api/genie-live-token/route.ts").includes("ALLOWED_MODELS") &&
    read("app/api/genie-live-token/route.ts").includes("model_not_allowed"),
  "gemini-4-live primary (MINIMAL thinking), seamless gemini-3.8-live fallback, token locked per model",
);
check(
  "genie-voice-sheet",
  ["genie-sheet", "genie-drag-handle", "genie-orb-waves", "genie-sheet-chips",
   "genie-chip-watch", "genie-chip-sectors", "genie-chip-gtt", "genie-chip-paper",
   "genie-sheet-footer", "sendChipPrompt"].every((d) => genieTsx.includes(d)) &&
    read("lib/i18n.ts").includes("Hello! I'm Genie, your IndiaInvest assistant. Ask me about signals, paper trading, sectors, or GTT paper triggers. Signals are screening results, not advice. What would you like to explore today?") &&
    read("app/globals.css").includes(".genie-sheet"),
  "voice bottom sheet matches the Dec 12 reference; chips feed the existing prompt pipeline",
);
check("genie-session-cap", genieLive.includes("LIVE_MAX_SESSION_MS"));

// iOS Safari voice rules (Dec 20, 2026 audit vs ~/AGENTS.md):
// gesture-only recognition start, mic priming, 15s watchdog, plain
// errors, Heard interim, diagnostics without speech content,
// stale-tab banner, no MediaRecorder (recorder rules N/A).
const genieVoice = read("lib/genie-voice.ts");
check("ios-voice-lib", genieVoice.includes("RECOGNITION_WATCHDOG_MS = 15_000") &&
  genieVoice.includes("primeMic") && genieVoice.includes("mapRecognitionError") &&
  genieVoice.includes("__GENIE_DIAGNOSTICS__"));
check("ios-gesture-only-start", genieTsx.includes("rec.start.blocked-non-gesture") &&
  genieTsx.includes("startListening({ fromGesture: true })") &&
  genieTsx.includes("fallbackTapMic"));
check("ios-mic-priming", genieTsx.includes("primeMic()") && genieTsx.includes("mic.prime.enter"));
check("ios-watchdog", genieTsx.includes("rec.watchdog") && genieTsx.includes("RECOGNITION_WATCHDOG_MS"));
check("ios-plain-errors", ["genieNetworkError", "genieMicUnavailable", "genieHeard"].every((k) => count("lib/i18n.ts", k) >= 3),
  "new voice strings must exist in EN+TE+GU");
check("ios-heard-interim", genieTsx.includes('t("genieHeard")'));
check("no-media-recorder", !genieTsx.includes("MediaRecorder") && !genieLive.includes("MediaRecorder"),
  "no voice-note recorder exists; if added it must follow the iOS recorder rules");
check("stale-tab-banner", read("app/layout.tsx").includes("StaleTabBanner") &&
  read("components/StaleTabBanner.tsx").includes("version.json"));
check("build-version-sync", (() => {
  const m = read("lib/build-version.ts").match(/BUILD_ID = "([^"]+)"/);
  const v = JSON.parse(read("public/version.json"));
  return !!m && m[1] === v.build;
})(), "lib/build-version.ts and public/version.json must bump together");
// SEBI wording (Dec 20): no suggested-pick / buy-signal phrasing in UI copy.
check("sebi-no-suggested-pick", !i18n.includes("Suggested by the screen") &&
  !i18n.includes("suggested pick") && !genie.includes("suggested pick"));
check("sebi-no-buy-signals-copy", !i18n.includes("No buy signals") &&
  !i18n.includes("Buy setup") && i18n.includes("screening only, not a recommendation"));
// Rename (Dec 24, 2026): "Analyst Take" -> "Today's Market Summary"
// everywhere user-facing (EN/TE/GU panel, Genie help/intent/snapshot,
// Genie Live tool + system prompt). The old name survives ONLY as a
// lowercase intent alias keyword so users who learned it still land
// on the panel. Internal code names (buildAnalystTake, atTitle,
// AnalystTakePanel, snapshot "analyst" section key) stay by design.
check("rename-market-summary-titles",
  i18n.includes('atTitle: "Today\'s Market Summary"') &&
    i18n.includes('atTitle: "నేటి మార్కెట్ సారాంశం"') &&
    i18n.includes('atTitle: "આજનો બજાર સારાંશ"') &&
    i18n.includes("Rule-based summary of today's screening data — not advice."),
  "panel title + subtitle in EN/TE/GU");
check("rename-no-old-title-user-facing",
  ![i18n, genie, genieLive, page, genieTsx, read("lib/analyst.ts")].some((src) =>
    src.includes("Analyst Take") || src.includes("విశ్లేషకుల అభిప్రాయం") || src.includes("વિશ્લેષકનો અભિપ્રાય")),
  "no user-facing Analyst Take string outside the lowercase alias");
check("rename-genie-alias-kept",
  genie.includes('"analyst take"') && genie.includes('"market summary"') &&
    genie.includes("మార్కెట్ సారాంశం") && genie.includes("બજાર સારાંશ") &&
    genie.includes('analyst: "Today\'s Market Summary"') &&
    genieLive.includes("Today's Market Summary, and the paper-trading balance"),
  "old name kept as intent alias; new name in Genie + Live snapshot/tool");
// QA fix round (Dec 20): generation guard on every async voice start,
// network-note preservation, gesture-expiry, TE/GU SEBI parity.
check("voice-generation-guard-wiring",
  genieVoice.includes("isSessionCurrent") && genieVoice.includes("restartAction") &&
    genieTsx.includes("sessionGenRef") && genieTsx.includes("sessionCurrent(generation)") &&
    genieTsx.includes("End/close while news was loading") &&
    genieTsx.includes("handleLiveFailure(kind, generation)"),
  "async starts (news, prime, timers, Live callbacks) must check the session generation");
check("voice-network-note-preserved",
  genieTsx.includes("networkNoteRef") && genieTsx.includes("preserve-note") &&
    genieVoice.includes("networkNoteShowing"),
  "iOS restart/onend must not clobber the no-connection note");
check("voice-gesture-expiry-not-mic-denied",
  genieVoice.includes("isGestureExpiryLikely") && genieTsx.includes("gestureExpired") &&
    count("lib/i18n.ts", "genieGestureExpired") >= 3,
  "slow Allow must read as tap-again in EN+TE+GU, never mic-denied");
check("sebi-te-gu-parity",
  !genie.includes("సూచించిన ఎంపిక") && !genie.includes("સૂચવેલી પસંદગી") &&
    !genie.includes("డిమాండ్ జోన్‌లో కొని") && !genie.includes("ડિમાન્ડ ઝોનમાં ખરીદીને") &&
    !i18n.includes("Why this pick") &&
    i18n.includes("సిగ్నల్స్ స్క్రీనింగ్ ఫలితాలు మాత్రమే, సలహా కాదు") &&
    i18n.includes("સિગ્નલ માત્ર સ્ક્રીનિંગ પરિણામો છે, સલાહ નથી"),
  "TE/GU compare/zones/greetings must match EN screening-not-advice wording");
check("auri-ask-heard-i18n",
  read("components/AuriShell.tsx").includes('t("genieHeard")') &&
    !read("components/AuriShell.tsx").includes("Heard:"),
  "ask-bar Heard interim must be localized");
// QA fix round 2 (Dec 20): genie-live.ts ended-after-await — the
// behavioural proof lives in scripts/genie-voice.test.mjs (mock
// transport: End during connect/mic/fallback/reconnect closes the
// socket, stops tracks, no orphan); these pin the structure in
// lib/genie-live.ts itself, not just Genie.tsx.
const sliceBetween = (src, start, end) => {
  const a = src.indexOf(start); const b = a >= 0 ? src.indexOf(end, a + start.length) : -1;
  return a >= 0 && b > a ? src.slice(a, b) : "";
};
const connectLiveFn = sliceBetween(genieLive, "private async connectLive", "private handleMessage");
check("live-ended-after-connect-closes-orphan",
  connectLiveFn.includes("gen !== this.connectGen") &&
    connectLiveFn.includes("connected.close()") &&
    connectLiveFn.includes("this.session = null") &&
    genieLive.includes("this.connectGen++"),
  "a connect resolving after End/close/switch must close its socket, never assign an orphan");
const startMicFn = sliceBetween(genieLive, "private async startMic", "private playAudio");
check("live-ended-after-mic-stops-tracks",
  (startMicFn.match(/this\.ended/g) || []).length >= 4 &&
    startMicFn.includes("track.stop()") && startMicFn.includes("this.teardownAudio()"),
  "End during mic prompt/resume/worklet must stop tracks and close the ctx");
// QA fix round 3 (Dec 20): superseded connect REJECTING must not
// kill the live fallback — connectLive returns a generation
// sentinel (never throws) and start/connectFallback/reconnect all
// check it before fail()/fallback. Behavioural proof (primary
// onerror -> fallback live -> primary rejects; fallback and
// reconnect superseded rejects; tool-loop ended-in-catch) lives in
// scripts/genie-voice.test.mjs cases 6-9.
check("live-superseded-reject-sentinel",
  genieLive.includes("interface ConnectLiveResult") &&
    connectLiveFn.includes("return { gen, ok: false, error: e }") &&
    genieLive.includes("attempt.gen === this.connectGen") &&
    (genieLive.match(/attempt\.gen !== this\.connectGen/g) || []).length >= 2 &&
    (genieLive.match(/sentinelGen !== this\.connectGen/g) || []).length >= 3,
  "every connectLive caller must check the generation sentinel before fail/fallback");
const toolLoopFn = sliceBetween(genieLive, "private async handleToolCalls", "discardCurrentTurn()");
check("live-tool-loop-ended-in-catch",
  (toolLoopFn.match(/if \(this\.ended\) return/g) || []).length >= 2,
  "tool loop must stop on End in both the success and catch paths");
const startTimersFn = sliceBetween(genieLive, "private startTimers", "private armResumptionDeadline");
check("live-starttimers-ended-guard",
  startTimersFn.includes("if (this.ended) return"),
  "timers must never arm on an ended session");
check("live-clear-discard-turn",
  genieLive.includes("discardCurrentTurn") && genieLive.includes("suppressTurn") &&
    genieTsx.includes("liveSessionRef.current?.discardCurrentTurn()"),
  "Clear during a Live turn must suppress the in-flight turn, not re-push it");
check("voice-gesture-cap-dictation",
  genieVoice.includes("MAX_GESTURE_TAP_RETRIES") && genieVoice.includes("gestureExpiryNote") &&
    genieTsx.includes("gestureCountRef") && count("lib/i18n.ts", "genieDictationOff") >= 3 &&
    i18n.includes("Settings > General > Keyboard > Dictation"),
  "tap-again must cap into Dictation settings guidance (EN+TE+GU), not loop");
const switchLangFn = sliceBetween(genieTsx, "function switchLanguage", "function enterTalk");
check("voice-lang-switch-prime-reset",
  switchLangFn.includes("startingRef.current = false") &&
    switchLangFn.includes("errCountRef.current = 0") &&
    switchLangFn.includes("startingGenRef.current = generation"),
  "language switch during a mic prime must release startingRef and reset error budgets");
check("sebi-gtt-engine-chips",
  !engine.includes("Buy setup") && !engine.includes("Sell setup") &&
    engine.includes("screening flag, not a buy recommendation") &&
    genie.includes("paper trigger is an instruction") &&
    !genie.includes("order is an instruction"),
  "GTT explainer + flag chips must be paper/screening wording, never order/buy/sell setup");
check("voice-watchdog-rearmed-on-empty-result",
  genieTsx.includes("armWatchdog") && genieTsx.includes("Empty result"),
  "an empty recognition result must re-arm the 15s watchdog");
check(
  "genie-grounded",
  genieLive.includes("never invent them") || genieLive.includes("If the fundamentals are not loaded"),
  "Genie must say so when fundamentals are missing, never invent",
);

// Genie-first home (Dec 8, 2026): mascot hero on the dashboard,
// deep links, answer link cards with source labels, research dot
// (boolean only — Talk stays ephemeral). The home screen's text
// input is the user-directed Talk-only exception for the home
// screen only; the Genie panel itself stays voice-only (see
// genie-no-typing-fallback above).
const genieFace = read("components/GenieFace.tsx");
const genieLinks = read("lib/genie-links.ts");
check("genie-home-face", genieFace.includes("genie-face") && genieFace.includes("genie-home"));
check("genie-home-chips", ["genie-chip-research", "genie-chip-ask", "genie-chip-app"].every((d) => genieFace.includes(d)));
check("genie-home-mic-text", genieFace.includes("genie-home-mic") && genieFace.includes("genie-home-text"));
check("genie-home-i18n", ["genieHomeGreeting", "genieHomeDisclaimer", "genieChipResearch", "genieChipAsk", "genieChipGoToApp"].every((k) => i18n.includes(k)));
check("genie-home-deeplink", page.includes("?view=") && page.includes("deepLinkSymbol"));
check("genie-home-answer-links", genieTsx.includes("genie-answer-links") && genieTsx.includes("genieAnswerFrom"));
check("genie-home-links-lib", genieLinks.includes("deriveAnswerLinks") && genieLinks.includes("findMentionedStock"));
check("genie-home-ready-dot", genieTsx.includes("genie-fab-dot") && genieFace.includes("genie-ready-dot"));
check("genie-home-backtest-symbol", page.includes("backtestSymbol") && page.includes("initialSymbol"));
check("genie-home-text-live", genieLive.includes("sendText"));
check("genie-home-reduced-motion", read("app/globals.css").includes("genie-face") && read("app/globals.css").includes("prefers-reduced-motion"));

// Text-question delivery fix (Dec 8, 2026 — live-browser UAT HIGH):
// the typed question must show at once as a pending user message and
// reach the pipeline (Live sendText, or the browser answerQuestion
// fallback when Live is out / no session appears) — never a silent
// drop. The old code retried sendText for 10 s and then gave up with
// no message and no error; mic-denied left talkEngineRef "live" so
// the browser branch was unreachable, and that branch was itself
// gated on the mic.
check(
  "genie-text-pending-shown",
  genieTsx.includes("genie-text-pending") && genieTsx.includes("genieTextSending") && genieTsx.includes("pending: true"),
  "the typed question must render at once as a pending user message",
);
const deliverFn = (() => {
  const start = genieTsx.indexOf("function deliverPendingText()");
  const end = genieTsx.indexOf("function startTextDeliveryLoop()");
  return start >= 0 && end > start ? genieTsx.slice(start, end) : "";
})();
check(
  "genie-text-no-mic-gate",
  deliverFn.includes("deliverTextViaBrowser") && !deliverFn.includes("micDeniedRef") && !deliverFn.includes("langUnsupportedRef"),
  "the browser fallback for a typed question must not be gated on mic permission or recognition language",
);
check(
  "genie-text-live-failed-fallback",
  genieTsx.includes("liveFailedRef") && genieTsx.includes("deliverTextViaBrowser"),
  "a definitively failed Live session must fall through to the browser answer",
);
check(
  "genie-text-no-session-fallback",
  genieTsx.includes("TEXT_NO_SESSION_FALLBACK_MS") && genieTsx.includes("deliverPendingText"),
  "no Live session within the window must answer from the browser instead of starving",
);
check(
  "genie-text-error-retry",
  genieTsx.includes("genie-text-error") && genieTsx.includes("genie-text-retry") && genieTsx.includes("retryTextDelivery") && genieTsx.includes("genieTextFailed"),
  "an ultimately undeliverable question must show a visible error with a retry",
);
check(
  "genie-text-waits-for-data",
  genieTsx.includes("TEXT_DATA_WAIT_MS") && genieTsx.includes("waitingForData") && genieTsx.includes("ctxRef.current.loading"),
  "the browser fallback must wait for the data load to settle so a stock question answers from real figures, not an empty universe",
);
// Slow-load generic-answer fix (Dec 8, 2026 fix round 2 — re-QA Low):
// a question naming a universe stock must never fall through to a
// generic explainer when that stock's data never arrived — it must
// say the data couldn't load. And while the load is still running,
// a named-but-missing stock waits longer than the generic bound.
check(
  "genie-text-stock-unavailable-labelled",
  genie.includes("findUniverseStock") && genie.includes("stockUnavailableAnswer") &&
    genie.includes("couldn't load live data for"),
  "a question naming a stock whose data never arrived must answer that the data couldn't load, never a generic explainer",
);
check(
  "genie-text-stock-data-wait-extended",
  genieTsx.includes("TEXT_STOCK_DATA_WAIT_MS") && genieTsx.includes("namedStockMissing") &&
    deliverFn.includes("namedStockMissing") && deliverFn.includes("TEXT_STOCK_DATA_WAIT_MS"),
  "the browser fallback must wait longer for a named stock that hasn't arrived yet, while the load is still running",
);
check(
  "genie-text-pending-survives-restart",
  genieTsx.includes("prev.filter((m) => m.pending)"),
  "a pending question must survive a session restart (research-chip mode switch), not be wiped by stopAll",
);
// Mode-switch stall fix (Dec 8, 2026 fix round 2 — re-QA HIGH):
// stopAll() clears the delivery interval, so a session restart must
// restart the loop when a typed question is still owed an answer —
// otherwise the 10 s / data-wait / 60 s fallbacks can never fire and
// the question stalls on "Sending…" forever. The check above only
// asserts the message survives; this one asserts delivery resumes.
const enterTalkFn = (() => {
  const start = genieTsx.indexOf("function enterTalk()");
  const end = genieTsx.indexOf("function talkInEnglish()");
  return start >= 0 && end > start ? genieTsx.slice(start, end) : "";
})();
check(
  "genie-text-loop-restarts-on-session-restart",
  enterTalkFn.includes("pendingTextsRef.current.length") && enterTalkFn.includes("startTextDeliveryLoop()"),
  "enterTalk must restart the delivery loop when pending questions survive a session restart (mode toggle / research request)",
);
check(
  "genie-text-summary",
  genieTsx.includes("genie-answer-summary") && genieTsx.includes("genieAnswerSummary") &&
    genieLinks.includes("summarizeReply") && read("app/globals.css").includes("genie-answer-summary"),
  "the answer card must carry a condensed 2–3-line summary of the reply",
);
check(
  "genie-text-research-chip-same-path",
  page.includes('setGenieTextReq({ text: "I want to research a stock"'),
  "the research chip must route its question through the same text pipeline",
);
// Deep-link no-flash (Dec 8, 2026 fix, medium): the symbol is applied
// on mount — before the first data batch renders — and the symbol
// views get an empty list while the deep-linked stock hasn't arrived,
// so they render their loading state instead of the first loaded
// stock's data (the ?? stocks[0] fallback). The backtest-symbol fix
// (initialSymbol + sync effect) must stay intact.
check(
  "genie-home-deeplink-before-paint",
  page.includes("useIsomorphicLayoutEffect(() => {") && page.includes("setBacktestSymbol(sym)"),
  "the deep-link parse must be a layout effect so the symbol lands before first paint (BacktestView's picker initialises from the prop)",
);
check(
  "genie-home-deeplink-mount-symbol",
  page.includes("UNIVERSE.some((u) => u.symbol === sym)") &&
    page.includes("setResultsSymbol(sym)") && page.includes("setHealthSymbol(sym)") && page.includes("setBacktestSymbol(sym)"),
  "the deep-link symbol must be validated against the universe and applied on mount",
);
check(
  "genie-home-deeplink-no-substitute",
  page.includes("gatedStocks") && page.includes("deepLinkPending") &&
    page.includes("stocks={gatedStocks}"),
  "symbol views must get an empty list while the deep-linked stock is still loading",
);
check(
  "genie-home-deeplink-resolves-early",
  !/if \(!deepLinkSymbol \|\| loading \|\| !stocks\.length\) return;/.test(page),
  "deep-link resolution must not wait for the whole load to finish",
);
check(
  "genie-home-backtest-fallback-symbol",
  page.includes('<option value={symbol}>{symbol}</option>') && !page.includes('<option value="RELIANCE">RELIANCE</option>'),
  "BacktestView's empty-stocks fallback option must show the current symbol — a hardcoded RELIANCE option makes the browser select it while the deep-linked stock is still loading",
);
check(
  "genie-home-backtest-symbol-intact",
  page.includes("backtestSymbol") && page.includes("initialSymbol") && page.includes("setSymbol(props.initialSymbol)"),
  "the backtest-symbol fix (initialSymbol + sync effect) must stay intact",
);

// Product shape: 5 nav groups, phases 2–4 libs present
const nav = page.match(/id: "(home|discover|portfolio|research|tools)"/g) || [];
check("nav-five-groups", new Set(nav).size === 5, `found ${new Set(nav).size} groups`);
for (const lib of ["lib/health.ts", "lib/risk.ts", "lib/thesis.ts", "lib/watchlist.ts"]) {
  check(`phase-lib-${lib}`, existsSync(join(ROOT, lib)));
}
// Portfolio Health Monitor + Results Intelligence (Dec 4): the two
// remaining assessment priorities. Both are views inside the existing
// 5 groups — phealth in My Portfolio, results in Discover.
for (const lib of ["lib/portfolio-health.ts", "lib/results.ts"]) {
  check(`phase-lib-${lib}`, existsSync(join(ROOT, lib)));
}
check(
  "nav-phealth-results",
  page.includes('{ id: "results", labelKey: "navResults" }') &&
    page.includes('{ id: "phealth", labelKey: "navPortfolioHealth" }') &&
    page.includes('phealth: "portfolio"') &&
    page.includes('results: "discover"'),
  "phealth must live in My Portfolio, results in Discover — no new top-level nav",
);
const fundLib = read("lib/fundamentals.ts");
const resultsLib = read("lib/results.ts");
const phealthLib = read("lib/portfolio-health.ts");
check(
  "results-quarterly-parser",
  fundLib.includes('sectionTable(html, "quarters")') &&
    fundLib.includes("interface QuarterlyResults") &&
    fundLib.includes("yearAgo") &&
    fundLib.includes("quarterly: parseQuarterly(page)"),
  "quarterly results must come from the Screener #quarters table, column-aligned",
);
check(
  "results-no-expectations",
  resultsLib.includes("RESULTS_EXPECTATIONS_NOTE") &&
    resultsLib.includes("cannot be judged") &&
    resultsLib.includes("no analyst estimates"),
  "expectations must never be judged — no analyst estimates in the free feed",
);
check(
  "phealth-verdicts",
  phealthLib.includes('"strengthened"') &&
    phealthLib.includes('"weakened"') &&
    phealthLib.includes("Cannot be checked") &&
    phealthLib.includes("evaluateThesis") &&
    phealthLib.includes("computeCompanyHealth"),
  "verdicts must tie thesis + health together and withhold on no live data",
);
check(
  "genie-session-cap-9min",
  genieLive.includes("LIVE_MAX_SESSION_MS = 9 * 60 * 1000") &&
    read("QUALITY-BAR.md").includes("No 15-minute server session") &&
    !read("QUALITY-BAR.md").includes("15-min free-tier cap (Nov 29)"),
  "cap figure is the verified 9-min proactive reconnection; the unverified 15-min figure must not be quoted",
);
check("quality-bar-exists", existsSync(join(ROOT, "QUALITY-BAR.md")));

// Single-page Auri shell (user, Dec 12, 2026 — supersedes the Dec 6
// W6 hero): root IS the Auri page, everything hidden behind
// conversation. No sidebar/nav/module menu anywhere; modules are
// reachable only via intent routing (lib/auri-intent.ts).
check("auri-root-is-app", hero.includes('export { default } from "./app/page"'),
  "root route must be the same single Auri page as /app");
check("auri-no-nav-chrome",
  !page.includes("app-sidebar") && !page.includes("mobile-nav") && !page.includes("sub-nav") && !page.includes("All modules"),
  "no sidebar/mobile-nav/sub-nav/modules menu may render");
check("auri-landing-exact",
  read("components/AuriShell.tsx").includes("Hi, I") &&
  read("components/AuriShell.tsx").includes("Your market-screening companion — signals and paper trading only, never advice.") &&
  read("components/AuriShell.tsx").includes("Ask about signals, sectors or paper trading...") &&
  read("lib/auri-intent.ts").includes('"Market intelligence"') &&
  read("lib/auri-intent.ts").includes('"Financial insights"'),
  "landing must carry the reference headline, ask bar and four pills");
check("auri-photo-assets",
  existsSync(join(ROOT, "public/assets/auri-owl.png")) &&
  existsSync(join(ROOT, "public/assets/auri-portrait.png")),
  "photorealistic owl + portrait crops from the mockup must exist");
check("auri-confirmation-gate",
  read("lib/auri-intent.ts").includes("requiresConfirmation") &&
  page.includes("AuriConfirmCard") && page.includes("requiresConfirmation(intent.kind)"),
  "paper-trade/watchlist mutations must stop at the confirmation card");
check("auri-reduced-motion",
  read("app/auri-shell.css").includes("prefers-reduced-motion: reduce"),
  "owl micro-motion must disable under reduced motion");
// Dec 12 addendum: phone dock (chat pinned bottom, chips sideways,
// no floating badge on phone home; desktop reference badge kept),
// WebP-first owl, asset manifest, Capacitor scaffold, iOS voice guard.
const auriCss = read("app/auri-shell.css");
check("auri-phone-dock",
  auriCss.includes(".auri-landing-dock") &&
  auriCss.includes("position: fixed") &&
  auriCss.includes("overflow-x: auto") &&
  auriCss.includes(".auri-badge-landing { display: none !important; }") &&
  read("components/AuriShell.tsx").includes('data-testid="auri-landing-dock"'),
  "phones: chat bar pinned bottom, chips single sideways row, no home badge");
check("auri-webp-first",
  existsSync(join(ROOT, "public/assets/auri-owl.webp")) &&
  existsSync(join(ROOT, "public/assets/auri-portrait.webp")) &&
  read("components/AuriShell.tsx").includes('srcSet="/assets/auri-owl.webp"'),
  "transparent WebP owl/portrait with PNG fallback via <picture>");
check("auri-asset-manifest",
  existsSync(join(ROOT, "public/assets/auri-manifest.json")) &&
  existsSync(join(ROOT, "docs/auri-assets-manifest.md")) &&
  read("public/assets/auri-manifest.json").includes('"status":"not-built"'),
  "Rive layered states documented as planned, never faked");
check("capacitor-scaffold",
  existsSync(join(ROOT, "capacitor.config.ts")) &&
  existsSync(join(ROOT, "docs/capacitor.md")) &&
  existsSync(join(ROOT, "lib/native-bridge.ts")) &&
  read("capacitor.config.ts").includes("com.indiainvest.auri"),
  "Capacitor one-codebase scaffold; API routes keep server.url path");
check("genie-ios-voice-guard",
  read("components/Genie.tsx").includes("isIOSWebKit") &&
  read("components/Genie.tsx").includes("rec.continuous = !isIOSWebKit()"),
  "iOS push-to-talk: no continuous, no timer restart, no false mic-denied");
check("app-at-app-route", existsSync(join(ROOT, "app/app/page.tsx")), "the app itself must live at /app");
// Fix round (independent QA NO-SHIP, Dec 12, 2026): B1 build OOM was
// AuriOwlPicture rendering ITSELF instead of an <img> — infinite
// element tree in SSR prerender of / and /app. Diagnostic pages are
// force-dynamic so THREE/WebGL never prerenders. M1 research opens
// the symbol card first; M2 typed questions are text-only (no mic).
check("auri-owl-no-self-recursion",
  !read("components/AuriShell.tsx").includes("<AuriOwlPicture />\n    </picture>") &&
  read("components/AuriShell.tsx").includes('src="/assets/auri-owl.png"'),
  "AuriOwlPicture must render the owl <img>, never itself (build OOM B1)");
check("auri-diagnostic-force-dynamic",
  read("app/auri-lookdev/layout.tsx").includes('dynamic = "force-dynamic"') &&
  read("app/auri-v3-preview/layout.tsx").includes('dynamic = "force-dynamic"'),
  "lookdev/v3-preview are direct-URL diagnostics — no prerender");
check("auri-research-symbol-card-first",
  page.includes('data-testid="auri-research-symbol-card"') &&
  page.includes("setResearchSymbol(sym)") &&
  read("lib/auri-intent.ts").includes('kind: "research", view: "research"'),
  "Research RELIANCE / pill / ?view=research&symbol= opens the symbol card first, pre-selected");
check("auri-results-picker-preselected",
  page.includes('data-testid="results-symbol-picker"') && page.includes("value={props.symbol}"),
  "results picker shows the deep-linked symbol from first paint");
check("genie-typed-text-only-no-mic",
  genieTsx.includes("textOnlyRef") &&
  genieTsx.includes("openPanel({ textOnly: true })") &&
  genieTsx.includes("genieTextOnlyStatus"),
  "typed unknown answers in text only; mic starts only on a mic tap");

// Dashboard quality benchmark (Dec 5, 2026 — DocketCA Matter review):
// every label legible at 390px, tables fit or hide cleanly, every
// chart/bar carries a visible value, smooth view transitions.
const css = read("app/globals.css");
const premarketTsx = read("components/PremarketCard.tsx");
check("benchmark-stoploss-en", i18n.includes('stopLoss: "Stop-loss",') && !i18n.includes('stopLoss: "Stop-loss (Stop-loss)"'), "EN stop-loss label must not duplicate itself");
check(
  "benchmark-results-nowrap",
  page.includes('<td className="text-end text-nowrap">{m.latest}</td>'),
  "Results table values (₹1,72,408 cr) must never split from their unit",
);
check(
  "benchmark-top20-mobile",
  page.includes('d-none d-md-table-cell">{t("demandZone")}') &&
    page.includes('d-none d-md-table-cell">{t("compareTray")}') &&
    page.includes('d-md-none">R:R<'),
  "Top-20 must fit 390px: zone + compare hidden on phones, R:R header shortened",
);
check(
  "benchmark-rankings-mobile",
  page.includes('d-none d-md-table-cell">{t("company")}') &&
    page.includes('d-none d-md-table-cell">{t("sector")}') &&
    page.includes('d-none d-md-table-cell">{t("compareTray")}') &&
    page.includes('zoneDemandShort') &&
    page.includes('zoneSupplyShort'),
  "Rankings must fit 390px: secondary columns hidden on phones, zone badge shortened",
);
check(
  "benchmark-journal-nowrap",
  page.includes('<td className="text-nowrap">{j.date}</td>') &&
    page.includes('d-none d-md-table-cell">{t("note")}'),
  "Journal date must stay on one line; note column hidden on phones",
);
check(
  "benchmark-tax-stacks",
  page.includes('col-12 col-sm-6 col-md-3">{t("stcg")}'),
  "Tax estimate must stack on phones, not cramp two-across",
);
check(
  "benchmark-premarket-chart-values",
  premarketTsx.includes("points[0][1]") && premarketTsx.includes("points[data.chart.points.length - 1][1]"),
  "5-day GIFT sparkline must show live start → end values",
);
check(
  "benchmark-view-transition",
  css.includes("@keyframes view-in") && css.includes("prefers-reduced-motion: no-preference"),
  "View switches must fade/slide in, with reduced-motion respected",
);
check(
  "benchmark-tables-compact",
  css.includes(".table-mobile-compact") &&
    page.includes('table table-hover align-middle table-mobile-compact') &&
    page.includes('table table-hover mb-0 table-mobile-compact') &&
    page.includes('table table-sm table-hover mb-0 table-mobile-compact'),
  "Rankings, Paper and Watchlists tables must use the compact phone style",
);
check(
  "benchmark-screens-mobile",
  page.includes('<th className="d-none d-md-table-cell">{t("compareTray")}</th>'),
  "Screens + Flags tables must hide Compare on phones",
);
check(
  "benchmark-positions-mobile",
  page.includes('<th className="d-none d-md-table-cell">{t("avgPrice")}</th>'),
  "Paper positions must hide Avg price on phones",
);
check(
  "benchmark-journal-value",
  page.includes('<th className="text-end d-none d-md-table-cell">{t("value")}</th>'),
  "Journal must hide Value on phones",
);
check(
  "benchmark-watchlists-mobile",
  page.includes('<th className="text-end d-none d-md-table-cell">{t("score")}</th>') &&
    page.includes('<th className="text-end d-none d-md-table-cell">{t("rsi")}</th>'),
  "Watchlists must hide Score + RSI on phones",
);

// Design-system pilot (Dec 6, 2026 — proposal §6.3 checklist items
// 8–12 as static checks; items 1–7, 13 need the live browser / his
// phone and live in tests/regression-checklist.md).
const dsCss = read("app/design-system.css");
const dsTokens = (() => { try { return JSON.parse(read("../design-system/tokens.json")); } catch { return null; } })();
function cssVars(block) {
  return new Set([...block.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
}
const rootBlock = (dsCss.match(/:root\s*\{([\s\S]*?)\}/) || ["", ""])[1];
const darkBlock = (dsCss.match(/\[data-bs-theme="dark"\][\s\S]*?\{([\s\S]*?)\}/) || ["", ""])[1];
const rootVars = cssVars(rootBlock);
const darkVars = cssVars(darkBlock);
const missingDark = [...rootVars].filter((v) => !darkVars.has(v));
check("ds-tokens-both-themes", rootVars.size > 10 && missingDark.length === 0, missingDark.length ? `tokens missing a dark value: ${missingDark.join(", ")}` : `${rootVars.size} tokens, all present in dark`);
check("ds-tokens-accent", dsCss.includes("--brand-accent: #1a6b3c") && dsCss.includes("--brand-accent: #4ade80"), "IndiaInvest green #1a6b3c kept in light, lighter green on dark");
check("ds-tokens-canonical", !!dsTokens && dsTokens.color.brand.accent.value === "#1a6b3c" && existsSync(join(ROOT, "../design-system/registry.json")) && existsSync(join(ROOT, "../design-system/CHANGELOG.md")), "tokens.json is the canonical source; registry + changelog exist");
check(
  "ds-app-copy-sync",
  ["kpi-card.tsx", "data-table.tsx", "status-pill.tsx", "skeleton.tsx", "next-best-action.tsx", "animated-circular-progress.tsx", "bar-list.tsx", "use-reduced-motion.ts", "number-ticker.tsx", "cn.ts"].every((f) => {
    try {
      return read(`components/design-system/${f}`) === read(`../design-system/registry/${f}`);
    } catch { return false; }
  }),
  "app working copy must match the canonical registry byte for byte",
);
check(
  "ds-no-paid-deps",
  !read("package.json").includes("@tremor/react") && !read("package.json").includes("recharts") && !read("package.json").includes('"motion"'),
  "no @tremor/react (stale, React 18 peer), no Recharts/Motion runtime — hand-rolled SVG + rAF per §5.3 fallback",
);
check(
  "ds-tailwind-prefix",
  read("app/globals.css").includes('@import "tailwindcss/theme.css" layer(theme) prefix(tw);') &&
    read("app/globals.css").includes('@import "tailwindcss/utilities.css" layer(utilities) prefix(tw);') &&
    !read("app/globals.css").includes("preflight"),
  "Tailwind v4 utilities only, tw: prefix, NO preflight (Bootstrap untouched)",
);
check(
  "ds-reduced-motion",
  read("components/design-system/use-reduced-motion.ts").includes("prefers-reduced-motion") &&
    read("components/design-system/use-reduced-motion.ts").includes("hardwareConcurrency") &&
    read("components/design-system/use-reduced-motion.ts").includes("deviceMemory") &&
    read("app/layout.tsx").includes('data-reduce-motion') &&
    css.includes("html[data-reduce-motion=\"true\"]"),
  "reduced-motion path: media query + manual setting, wired to <html> and CSS (device heuristics are NOT a source since the AURI Phase 2 fix round — they misclassified 4-core devices)",
);
check(
  "ds-reduce-motion-toggle",
  page.includes('t("reduceMotion")') && page.includes('aria-pressed={reducedMotion}') && page.includes("setMotionPreference"),
  "top bar carries a Reduce motion toggle bound to the preference",
);
// Disclaimers on all three pilot screens (not just >= 5 globally).
function viewSlice(name) {
  const start = page.indexOf(`function ${name}(`);
  if (start < 0) return "";
  const next = page.indexOf("\nfunction ", start + 10);
  return next < 0 ? page.slice(start) : page.slice(start, next);
}
check(
  "ds-disclaimers-three-screens",
  ["DashboardView", "PortfolioHealthView", "ResultsView"].every((v) => viewSlice(v).includes("<Disclaimer")),
  "Dashboard, Portfolio Health and Results must each carry their disclaimer verbatim",
);
check(
  "ds-i18n-new-keys-en",
  i18n.includes('reduceMotion: "Reduce motion"') && i18n.includes('resultsBridge: "Net profit — previous quarter to latest"'),
  "the two new pilot strings exist in EN (TE/GU fall back to EN — content gap flagged in the handover, not invented)",
);
check(
  "ds-i18n-fallback",
  read("lib/i18n.ts").includes("STRINGS.en[key] ?? key"),
  "translate() falls back to EN for any key missing in TE/GU",
);
check(
  "ds-figures-unchanged",
  page.includes("monitorPortfolioHealth(props.paper, props.stocks, props.theses, funds)") &&
    page.includes("inr0(report.totalValue)") &&
    page.includes("inr0(report.investedValue)") &&
    page.includes('analyzeResults(fund)'),
  "Portfolio Health totals and Results analysis still come from the same lib engines — presentation only",
);
check(
  "ds-kpi-countup",
  page.includes("<KpiCard") && read("components/design-system/kpi-card.tsx").includes("NumberTicker") && read("components/design-system/number-ticker.tsx").includes("requestAnimationFrame"),
  "index KPIs + health stats use KpiCard with a rAF count-up (<=1s, once per value change)",
);
check(
  "ds-bridge-present",
  page.includes('data-testid="results-bridge"') && page.includes("QoQBridge") && page.includes("profitBridge"),
  "Results carries the one cause-and-effect addition: the QoQ net-profit bridge (Closewise pattern)",
);
check(
  "ds-concentration-fill",
  page.includes("<FillBar") && dsCss.includes(".ds-bar-fill") && dsCss.includes("scaleX"),
  "sector concentration is an animated fill/bar treatment with the % always printed",
);
check(
  "ds-skeletons",
  page.includes("<Skeleton") && dsCss.includes(".ds-skeleton") && dsCss.includes("ds-shimmer"),
  "skeleton loading preserves layout on dashboard (data depth) and Results",
);
check(
  "ds-money-formatters",
  page.includes('from "../../lib/format"') && read("lib/format.ts").includes("export function inr("),
  "money/date still go through the existing lib/format.ts — no rewritten formatters",
);

// ------------------------------------------------------------------ live
if (SKIP_LIVE) {
  console.log("\nLIVE — skipped (SKIP_LIVE=1)");
} else {
  console.log(`\nLIVE — smoke checks against ${BASE_URL}`);
  const liveCheck = async (id, url, validate) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) return check(id, false, `HTTP ${res.status}`);
      const body = await res.text();
      check(id, validate(body, res));
    } catch (e) {
      check(id, false, `fetch failed: ${e.message}`);
    }
  };

  await liveCheck("live-homepage-200", `${BASE_URL}/`, (b) => b.length > 1000 && b.includes("IndiaInvest"));
  await liveCheck("live-auri-landing", `${BASE_URL}/`, (b) => b.includes("Auri") && b.includes("Ask about signals, sectors or paper trading"), "root must render the single Auri page");
  await liveCheck("live-app-200", `${BASE_URL}/app`, (b) => b.length > 1000 && b.includes("IndiaInvest"), "the app itself must load at /app");
  await liveCheck("live-deeplink-results-tcs", `${BASE_URL}/app?view=results&symbol=TCS`, (b) => b.length > 1000 && b.includes("IndiaInvest"), "deep link to Results · TCS must load");
  await liveCheck("live-deeplink-backtest-tcs", `${BASE_URL}/app?view=backtest&symbol=TCS`, (b) => b.length > 1000 && b.includes("IndiaInvest"), "deep link to Backtest · TCS must load");
  await liveCheck("live-auri-shell", `${BASE_URL}/app`, (b) => b.includes("auri-owl") && !b.includes("app-sidebar"), "Auri shell must render with no sidebar/nav chrome");
  await liveCheck("live-premarket-shape", `${BASE_URL}/api/premarket`, (b) => {
    let d;
    try {
      d = JSON.parse(b);
    } catch {
      return false;
    }
    const verdictOk = d.verdict === null || ["gap-up", "flat", "gap-down"].includes(d.verdict);
    const chipsOk = Array.isArray(d.chips) && d.chips.length <= 4;
    const giftOk = d.gift === null || typeof d.gift.moveVsNiftyPct === "number";
    return verdictOk && chipsOk && giftOk;
  });
  await liveCheck("live-indices-shape", `${BASE_URL}/api/indices`, (b) => {
    let d;
    try {
      d = JSON.parse(b);
    } catch {
      return false;
    }
    return Array.isArray(d.indices) && d.indices.length >= 1;
  });

  // Fundamentals route: 200 with the Screener payload (symbol +
  // quarterly block) when Screener answers; an honest 502
  // { error: "no data" } when it does not. Either is a pass — a
  // 500, a crash, or a 200 without the quarterly field is a FAIL.
  // (Screener fetch can take ~10s+; the 60s timeout below covers it.)
  try {
    const res = await fetch(`${BASE_URL}/api/fundamentals?symbol=RELIANCE.NS&name=Reliance%20Industries`, { signal: AbortSignal.timeout(60000) });
    const body = await res.text();
    let d;
    try {
      d = JSON.parse(body);
    } catch {
      check("live-fundamentals-shape", false, "non-JSON response");
      d = null;
    }
    if (d) {
      if (res.status === 200) {
        check(
          "live-fundamentals-shape",
          d.symbol === "RELIANCE" && d.quarterly && typeof d.quarterly.latest?.label === "string" && typeof d.quarterly.latest?.salesCr === "number",
          `200 but no usable quarterly block: ${body.slice(0, 200)}`,
        );
      } else if (res.status === 502) {
        check("live-fundamentals-shape", d.error === "no data", `502 with unexpected body: ${body.slice(0, 200)}`);
        console.log("  (note: Screener unreachable from the deployment — honest 502, not a data bug)");
      } else {
        check("live-fundamentals-shape", false, `HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
    }
  } catch (e) {
    check("live-fundamentals-shape", false, `fetch failed: ${e.message}`);
  }
}

// ---------------------------------------------------------------- summary
console.log(`\n${pass} passed, ${fail} failed.`);
if (fail > 0) {
  console.log(`Failures: ${failures.join(", ")}`);
  console.log("Do not ship until the suite is green (QUALITY-BAR.md process rule).");
  process.exit(1);
}
console.log("Green. Phone-test items still need his phone — see tests/regression-checklist.md.");
