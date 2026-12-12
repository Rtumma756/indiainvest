# Capacitor scaffold (Dec 12, 2026 addendum)

One codebase → web + iOS + Android. **Scaffold only: nothing installed,
no native folders, no store submission, no spend.**

## What's here
- `capacitor.config.ts` — appId `com.indiainvest.auri`, appName
  IndiaInvest, `webDir: "native-shell"`, `server.url` placeholder.
  Plain-object config (no `@capacitor/cli` import) so the web build and
  typecheck stay green before deps exist.
- `native-shell/index.html` — webDir placeholder page.
- `lib/native-bridge.ts` — honest availability/permission stubs for the
  planned speech + local-notification plugins. On web they return
  "unavailable"; Genie browser voice and in-app alerts keep working.
- `package.json` scripts: `cap:sync`, `cap:ios`, `cap:android`,
  `cap:doctor` (via `npx cap …` — they only work after install below).

## Why server.url, not static export
The app has live Next API routes (`app/api/`: indices, history,
fundamentals, premarket, market-news, genie-tts, genie-live-token).
`output: "export"` would break them, so the native shell loads the
hosted web app. For device testing point `server.url` at the Preview
URL; production URL only on the user's explicit native-release call.
Longer term: host the API separately and ship a static bundle in
`webDir` — that is a separate, approved step.

## Why deps are not installed yet
Installing `@capacitor/core/cli/ios/android` + plugins churns
`node_modules`/`package-lock.json` while independent QA is running in
parallel against this tree. Install in a quiet window:

```bash
npm install @capacitor/core @capacitor/local-notifications @capacitor-community/speech-recognition
npm install -D @capacitor/cli
npm install @capacitor/ios @capacitor/android
npx cap add ios      # needs Xcode (macOS) to build/run
npx cap add android  # needs Android Studio / SDK to build/run
npm run cap:sync
```

All free/open-source. iOS device builds additionally need an Apple
Developer account ($99/yr — paid, so user approval required; the
always-free rule parks this). Android debug builds are free locally.

## Planned native wiring (after install)
- **Speech**: `@capacitor-community/speech-recognition` via
  `lib/native-bridge.ts`, replacing iOS WebKit push-to-talk limits
  (browser path in `components/Genie.tsx` stays the web fallback).
- **Notifications**: `@capacitor/local-notifications` for on-device
  fired-alert notifications. Permission requested only from an explicit
  user action, never on launch. Remote push (APNs/FCM + server) is NOT
  planned and must not be faked.
