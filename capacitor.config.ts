/**
 * Capacitor scaffold (Dec 12, 2026 addendum) — one codebase for web,
 * iOS and Android. NOT installed yet: @capacitor/* deps are deliberately
 * not in package.json (see docs/capacitor.md for the install commands
 * and why). This file is plain-object config with no imports so the web
 * build/typecheck stays green before the deps land; after installing
 * @capacitor/cli, add:
 *   import type { CapacitorConfig } from "@capacitor/cli";
 *   const config: CapacitorConfig = { ... }
 *
 * Why server.url instead of a static export: this Next app has live API
 * routes (app/api/* — indices, history, fundamentals, premarket,
 * market-news, genie-tts, genie-live-token). `output: "export"` would
 * break them. Until the API moves behind a hosted base URL the client
 * can call cross-origin, the native shell loads the hosted web app.
 * Point server.url at a Preview URL for device testing; production URL
 * only when the user approves a native release. No store submission,
 * no spend.
 */
const config = {
  appId: "com.indiainvest.auri",
  appName: "IndiaInvest",
  // Required by Capacitor even with server.url; holds a placeholder
  // page (native-shell/index.html) shown only if server.url is removed.
  webDir: "native-shell",
  server: {
    // PLACEHOLDER — replace with the Preview URL under test.
    url: "https://indiainvest.vercel.app",
    cleartext: false,
  },
  ios: {
    contentInset: "always",
  },
  plugins: {
    // @capacitor/local-notifications (planned, not installed):
    // presentation options only — permission is requested in-app via
    // lib/native-bridge.ts, never on first launch. No push server,
    // no fake push.
    LocalNotifications: {
      smallIcon: "ic_stat_icon_config_sample",
      iconColor: "#0e7c86",
    },
  },
};

export default config;
