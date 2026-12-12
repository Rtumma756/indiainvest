/**
 * Native bridge stubs (Dec 12, 2026 addendum) — Capacitor is scaffolded
 * but NOT installed (see docs/capacitor.md), so every function here is
 * honest about availability: on the web they report "unavailable" and
 * the existing browser paths keep working (Genie speech recognition,
 * in-app alert list). Nothing fakes a native capability or a push.
 *
 * When the plugins land, only this file changes:
 *  - speech: @capacitor-community/speech-recognition (native recogniser,
 *    replaces the iOS WebKit push-to-talk limits in components/Genie.tsx)
 *  - notifications: @capacitor/local-notifications (on-device alerts for
 *    fired watchlist rules; remote push would need a server + APNs/FCM
 *    credentials and the user's explicit approval — not planned here)
 */

export type NativeAvailability =
  | { available: true; platform: "ios" | "android" }
  | { available: false; reason: "web" | "plugin-not-installed" };

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
}

function capacitor(): CapacitorLike | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Capacitor?: CapacitorLike }).Capacitor ?? null;
}

export function nativeAvailability(plugin: string): NativeAvailability {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return { available: false, reason: "web" };
  if (!cap.Plugins?.[plugin]) return { available: false, reason: "plugin-not-installed" };
  const platform = cap.getPlatform?.() === "ios" ? "ios" : "android";
  return { available: true, platform };
}

/**
 * Native speech recognition (planned). Web fallback is Genie's existing
 * browser recognition — callers must check availability first and keep
 * using Genie when this returns unavailable.
 */
export async function nativeSpeechAvailable(): Promise<NativeAvailability> {
  return nativeAvailability("SpeechRecognition");
}

/**
 * Local-notification permission flow (planned): check first, request
 * only from an explicit user action (e.g. enabling a watchlist alert),
 * never on launch. On web / before install this returns "unavailable"
 * and alerts stay in-app only — no permission prompt is faked.
 */
export async function requestLocalNotificationPermission(): Promise<
  "granted" | "denied" | "unavailable"
> {
  const avail = nativeAvailability("LocalNotifications");
  if (!avail.available) return "unavailable";
  const plugin = capacitor()?.Plugins?.LocalNotifications as
    | { requestPermissions?: () => Promise<{ display?: string }> }
    | undefined;
  if (!plugin?.requestPermissions) return "unavailable";
  try {
    const res = await plugin.requestPermissions();
    return res.display === "granted" ? "granted" : "denied";
  } catch {
    return "unavailable";
  }
}
