#!/usr/bin/env node
/**
 * Genie iOS voice-rule unit tests (Dec 20, 2026 audit).
 * Run: node scripts/genie-voice.test.mjs
 * Imports the real lib/genie-voice.ts (Node type-stripping).
 */
import {
  appendDiagEvent,
  isIOSWebKitEnv,
  isStaleBuild,
  mapRecognitionError,
  RECOGNITION_WATCHDOG_MS,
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
