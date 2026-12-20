# Genie voice — iOS Safari audit (Dec 20, 2026)

Scope: Auri/IndiaInvest Genie Talk (Gemini Live first, browser
SpeechRecognition fallback), EN/TE/GU, Talk-only panel + typed ask in
Auri shell. Audited against the standing iOS voice rules in
`~/AGENTS.md` (Dec 1, 2026). Preview only — production untouched.
Real iPhone mic is UNCLAIMED until Rakesh's Safari test below passes.

## Rule-by-rule verdict (before → after)

| Rule | Before | Fix in this round |
|---|---|---|
| recognition.start() only from user gesture (iOS) | PARTIAL — timer restarts guarded, but Live-failure fallback auto-started recognition async (non-gesture); refusal was reported as mic denied. Live getUserMedia also ran after async news+token fetches, past the tap. | Non-gesture iOS start never reaches recognition (`rec.start.blocked-non-gesture`); Live fallback on iOS shows "tap the mic" (`genieFallbackTapMic`); mic primed inside the tap in `enterTalk` before any async work. |
| Push-to-talk on iOS, continuous+restart desktop | PASS — `continuous = !isIOSWebKit()`, resume asks for tap. | Kept; gesture flag now explicit at every call site. |
| Prime mic with getUserMedia before start (iOS 18 grant-abort) | MISSING on browser path. | `primeMic()` (lib/genie-voice.ts) before every iOS gesture start and on Talk entry; denied → plain site-settings guidance. |
| Live interim "Heard: …" | PARTIAL — transcript shown bare in quotes; Auri shell said "Listening: …". | `Heard: "…"` in Genie sheet (EN/TE/GU `genieHeard`) and Auri ask bar. |
| Plain-language errors, never silent reset | PARTIAL — network/audio-capture collapsed into generic retry; mic-denied note lacked Safari site-settings path. | `mapRecognitionError`: network → "No connection — check Wi-Fi/data…", audio-capture → mic-unavailable guidance, not-allowed non-gesture → "tap the mic" (never mic-denied), mic-denied → aA → Website Settings → Microphone. EN/TE/GU. |
| 15s watchdog (silent hang after playback) | MISSING — a hung recognition sat on "Listening…" forever. | Watchdog armed on every `rec.start()`, cleared on result/error/end; fires → abort + visible retry/stopped note + diagnostics. |
| Recorder: mp4/IndexedDB/2:00/playback | N/A — no MediaRecorder/voice-note feature exists in the app (verified by grep; regression pin `no-media-recorder`). | Documented; if recording is added it must follow the recorder rules. |
| On-device diagnostics | MISSING. | Capped (100) localStorage event log `indiainvest-genie-diagnostics-v1` + `__GENIE_DIAGNOSTICS__()` console hook. Event names/error codes only — never transcript text (Talk stays ephemeral). |
| Stale-tab banner (version.json) | MISSING. | `public/version.json` + `lib/build-version.ts` BUILD_ID + `StaleTabBanner` (mount/refocus/5-min check, refresh prompt, never auto-reload). Regression pins the two build ids equal — bump both on every client-JS deploy. |
| Reconnect before 9 min (Live) | PASS — `LIVE_MAX_SESSION_MS = 9*60*1000`, resumption + GoAway handling. | Unchanged. |
| Seamless fallback Live→browser | PARTIAL on iOS (see gesture row). | Fallback now waits for mic tap on iOS with plain notice; desktop unchanged. |

## Known limits (honest)

- AudioContext is still created inside the Live session after async
  token fetch; if iOS leaves it suspended, model audio could be
  silent while mic capture works. Mic priming in the gesture is the
  mitigation shipped; the phone test must confirm audible reply.
- TE/GU strings for the new notes are best-effort translations —
  native-speaker review still owed.
- No real-device proof yet. Desktop/headless cannot prove iOS mic.

## Tests

- `node scripts/genie-voice.test.mjs` — 19/19 (iOS detection, error
  mapping incl. non-gesture ≠ mic-denied, watchdog constant,
  diagnostics cap/sanitising, stale-build logic).
- `npm run test:regression` static 127/127; against local prod build
  136/136 incl. live smoke. Baseline before changes: 116 static.
- `node scripts/auri-intent.test.mjs` — 41/41. `tsc --noEmit` clean.
  `npm run build` clean.

## Rakesh iPhone Safari proof packet

Preview link is in the delivery report (this file ships inside the
Preview, so it cannot contain its own URL). Open it in real Safari
(long-press → Open in Safari), NOT the in-app browser.

1. Tap the mic / Ask Genie. PASS: Safari asks mic permission once;
   after Allow, Talk shows Listening (Live) or a plain fallback note
   with "Tap the mic to talk" — never "mic denied" when you allowed it.
2. Speak EN: "What are today's top signals?" PASS: `Heard: "…"`
   appears while speaking; reply is audible + shown as text, grounded
   in app data with source, signals-not-advice stated.
3. Speak again without tapping (Live) — PASS: second turn works.
   If on browser voice: PASS = it asks you to tap the mic each turn
   (push-to-talk), tap works every time.
4. Switch to తెలుగు, tap mic, ask in Telugu. Then ગુજરાતી likewise.
   PASS: Heard text + reply in that language, or a plain
   language-not-supported note with Talk-in-English button.
5. Deny mic (Safari aA → Website Settings → Microphone → Deny),
   reload, tap mic. PASS: plain denied note naming site settings.
   Re-allow, tap mic — PASS: Talk recovers.
6. Airplane mode on, tap mic, speak. PASS: plain no-connection note
   (check Wi-Fi/data), no silent hang, no endless "Listening…".
7. Leave tab open; after next deploy, refocus tab. PASS: refresh
   banner appears; Refresh loads the new version.
8. End button. PASS: mic indicator off, panel closed, reopening
   starts fresh (no old transcript).

Any FAIL: note the step + exact on-screen words; diagnostics log is
on-device (`__GENIE_DIAGNOSTICS__()` in Safari console via Mac
Web Inspector) with event codes only.
