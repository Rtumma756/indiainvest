# Auri / IndiaInvest — Audit QA Report (Dec 21, 2026)

Approved by Rakesh Dec 21, 2026, 11:01 p.m. EST. **Preview only — no
promotion, no production change, no migration.** Signals/paper-trading
only, never investment advice; SEBI/Beta/paper labels preserved, Genie
Talk-only, reconnect-before-9-minutes wording unchanged (no 15-minute
cap claim), Indian (NSE/BSE) stocks only. Free tier only, no spending.

- Base / rollback: `main` @ `9e67a36` (production
  https://indiainvest.vercel.app, deployment
  `dpl_8dtQgnbsUdFsttJTeSZK5HVdSvuw`)
- Branch: `auri-audit-fix-20261221`
- Code commit: `f938d4b`
- Preview (code commit): https://indiainvest-99da3he4x-rtumma756.vercel.app
  (deployment `dpl_2HN8DMCK4u7jZKxFsqhEieQfpdzj`, target: preview/null,
  Git-triggered from the branch push; production alias not moved)
- Zero diff to signal/paper-trading calculation logic
  (`lib/engine.ts`, `lib/premarket.ts`, paper-trade paths untouched).
- Pre-existing untracked QA/docs files in the working tree were not
  touched, deleted, or committed.

## Findings before the fix

