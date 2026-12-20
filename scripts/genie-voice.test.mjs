#!/usr/bin/env node
/**
 * Genie iOS voice-rule unit tests (Dec 20, 2026 audit).
 * Run: node scripts/genie-voice.test.mjs
 * Imports the real lib/genie-voice.ts (Node type-stripping).
 */
import { readFileSync } from "node:fs";
import {
  appendDiagEvent,
  gestureExpiryNote,
  MAX_GESTURE_TAP_RETRIES,
  isGestureExpiryLikely,
  isIOSWebKitEnv,
  isSessionCurrent,
  isStaleBuild,
  mapRecognitionError,
  PRIME_GESTURE_EXPIRY_MS,
  RECOGNITION_WATCHDOG_MS,
  restartAction,
  sanitizeDiagDetail,
  VOICE_DIAG_MAX,
} from "../lib/genie-voice.ts";

let pass = 0, fail = 0;
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${detail}`); }
};

// iOS detection incl. iPad-as-MacIntel
check("ios-iphone", isIOSWebKitEnv("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", "iPhone", 5));
check("ios-ipad-macintel", isIOSWebKitEnv("Mozilla/5.0 (Macintosh)", "MacIntel", 5));
check("ios-desktop-mac", !isIOSWebKitEnv("Mozilla/5.0 (Macintosh)", "MacIntel", 0));
check("ios-android", !isIOSWebKitEnv("Mozilla/5.0 (Linux; Android 14)", "Linux armv8l", 5));

// Error mapping — the core iOS rule: a non-gesture not-allowed is
// NEVER a blocked mic.
check("err-ios-nongesture-not-mic-denied",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: false }).note === "stopped");
check("err-ios-gesture-mic-denied",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true }).note === "micDenied");
check("err-desktop-mic-denied",
  mapRecognitionError("service-not-allowed", { ios: false, fromGesture: false }).note === "micDenied");
check("err-network-plain",
  mapRecognitionError("network", { ios: true, fromGesture: true }).note === "network");
check("err-audio-capture",
  mapRecognitionError("audio-capture", { ios: true, fromGesture: true }).note === "micUnavailable");
check("err-language",
  mapRecognitionError("language-not-supported", { ios: true, fromGesture: true }).terminal === true);
check("err-aborted-ignored",
  mapRecognitionError("aborted", { ios: true, fromGesture: true }).note === "ignore");
check("err-no-speech-retry",
  mapRecognitionError("no-speech", { ios: false, fromGesture: false }).note === "retry");

// Watchdog is the standing-rule 15s.
check("watchdog-15s", RECOGNITION_WATCHDOG_MS === 15_000);

// Diagnostics: capped, and details can never carry speech text.
let log = [];
for (let i = 0; i < VOICE_DIAG_MAX + 25; i++) log = appendDiagEvent(log, "rec.error", "network", i);
check("diag-capped", log.length === VOICE_DIAG_MAX);
check("diag-sanitizes-speech",
  sanitizeDiagDetail("buy RELIANCE now please!") === "buyRELIANCEnowplease" &&
  !sanitizeDiagDetail("hello world").includes(" "));
check("diag-keeps-codes", sanitizeDiagDetail("not-allowed:stopped") === "not-allowed:stopped");

// Stale-tab: only a real differing build counts.
check("stale-differs", isStaleBuild("a", "b") === true);
check("stale-same", isStaleBuild("a", "a") === false);
check("stale-missing-never", isStaleBuild("a", undefined) === false && isStaleBuild("a", "") === false);

// Session-generation guard (QA HIGH): an async start captured before
// End/close/restart/language-switch must never start the mic — not
// into the closed panel, and not into a newer session either.
check("gen-current-open", isSessionCurrent(3, 3, true) === true);
check("gen-closed-panel", isSessionCurrent(3, 3, false) === false);
check("gen-stale-after-end", isSessionCurrent(3, 4, true) === false);
check("gen-stale-into-new-session", isSessionCurrent(3, 5, true) === false);

// Network-note preservation (QA HIGH): iOS restart/onend/resume must
// not replace a just-set no-connection note with "tap the mic".
check("restart-ios-preserves-network-note",
  restartAction({ ios: true, hasSpeech: false, networkNoteShowing: true }) === "preserve-note");
check("restart-ios-preserves-network-note-with-speech",
  restartAction({ ios: true, hasSpeech: true, networkNoteShowing: true }) === "preserve-note");
check("restart-ios-tap-mic-when-nothing-heard",
  restartAction({ ios: true, hasSpeech: false, networkNoteShowing: false }) === "tap-mic");
check("restart-ios-speech-finalizes",
  restartAction({ ios: true, hasSpeech: true, networkNoteShowing: false }) === "none");
check("restart-desktop-auto-restarts",
  restartAction({ ios: false, hasSpeech: false, networkNoteShowing: true }) === "restart");

// Gesture-expiry vs true denial (QA MEDIUM): slow Allow (prime
// granted, start refused) is "tap again", never a blocked mic.
check("gesture-prime-granted-not-mic-denied",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true, primeResult: "granted", primeElapsedMs: 4000 }).note === "gestureExpired");
check("gesture-prime-granted-quick-still-tap-again",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true, primeResult: "granted", primeElapsedMs: 50 }).note === "gestureExpired");
check("gesture-prime-unavailable-slow",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true, primeResult: "unavailable", primeElapsedMs: PRIME_GESTURE_EXPIRY_MS }).note === "gestureExpired");
check("gesture-prime-unavailable-quick-is-denial",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true, primeResult: "unavailable", primeElapsedMs: 50 }).note === "micDenied");
check("gesture-no-prime-is-denial",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: true }).note === "micDenied");
check("gesture-desktop-never-expiry",
  !isGestureExpiryLikely({ ios: false, fromGesture: true, primeResult: "granted", primeElapsedMs: 4000 }) &&
  mapRecognitionError("not-allowed", { ios: false, fromGesture: true, primeResult: "granted" }).note === "micDenied");
check("gesture-non-gesture-still-stopped",
  mapRecognitionError("not-allowed", { ios: true, fromGesture: false, primeResult: "granted" }).note === "stopped");

// TE/GU SEBI copy absence (QA MEDIUM): no suggested-pick, imperative
// buy/stop zone setup, GTT-orders greeting, or Why-this-pick in any
// language; greetings carry screening-not-advice in TE/GU too.
const genieTs = readFileSync(new URL("../lib/genie.ts", import.meta.url), "utf8");
const i18nTs = readFileSync(new URL("../lib/i18n.ts", import.meta.url), "utf8");
for (const [name, needle] of [
  ["te-suggested-pick", "సూచించిన ఎంపిక"],
  ["gu-suggested-pick", "સૂચવેલી પસંદગી"],
  ["te-zone-buy-stop", "డిమాండ్ జోన్‌లో కొని"],
  ["gu-zone-buy-stop", "ડિમાન્ડ ઝોનમાં ખરીદીને"],
  ["why-this-pick", "Why this pick"],
  ["te-why-this-pick", "ఈ ఎంపిక ఎందుకు"],
  ["gu-why-this-pick", "આ પસંદગી શા માટે"],
]) {
  check(`sebi-absent-${name}`, !genieTs.includes(needle) && !i18nTs.includes(needle));
}
check("sebi-te-greeting-screening-not-advice",
  i18nTs.includes("సిగ్నల్స్ స్క్రీనింగ్ ఫలితాలు మాత్రమే, సలహా కాదు") &&
  genieTs.includes("సిగ్నల్స్ స్క్రీనింగ్ ఫలితాలు మాత్రమే, సలహా కాదు"));
check("sebi-gu-greeting-screening-not-advice",
  i18nTs.includes("સિગ્નલ માત્ર સ્ક્રીનિંગ પરિણામો છે, સલાહ નથી") &&
  genieTs.includes("સિગ્નલ માત્ર સ્ક્રીનિંગ પરિણામો છે, સલાહ નથી"));
check("sebi-te-compare-screening-not-recommendation",
  genieTs.includes("ఇది పోలిక కోసం స్క్రీనింగ్ ఫలితం, సిఫార్సు కాదు"));
check("sebi-gu-compare-screening-not-recommendation",
  genieTs.includes("આ સરખામણી માટેનું સ્ક્રીનિંગ પરિણામ છે, ભલામણ નથી"));
check("sebi-no-gtt-orders-copy",
  !genieTs.includes("GTT orders") && !i18nTs.includes("GTT orders") &&
  !genieTs.includes("GTT ఆర్డర్లు") && !genieTs.includes("GTT ઓર્ડર"));
check("sebi-greetings-gtt-paper-triggers",
  !i18nTs.includes("GTT ఆర్డర్లు — ఏదైనా అడగండి") &&
  !i18nTs.includes("GTT ઓર્ડર વિશે કંઈ પણ પૂછો") &&
  i18nTs.includes("GTT పేపర్ ట్రిగ్గర్లు") && i18nTs.includes("GTT પેપર ટ્રિગર"));


// Gesture-expiry cap (fix round 2): Dictation off refuses every tap
// identically — tap-again must cap out into settings guidance.
check("gesture-cap-budget", MAX_GESTURE_TAP_RETRIES === 2);
check("gesture-cap-first-tap-again", gestureExpiryNote(1) === "gestureExpired");
check("gesture-cap-second-tap-again", gestureExpiryNote(2) === "gestureExpired");
check("gesture-cap-third-dictation-guidance", gestureExpiryNote(3) === "dictationOff" && gestureExpiryNote(9) === "dictationOff");
check("gesture-dictation-i18n-3lang",
  (i18nTs.split("genieDictationOff").length - 1) >= 3 &&
  i18nTs.includes("Settings > General > Keyboard > Dictation"));

// SEBI wording (fix round 2): GTT explainer is a paper trigger, not
// an "order"; engine flag chips are screening flags, not buy/sell
// setups.
const engineTs = readFileSync(new URL("../lib/engine.ts", import.meta.url), "utf8");
check("sebi-gtt-paper-trigger-not-order",
  genieTs.includes("paper trigger is an instruction") &&
  !genieTs.includes("order is an instruction") &&
  !genieTs.includes("ఆర్డర్ అంటే") && !genieTs.includes("ખાસ ઓર્ડર"));
check("sebi-engine-flag-chips",
  !engineTs.includes("Buy setup") && !engineTs.includes("Sell setup") &&
  engineTs.includes("Demand zone — screening flag, not a buy recommendation") &&
  engineTs.includes("Supply zone — screening flag, not a sell recommendation"));

// ---- Genie Live ended-after-await (QA HIGH fix round 2) ----
// Behavioural, through the engine's own test hook with a mock
// transport + mock mic: End during connect / mic prompt / fallback
// connect / reconnect must close the just-opened socket, stop the
// just-granted mic tracks, and never assign an orphan session.
{
  const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
  const deferred = () => { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; };
  const fakeSession = () => ({
    closed: false, sent: [], toolResponses: [],
    close() { this.closed = true; },
    sendRealtimeInput() {}, sendClientContent() {},
    sendToolResponse(p) { this.toolResponses.push(p); }, sendContextUpdate() {},
  });
  const fakeStream = () => {
    const track = { stopped: false, stop() { this.stopped = true; } };
    return { track, getTracks: () => [track] };
  };
  class FakeAudioContext {
    constructor() { this.state = "running"; this.currentTime = 0; this.sampleRate = 48000; this.destination = {}; this.audioWorklet = { addModule: async () => {} }; }
    createAnalyser() { return { fftSize: 0, connect() {}, disconnect() {} }; }
    createMediaStreamSource() { return { connect() {} }; }
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    async resume() {}
    async close() { this.closed = true; }
  }
  let gumImpl = async () => fakeStream();
  let connectImpl = async () => fakeSession();
  globalThis.window = {
    AudioContext: FakeAudioContext,
    WebSocket: class {},
    __GENIE_LIVE_TEST__: { connect: (opts) => connectImpl(opts) },
  };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { mediaDevices: { getUserMedia: () => gumImpl() }, userAgent: "test", platform: "test", maxTouchPoints: 0 },
  });
  globalThis.AudioWorkletNode = class { constructor() { this.port = {}; } connect() {} disconnect() {} };
  // genie-live.ts uses bundler-style extensionless relative imports;
  // teach Node's resolver to add .ts so the real module loads here.
  const { register } = await import("node:module");
  register(`data:text/javascript,${encodeURIComponent(`
    import { existsSync } from "node:fs";
    import { fileURLToPath } from "node:url";
    export async function resolve(specifier, context, next) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
        const url = new URL(specifier + ".ts", context.parentURL);
        if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
      }
      return next(specifier, context);
    }`)}`);
  const { GenieLiveSession } = await import("../lib/genie-live.ts");
  const mk = (fetchToken, onToolCall) => {
    const events = { states: [], failures: [], turns: [], model: [] };
    const session = new GenieLiveSession({
      fetchToken: fetchToken ?? (async () => ({ token: "t" })),
      lang: "en", systemInstruction: "x", tools: [],
      onToolCall: onToolCall ?? (async () => ({})),
      callbacks: {
        onState: (st) => events.states.push(st),
        onUserTranscript: () => {},
        onModelTranscript: (t) => events.model.push(t),
        onTurnComplete: (u, m) => events.turns.push([u, m]),
        onFailure: (k) => events.failures.push(k),
        onIdleEnd: () => events.failures.push("idle"),
      },
    });
    return { session, events };
  };

  // 1. End during ai.live.connect: socket closed, no orphan, mic stopped.
  {
    const stream = fakeStream(); gumImpl = async () => stream;
    const d = deferred(); let connectOpts = null;
    connectImpl = (opts) => { connectOpts = opts; return d.promise; };
    const { session, events } = mk();
    const started = session.start();
    await tick();
    check("live-end-during-connect-reached-connect", !!connectOpts);
    session.end();
    const sock = fakeSession(); d.resolve(sock);
    await started; await tick();
    check("live-end-during-connect-closes-socket", sock.closed === true);
    check("live-end-during-connect-no-orphan", session.sendText("hi") === false && events.states.at(-1) === "ended");
    check("live-end-during-connect-mic-stopped", stream.track.stopped === true);
    check("live-end-during-connect-no-failure", events.failures.length === 0);
  }

  // 2. End during getUserMedia prompt: granted tracks stopped, never connects.
  {
    const d = deferred(); gumImpl = () => d.promise;
    let connects = 0; connectImpl = async () => { connects++; return fakeSession(); };
    const { session, events } = mk();
    const started = session.start();
    await tick();
    session.end();
    const stream = fakeStream(); d.resolve(stream);
    await started; await tick();
    check("live-end-during-mic-prompt-stops-tracks", stream.track.stopped === true);
    check("live-end-during-mic-prompt-never-connects", connects === 0 && events.failures.length === 0);
  }

  // 3. End during fallback connect: fallback socket closed, no failure surfaced.
  {
    gumImpl = async () => fakeStream();
    const d = deferred(); let calls = 0;
    connectImpl = () => { calls++; return calls === 1 ? Promise.reject(new Error("primary down")) : d.promise; };
    const { session, events } = mk();
    const started = session.start();
    await tick(10);
    check("live-fallback-reached", calls === 2);
    session.end();
    const sock = fakeSession(); d.resolve(sock);
    await started; await tick();
    check("live-end-during-fallback-closes-socket", sock.closed === true && session.sendText("hi") === false);
    check("live-end-during-fallback-no-failure", events.failures.length === 0);
  }

  // 4. End during resumption reconnect: new socket closed, no orphan.
  {
    gumImpl = async () => fakeStream();
    const socks = []; const d = deferred(); let calls = 0; let firstOpts = null;
    connectImpl = (opts) => {
      calls++;
      if (calls === 1) { firstOpts = opts; const s = fakeSession(); socks.push(s); return Promise.resolve(s); }
      return d.promise;
    };
    const { session, events } = mk();
    await session.start(); await tick();
    firstOpts.callbacks.onmessage({ setupComplete: {}, sessionResumptionUpdate: { newHandle: "h1" } });
    firstOpts.callbacks.onmessage({ goAway: {} });
    await tick(10);
    check("live-reconnect-reached", calls === 2 && socks[0].closed === true);
    session.end();
    const sock2 = fakeSession(); d.resolve(sock2);
    await tick(10);
    check("live-end-during-reconnect-closes-socket", sock2.closed === true && session.sendText("hi") === false);
    check("live-end-during-reconnect-no-failure", events.failures.length === 0);
  }

  // 5. Clear during a Live turn: cleared turn never re-pushes; next
  // turn shows normally. Idle Clear suppresses nothing.
  {
    gumImpl = async () => fakeStream();
    let opts = null; connectImpl = (o) => { opts = o; return Promise.resolve(fakeSession()); };
    const { session, events } = mk();
    await session.start(); await tick();
    opts.callbacks.onmessage({ serverContent: { outputTranscription: { text: "cleared reply" } } });
    session.discardCurrentTurn();
    opts.callbacks.onmessage({ serverContent: { outputTranscription: { text: "more" }, turnComplete: true } });
    check("live-clear-suppresses-turn", events.turns.length === 0 && !events.model.includes("cleared reply more"));
    opts.callbacks.onmessage({ serverContent: { inputTranscription: { text: "next q" }, outputTranscription: { text: "next a" }, turnComplete: true } });
    check("live-clear-next-turn-normal", events.turns.length === 1 && events.turns[0][1] === "next a");
    session.discardCurrentTurn(); // idle clear
    opts.callbacks.onmessage({ serverContent: { outputTranscription: { text: "after idle clear" }, turnComplete: true } });
    check("live-idle-clear-suppresses-nothing", events.turns.length === 2);
    session.end();
  }

  // 6. Superseded primary REJECT (QA HIGH fix round 3): onerror fires
  // first and the fallback goes live; only then does the original
  // primary connect promise reject. That stale rejection must not
  // fail the session or close the live fallback socket.
  {
    gumImpl = async () => fakeStream();
    const d1 = deferred(); let calls = 0; let primaryOpts = null;
    const fallbackSock = fakeSession();
    connectImpl = (opts) => {
      calls++;
      if (calls === 1) { primaryOpts = opts; return d1.promise; }
      return Promise.resolve(fallbackSock);
    };
    const { session, events } = mk();
    const started = session.start();
    await tick(10);
    check("live-superseded-primary-reached-connect", calls === 1 && !!primaryOpts);
    primaryOpts.callbacks.onerror(new Error("primary socket error"));
    await tick(10);
    check("live-superseded-primary-fallback-live",
      calls === 2 && fallbackSock.closed === false && session.sendText("hi") === true);
    d1.reject(new Error("primary connect refused"));
    await started; await tick(10);
    check("live-superseded-primary-reject-keeps-fallback",
      fallbackSock.closed === false && session.sendText("still here") === true);
    check("live-superseded-primary-reject-no-failure",
      events.failures.length === 0 && events.states.at(-1) !== "ended");
    session.end();
  }

  // 7. Superseded FALLBACK reject: a reconnect supersedes the
  // in-flight fallback connect and goes live; the fallback promise
  // then rejects. The stale rejection must not kill the new socket.
  {
    gumImpl = async () => fakeStream();
    const dFallback = deferred(); let calls = 0; let fallbackOpts = null;
    const liveSock = fakeSession();
    connectImpl = (opts) => {
      calls++;
      if (calls === 1) return Promise.reject(new Error("primary down"));
      if (calls === 2) { fallbackOpts = opts; return dFallback.promise; }
      return Promise.resolve(liveSock);
    };
    const { session, events } = mk();
    const started = session.start();
    await tick(10);
    check("live-superseded-fallback-reached", calls === 2 && !!fallbackOpts);
    // Superseding reconnect (goAway on the in-flight fallback socket).
    fallbackOpts.callbacks.onmessage({ goAway: {} });
    await tick(10);
    check("live-superseded-fallback-reconnect-live",
      calls === 3 && liveSock.closed === false && session.sendText("hi") === true);
    dFallback.reject(new Error("fallback connect refused"));
    await started; await tick(10);
    check("live-superseded-fallback-reject-keeps-live",
      liveSock.closed === false && session.sendText("still here") === true);
    check("live-superseded-fallback-reject-no-failure",
      events.failures.length === 0 && events.states.at(-1) !== "ended");
    session.end();
  }

  // 8. Superseded RECONNECT reject: a language reconnect supersedes
  // the in-flight resumption reconnect and goes live; the first
  // reconnect promise then rejects and must not kill the new socket.
  {
    gumImpl = async () => fakeStream();
    const dReconnect = deferred(); let calls = 0;
    let firstOpts = null; let reconnectOpts = null;
    const liveSock = fakeSession();
    connectImpl = (opts) => {
      calls++;
      if (calls === 1) { firstOpts = opts; return Promise.resolve(fakeSession()); }
      if (calls === 2) { reconnectOpts = opts; return dReconnect.promise; }
      return Promise.resolve(liveSock);
    };
    const { session, events } = mk();
    await session.start(); await tick(10);
    firstOpts.callbacks.onmessage({ setupComplete: {}, sessionResumptionUpdate: { newHandle: "h1" } });
    session.setLanguage("te", "x-te", "snapshot");
    firstOpts.callbacks.onmessage({ goAway: {} });
    await tick(10);
    check("live-superseded-reconnect-reached", calls === 2 && !!reconnectOpts);
    // Model answers in English despite the Telugu toggle: finishTurn
    // reconnects with the new instruction, superseding attempt 2.
    reconnectOpts.callbacks.onmessage({
      serverContent: { outputTranscription: { text: "hello" }, turnComplete: true },
    });
    await tick(10);
    check("live-superseded-reconnect-lang-live",
      calls === 3 && liveSock.closed === false && session.sendText("hi") === true);
    dReconnect.reject(new Error("reconnect refused"));
    await tick(10);
    check("live-superseded-reconnect-reject-keeps-live",
      liveSock.closed === false && session.sendText("still here") === true);
    check("live-superseded-reconnect-reject-no-failure",
      events.failures.length === 0 && events.states.at(-1) !== "ended");
    session.end();
  }

  // 9. Tool loop ended check in catch: End while a tool call is in
  // flight, then the tool rejects — the loop must stop, not run the
  // next tool handler or send a response into the ended session.
  {
    gumImpl = async () => fakeStream();
    const sock = fakeSession(); let opts = null;
    connectImpl = (o) => { opts = o; return Promise.resolve(sock); };
    const dTool = deferred(); let toolCalls = 0;
    const { session, events } = mk(null, () => { toolCalls++; return dTool.promise; });
    await session.start(); await tick(10);
    opts.callbacks.onmessage({
      toolCall: { functionCalls: [
        { id: "1", name: "getMarketSnapshot", args: {} },
        { id: "2", name: "getMarketSnapshot", args: {} },
      ] },
    });
    await tick(10);
    check("live-tool-loop-first-running", toolCalls === 1);
    session.end();
    dTool.reject(new Error("tool failed after end"));
    await tick(10);
    check("live-tool-loop-ended-in-catch-stops",
      toolCalls === 1 && sock.toolResponses.length === 0 && events.failures.length === 0);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
