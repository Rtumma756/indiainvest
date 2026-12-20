#!/usr/bin/env node
/**
 * Genie iOS voice-rule unit tests (Dec 20, 2026 audit).
 * Run: node scripts/genie-voice.test.mjs
 * Imports the real lib/genie-voice.ts (Node type-stripping).
 */
import { readFileSync } from "node:fs";
import {
  appendDiagEvent,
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
