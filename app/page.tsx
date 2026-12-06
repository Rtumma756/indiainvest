import Link from "next/link";
import { UNIVERSE } from "../lib/universe";
import { PAPER_START_CASH } from "../lib/engine";

/**
 * IndiaInvest landing page (W6 pattern: sticky nav, hero + dual CTA,
 * proof band, feature cards, how-it-works in 3 steps, free note,
 * closing CTA, minimal footer). The app itself lives at /app — this
 * page is the front door only and changes nothing inside the app.
 *
 * Figures are computed from the same constants the app uses
 * (UNIVERSE length, PAPER_START_CASH), never hard-coded showcase
 * numbers. Facilitator tool only: signals only, paper-only, never
 * investment advice — the disclaimer rides on this page too.
 */

const STOCK_COUNT = UNIVERSE.length;
const PAPER_CASH_LAKH = `₹${(PAPER_START_CASH / 100000).toLocaleString("en-IN")} lakh`;

const FEATURES = [
  {
    icon: "▲",
    title: "Top 20 buy signals",
    body: "Ranked by score — momentum, value, quality, supply & demand — with entry, stop, target and risk:reward on every flag.",
  },
  {
    icon: "◈",
    title: "Every stock explains itself",
    body: "Plain-English reasons, warning signs and what to monitor — plus demand and supply zones in the app's own wording.",
  },
  {
    icon: "₹",
    title: "Paper trading, ₹10 lakh virtual",
    body: "Practise buys, sells, GTT-style triggers and a trade journal. No broker connected, no live order ever placed.",
  },
  {
    icon: "◉",
    title: "Genie — talk, don't type",
    body: "Voice research assistant in English, తెలుగు and ગુજરાતી, grounded in the app's own research and live data.",
  },
  {
    icon: "▤",
    title: "Results intelligence",
    body: "Real quarterly results — sales, profit, margin, EPS — quarter-on-quarter and year-on-year, with the source on screen.",
  },
  {
    icon: "✓",
    title: "Backtests, honestly",
    body: "Walk-forward on real 2-year bars: tuned on the first half, tested on the unseen second half. Overfitting is flagged, not hidden.",
  },
];

const STEPS = [
  {
    n: "1",
    title: "See the signals",
    body: "Open the dashboard: the pre-market verdict first, then today's research opportunities ranked by score.",
  },
  {
    n: "2",
    title: "Check the stock",
    body: "Score breakdown, zones, company health, results and sector linkage — the evidence behind every flag.",
  },
  {
    n: "3",
    title: "Practise paper-only",
    body: "Try the idea with virtual cash in paper trading. Nothing auto-executes, nothing is a live order.",
  },
];

export default function LandingPage() {
  return (
    <div className="landing">
      {/* Sticky nav */}
      <header className="landing-nav">
        <div className="container d-flex align-items-center justify-content-between gap-2 py-2">
          <Link href="/" className="landing-brand text-decoration-none">
            IndiaInvest
          </Link>
          <nav className="d-none d-sm-flex gap-3" aria-label="Landing">
            <a href="#features" className="landing-nav-link">Features</a>
            <a href="#how" className="landing-nav-link">How it works</a>
            <a href="#free" className="landing-nav-link">Free</a>
          </nav>
          <Link href="/app" className="btn btn-success btn-sm landing-cta">
            Launch app
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="landing-hero">
          <div className="container py-5">
            <p className="landing-pill landing-anim">Free · NSE &amp; BSE · Paper trading only</p>
            <h1 className="landing-headline landing-anim" style={{ animationDelay: "0.05s" }}>
              Know what you own. Understand what changes. See what matters.
            </h1>
            <p className="landing-sub landing-anim" style={{ animationDelay: "0.1s" }}>
              Signals, scores and paper trading for {STOCK_COUNT} NSE stocks — in ₹, in English, తెలుగు and ગુજરાતી.
            </p>
            <div className="d-flex flex-wrap gap-2 landing-anim" style={{ animationDelay: "0.15s" }}>
              <Link href="/app" className="btn btn-success btn-lg landing-cta">
                Launch app →
              </Link>
              <a href="#how" className="btn btn-outline-light btn-lg">
                How it works
              </a>
            </div>
            <p className="landing-hero-note landing-anim" style={{ animationDelay: "0.2s" }}>
              No account. No broker. No live orders — ever.
            </p>
          </div>
        </section>

        {/* Proof band — figures computed from the app's own constants */}
        <section className="landing-proof" aria-label="At a glance">
          <div className="container py-4">
            <div className="row text-center g-3">
              <div className="col-6 col-md-3">
                <div className="landing-stat">{STOCK_COUNT}</div>
                <div className="landing-stat-label">NSE stocks tracked</div>
              </div>
              <div className="col-6 col-md-3">
                <div className="landing-stat">5</div>
                <div className="landing-stat-label">Groups: Home · Discover · Portfolio · AI Research · Learn</div>
              </div>
              <div className="col-6 col-md-3">
                <div className="landing-stat">{PAPER_CASH_LAKH}</div>
                <div className="landing-stat-label">Virtual paper-trading cash</div>
              </div>
              <div className="col-6 col-md-3">
                <div className="landing-stat">3</div>
                <div className="landing-stat-label">Languages: EN · తెలుగు · ગુજરાતી</div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="landing-section">
          <div className="container py-5">
            <h2 className="landing-h2">What it does</h2>
            <p className="text-secondary">Short version: screen, understand, practise — all paper-only.</p>
            <div className="row g-3 mt-1">
              {FEATURES.map((f) => (
                <div key={f.title} className="col-12 col-sm-6 col-lg-4">
                  <div className="card h-100 landing-card">
                    <div className="card-body">
                      <div className="landing-icon" aria-hidden="true">{f.icon}</div>
                      <h3 className="h5 mt-2">{f.title}</h3>
                      <p className="mb-0 text-secondary">{f.body}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works — 3 steps */}
        <section id="how" className="landing-section landing-steps">
          <div className="container py-5">
            <h2 className="landing-h2">How it works</h2>
            <p className="text-secondary">Three steps, in order.</p>
            <div className="row g-3 mt-1">
              {STEPS.map((s) => (
                <div key={s.n} className="col-12 col-md-4">
                  <div className="card h-100 landing-card">
                    <div className="card-body">
                      <div className="landing-step-n" aria-hidden="true">{s.n}</div>
                      <h3 className="h5 mt-2">{s.title}</h3>
                      <p className="mb-0 text-secondary">{s.body}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Free note */}
        <section id="free" className="landing-section">
          <div className="container py-5 text-center">
            <h2 className="landing-h2">Free</h2>
            <p className="mx-auto landing-free-text">
              Free now — no paywall, no billing, no account, no capped free
              minutes. Signals, backtests and paper trading cost nothing.
            </p>
            <Link href="/app" className="btn btn-success btn-lg landing-cta">
              Launch app →
            </Link>
          </div>
        </section>
      </main>

      {/* Footer + disclaimer */}
      <footer className="landing-footer">
        <div className="container py-4">
          <p className="disclaimer mb-1">
            IndiaInvest is a facilitator tool for information and education
            only — not investment advice. Signals, screening results and
            backtests are hypothetical; past performance and backtests do not
            guarantee future results. Paper trading only — no broker is
            connected, no live order is ever placed, nothing auto-executes.
            Tax figures are estimates, not tax advice.
          </p>
          <p className="text-secondary small mb-0">
            NSE and BSE stocks only. Data: Yahoo Finance (free public source)
            and Screener.in fundamentals. IndiaInvest · Free
          </p>
        </div>
      </footer>
    </div>
  );
}