- Production served **no** CSP or other security headers (only
  Vercel's HSTS). Verified by `curl -sI https://indiainvest.vercel.app/`.
- The only mutating APIs — `POST /api/genie-live-token` (mints a
  single-use Gemini Live token against free-tier quota) and
  `POST /api/genie-tts` (spends free-tier TTS quota) — had no CSRF
  guard and no request-body cap. There is no cookie/session auth and
  no Bearer/webhook route in this app.
- Landing trust strip carried signals/paper/never-advice/NSE-BSE but
  no Beta label.
- Several controls were under 44px tall (Bootstrap buttons ~38px,
  language toggle, Genie language buttons 34px, SIP toggle 36px,
  voice-sheet chips 42px on phones); no global horizontal-overflow
  guard.

## Fixes

1. **Security headers on all routes** (`next.config.ts`,
   `source: "/:path*"`, `poweredByHeader: false`):
   Content-Security-Policy, X-Content-Type-Options `nosniff`,
   X-Frame-Options `DENY`, Referrer-Policy
   `strict-origin-when-cross-origin`, Permissions-Policy
   (`camera=(), geolocation=(), payment=(), usb=(),
   microphone=(self)` — mic kept for Genie Talk),
   Cross-Origin-Opener-Policy / Cross-Origin-Resource-Policy
   `same-origin`.
   CSP: `default-src 'self'`, `object-src 'none'`,
   `frame-ancestors 'none'`, `base-uri/form-action 'self'`,
   `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`
   (WASM = Draco decoder for the AURI 3D model; no general
   `unsafe-eval`), `style-src 'self' 'unsafe-inline'`,
   `img/media/font-src 'self' data: blob:` (as applicable),
   `worker-src/worklet-src 'self' blob:` (Draco blob worker +
   Genie Live AudioWorklet), and
   `connect-src 'self' https://generativelanguage.googleapis.com
   wss://generativelanguage.googleapis.com` (browser-side Gemini
   Live Talk session; all market data is same-origin `/api/*`).
2. **CSRF guard** (`proxy.ts` + `lib/request-guard.ts`, matcher
   `/api/:path*`): mutating methods (POST/PUT/PATCH/DELETE) get
   **403** `cross_site_blocked` when `Sec-Fetch-Site` is
   `cross-site`/`same-site`, or `Origin` host ≠ `Host` (including
   unparseable/`null` Origin). No Origin + no Sec-Fetch-Site
   (curl/server probes/native shell) is allowed — browsers always
   send at least one on a cross-site POST. **No Bearer exemption**:
   no route validates a bearer token, so honouring the header's
   presence would be a bypass (pinned by test). Read-only GET APIs
   pass through untouched.
3. **Body caps 413**: proxy refuses declared `Content-Length`
   > 16 KiB before the route runs; both POST routes re-check while
   streaming (`readBodyCapped`), so chunked bodies without a length
   are capped too — 16 KiB for genie-tts (3000-char text cap ≈ 9 KB
   worst-case UTF-8 + overhead), tighter 4 KiB for genie-live-token
   (`{ model }` only). Existing behaviour preserved otherwise
   (token route: empty/invalid JSON still defaults to the primary
   model; TTS: invalid JSON still 400).
4. **Overflow + touch targets** (`app/globals.css`):
   `overflow-x: clip` on html/body (clip, not hidden, so sticky
   sidebar/topbar keep working), media capped to container,
   `min-height: 44px` for buttons, `[role=button]`, form controls,
   `.btn`, `.nav-link`, `.sidebar-link`, plus the known small
   components (SIP toggle, Genie language buttons, sheet chips,
   language toggle). Inline prose links excluded.
5. **Honest labels**: added `Beta` to the landing trust strip
   (now: Beta · Signals & research · Paper trading only · Never
   investment advice · NSE & BSE). Existing subtitle, disclaimers
   (EN/TE/GU), Talk-only copy, and reconnect-before-9-minutes
   (`LIVE_MAX_SESSION_MS = 9 * 60 * 1000`) unchanged; no 15-minute
   cap claim anywhere (pinned by test).

## Tests

New `scripts/security-audit.test.mjs` (`npm run test:security-audit`):
CSRF unit cases (cross-site/same-site/foreign Origin/`null` Origin/
same-origin/no-header/GET/PUT/DELETE/no-Bearer-bypass), body-cap
unit cases (declared length, streaming oversize, empty), static
wiring (headers/CSP/proxy/routes/CSS/labels), and optional live
probes when `BASE_URL` is set (never mints a token or spends TTS
quota — same-origin check uses an unknown model → 400).

| Suite | Result |
| --- | --- |
| `test:security-audit` (unit + static) | **51 passed, 0 failed** |
| `test:security-audit` with local `BASE_URL` (live probes) | **66 passed, 0 failed** |
| `test:regression` (`SKIP_LIVE=1`, static) | **142 passed, 0 failed** |
| `test:auri-intent` | **41 passed, 0 failed** |
| `test:genie-voice` | **85 passed, 0 failed** |
| `npx tsc --noEmit` | clean |
| `npm run build` | green (Next 16.4.6, Proxy recognized, 9/9 pages) |
| `npm run lint` | **pre-existing breakage, not introduced here**: `next lint` was removed in Next 16 and the repo has no ESLint config/deps; script fails with "Invalid project directory …/lint" on `main` too. TypeScript runs inside `next build`. |

Baseline before changes: regression 142, auri-intent 41,
genie-voice 85 — all unchanged after.

## Live probes

Local production build (`next start`, port 3217):

- `GET /` 200 with full CSP + all security headers, no
  `X-Powered-By`; same headers on `/app` and `/api/genie-live-token`.
- Cross-site POST (foreign Origin + `Sec-Fetch-Site: cross-site`)
  → **403** on both POST routes.
- Oversize POST (>16 KiB declared) → **413** on both POST routes;
  chunked oversize without Content-Length → **413** (streaming cap).
- Same-origin POST with unknown model → 400 (guard passes, route
  validation reached, no token minted).
- Headless Chromium at 390 / 768 / 1280 px on `/` and `/app`:
  no horizontal overflow (`scrollWidth` ≤ viewport at every width),
  no visible button under 44px tall, Beta/Paper-trading-only/Never-
  investment-advice labels present.

Preview (https://indiainvest-99da3he4x-rtumma756.vercel.app):

- `GET /` 200; CSP, nosniff, frame DENY, referrer, permissions
  (`microphone=(self)`), COOP/CORP all present; no `X-Powered-By`;
  Beta / Paper trading only / Never investment advice in the HTML
  (live-probe checks up to the label assertions passed).
- **Preview POST probes (cross-site 403 / oversize 413 /
  same-origin 400) did not complete**: the run hit a headers
  timeout and the associated approval was not answered in time, so
  they were not retried. The identical probes pass against the
  local production build of the same commit (above); re-running
  them against the Preview still needs approval.

Production unchanged, verified after the Preview deploy:

- Production deployment is still `dpl_8dtQgnbsUdFsttJTeSZK5HVdSvuw`
  (`main` @ `9e67a36`, READY).
- `curl -sI https://indiainvest.vercel.app/` still shows **no CSP**
  (HSTS only) — the audit headers exist only on the Preview.

## Residuals / not claimed

- CSP still needs `script-src 'unsafe-inline'` (Next hydration
  payloads + inline theme script; no nonce plumbing) and
  `style-src 'unsafe-inline'` (React inline styles). Tightening
  needs a nonce-based CSP round.
- Checkbox/radio inputs keep native size; their labels are the tap
  target. Inline prose links are not 44px.
- `npm run lint` remains broken pre-existing (see Tests); adding
  ESLint is a separate, deliberate change.
- GET data APIs remain cross-site readable (read-only, public
  market data, no auth); only mutating quota-spending routes are
  CSRF-guarded.
- **Real iPhone mic / Genie Talk was not tested** in this round;
  CSP allowances for Gemini Live (wss) and the AudioWorklet blob
  are code-derived, not device-proven.
- Preview POST probes pending approval (see Live probes).
- No promotion: production stays on `9e67a36` until Rakesh
  separately approves. Rollback = discard the branch / keep
  production as-is; nothing to revert in production.
