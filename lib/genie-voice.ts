/**
 * Genie voice platform helpers (Dec 20, 2026 iOS Safari audit).
 *
 * Implements the standing iOS voice rules (~/AGENTS.md, Dec 1):
 *  - recognition.start() only from a user gesture on iOS; a timer
 *    restart refusal (not-allowed) must NEVER be reported as a
 *    blocked mic — it maps to "tap the mic" instead.
 *  - iOS is push-to-talk (continuous ignored); desktop keeps
 *    continuous + auto-restart (handled in components/Genie.tsx).
 *  - prime the mic with getUserMedia before recognition.start()
 *    (iOS 18 grant-abort), from the same user gesture.
 *  - plain-language errors: mic blocked -> site-settings guidance,
 *    no connection -> check Wi-Fi/data.
 *  - 15s watchdog for the silent hang (no result/error/end),
 *    e.g. after audio playback (WebKit bug 321436).
 *  - on-device diagnostics: a capped localStorage event log +
 *    console hook, so the next phone failure leaves evidence.
 *    PRIVACY: event names and error codes only — never transcript
 *    text, never anything the user said (Talk stays ephemeral).
 *
 * There is no MediaRecorder voice-note feature in this app, so the
 * recorder rules (audio/mp4 on iOS, IndexedDB blobs, 2:00 cap) do
 * not apply here; if recording is ever added it must follow them.
 */

/** Silent-hang watchdog: recognition started but produced no
 *  result, error or end within this window -> recover visibly. */
export const RECOGNITION_WATCHDOG_MS = 15_000;

/** Diagnostics log: localStorage key + cap. */
export const VOICE_DIAG_KEY = "indiainvest-genie-diagnostics-v1";
export const VOICE_DIAG_MAX = 100;

export function isIOSWebKitEnv(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  return (
    /iPhone|iPad|iPod/.test(userAgent) ||
    (platform === "MacIntel" && maxTouchPoints > 1)
  );
}

export function isIOSWebKit(): boolean {
  if (typeof navigator === "undefined") return false;
  return isIOSWebKitEnv(
    navigator.userAgent,
    navigator.platform,
    navigator.maxTouchPoints,
  );
}

export type RecognitionNoteKind =
  | "ignore"
  | "micDenied"
  | "gestureExpired"
  | "langNotSupported"
  | "network"
  | "micUnavailable"
  | "stopped"
  | "retry";

export interface RecognitionErrorMapping {
  note: RecognitionNoteKind;
  /** Terminal: stop auto-retrying until the user taps the mic. */
  terminal: boolean;
}

/**
 * Session-generation guard (QA HIGH, Dec 20 fix round): every async
 * voice start (news fetch, mic prime, restart/language timers, Live
 * callbacks, cloud-TTS fetch) captures the session generation when
 * it begins. End/close/restart/language-switch bump the generation,
 * so a continuation that resolves afterwards is stale and must not
 * start the mic, a Live session, or playback — even if a new panel
 * session has since opened (open alone cannot tell them apart).
 */
export function isSessionCurrent(
  capturedGeneration: number,
  currentGeneration: number,
  open: boolean,
): boolean {
  return open && capturedGeneration === currentGeneration;
}

export type RestartAction = "preserve-note" | "tap-mic" | "restart" | "none";

/**
 * What a recognition restart request may do (QA HIGH, Dec 20 fix
 * round). On iOS a restart cannot start recognition (no gesture),
 * so it normally asks for a mic tap — but it must NEVER overwrite a
 * just-set no-connection note: in airplane mode the network error
 * sets that note, then scheduleRestart/onend fired and replaced it
 * with "tap the mic", hiding the actual problem. The network note
 * stays until the user taps the mic again (its own instruction).
 * With speech already heard, the silence timer finalizes the turn,
 * so a restart request does nothing.
 */
export function restartAction(opts: {
  ios: boolean;
  hasSpeech: boolean;
  networkNoteShowing: boolean;
}): RestartAction {
  if (!opts.ios) return "restart";
  if (opts.networkNoteShowing) return "preserve-note";
  if (opts.hasSpeech) return "none";
  return "tap-mic";
}

/** A mic prime that took at least this long (e.g. the user read the
 *  permission prompt before tapping Allow) has almost certainly
 *  outlived the tap's transient activation on iOS. */
export const PRIME_GESTURE_EXPIRY_MS = 1_000;

/**
 * Gesture-expiry vs true mic denial (QA MEDIUM, Dec 20 fix round).
 * The iOS tap path awaits primeMic() before recognition.start(), so
 * a slow Allow means start() runs outside the gesture and iOS
 * refuses with not-allowed — which used to be reported as a blocked
 * mic. The code can tell them apart as far as the platform allows:
 *  - prime resolved "granted": permission is proven granted, so a
 *    following not-allowed is the gesture refusal, never a denial.
 *  - prime "unavailable" after a long wait: the prompt/grant path
 *    consumed the gesture — tap again, don't blame the mic setting.
 *  - prime "unavailable" quickly, or no prime at all (desktop):
 *    no evidence of expiry — a not-allowed stays a true denial.
 *  - prime "denied" never reaches recognition at all.
 */
export function isGestureExpiryLikely(opts: {
  ios: boolean;
  fromGesture: boolean;
  primeResult?: PrimeMicResult;
  primeElapsedMs?: number;
}): boolean {
  if (!opts.ios || !opts.fromGesture) return false;
  if (opts.primeResult === "granted") return true;
  return (
    opts.primeResult === "unavailable" &&
    (opts.primeElapsedMs ?? 0) >= PRIME_GESTURE_EXPIRY_MS
  );
}

