# Auri architecture addendum — implementation notes (Dec 12, 2026)

Local only. Not deployed/pushed/merged; production untouched.

## 1. Layout
Centred column: header → owl → greeting → chat bar → 4 chips
(`components/AuriShell.tsx`, `app/auri-shell.css`).
- **Phones (≤640px):** chat bar + chips live in `.auri-landing-dock`
  pinned to the bottom (safe-area aware); chips are one sideways-
  scrolling row (no wrap, snap, hidden scrollbar); the floating Auri
  badge is **dropped on home** — the big owl is already there. The
  badge still appears in conversation/deep (workspace) states.
- **Desktop:** landing unchanged vs reference, **including the floating
  badge** — decision: the addendum's "drop on home screen" is applied
  to phones; desktop keeps the exact reference. Flagged for the user
  if he wants it dropped on desktop too.

## 2. Owl assets
Transparent WebP first + PNG fallback (`<picture>`): owl 25 KB vs
117 KB, portrait 19 KB vs 186 KB. Rive layered states
(idle/listening/thinking/speaking) are prepared as a manifest only —
`docs/auri-assets-manifest.md` + `public/assets/auri-manifest.json`.
No `.riv` exists; none is faked.

## 3. Chat → existing Genie logic (verified in code)
- Known intent (`lib/auri-intent.ts` `parseIntent`) → the existing
  module opens as a card **in the same page** (workspace view in
  `app/app/page.tsx` `handleAuriQuery`); mutations stop at the
  confirmation card.
- Unknown/open-ended → Genie (`handleGenieText`): app-data-first
  answers (`lib/genie.ts` `answerQuestion` — stock/intent answers from
  loaded data, labelled fallback), Gemini Live AI for general
  conversation with the app snapshot/tools, and answer link cards
  (`lib/genie-links.ts` `deriveAnswerLinks`) that open the relevant
  module in-page via `handleGenieNavigate`.
- No visible dashboard nav: no sidebar/mobile-nav/sub-nav/modules menu
  (regression check `auri-no-nav-chrome`).

## 4. Voice (web prototype, iOS rules)
Mic tap is the user gesture that opens Genie Talk; interim transcript
shows live; errors are plain-language (mic denied / language not
supported / retry / stopped). Fixed in this round: iOS WebKit now gets
push-to-talk (`continuous=false`), no timer auto-restart, and a
non-gesture resume asks for a mic tap instead of reporting a blocked
mic (`isIOSWebKit`/`resumeListening` in `components/Genie.tsx`).
Desktop keeps continuous + auto-restart. Native speech plugin is the
Capacitor path (below). Real-iPhone proof still owed — phone test is
final.

## 5. Capacitor (one codebase)
Scaffold only — see `docs/capacitor.md`. `capacitor.config.ts`
(appId `com.indiainvest.auri`), `native-shell/`, `lib/native-bridge.ts`
honest stubs, `cap:*` scripts. Deps **not installed** and no
ios/android folders yet: install churns node_modules while independent
QA runs in parallel, and iOS builds need macOS/Xcode (+ paid Apple
Developer account for devices — parked under always-free). Static
export would break the 7 Next API routes, so the shell uses
`server.url` (Preview placeholder) until the API is hosted separately.
Notifications: local-notification permission flow stubbed, requested
only on explicit user action; no fake push. No store submission/spend.
