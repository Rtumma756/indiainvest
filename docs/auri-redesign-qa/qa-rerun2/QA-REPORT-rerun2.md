# Independent re-QA — AURI fix round (Dec 12, 2026)
QA independent of builder. No deploy/push/fix. Local production build, port 3100.
Prior verdict NO-SHIP (B1 build OOM, M1 research, M2 typed mic); fix report
`../fix-round/FIX-REPORT.md`. Evidence: this folder (logs, qa-probe.mjs/2, screenshots).

## Verdict: SHIP TO PREVIEW
B1, M1, M2 all verified fixed live. User phone test remains final gate
(real iPhone voice/mic unproven in headless Chromium, per standing rule).

## Results
| # | Check | Result |
|---|---|---|
| 1 | Clean build `rm -rf .next && npm run build` | PASS exit 0 — compiled 26.5s, TypeScript ok, static 9/9 in 746ms; `/` ○, `/app` ○, `/auri-lookdev` ƒ, `/auri-v3-preview` ƒ (build.log). B1 closed. |
| 2 | Intent tests `npm run test:auri-intent` | PASS 41/41 (intent.log) |
| 3 | Regression live local `BASE_URL=http://localhost:3100` | PASS 123/123, exit 0 (regression-live.log) |
| 4 | Phone 390 home | PASS — dock fixed bottom (bottom 834/844), chips nowrap sideways (scrollW 541 > clientW 366, overflow-x auto), home badge `display:none`, no overflow-x, all 6 targets 44×44. Screenshot phone-390-home.png |
| 5 | Phone 390 workspace badge | PASS — after Research pill badge present (flex, 66×82, bottom 744), research card first (top 164), no overflow-x. Badge overlaps card right edge (known LOW, by design). phone-390-workspace-research.png |
| 6 | M1 research symbol card first | PASS — typed "Research RELIANCE": nothing precedes card in main (top 112), heading/picker RELIANCE, no dashboard/"Opening verdict" first; figures load into card (₹1,284.70 +0.46%, score 52/100, zones/RSI/DMAs, source+as-of, not-advice disclaimer). Deep links: `?view=research&symbol=TCS` → TCS card+picker; `?view=results&symbol=TCS` → picker TCS. M1 closed. |
| 7 | M2 typed unknown text-only, zero mic | PASS — "Tell me a story about Diwali" typed: instrumented getUserMedia=0, SpeechRecognition.start=0 before AND after final answer; `data-text-only="true"`, status "Text answer — tap the mic to talk", written fallback answer delivered, badge yields (opacity 0). M2 closed. (Answer is generic help fallback, not a story — disclosed scope limit.) |
| 8 | Landing vs reference (1206×678) | PASS — logo, history/bell/profile, owl (WebP loaded) on frosted pedestal, "Hi, I'm Auri.", exact subtitle, ask bar mic/clip/send + exact placeholder, 4 pills exact labels, floating Auri badge bottom-right, pale blue-white bg, no overflow. Minor diffs (unchanged from prior QA): send is paper-plane (ref: arrow), bg slightly bluer at bottom, badge label pill wider. landing-1206x678.png |
| 9 | No nav | PASS — 0 nav/aside/sidebar elements on landing, research, paper, Genie panel, phone home + workspace |
| 10 | Confirmation gate | PASS — "Buy 10 RELIANCE" → confirm card (price ₹1,284.70 delayed Yahoo, "Paper only — no broker, no live order, no real money"); Cancel → Cash ₹10,00,000, Invested ₹0, "No open positions yet"; re-ask + Confirm → position booked, Cash ₹9,87,153. Cancel still navigates to paper view (known minor). |
| 11 | Console/page errors | PASS — zero pageerrors desktop round |

Probe note: qa-probe.mjs raw 33/36 — 3 fails were probe artifacts, each
re-verified in qa-probe2.mjs: h1 uses curly apostrophe ("Hi, I'm Auri."),
card-first selector matched a wrapper (nothing precedes card in main),
cancel check matched the prompt echo (cash/positions prove no trade).

## Remaining LOW / not verified
- Workspace badge overlays card content on phone (supply-zone figure partly
  covered); yields correctly when Genie panel open.
- Typed unknown gets generic help fallback (text-only now); arbitrary-story
  answering out of scope, disclosed in fix report.
- Capacitor `server.url` still production placeholder — must point at Preview
  before any device sync.
- Real iPhone voice/mic + phone layout: user's phone test is final proof.

## Recommendation
SHIP TO PREVIEW. Then phone test: link + (1) home dock/chips/no badge,
(2) Research pill → RELIANCE card + badge, (3) typed unknown → text answer,
no mic prompt, (4) Buy 10 RELIANCE → confirm card, cancel.