/**
 * Map a SpeechRecognition error to a plain-language note.
 * `fromGesture` = this listening pass was started directly from a
 * user tap. On iOS a not-allowed from a non-gesture start is the
 * platform refusing a timer restart, NOT a blocked mic.
 */
export function mapRecognitionError(
  error: string,
  opts: {
    ios: boolean;
    fromGesture: boolean;
    primeResult?: PrimeMicResult;
    primeElapsedMs?: number;
  },
): RecognitionErrorMapping {
  switch (error) {
    case "aborted":
      return { note: "ignore", terminal: false }; // our own Stop/End
    case "not-allowed":
    case "service-not-allowed":
      if (opts.ios && !opts.fromGesture) {
        return { note: "stopped", terminal: true }; // tap the mic
      }
      if (isGestureExpiryLikely(opts)) {
        // Permission was granted (or the prompt ate the gesture):
        // ask for another tap, never report a blocked mic.
        return { note: "gestureExpired", terminal: true };
      }
      return { note: "micDenied", terminal: true };
    case "language-not-supported":
      return { note: "langNotSupported", terminal: true };
    case "network":
      return { note: "network", terminal: false };
    case "audio-capture":
      return { note: "micUnavailable", terminal: true };
    case "no-speech":
    default:
      return { note: "retry", terminal: false };
  }
}

/** Tap-again budget for the gesture-expiry heuristic. If iOS
 * Dictation is OFF, the mic prime still grants but recognition
 * refuses with not-allowed on every tap — indistinguishable from
 * gesture expiry on any single attempt, so "tap again" would loop
 * forever. After this many consecutive tap-again notes, stop
 * looping and give settings guidance (Dictation + mic) instead. */
export const MAX_GESTURE_TAP_RETRIES = 2;

export type GestureExpiryNote = "gestureExpired" | "dictationOff";

/** Note for the Nth consecutive gesture-expiry refusal (count
 * includes the current one; reset by any heard speech). */
export function gestureExpiryNote(consecutive: number): GestureExpiryNote {
  return consecutive > MAX_GESTURE_TAP_RETRIES ? "dictationOff" : "gestureExpired";
}

export type PrimeMicResult = "granted" | "denied" | "unavailable";

/**
 * Prime the mic with getUserMedia (iOS 18 grant-abort workaround):
 * request, then immediately stop the tracks — recognition (or the
 * Live session) opens its own capture afterwards with the grant
 * already in place. Call from the user gesture that starts Talk.
 */
export async function primeMic(): Promise<PrimeMicResult> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return "unavailable";
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return "granted";
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return name === "NotAllowedError" || name === "SecurityError"
      ? "denied"
      : "unavailable";
  }
}

/** True while a user gesture's transient activation is live (when
 *  the browser exposes it). Async voice starts must not prompt for
 *  the mic outside a gesture on iOS. */
export function userActivationActive(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = (navigator as unknown as { userActivation?: { isActive?: boolean } })
    .userActivation;
  // No API (older Safari): assume the caller is gesture-proximate;
  // callers still gate iOS recognition starts on explicit taps.
  return ua ? ua.isActive === true : true;
}

/* ---------------- diagnostics (no speech content, ever) ---------------- */

export interface VoiceDiagEvent {
  t: number;
  event: string;
  detail?: string;
}

/** Details are error codes / state names only. Strip anything that
 *  could carry user content: keep a short token alphabet. */
export function sanitizeDiagDetail(detail: string | undefined): string | undefined {
  if (!detail) return undefined;
  const clean = detail.replace(/[^a-zA-Z0-9._:/-]/g, "").slice(0, 64);
  return clean || undefined;
}

export function appendDiagEvent(
  existing: VoiceDiagEvent[],
  event: string,
  detail?: string,
  now: number = Date.now(),
): VoiceDiagEvent[] {
  const next = [
    ...existing,
    { t: now, event, detail: sanitizeDiagDetail(detail) },
  ];
  return next.slice(-VOICE_DIAG_MAX);
}

export function readVoiceDiag(): VoiceDiagEvent[] {
  try {
    const raw = window.localStorage.getItem(VOICE_DIAG_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as VoiceDiagEvent[]) : [];
  } catch {
    return [];
  }
}

/** Record one diagnostics event + expose the console hook
 *  `__GENIE_DIAGNOSTICS__()` so a phone failure can be read back. */
export function logVoiceDiag(event: string, detail?: string): void {
  if (typeof window === "undefined") return;
  try {
    const next = appendDiagEvent(readVoiceDiag(), event, detail);
    window.localStorage.setItem(VOICE_DIAG_KEY, JSON.stringify(next));
    (window as unknown as { __GENIE_DIAGNOSTICS__?: () => VoiceDiagEvent[] })
      .__GENIE_DIAGNOSTICS__ = readVoiceDiag;
  } catch {
    /* storage full/blocked — diagnostics must never break Talk */
  }
}

/* ---------------- stale-tab detection ---------------- */

/** A fetched /version.json build that differs from the build baked
 *  into this tab means the tab is running old JS. Missing/blank
 *  values never count as stale (offline, old deploy without file). */
export function isStaleBuild(
  embeddedBuild: string,
  fetchedBuild: unknown,
): boolean {
  return (
    typeof fetchedBuild === "string" &&
    fetchedBuild.length > 0 &&
    embeddedBuild.length > 0 &&
    fetchedBuild !== embeddedBuild
  );
}
