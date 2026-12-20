# SEBI wording review packet (Dec 20, 2026)

NOT legal advice. A copy audit against the product rule: signals /
paper trading only, never advice, no broker, no live orders.
Whether the product needs SEBI registration (investment adviser /
research analyst) or qualifies for any exemption is a question for
Indian securities counsel before any public/commercial launch —
wording alone does not settle it, especially because the app
publishes scored signals with entry/stop/target levels.

## What already complies (verified in code)

- Tagline/disclaimers: "signals only, never advice", "Not investment
  advice… Paper trading only — no live orders, no broker connected",
  "Do not buy or sell on a signal alone" (lib/i18n.ts), disclaimer
  blocks on 5+ screens, Compare/Analyst-Take/methodology disclaimers.
- Paper account is virtual ₹10,00,000; GTT/basket/rules all labelled
  paper, "never live orders", "a rule never places an order".
- Genie: suggest-intent answers with disclaimer; Live system
  instruction forbids buy/sell recommendation and states
  signals-not-advice once per session; answers grounded with sources.
- Backtest labelled hypothetical; tax labelled estimate/not tax advice.

## Risky wording found → fixed in this Preview (EN+TE+GU where present)

| Was | Now | Why |
|---|---|---|
| Compare "Suggested by the screen" / "suggested pick" (UI + Genie) | "Highest-scoring match — screening only, not a recommendation" | "Suggested pick" reads as a recommendation. |
| "No buy signals pass the rules" | "No signals pass the screening rules" | Avoids buy-call framing. |
| "Buy setup — demand zone" / "Sell setup — supply zone" | "Demand-zone setup" / "Supply-zone setup" | Descriptive, not instructive. |
| Basket "Buy the top signals…" | "Paper-buy the highest-scoring signals… Paper only — no live order." | Paper nature explicit at point of action. |
| Genie zones: "Buying in a demand zone… is the app's core setup" | "The screen flags stocks… a setup to research on paper, not an instruction to buy" | Removes imperative. |
| Auri greeting "how your investments are performing" | "the market and your paper portfolio" | No real portfolio exists. |
| Landing "personal investment intelligence companion" + "Ask me anything about investing…" | "market-screening companion — signals and paper trading only, never advice" + "Ask about signals, sectors or paper trading…" | Advisory-companion framing removed. |
| Genie greeting "GTT orders" | "GTT paper triggers. Signals are screening results, not advice." | Disclaimer at first contact. |

Regression pins added: `sebi-no-suggested-pick`,
`sebi-no-buy-signals-copy`.

## Remaining risks (not fixed — decisions/counsel)

1. **Entry / stop-loss / target levels on every signal** and
   "Top signals today" ranking are the most advice-like surface,
   however labelled. Mitigations present (screening-result labels,
   methodology, R:R explanation). Counsel should review whether
   levels + scores = research-analyst activity in India.
2. **"Analyst Take"** implies a human analyst's opinion; it is a
   rule-based summary. Rename options below — Rakesh's call, not
   applied in this round.
3. Buy/Sell buttons exist inside paper trading (labelled paper at
   ticket level: "Confirm paper buy"). Acceptable, keep labels.
4. SIP calculator / "Financial insights" pill: illustration only —
   ensure any projection copy keeps "illustrative, not a promise"
   (check before marketing use).
5. TE/GU disclaimer translations are best-effort; legal review
   should include them, since users may rely on their language.
6. No SEBI registration number / grievance / risk-disclosure block
   exists — correct only while genuinely not an adviser/analyst;
   counsel to confirm before charging or public promotion.

## "Analyst Take" rename options + recommendation

1. **"Today's Market Summary"** (recommended) — plain, descriptive,
   no person implied; TE "నేటి మార్కెట్ సారాంశం", GU "આજનો બજાર સારાંશ".
   Subtitle: "Rule-based summary of today's screening data — not advice."
2. "Daily Market Brief" — professional, still implies authorship.
3. "Market Picture" — matches Genie's spoken "today's picture";
   vaguest, least informative.
4. Keep "Analyst Take" — only with counsel sign-off; highest risk.

Recommendation: option 1, applied across UI title, Genie answers,
snapshot labels and TE/GU in one copy round after Rakesh approves.
Internal code names (`buildAnalystTake`, `atTitle`) can stay.
