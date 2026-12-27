"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { LanguageProvider, useLang } from "../../components/LanguageProvider";
import { LANGS, type Lang } from "../../lib/i18n";
import { UNIVERSE, SECTORS, findUniverse, INDEX_TICKERS } from "../../lib/universe";
import {
  MIN_RR_DEFAULT, PAPER_START_CASH, buildSampleStocks, computeRegime, todaysSignals,
  runScreens, flagStock, scoreStock, backtestOnBars, walkForward, autoTune,
  TAX_NOTE, type QuoteExtras,
} from "../../lib/engine";
import {
  buildCompareStats, suggestPick, factorCell, FACTOR_DEFS, FACTOR_GROUPS, COMPARE_WEIGHTS,
  type CompareStats, type FactorDef, type ConfluenceCheck,
} from "../../lib/compare";
import { capCategory, displaySector, sectorStats, type CapCategory } from "../../lib/sectors";
import type { Fundamentals } from "../../lib/fundamentals";
import { fetchFundamentalsCached, listCachedFundamentals, warmFundamentals } from "../../lib/fundamentals-client";
import { monitorPortfolioHealth, portfolioHealthLine, type HoldingHealth, type PortfolioHealthReport } from "../../lib/portfolio-health";
import { analyzeResults, type ResultsAnalysis } from "../../lib/results";
import { buildAnalystTake, type AnalystTake } from "../../lib/analyst";
import { fetchMarketNewsCached } from "../../lib/market-news-client";
import type { MarketNewsResult } from "../../lib/market-news";
import Genie from "../../components/Genie";
import { AuriLanding, AuriWorkspaceHeader, AuriAskBar, AuriFloatingBadge, AuriSipCard, AuriConfirmCard, type AuriMood } from "../../components/AuriShell";
import { parseIntent, requiresConfirmation, type SipParams } from "../../lib/auri-intent";
import "../auri-shell.css";
import GenieFace, { type GenieChipAction, type GenieFaceState } from "../../components/GenieFace";
import { emitAuriEvent } from "../../lib/auri-events";
import type { AnswerLinkView } from "../../lib/genie-links";
import { marketStatus, NSE_HOLIDAYS_2026, NSE_WEEKEND_FESTIVALS_2026 } from "../../lib/holidays";
import { inr, inr0, mcapCr, pct, num } from "../../lib/format";
import PremarketCard from "../../components/PremarketCard";
import { KpiCard } from "../../components/design-system/kpi-card";
import { DataTable } from "../../components/design-system/data-table";
import { StatusPill } from "../../components/design-system/status-pill";
import { Skeleton } from "../../components/design-system/skeleton";
import { NextBestAction, type NextAction } from "../../components/design-system/next-best-action";
import { AnimatedCircularProgress } from "../../components/design-system/animated-circular-progress";
import { setMotionPreference, useReducedMotion } from "../../components/design-system/use-reduced-motion";
import { explainStock, renderExplLine, signalsTrust, universeCounts, type StockExplanation } from "../../lib/explain";
import { computeCompanyHealth, type CompanyHealth } from "../../lib/health";
import { detectPortfolioRisks, detectWatchlistRisks } from "../../lib/risk";
import { evaluateThesis, loadTheses, saveTheses, thesisStatusLine, type Thesis } from "../../lib/thesis";
import { checkRule, describeFired, describeRule, evaluateAlerts, loadAlertRules, loadFiredAlerts, loadWatchlists, saveAlertRules, saveFiredAlerts, saveWatchlists, type AlertKind, type AlertRule, type FiredAlert, type Watchlist } from "../../lib/watchlist";
import type { Bar, GttTrigger, IndexQuote, PaperPosition, PaperState, RuleCondition, SavedRule, Signal, Stock } from "../../lib/types";

type View = "dashboard" | "signals" | "rankings" | "compare" | "sectors" | "screens" | "backtest" | "paper" | "rules" | "learn" | "health" | "risk" | "thesis" | "watchlists" | "research" | "phealth" | "results";

/** Five top-level groups (nav cut, assessment §6). Every screen lives
 *  in exactly one group; no screen is dropped, only re-homed. */
type GroupId = "home" | "discover" | "portfolio" | "research" | "tools";
const NAV_GROUPS: { id: GroupId; labelKey: string; views: { id: View; labelKey: string }[] }[] = [
  { id: "home", labelKey: "navGroupHome", views: [{ id: "dashboard", labelKey: "navDashboard" }] },
  {
    id: "discover", labelKey: "navGroupDiscover",
    views: [
      { id: "signals", labelKey: "navSignals" },
      { id: "rankings", labelKey: "navRankings" },
      { id: "sectors", labelKey: "navSectors" },
      { id: "screens", labelKey: "navScreens" },
      { id: "results", labelKey: "navResults" },
    ],
  },
  {
    id: "portfolio", labelKey: "navGroupPortfolio",
    views: [
      { id: "paper", labelKey: "navPaper" },
      { id: "health", labelKey: "navHealth" },
      { id: "risk", labelKey: "navRisk" },
      { id: "thesis", labelKey: "navThesis" },
      { id: "watchlists", labelKey: "navWatchlists" },
      { id: "phealth", labelKey: "navPortfolioHealth" },
    ],
  },
  {
    id: "research", labelKey: "navGroupResearch",
    views: [
      { id: "research", labelKey: "navResearch" },
      { id: "compare", labelKey: "navCompare" },
    ],
  },
  {
    id: "tools", labelKey: "navGroupTools",
    views: [
      { id: "learn", labelKey: "navLearn" },
      { id: "backtest", labelKey: "navBacktest" },
      { id: "rules", labelKey: "navRules" },
    ],
  },
];
const GROUP_OF_VIEW: Record<View, GroupId> = {
  dashboard: "home",
  signals: "discover", rankings: "discover", sectors: "discover", screens: "discover",
  paper: "portfolio", health: "portfolio", risk: "portfolio", thesis: "portfolio", watchlists: "portfolio", phealth: "portfolio",
  results: "discover",
  compare: "research",
  research: "research",
  learn: "tools", backtest: "tools", rules: "tools",
};
type StrategyId = "trend" | "mean-reversion" | "sd-breakout" | "momentum";

const PAPER_KEY = "indiainvest-paper";
const RULES_KEY = "indiainvest-rules";
const THEME_KEY = "indiainvest-theme";
const COMPARE_KEY = "indiainvest-compare";
const COMPARE_MAX = 4;

const STRATEGIES: { id: StrategyId; labelKey: string }[] = [
  { id: "trend", labelKey: "strategyTrend" },
  { id: "mean-reversion", labelKey: "strategyMeanRev" },
  { id: "sd-breakout", labelKey: "strategySd" },
  { id: "momentum", labelKey: "strategyMomentum" },
];

const LEARN_LESSONS: { title: string; body: string }[] = [
  { title: "Supply and demand zones, in plain words", body: "A demand zone is a price area where buyers stepped in strongly before — the last move up started there. A supply zone is where sellers took over. IndiaInvest marks zones from the candle before the big move and only trusts a zone after a break of structure confirms it." },
  { title: "Break of structure (BOS)", body: "When price breaks above a previous swing high, buyers are in control; below a swing low, sellers are. A BOS-validated swing is the evidence the supply & demand module needs before it calls a zone valid." },
  { title: "Risk:reward, and why 2.5 is the default", body: "If you risk ₹1 to make ₹2.50, you can be wrong more than half the time and still come out ahead. The default minimum R:R is 2.5 — only setups whose actual supply-zone target gives at least that R:R are shown." },
  { title: "The 1% risk rule", body: "Risk at most 1% of the account on any one trade. On a ₹10,00,000 paper account that is ₹10,000. Position size comes from the distance to the stop, not from a feeling." },
  { title: "Walk-forward testing, honestly", body: "Tune on the first half of the bars, test on the second half which the tuner never saw. If performance decays, the app flags it instead of hiding it. A strategy that only works in-sample is not a strategy." },
  { title: "What a stop-loss does — and does not do", body: "A stop-loss caps one trade, not the portfolio. After a stop-out, re-entering the same rule can lose again — the backtest shows that drawdown honestly instead of hiding it." },
  { title: "Sector linkage, in one sentence", body: "When a bank stock flags a buy but NIFTY Bank is falling, the setup is armed, not confirmed. The sector has to agree before the flag counts as confirmed." },
  { title: "Paper trading is the whole point", body: "Every signal here is paper-only. No broker is connected, no live order is placed. Test the idea with virtual money first, and judge it on its paper record." },
];

function defaultPaper(): PaperState {
  return { cash: PAPER_START_CASH, positions: [], journal: [], gtts: [], startCash: PAPER_START_CASH };
}

function loadPaper(): PaperState {
  try {
    const raw = localStorage.getItem(PAPER_KEY);
    if (raw) {
      const p = JSON.parse(raw) as PaperState;
      if (typeof p.cash === "number" && Array.isArray(p.positions)) return p;
    }
  } catch { /* ignore */ }
  return defaultPaper();
}

function loadRules(): SavedRule[] {
  try {
    const raw = localStorage.getItem(RULES_KEY);
    if (raw) return JSON.parse(raw) as SavedRule[];
  } catch { /* ignore */ }
  return [];
}

function Toast({ msg, onClose }: { msg: string; onClose: () => void }) {
  useEffect(() => {
    const id = setTimeout(onClose, 4500);
    return () => clearTimeout(id);
  }, [onClose]);
  return (
    <div className="toast show align-items-center text-bg-dark border-0 mb-2" role="status">
      <div className="d-flex">
        <div className="toast-body">{msg}</div>
        <button type="button" className="btn-close btn-close-white me-2 m-auto" aria-label="Close" onClick={onClose} />
      </div>
    </div>
  );
}

function Disclaimer({ text }: { text: string }) {
  return (
    <div className="alert alert-warning disclaimer mb-3" role="alert">
      <strong>⚠</strong> {text}
    </div>
  );
}

function ScoreBar({ value, label }: { value: number; label: string }) {
  const cls = value >= 65 ? "bg-success" : value >= 45 ? "bg-warning" : "bg-danger";
  return (
    <div className="mb-1">
      <div className="d-flex justify-content-between small"><span>{label}</span><span>{value}/100</span></div>
      <div className="progress score-bar"><div className={`progress-bar ${cls}`} style={{ width: `${value}%` }} /></div>
    </div>
  );
}

function FlagChips({ flags }: { flags: string[] }) {
  if (!flags.length) return null;
  return (
    <div>
      {flags.map((f) => (
        <span key={f} className={`flag-chip ${/warning|avoid|Overbought|Downtrend/i.test(f) ? "warn" : "good"}`}>{f}</span>
      ))}
    </div>
  );
}

/** "2 Dec 2026, 4:32 p.m. IST" from an ISO timestamp (client-only render). */
function fmtRefreshTime(iso: string, lang: Lang): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const locale = lang === "te" ? "te-IN" : lang === "gu" ? "gu-IN" : "en-IN";
    const datePart = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(d);
    const timePart = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
    return `${datePart}, ${timePart} IST`;
  } catch {
    return iso.slice(0, 10);
  }
}

/**
 * Data stamp — one line on every dataset screen: when the data was last
 * refreshed, how much of the universe loaded, the data date, and the
 * delayed-price label. Never a bare counter with no explanation.
 */
function DataStamp({ t, lang, lastRefreshAt, loadedCount, dataAsOf, sampleMode }: {
  t: (k: string) => string; lang: Lang; lastRefreshAt: string; loadedCount: number; dataAsOf: string; sampleMode: boolean;
}) {
  return (
    <p className="small text-secondary mb-2" data-testid="data-stamp">
      {lastRefreshAt ? `${t("lastRefresh")}: ${fmtRefreshTime(lastRefreshAt, lang)}` : ""}
      {lastRefreshAt && " · "}
      {t("loadedOf").replace("{n}", String(loadedCount)).replace("{total}", String(UNIVERSE.length))}
      {dataAsOf ? ` · ${t("asOf")} ${dataAsOf}` : ""}
      {` · ${t("delayedPrices")}`}
      {sampleMode ? ` · ${t("sampleData")}` : ""}
    </p>
  );
}

/** Render one explanation line with its {params} replaced. */
function expl(t: (k: string) => string, lang: Lang, l: { key: string; params?: Record<string, string | number> }): string {
  return renderExplLine(lang, l);
}

function ExplanationBlock({ t, lang, stock, compact }: {
  t: (k: string) => string; lang: Lang; stock: Stock; compact?: boolean;
}) {
  const e: StockExplanation = useMemo(() => explainStock(stock), [stock]);
  const section = (titleKey: string, lines: { key: string; params?: Record<string, string | number> }[]) => (
    <div className="mb-2">
      <div className="small fw-semibold">{t(titleKey)}</div>
      <ul className="small mb-0 ps-3">
        {lines.map((l, i) => (<li key={i}>{expl(t, lang, l)}</li>))}
      </ul>
    </div>
  );
  if (compact) {
    return (
      <div className="small mt-2">
        <p className="mb-1"><strong>{t("exWhy")}:</strong> {expl(t, lang, e.why)}</p>
        <p className="mb-1"><strong>{t("exWarnings")}:</strong> {e.warnings.map((l) => expl(t, lang, l)).join(" ")}</p>
        <p className="mb-0"><strong>{t("exValuation")}:</strong> {expl(t, lang, e.valuation)}</p>
      </div>
    );
  }
  return (
    <div className="mt-3 pt-2 border-top" data-testid="stock-explanation">
      <p className="mb-2"><strong>{t("exWhy")}:</strong> {expl(t, lang, e.why)}</p>
      {section("exAttractive", e.attractive)}
      {section("exWarnings", e.warnings)}
      <p className="small mb-2"><strong>{t("exValuation")}:</strong> {expl(t, lang, e.valuation)}</p>
      {section("exMonitor", e.monitor)}
      {section("exInvalidates", e.invalidates)}
      {section("exDataGaps", e.dataGaps)}
    </div>
  );
}

/** Animated fill bar for one share (sector concentration): the fill
 *  scales in once on mount via transform only; reduced motion shows
 *  the full bar instantly. The % value is always printed as text. */
function FillBar({ ratio, label }: { ratio: number; label: string }) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const shown = mounted || reduced ? Math.max(0, Math.min(1, ratio)) : 0;
  return (
    <div className="ds-bar-track mt-1" role="img" aria-label={label}>
      <span className="ds-bar-fill is-in" style={{ transform: `scaleX(${shown.toFixed(4)})` }} />
    </div>
  );
}

/** QoQ bridge (BuildIndex Closewise pattern): the previous-quarter
 *  figure visibly becomes the latest-quarter figure, with the change
 *  on the connector. Static labels; the connector draws in once on
 *  mount and never replays. Previous value is derived in the view
 *  from the metric's own latest figure and its QoQ change — no new
 *  data, no lib change. */
function QoQBridge({ prevLabel, latestLabel, prevText, latestText, changePct, changeLabel }: {
  prevLabel: string; latestLabel: string; prevText: string; latestText: string;
  changePct: number; changeLabel: string;
}) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const up = changePct >= 0;
  return (
    <div className="ds-bridge" data-testid="results-bridge" aria-label={`${prevLabel} ${prevText} to ${latestLabel} ${latestText}, change ${up ? "+" : ""}${changePct}%`}>
      <div className="ds-bridge-node">
        <div className="ds-bridge-label">{prevLabel}</div>
        <div className="ds-bridge-amount">{prevText}</div>
      </div>
      <div className="ds-bridge-link">
        <span className={`ds-bridge-line${mounted || reduced ? " is-in" : ""}`} />
        <span className={`ds-bridge-delta${up ? "" : " down"}`} aria-label={changeLabel}>
          {up ? "+" : ""}{changePct}%
        </span>
      </div>
      <div className="ds-bridge-node text-end">
        <div className="ds-bridge-label">{latestLabel}</div>
        <div className="ds-bridge-amount">{latestText}</div>
      </div>
    </div>
  );
}
function MethodologySection({ t }: { t: (k: string) => string }) {
  const items = ["methWeights", "methMomentum", "methValue", "methQuality", "methSd", "methCompareNote", "methSignalGate", "methLinkage", "methNotMean1", "methNotMean2", "methNotMean3", "methSources"];
  return (
    <div className="card mb-3" id="methodology" data-testid="methodology">
      <div className="card-header fw-semibold">{t("methTitle")}</div>
      <div className="card-body">
        <p className="mb-2">{t("methIntro")}</p>
        <ul className="small mb-0 ps-3">
          {items.map((k) => (<li key={k} className="mb-1">{t(k)}</li>))}
        </ul>
      </div>
    </div>
  );
}

/** The 200-stock universe, transparently: counts, selection rule, what is out and why, full list. */
function UniverseCard({ t, stocks }: { t: (k: string) => string; stocks: Stock[] }) {
  const [open, setOpen] = useState(false);
  const counts = useMemo(() => universeCounts(), []);
  const loadedSet = useMemo(() => new Set(stocks.map((s) => s.symbol)), [stocks]);
  return (
    <div className="card mb-3" data-testid="universe-card">
      <div className="card-header fw-semibold">{t("uniTitle")}</div>
      <div className="card-body">
        <p className="small mb-1">{t("uniIntro")}</p>
        <p className="small mb-1">
          <strong>{t("uniCounts").replace("{n50}", String(counts.nifty50)).replace("{nNext}", String(counts.next50)).replace("{nMid}", String(counts.midcap))}</strong>
        </p>
        <p className="small mb-1">{t("uniRule")}</p>
        <p className="small mb-2">{t("uniOut")}</p>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? t("uniHideList") : t("uniShowList")} (200)
        </button>
        {open && (
          <div className="table-responsive mt-2" style={{ maxHeight: 320, overflowY: "auto" }}>
            <table className="table table-sm mb-0">
              <thead><tr><th>{t("symbol")}</th><th>{t("company")}</th><th>{t("sector")}</th><th>{t("group")}</th><th>{t("status")}</th></tr></thead>
              <tbody>
                {UNIVERSE.map((u) => (
                  <tr key={u.symbol}>
                    <td className="fw-semibold">{u.symbol}</td>
                    <td>{u.name}</td>
                    <td>{u.sector}</td>
                    <td>{u.group}</td>
                    <td>{loadedSet.has(u.symbol) ? <span className="text-success">{t("uniLoaded")}</span> : <span className="text-warning">{t("uniMissing")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function CompareButton({ t, symbol, inCompare, onAdd, onRemove }: {
  t: (k: string) => string;
  symbol: string;
  inCompare: boolean;
  onAdd: (sym: string) => void;
  onRemove: (sym: string) => void;
}) {
  return inCompare ? (
    <button
      type="button" className="btn btn-sm btn-outline-success"
      onClick={(e) => { e.stopPropagation(); onRemove(symbol); }}
      aria-label={`${t("compareRemove")} ${symbol}`}
    >
      ✓ {t("compareTray")}
    </button>
  ) : (
    <button
      type="button" className="btn btn-sm btn-outline-secondary"
      onClick={(e) => { e.stopPropagation(); onAdd(symbol); }}
      aria-label={`${t("addToCompare")} ${symbol}`}
    >
      + {t("compareTray")}
    </button>
  );
}

function capLabelKey(c: CapCategory): string {
  return c === "Large" ? "capLarge" : c === "Mid" ? "capMid" : c === "Small" ? "capSmall" : "unclassified";
}

/** Layout effect that is a plain effect on the server (no SSR
 *  warning) — used for the deep-link parse, which must land before
 *  first paint. The first client render still matches the server
 *  HTML (defaults), so there is no hydration mismatch; the
 *  correction lands pre-paint. */
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function App() {
  const { lang, setLang, t } = useLang();
  const [view, setView] = useState<View>("dashboard");
  // Compare remembers where it was opened from, so its Back button
  // returns there (dashboard, sector, rankings…) instead of always
  // dropping the user on the dashboard.
  const [prevView, setPrevView] = useState<View>("dashboard");
  // Whether the Genie panel is open — the compare tray hides while it
  // is, so the two fixed layers can never overlap (see tray below).
  const [genieOpen, setGenieOpen] = useState(false);
  // Design-system motion preference: media query + manual setting +
  // low-end detection (see components/design-system/use-reduced-motion).
  const reducedMotion = useReducedMotion();
  const goCompare = useCallback(() => {
    setPrevView((p) => (view === "compare" ? p : view));
    setView("compare");
  }, [view]);
  const [dark, setDark] = useState(false);
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [indices, setIndices] = useState<IndexQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedCount, setLoadedCount] = useState(0);
  const [sampleMode, setSampleMode] = useState(false);
  const [dataAsOf, setDataAsOf] = useState("");
  const [dataBars, setDataBars] = useState(0);
  // Last successful refresh (ISO). Shown on every dataset screen next
  // to the delayed-price label, so a reader can always tell how fresh
  // the numbers are.
  const [lastRefreshAt, setLastRefreshAt] = useState("");
  const [indicesFetchedAt, setIndicesFetchedAt] = useState("");
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([]);
  const [paper, setPaper] = useState<PaperState>(defaultPaper);
  const [rules, setRules] = useState<SavedRule[]>([]);
  // Phase 2 — Thesis Tracker state (browser only, like the paper account).
  const [theses, setTheses] = useState<Thesis[]>([]);
  // Phase 2 — Company Health: the stock the Health view is showing.
  const [healthSymbol, setHealthSymbol] = useState("RELIANCE");
  // Results Intelligence: the stock the Results view is showing.
  const [resultsSymbol, setResultsSymbol] = useState("RELIANCE");
  // Research (QA M1): the stock whose analysis card leads the
  // research view. Pre-selected before its data arrives, so the
  // first screen is always that symbol's card (loading, then live).
  const [researchSymbol, setResearchSymbol] = useState("RELIANCE");
  // Backtest: the stock the Backtest view is showing (Genie-first
  // home, Dec 8, 2026 — answer link cards land on the mentioned stock).
  const [backtestSymbol, setBacktestSymbol] = useState("RELIANCE");
  // Phase 3 — watchlists, alert rules, fired alerts (browser only).
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [firedAlerts, setFiredAlerts] = useState<FiredAlert[]>([]);
  // Phase 4 — bumped by the AI Research screen to open Genie straight
  // into research mode (Talk-only is unchanged).
  const [genieResearchTick, setGenieResearchTick] = useState(0);
  // Genie-first home (Dec 8, 2026): the hero mascot opens Genie and
  // mirrors its state. All of this is in-memory only — the research
  // dot is a boolean, never Talk text (Talk stays ephemeral).
  const [genieOpenTick, setGenieOpenTick] = useState(0);
  const [genieTextReq, setGenieTextReq] = useState<{ text: string; tick: number } | null>(null);
  const [genieReady, setGenieReady] = useState(false);
  const [genieFaceState, setGenieFaceState] = useState<GenieFaceState>("idle");
  // Deep link (?view=&symbol=) — resolved once stocks load.
  const [deepLinkSymbol, setDeepLinkSymbol] = useState<string | null>(null);
  const [genieCloseTick, setGenieCloseTick] = useState(0);
  // Auri mascot-first shell (Dec 12, 2026): single page, everything
  // hidden behind conversation. "landing" = exact reference mockup;
  // "workspace" = dynamic card for the active prompt, same page.
  const [shell, setShell] = useState<"landing" | "workspace">("landing");
  const [activePrompt, setActivePrompt] = useState("");
  const [auriHistory, setAuriHistory] = useState<string[]>([]);
  const [sipParams, setSipParams] = useState<SipParams | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string; lines: string[]; confirmLabel: string; run: () => void;
  } | null>(null);
  // Filter named in a rankings/signals prompt ("filter rankings to
  // Banks", "signals for pharma with R:R at least 3"). The tick
  // remounts the view so the prompt's filter replaces whatever the
  // view's own controls were left on.
  const [rankingsFilter, setRankingsFilter] = useState<{ sector: string; group: string; cap: string; query: string; tick: number }>(
    { sector: "", group: "", cap: "", query: "", tick: 0 });
  const [signalsFilter, setSignalsFilter] = useState<{ sector: string; tick: number }>({ sector: "", tick: 0 });
  const [detail, setDetail] = useState<Stock | null>(null);
  const landingAskRef = useRef<HTMLInputElement>(null);
  const wsAskRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("auri-history");
      if (raw) setAuriHistory((JSON.parse(raw) as string[]).filter((x) => typeof x === "string").slice(0, 20));
    } catch { /* ignore */ }
  }, []);

  // Deep links (?view=<screen>&symbol=<SYMBOL>) come from Genie
  // answer link cards and from shared URLs. The view is validated
  // against the known list; an unknown view or symbol is ignored
  // and the dashboard shows as usual. The symbol is validated
  // against the static universe and applied to the three symbol
  // states HERE, on mount — before the first data batch renders —
  // so a deep link never shows the default RELIANCE data first
  // (Dec 8, 2026 fix: the old code only resolved the symbol after
  // the full 15–20 s load, and the views fell back to the first
  // loaded stock while the requested one was still missing).
  // A LAYOUT effect, not a plain one: a plain effect runs after
  // first paint, and BacktestView's picker would paint the default
  // RELIANCE for a frame (its internal symbol state initialises
  // from the prop on first render).
  useIsomorphicLayoutEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const v = q.get("view");
      const allViews: View[] = ["dashboard", "signals", "rankings", "compare", "sectors", "screens", "backtest", "paper", "rules", "learn", "health", "risk", "thesis", "watchlists", "research", "phealth", "results"];
      if (v && (allViews as string[]).includes(v)) { setView(v as View); setShell("workspace"); }
      const s = q.get("symbol");
      const sym = s?.trim().toUpperCase() ?? "";
      if (sym && UNIVERSE.some((u) => u.symbol === sym)) {
        setDeepLinkSymbol(sym);
        setResultsSymbol(sym);
        setHealthSymbol(sym);
        setBacktestSymbol(sym);
        setResearchSymbol(sym);
        if (v === "research") setActivePrompt(`Research ${sym}`);
        if (v === "results") setActivePrompt(`${sym} quarterly results`);
      }
    } catch { /* ignore — dashboard as usual */ }
  }, []);
  // Resolve the deep link as soon as its stock is in the loaded list
  // — not after the whole load finishes. The symbol states were
  // already set on mount; this only opens the dashboard detail modal
  // and clears the pending link (which also lifts the no-substitute
  // gate below). If the load finishes without the stock (e.g. the
  // sample fallback has no such symbol), the link is dropped and the
  // view falls back to its first stock, as before.
  useEffect(() => {
    if (!deepLinkSymbol || !stocks.length) return;
    const st = stocks.find((x) => x.symbol === deepLinkSymbol);
    if (st) {
      if (view === "dashboard") setDetail(st);
      setDeepLinkSymbol(null);
    } else if (!loading) {
      setDeepLinkSymbol(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkSymbol, loading, stocks]);

  // While a deep-linked stock hasn't arrived in the (batched) load,
  // the symbol views get an empty list — so they render their loading
  // state instead of the first loaded stock's data (both views fall
  // back to stocks[0] when the requested symbol is missing). The
  // dashboard is not gated: it shows no single stock until the
  // detail modal opens.
  const deepLinkPending = deepLinkSymbol !== null && !stocks.some((s) => s.symbol === deepLinkSymbol);
  const gatedStocks = deepLinkPending ? [] : stocks;

  // Genie-first home hero actions (Dec 8, 2026).
  const handleGenieMic = useCallback(() => {
    setGenieReady(false);
    setGenieOpenTick((v) => v + 1);
  }, []);
  const handleGenieText = useCallback((text: string) => {
    setGenieReady(false);
    setGenieTextReq({ text, tick: Date.now() });
  }, []);
  const handleGenieChip = useCallback((action: GenieChipAction) => {
    if (action === "app") {
      setShell("workspace");
      setView("dashboard");
      document.getElementById("dashboard-content")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setGenieReady(false);
    if (action === "research") {
      // Research mode + the opening question; Genie asks which stock.
      setGenieResearchTick((v) => v + 1);
      setGenieTextReq({ text: "I want to research a stock", tick: Date.now() });
    } else {
      setGenieOpenTick((v) => v + 1);
    }
  }, []);
  // A Genie answer link card was tapped: close the panel, open the
  // existing screen (and stock) it points at. Nothing is duplicated.
  const handleGenieNavigate = useCallback((linkView: AnswerLinkView, symbol?: string) => {
    setGenieCloseTick((v) => v + 1);
    setShell("workspace"); setSipParams(null);
    // A tapped link card supersedes any pending deep link (its gate
    // included): the user is navigating somewhere else now.
    setDeepLinkSymbol(null);
    const st = symbol ? stocks.find((x) => x.symbol === symbol) : undefined;
    if (linkView === "results" && st) setResultsSymbol(st.symbol);
    else if (linkView === "health" && st) setHealthSymbol(st.symbol);
    else if (linkView === "backtest" && st) setBacktestSymbol(st.symbol);
    else if (linkView === "dashboard" && st) { setDetail(st); setView("dashboard"); return; }
    setView(linkView);
  }, [stocks]);
  const [minRR, setMinRR] = useState(MIN_RR_DEFAULT);
  const [lookupSymbol, setLookupSymbol] = useState("");
  const [lookupResult, setLookupResult] = useState<Stock | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);

  // Escape closes the stock detail popup — the same way its ✕ and a
  // backdrop tap do. (The buy/sell popups in PaperView have their own
  // identical handler.)
  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDetail(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detail]);
  const [compareSyms, setCompareSyms] = useState<string[]>([]);
  // Bumped at the end of every data refresh (loadData) so the Compare
  // view can tell a refresh happened and re-pull fresh data for its
  // stocks instead of keeping stale stats.
  const [dataVersion, setDataVersion] = useState(0);
  const toastId = useRef(0);
  const priceMap = useMemo(() => new Map(stocks.map((s) => [s.symbol, s.price])), [stocks]);

  const pushToast = useCallback((msg: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, msg }]);
  }, []);

  const addToCompare = useCallback((rawSym: string) => {
    const sym = rawSym.trim().toUpperCase();
    if (!sym) return;
    // Warm the fundamentals cache as soon as a stock joins the tray, so
    // by the time the user opens Compare the Screener.in fetch (slow on
    // first call) is already done or under way server-side.
    const uni = findUniverse(sym);
    if (uni) warmFundamentals(uni.yahoo, uni.name);
    setCompareSyms((prev) => {
      if (prev.includes(sym)) return prev;
      if (prev.length >= COMPARE_MAX) {
        pushToast(t("compareFull"));
        return prev;
      }
      pushToast(t("compareAdded"));
      return [...prev, sym];
    });
  }, [pushToast, t]);

  const removeFromCompare = useCallback((rawSym: string) => {
    const sym = rawSym.trim().toUpperCase();
    setCompareSyms((prev) => prev.filter((s) => s !== sym));
    pushToast(t("compareRemoved"));
  }, [pushToast, t]);

  const clearCompare = useCallback(() => setCompareSyms([]), []);

  // "Compare within sector" quick path: top 3 stocks of one sector, straight into the Compare view.
  const compareSectorTop = useCallback((sector: string) => {
    const top = [...stocks]
      .filter((s) => displaySector(s) === sector)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    if (!top.length) return;
    setCompareSyms(top.map((s) => s.symbol));
    pushToast(t("compareAdded"));
    goCompare();
  }, [stocks, pushToast, t, goCompare]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(COMPARE_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as string[];
        if (Array.isArray(arr)) setCompareSyms(arr.filter((s) => typeof s === "string").slice(0, COMPARE_MAX));
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(COMPARE_KEY, JSON.stringify(compareSyms)); } catch { /* ignore */ }
  }, [compareSyms]);

  useEffect(() => {
    setPaper(loadPaper());
    setRules(loadRules());
    setTheses(loadTheses());
    const wls = loadWatchlists();
    // First run: seed one empty watchlist so the Home summary and the
    // Watchlists screen have somewhere to put the first stock.
    setWatchlists(wls.length ? wls : [{ id: "wl-default", name: "My watchlist", symbols: [], created: new Date().toISOString().slice(0, 10) }]);
    setAlertRules(loadAlertRules());
    setFiredAlerts(loadFiredAlerts());
    try {
      setDark(document.documentElement.getAttribute("data-bs-theme") === "dark");
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try { localStorage.setItem(PAPER_KEY, JSON.stringify(paper)); } catch { /* ignore */ }
  }, [paper]);

  useEffect(() => {
    try { localStorage.setItem(RULES_KEY, JSON.stringify(rules)); } catch { /* ignore */ }
  }, [rules]);

  // Thesis Tracker persists in the browser, like the paper account.
  useEffect(() => {
    saveTheses(theses);
  }, [theses]);

  // Phase 3 — watchlists, alert rules and fired alerts persist in the browser.
  useEffect(() => { saveWatchlists(watchlists); }, [watchlists]);
  useEffect(() => { saveAlertRules(alertRules); }, [alertRules]);
  useEffect(() => { saveFiredAlerts(firedAlerts); }, [firedAlerts]);

  // Phase 3 — monitoring: on every completed data refresh (and when a
  // rule is added or toggled), check the enabled alert rules against
  // the fresh prices and scores. New firings toast once; a rule stays
  // quiet while its condition holds.
  const firedRef = useRef<FiredAlert[]>([]);
  useEffect(() => { firedRef.current = firedAlerts; }, [firedAlerts]);
  useEffect(() => {
    if (loading || !stocks.length) return;
    const { fired, newlyFired } = evaluateAlerts(alertRules, stocks, firedRef.current);
    if (fired !== firedRef.current) {
      firedRef.current = fired;
      setFiredAlerts(fired);
    }
    for (const f of newlyFired) pushToast(`${t("alertToastFired")}: ${describeFired(f)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, dataVersion, alertRules]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    const theme = next ? "dark" : "light";
    document.documentElement.setAttribute("data-bs-theme", theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadedCount(0);
    setSampleMode(false);
    // Indices first (small, fast).
    try {
      const r = await fetch("/api/indices");
      if (r.ok) {
        const j = await r.json();
        setIndices(j.indices ?? []);
        if (typeof j.fetchedAt === "string") setIndicesFetchedAt(j.fetchedAt);
      }
    } catch { /* indices optional */ }
    // 2-year history in batches of 20; score as data arrives. Two years, not six months: the trend test needs a real 200-day average — on 6-month bars (~126 closes) SMA200 fell back to the last close and breadth read ~0%.
    // Price / 52-week data comes from the chart meta — the v7 quote
    // endpoint needs an authenticated session (401), so P/E, dividend
    // yield and market cap are not available from this free feed.
    const scored: Stock[] = [];
    let maxBars = 0;
    for (let i = 0; i < UNIVERSE.length; i += 20) {
      const batch = UNIVERSE.slice(i, i + 20);
      const results = await Promise.allSettled(
        batch.map(async (u) => {
          const r = await fetch(`/api/history?symbol=${encodeURIComponent(u.yahoo)}&range=2y`);
          if (!r.ok) throw new Error("no data");
          return { u, j: await r.json() };
        }),
      );
      for (const res of results) {
        if (res.status !== "fulfilled") continue;
        const { u, j } = res.value;
        const bars: Bar[] = (j.bars ?? []).map((b: Bar) => ({ ...b }));
        if (bars.length < 30) continue;
        const meta = j.meta ?? {};
        const price = meta.price ?? bars[bars.length - 1].close;
        // Day change is strictly last close vs the previous trading day's close.
        // meta.prevClose (Yahoo chartPreviousClose) is the close BEFORE the
        // requested range — ~2 years back for a 2y fetch — so it must never
        // be used as the day-change base (it once produced +149% "day" moves).
        const prevClose = bars[bars.length - 2]?.close ?? price;
        const extras: QuoteExtras = {
          trailingPE: null, dividendYield: null, marketCap: null,
          fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
          fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
        };
        const s = scoreStock(u.symbol, bars, extras, price, prevClose);
        scored.push({
          ...s, symbol: u.symbol, yahoo: u.yahoo, name: u.name, sector: u.sector, group: u.group,
          volume: meta.volume ?? s.volume, dataAsOf: j.fetchedAt ? String(j.fetchedAt).slice(0, 10) : s.dataAsOf,
        });
        if (bars.length > maxBars) maxBars = bars.length;
      }
      setLoadedCount(scored.length);
      setStocks([...scored].sort((a, b) => b.score - a.score));
      await new Promise((res) => setTimeout(res, 250));
    }
    if (scored.length < 20) {
      // Live feed failed across the board — labelled sample fallback.
      setStocks(buildSampleStocks());
      setSampleMode(true);
      setDataBars(0);
      pushToast(t("toastLoadFailed"));
    } else {
      setDataBars(maxBars);
      setDataAsOf(new Date().toISOString().slice(0, 10));
    }
    setLastRefreshAt(new Date().toISOString());
    setDataVersion((v) => v + 1);
    setLoading(false);
    pushToast(t("toastRefreshed"));
  }, [pushToast, t]);

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // GTT check on every data refresh: fire paper exits at trigger prices.
  useEffect(() => {
    if (!stocks.length) return;
    setPaper((prev) => {
      const fired: GttTrigger[] = [];
      const nextGtts = prev.gtts.map((g) => {
        if (g.status !== "ARMED") return g;
        const price = priceMap.get(g.symbol);
        if (price == null) return g;
        const hit = g.kind === "TARGET" ? price >= g.triggerPrice : price <= g.triggerPrice;
        if (!hit) return g;
        fired.push(g);
        return { ...g, status: "FIRED" as const, firedDate: new Date().toISOString().slice(0, 10) };
      });
      if (!fired.length) return prev;
      let positions = [...prev.positions];
      let cash = prev.cash;
      const journal = [...prev.journal];
      for (const g of fired) {
        const pos = positions.find((p) => p.symbol === g.symbol);
        if (!pos) continue;
        const qty = Math.min(pos.qty, g.qty);
        const value = qty * g.triggerPrice;
        cash += value;
        const remaining = pos.qty - qty;
        positions = remaining > 0 ? positions.map((p) => (p.symbol === g.symbol ? { ...p, qty: remaining } : p)) : positions.filter((p) => p.symbol !== g.symbol);
        journal.unshift({
          id: `j-${Date.now()}-${g.id}`, date: new Date().toISOString().slice(0, 10),
          symbol: g.symbol, name: g.name, side: "SELL", qty, price: g.triggerPrice, value,
          note: `GTT ${g.kind} fired at ₹${g.triggerPrice}`,
        });
      }
      pushToast(t("toastGttFired"));
      return { ...prev, cash, positions, journal, gtts: nextGtts };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stocks]);

  const regime = useMemo(() => computeRegime(stocks), [stocks]);
  // AURI Phase 2 (Phase 3 redesign): the mascot reacts to REAL
  // market-regime flips — Risk-on → positive one-shot, Risk-off →
  // negative one-shot — via the `market-signal` event
  // (lib/auri-events.ts). Mount-guarded: the initial regime never
  // fires (no "change" has happened); only a flip on a later data
  // refresh does. Mixed / No data never fires.
  const prevRegimeRef = useRef<string | null>(null);
  useEffect(() => {
    const label = regime.label;
    const prev = prevRegimeRef.current;
    prevRegimeRef.current = label;
    if (prev === null) return;
    const wasOn = prev.startsWith("Risk-on");
    const isOn = label.startsWith("Risk-on");
    const wasOff = prev.startsWith("Risk-off");
    const isOff = label.startsWith("Risk-off");
    if (!wasOn && isOn) {
      emitAuriEvent({ type: "market-signal", sentiment: "positive", source: "regime" });
    } else if (!wasOff && isOff) {
      emitAuriEvent({ type: "market-signal", sentiment: "negative", source: "regime" });
    }
  }, [regime.label]);
  // Hard rule (assessment §2D): never display a confident buy signal
  // when the underlying data is incomplete or stale. Sample fallback
  // or under half the universe -> withheld (no signal cards at all);
  // half to full -> partial (signals shown with an amber warning).
  const signalTrust = signalsTrust({ sampleMode, loadedCount: stocks.length });
  const goMethodology = useCallback(() => setView("learn"), []);
  const signals = useMemo(() => todaysSignals(stocks, indices, minRR), [stocks, indices, minRR]);
  const screens = useMemo(() => runScreens(stocks), [stocks]);
  const status = marketStatus();
  const activeGroup = GROUP_OF_VIEW[view];
  const activeGroupDef = NAV_GROUPS.find((g) => g.id === activeGroup) ?? NAV_GROUPS[0];

  const doLookup = async () => {
    const raw = lookupSymbol.trim().toUpperCase();
    if (!raw) return;
    setLookupLoading(true);
    setLookupError("");
    setLookupResult(null);
    const yahoo = raw.includes(".") ? raw : `${raw}.NS`;
    try {
      const r = await fetch(`/api/history?symbol=${encodeURIComponent(yahoo)}&range=2y`);
      if (!r.ok) throw new Error("not found");
      const j = await r.json();
      const bars: Bar[] = j.bars ?? [];
      if (bars.length < 30) throw new Error("not found");
      const meta = j.meta ?? {};
      const price = meta.price ?? bars[bars.length - 1].close;
      // Day change is strictly last close vs the previous trading day's close.
      // meta.prevClose (Yahoo chartPreviousClose) is the close BEFORE the
      // requested range — ~2 years back for a 2y fetch — so it must never
      // be used as the day-change base (it once produced +149% "day" moves).
      const prevClose = bars[bars.length - 2]?.close ?? price;
      const uni = findUniverse(raw.replace(".NS", "").replace(".BO", ""));
      const extras: QuoteExtras = {
        trailingPE: null, dividendYield: null, marketCap: null,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
      };
      const s = scoreStock(raw.replace(".NS", "").replace(".BO", ""), bars, extras, price, prevClose);
      setLookupResult({
        ...s, symbol: raw.replace(".NS", "").replace(".BO", ""), yahoo,
        name: uni?.name ?? meta.longName ?? `${raw} — ${yahoo.endsWith(".BO") ? "BSE" : "NSE"}`,
        sector: uni?.sector ?? "—", group: uni?.group ?? "Midcap / Liquid",
        volume: meta.volume ?? s.volume,
      });
    } catch {
      setLookupError(t("unknownSymbol"));
    } finally {
      setLookupLoading(false);
    }
  };

  // Resolve a symbol to a scored Stock, fetching + scoring it when it is
  // not in the loaded universe yet (used by the Compare picker).
  const ensureStock = useCallback(async (rawSym: string): Promise<Stock | null> => {
    const q = rawSym.trim().toUpperCase();
    if (!q) return null;
    const sym = q.replace(/\.NS$|\.BO$/i, "");
    const found = stocks.find((s) => s.symbol === sym || s.yahoo.toUpperCase() === q);
    if (found) return found;
    const yahoo = q.includes(".") ? q : `${sym}.NS`;
    try {
      const r = await fetch(`/api/history?symbol=${encodeURIComponent(yahoo)}&range=2y`);
      if (!r.ok) return null;
      const j = await r.json();
      const bars: Bar[] = j.bars ?? [];
      if (bars.length < 30) return null;
      const meta = j.meta ?? {};
      const price = meta.price ?? bars[bars.length - 1].close;
      // Day change is strictly last close vs the previous trading day's close.
      // meta.prevClose (Yahoo chartPreviousClose) is the close BEFORE the
      // requested range — ~2 years back for a 2y fetch — so it must never
      // be used as the day-change base (it once produced +149% "day" moves).
      const prevClose = bars[bars.length - 2]?.close ?? price;
      const uni = findUniverse(sym);
      const extras: QuoteExtras = {
        trailingPE: null, dividendYield: null, marketCap: null,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
      };
      const s = scoreStock(sym, bars, extras, price, prevClose);
      const stock: Stock = {
        ...s, symbol: sym, yahoo,
        name: uni?.name ?? meta.longName ?? `${sym} — ${yahoo.endsWith(".BO") ? "BSE" : "NSE"}`,
        sector: uni?.sector ?? "—", group: uni?.group ?? "Midcap / Liquid",
        volume: meta.volume ?? s.volume,
      };
      setStocks((prev) => (prev.some((p) => p.symbol === sym) ? prev : [...prev, stock]));
      return stock;
    } catch {
      return null;
    }
  }, [stocks]);


  // ---- Auri conversational routing -------------------------------------
  // A query/pill becomes an intent (lib/auri-intent.ts) mapped onto the
  // EXISTING views/state below as a dynamic card in the same page.
  // Mutations (paper trade, watchlist add) stop at an explicit
  // confirmation card — requiresConfirmation() is the single gate.
  const auriMood: AuriMood =
    genieFaceState === "listening" ? "listening"
    : genieFaceState === "thinking" ? "thinking"
    : genieFaceState === "speaking" ? "speaking" : "idle";

  const executePaperTrade = useCallback((side: "BUY" | "SELL", symbol: string, qty?: number, amount?: number) => {
    const stock = stocks.find((x) => x.symbol === symbol);
    if (!stock || !(stock.price > 0)) { pushToast("Live price not loaded yet — try again in a moment."); return; }
    const today = new Date().toISOString().slice(0, 10);
    if (side === "BUY") {
      const spend = qty ? qty * stock.price : (amount ?? 10000);
      if (spend > paper.cash) { pushToast("Not enough paper cash for that buy."); return; }
      const q = Math.floor((spend / stock.price) * 10000) / 10000;
      if (q <= 0) return;
      const value = q * stock.price;
      const existing = paper.positions.find((x) => x.symbol === symbol);
      const positions = existing
        ? paper.positions.map((x) => x.symbol === symbol ? { ...x, qty: x.qty + q, avgPrice: (x.avgPrice * x.qty + value) / (x.qty + q) } : x)
        : [...paper.positions, { symbol, name: stock.name, qty: q, avgPrice: stock.price, buyDate: today }];
      setPaper({ ...paper, cash: paper.cash - value, positions,
        journal: [{ id: `j-${Date.now()}-${symbol}`, date: today, symbol, name: stock.name, side: "BUY", qty: q, price: stock.price, value, note: "via Auri" }, ...paper.journal] });
      pushToast(t("toastBought"));
    } else {
      const pos = paper.positions.find((x) => x.symbol === symbol);
      if (!pos) { pushToast(`No paper position in ${symbol} to sell.`); return; }
      const q = Math.min(qty ?? pos.qty, pos.qty);
      if (q <= 0) return;
      const value = q * stock.price;
      const remaining = pos.qty - q;
      const positions = remaining > 0
        ? paper.positions.map((x) => x.symbol === symbol ? { ...x, qty: remaining } : x)
        : paper.positions.filter((x) => x.symbol !== symbol);
      setPaper({ ...paper, cash: paper.cash + value, positions,
        journal: [{ id: `j-${Date.now()}-${symbol}`, date: today, symbol, name: stock.name, side: "SELL", qty: q, price: stock.price, value, note: "via Auri" }, ...paper.journal] });
      pushToast(t("toastSold"));
    }
  }, [stocks, paper, pushToast, t]);

  const handleAuriQuery = useCallback((raw: string) => {
    const query = raw.trim();
    if (!query) return;
    setAuriHistory((prev) => {
      const next = [query, ...prev.filter((h) => h !== query)].slice(0, 20);
      try { localStorage.setItem("auri-history", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    const intent = parseIntent(query, UNIVERSE);
    setActivePrompt(query);
    if (intent.kind === "unknown") {
      // Open-ended conversation stays with Genie (existing Talk/text path).
      handleGenieText(query);
      return;
    }
    setShell("workspace");
    if (intent.kind === "sip" && intent.sip) { setSipParams(intent.sip); return; }
    setSipParams(null);
    const sym = intent.symbols[0];
    if (intent.kind === "advice") {
      // Advice-seeking ("Should I buy RELIANCE?") is a question, not
      // a trade instruction: no confirmation card, no paper trade.
      // Signals/research only, never advice — say so, then show the
      // named stock's research card or today's signals.
      pushToast(sym
        ? `Signals & research only — never investment advice. Showing ${sym} research; no paper trade placed.`
        : "Signals & research only — never investment advice. Showing today's signals; no paper trade placed.");
      if (sym) {
        setResearchSymbol(sym);
        setDetail(null);
        setView("research");
        window.scrollTo({ top: 0 });
      } else {
        setSignalsFilter({ sector: "", tick: Date.now() });
        setView("signals");
      }
      return;
    }
    if (requiresConfirmation(intent.kind)) {
      if (intent.kind === "paper-reset") {
        setView("paper");
        setPendingConfirm({
          title: t("resetPaper"),
          lines: [t("resetConfirm"), "Paper only — no broker, no live order, no real money."],
          confirmLabel: t("resetPaper"),
          run: () => { setPaper(defaultPaper()); pushToast(t("toastReset")); },
        });
        return;
      }
      if (intent.kind === "paper-trade" && sym && intent.side) {
        const stock = stocks.find((x) => x.symbol === sym);
        const priceLine = stock && stock.price > 0
          ? `${sym} last loaded price ${inr(stock.price)} (delayed, Yahoo Finance${sampleMode ? ", sample data" : ""}).`
          : `${sym} price is still loading — the trade uses the loaded price when you confirm.`;
        const sizeLine = intent.qty
          ? `${intent.side === "BUY" ? "Buy" : "Sell"} ${intent.qty} share${intent.qty === 1 ? "" : "s"} of ${sym} in your paper account.`
          : intent.side === "BUY"
            ? `Buy ${inr(intent.amount ?? 10000)} worth of ${sym} in your paper account.`
            : `Sell your paper position in ${sym}.`;
        setView("paper");
        setPendingConfirm({
          title: "Confirm paper trade",
          lines: [sizeLine, priceLine, "Paper only — no broker, no live order, no real money."],
          confirmLabel: intent.side === "BUY" ? "Confirm paper buy" : "Confirm paper sell",
          run: () => executePaperTrade(intent.side!, sym, intent.qty, intent.amount),
        });
        return;
      }
      if (intent.kind === "watchlist-add" && sym) {
        setView("watchlists");
        setPendingConfirm({
          title: "Add to watchlist?",
          lines: [`Add ${sym} to “${watchlists[0]?.name ?? "My watchlist"}”.`, "You can remove it any time by asking Auri for your watchlist."],
          confirmLabel: "Add to watchlist",
          run: () => {
            setWatchlists((prev) => {
              if (!prev.length) return [{ id: "wl-default", name: "My watchlist", symbols: [sym], created: new Date().toISOString().slice(0, 10) }];
              if (prev[0].symbols.includes(sym)) return prev;
              return prev.map((w, i) => i === 0 ? { ...w, symbols: [...w.symbols, sym] } : w);
            });
            pushToast(`${sym} added to your watchlist.`);
          },
        });
        return;
      }
    }
    if (intent.kind === "compare" && intent.symbols.length >= 2) {
      setPrevView(view === "compare" ? prevView : view);
      setCompareSyms(intent.symbols.slice(0, COMPARE_MAX));
      setView("compare");
      return;
    }
    if (intent.kind === "rankings") {
      // Apply the filter named in the prompt to the real Rankings
      // controls (sector/group/cap/search), clearing the rest.
      setRankingsFilter({
        sector: intent.sector ?? "", group: intent.group ?? "",
        cap: intent.cap ?? "", query: intent.query ?? "", tick: Date.now(),
      });
      setView("rankings");
      return;
    }
    if (intent.kind === "signals") {
      if (intent.minRR != null) setMinRR(intent.minRR);
      setSignalsFilter({ sector: intent.sector ?? "", tick: Date.now() });
      setView("signals");
      return;
    }
    if (sym && intent.view === "backtest") setBacktestSymbol(sym);
    if (sym && intent.view === "results") setResultsSymbol(sym);
    if (sym && intent.view === "health") setHealthSymbol(sym);
    if (intent.kind === "research") {
      // Symbol card first (QA M1): pre-select the named symbol (the
      // Research pill keeps the current/default one) and land on the
      // research view, whose first card is that stock's analysis —
      // visible on the first screen even while its data is loading.
      // No dashboard underneath, no modal to dismiss.
      if (sym) setResearchSymbol(sym);
      setDetail(null);
      setView("research");
      window.scrollTo({ top: 0 });
      return;
    }
    if (intent.view) setView(intent.view);
  }, [stocks, sampleMode, watchlists, view, prevView, executePaperTrade, handleGenieText, pushToast, t, setDetail]);

  return (
    <div className="auri-root" data-active-group={activeGroupDef.id}>
      {shell === "landing" ? (
        <AuriLanding
          mood={auriMood}
          listening={genieFaceState === "listening"}
          onSubmit={handleAuriQuery}
          onMic={handleGenieMic}
          onHistory={() => {}}
          onBell={() => {}}
          onProfile={() => {}}
          history={auriHistory}
          alertsCount={firedAlerts.length}
          askRef={landingAskRef}
          profileExtra={(
            <div className="d-flex flex-wrap align-items-center gap-2 px-2 pb-2">
              <div className="btn-group lang-toggle" role="group" aria-label={t("language")}>
                {LANGS.map((l) => (
                  <button key={l.code} type="button" className={`btn btn-sm ${lang === l.code ? "btn-success active" : "btn-outline-secondary"}`} onClick={() => setLang(l.code as Lang)}>
                    {l.native}
                  </button>
                ))}
              </div>
              <button className="btn btn-sm btn-outline-secondary" onClick={toggleTheme} aria-label={dark ? t("lightMode") : t("darkMode")}>
                {dark ? "☀️" : "🌙"}
              </button>
              <button
                className={`btn btn-sm ${reducedMotion ? "btn-success active" : "btn-outline-secondary"}`}
                onClick={() => setMotionPreference(reducedMotion ? "off" : "on")}
                aria-pressed={reducedMotion}
                aria-label={t("reduceMotion")}
                title={t("reduceMotion")}
              >
                {reducedMotion ? "◼ " : "▶ "}{t("reduceMotion")}
              </button>
              <button className="btn btn-sm btn-outline-primary" onClick={() => loadData()} disabled={loading}>
                {loading ? t("refreshing") : t("refresh")}
              </button>
              <div className="small text-secondary w-100">
                {t("marketStatus")}: {status.open ? t("marketOpen") : t("marketClosed")} — {status.label} · {t("marketHours")}
                {status.nextHoliday && <> · {t("nextHoliday")}: {status.nextHoliday.date} — {status.nextHoliday.name}</>}
              </div>
            </div>
          )}
        />
      ) : (
        <div className="auri-workspace">
          <AuriWorkspaceHeader
            prompt={activePrompt}
            mood={auriMood}
            onHome={() => { setShell("landing"); setSipParams(null); }}
          />
          {sipParams && <AuriSipCard initial={sipParams} />}
          {!sipParams && (
          <main className="auri-card auri-ws-main">
          {view === "dashboard" && (
            <DashboardView
              t={t} indices={indices} stocks={stocks} signals={signals} loading={loading}
              loadedCount={loadedCount} sampleMode={sampleMode} dataAsOf={dataAsOf} dataBars={dataBars}
              lastRefreshAt={lastRefreshAt} indicesFetchedAt={indicesFetchedAt} signalTrust={signalTrust}
              onMethodology={goMethodology}
              regime={regime} statusLabel={status.label} statusOpen={status.open}
              onViewSignals={() => { setSignalsFilter({ sector: "", tick: Date.now() }); setView("signals"); }}
              onViewRankings={() => { setRankingsFilter({ sector: "", group: "", cap: "", query: "", tick: Date.now() }); setView("rankings"); }}
              onSelect={setDetail} lookupSymbol={lookupSymbol} setLookupSymbol={setLookupSymbol}
              onLookup={doLookup} lookupResult={lookupResult} lookupError={lookupError} lookupLoading={lookupLoading}
              compareSyms={compareSyms} onAddToCompare={addToCompare} onRemoveFromCompare={removeFromCompare}
              lang={lang} minRR={minRR} watchlists={watchlists} firedAlerts={firedAlerts}
              onViewWatchlists={() => setView("watchlists")}
              genieFaceState={genieFaceState} genieReady={genieReady} genieOpen={genieOpen}
              onGenieMic={handleGenieMic} onGenieChip={handleGenieChip} onGenieText={handleGenieText}
            />
          )}
          {view === "signals" && (
            <SignalsView key={signalsFilter.tick} initialSector={signalsFilter.sector} t={t} signals={signals} stocks={stocks} minRR={minRR} setMinRR={setMinRR} loading={loading}
              signalTrust={signalTrust} loadedCount={stocks.length} lastRefreshAt={lastRefreshAt}
              dataAsOf={dataAsOf} sampleMode={sampleMode} lang={lang} onMethodology={goMethodology} onSelect={(s) => {
              const st = stocks.find((x) => x.symbol === s.symbol);
              if (st) setDetail(st);
            }} compareSyms={compareSyms} onAddToCompare={addToCompare} onRemoveFromCompare={removeFromCompare} />
          )}
          {view === "rankings" && <RankingsView key={rankingsFilter.tick} initialSector={rankingsFilter.sector} initialGroup={rankingsFilter.group} initialCap={rankingsFilter.cap} initialQuery={rankingsFilter.query} t={t} stocks={stocks} loading={loading} lastRefreshAt={lastRefreshAt} dataAsOf={dataAsOf} sampleMode={sampleMode} lang={lang} onMethodology={goMethodology} onSelect={setDetail} compareSyms={compareSyms} onAddToCompare={addToCompare} onRemoveFromCompare={removeFromCompare} />}
          {view === "compare" && (
            <CompareView
              t={t} stocks={stocks} indices={indices} regimeLabel={regime.label} minRR={minRR}
              dataVersion={dataVersion}
              compareSyms={compareSyms} onAdd={addToCompare} onRemove={removeFromCompare} onClear={clearCompare}
              onEnsureStock={ensureStock} onSelect={setDetail} pushToast={pushToast}
              onBack={() => setView(prevView)}
            />
          )}
          {view === "sectors" && (
            <SectorsView t={t} stocks={stocks} loading={loading} lastRefreshAt={lastRefreshAt} dataAsOf={dataAsOf} sampleMode={sampleMode} lang={lang} onSelect={setDetail} onCompareSector={compareSectorTop} />
          )}
          {view === "screens" && <ScreensView t={t} screens={screens} stocks={stocks} lastRefreshAt={lastRefreshAt} dataAsOf={dataAsOf} sampleMode={sampleMode} lang={lang} onSelect={setDetail} compareSyms={compareSyms} onAddToCompare={addToCompare} onRemoveFromCompare={removeFromCompare} />}
          {view === "health" && (
            <HealthView t={t} stocks={gatedStocks} symbol={healthSymbol} onSymbolChange={setHealthSymbol} loading={loading} onSelect={setDetail} />
          )}
          {view === "risk" && (
            <RiskView t={t} paper={paper} stocks={stocks} compareSyms={compareSyms} onSelect={setDetail} />
          )}
          {view === "thesis" && (
            <ThesisView t={t} theses={theses} setTheses={setTheses} stocks={stocks} paper={paper} pushToast={pushToast} onSelect={setDetail} />
          )}
          {view === "watchlists" && (
            <WatchlistsView
              t={t} stocks={stocks} watchlists={watchlists} setWatchlists={setWatchlists}
              alertRules={alertRules} setAlertRules={setAlertRules}
              firedAlerts={firedAlerts} setFiredAlerts={setFiredAlerts}
              pushToast={pushToast} onSelect={setDetail}
            />
          )}
          {view === "phealth" && (
            <PortfolioHealthView t={t} paper={paper} stocks={stocks} theses={theses} loading={loading} onSelect={setDetail} onOpenPaper={() => setView("paper")} onOpenThesis={() => setView("thesis")} />
          )}
          {view === "results" && (
            <ResultsView t={t} stocks={gatedStocks} symbol={resultsSymbol} onSymbolChange={setResultsSymbol} loading={loading} onSelect={setDetail} />
          )}
          {view === "research" && (
            <ResearchView
              t={t} lang={lang} stocks={gatedStocks} symbol={researchSymbol}
              onSymbolChange={setResearchSymbol} loading={loading} sampleMode={sampleMode}
              theses={theses} watchlists={watchlists} firedAlerts={firedAlerts} paper={paper}
              onAskGenie={() => setGenieResearchTick((v) => v + 1)}
              onOpenHealth={() => { setHealthSymbol(researchSymbol); setView("health"); }}
              onOpenResults={() => { setResultsSymbol(researchSymbol); setView("results"); }}
              onOpenRisk={() => setView("risk")}
              onOpenThesis={() => setView("thesis")} onOpenWatchlists={() => setView("watchlists")}
              onOpenCompare={() => setView("compare")}
            />
          )}
          {view === "backtest" && <BacktestView t={t} stocks={gatedStocks} initialSymbol={backtestSymbol} />}
          {view === "paper" && (
            <PaperView t={t} paper={paper} setPaper={setPaper} stocks={stocks} signals={signals} pushToast={pushToast} />
          )}
          {view === "rules" && <RulesView t={t} rules={rules} setRules={setRules} stocks={stocks} pushToast={pushToast} onSelect={setDetail} />}
          {view === "learn" && <LearnView t={t} />}
          <footer className="mt-4 pt-3 border-top small text-secondary">
            <p>{t("aboutBody")}</p>
            <p>{t("sourcePrices")} · {t("sourceFund")} · {t("sourceNews")}</p>
            <p className="mb-0">{t("universeNote")}</p>
          </footer>
          </main>
          )}
          <p className="auri-disclaimer-line">{t("disclaimerMain")}</p>
          <div className="auri-ws-askbar">
            <AuriAskBar
              onSubmit={handleAuriQuery}
              onMic={handleGenieMic}
              listening={genieFaceState === "listening"}
              inputRef={wsAskRef}
              id="auri-ask-workspace"
            />
          </div>
          <AuriFloatingBadge
            variant="workspace"
            mood={auriMood}
            onClick={() => wsAskRef.current?.focus()}
          />
        </div>
      )}

      {detail && <StockDetailModal t={t} stock={detail} indices={indices} lang={lang} onMethodology={goMethodology} onClose={() => setDetail(null)} compareSyms={compareSyms} onAddToCompare={addToCompare} onRemoveFromCompare={removeFromCompare} onOpenHealth={(s) => { setDetail(null); setHealthSymbol(s.symbol); setView("health"); }} />}


      <div className="toast-container toast-dock no-print">
        {toasts.map((toast) => (
          <Toast key={toast.id} msg={toast.msg} onClose={() => setToasts((p) => p.filter((x) => x.id !== toast.id))} />
        ))}
      </div>

      {pendingConfirm && (
        <AuriConfirmCard
          title={pendingConfirm.title}
          lines={pendingConfirm.lines}
          confirmLabel={pendingConfirm.confirmLabel}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => { const run = pendingConfirm.run; setPendingConfirm(null); run(); }}
        />
      )}

      <Genie
        ctx={{
          stocks, signals, indices, loading, sampleMode, dataAsOf,
          regimeLabel: regime.label, minRR, compareSyms, paper,
          theses, watchlists, firedAlerts,
        }}
        onOpenChange={setGenieOpen}
        researchRequest={genieResearchTick}
        openRequest={genieOpenTick}
        closeRequest={genieCloseTick}
        textRequest={genieTextReq}
        readyDot={genieReady}
        onStateChange={setGenieFaceState}
        onNavigate={handleGenieNavigate}
        onResearchReady={() => setGenieReady(true)}
      />
    </div>
  );
}

export default function Page() {
  return (
    <LanguageProvider>
      <App />
    </LanguageProvider>
  );
}

/* ---------------- Dashboard ---------------- */

function DashboardView(props: {
  t: (k: string) => string;
  indices: IndexQuote[];
  stocks: Stock[];
  signals: Signal[];
  loading: boolean;
  loadedCount: number;
  sampleMode: boolean;
  dataAsOf: string;
  dataBars: number;
  lastRefreshAt: string;
  indicesFetchedAt: string;
  signalTrust: "trusted" | "partial" | "withheld";
  onMethodology: () => void;
  regime: { label: string; detail: string };
  statusLabel: string;
  statusOpen: boolean;
  onViewSignals: () => void;
  onViewRankings: () => void;
  onSelect: (s: Stock) => void;
  lookupSymbol: string;
  setLookupSymbol: (v: string) => void;
  onLookup: () => void;
  lookupResult: Stock | null;
  lookupError: string;
  lookupLoading: boolean;
  compareSyms: string[];
  onAddToCompare: (sym: string) => void;
  onRemoveFromCompare: (sym: string) => void;
  lang: Lang;
  minRR: number;
  watchlists: Watchlist[];
  firedAlerts: FiredAlert[];
  onViewWatchlists: () => void;
  // Genie-first home hero (Dec 8, 2026): the mascot is Genie's face.
  genieFaceState: GenieFaceState;
  genieReady: boolean;
  /** Whether the Genie panel is open — the mascot expands in the
   *  hero while true, minimizes into a floating assistant while
   *  false (Phase 3 redesign, Phase 2). */
  genieOpen: boolean;
  onGenieMic: () => void;
  onGenieChip: (action: GenieChipAction) => void;
  onGenieText: (text: string) => void;
}) {
  const { t } = props;
  const regimeKey = props.regime.label.startsWith("Risk-on") ? "regimeRiskOn" : props.regime.label.startsWith("Risk-off") ? "regimeRiskOff" : "regimeMixed";
  return (
    <div>
      <GenieFace
        state={props.genieFaceState}
        ready={props.genieReady}
        panelOpen={props.genieOpen}
        dataAsOf={props.dataAsOf}
        onMic={props.onGenieMic}
        onChip={props.onGenieChip}
        onText={props.onGenieText}
      />
      <div id="dashboard-content">
      <Disclaimer text={t("disclaimerMain")} />
      <PremarketCard t={t} />
      {props.sampleMode && (
        <div className="alert alert-info disclaimer" role="alert">{t("sampleData")}</div>
      )}
      <AnalystTakePanel
        t={t} lang={props.lang} stocks={props.stocks} indices={props.indices} signals={props.signals}
        regimeLabel={props.regime.label} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode}
        loading={props.loading} minRR={props.minRR}
      />
      <div className="row g-3 mb-3">
        {(props.indices.length ? props.indices : INDEX_TICKERS.map((ix) => ({ symbol: ix.symbol, name: ix.name, price: 0, changePct: 0, asOf: "" })) as IndexQuote[]).map((ix) => (
          <div className="col-6 col-lg-3" key={ix.symbol}>
            <KpiCard
              label={ix.name}
              value={ix.price}
              format={(n) => (ix.price ? inr0(n) : "—")}
              delta={ix.price ? pct(ix.changePct) : undefined}
              asOf={ix.asOf ? `${t("asOf")} ${ix.asOf}` : t("delayedPrices")}
              loading={props.loading && !ix.price}
            />
          </div>
        ))}
      </div>
      <DataStamp t={t} lang={props.lang} lastRefreshAt={props.lastRefreshAt} loadedCount={props.stocks.length} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode} />
      {props.signalTrust === "withheld" && !props.loading && (
        <div className="alert alert-warning" role="alert" data-testid="signals-withheld">
          {t("sigWithheld").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length))}
        </div>
      )}
      {props.signalTrust === "partial" && !props.loading && (
        <div className="alert alert-warning py-2" role="alert" data-testid="signals-partial">
          {t("sigPartial").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length))}
        </div>
      )}
      <DataTable
        title={t("top20")}
        count={`${props.signals.length} ${t("todaysSignals")}`}
        asOf={props.dataAsOf ? `${t("asOf")} ${props.dataAsOf}` : undefined}
        action={(
          <span className="d-flex gap-2">
            <button className="btn btn-sm btn-link p-0" onClick={props.onMethodology}>{t("methHowLink")}</button>
            <button className="btn btn-sm btn-outline-primary" onClick={props.onViewSignals}>{t("viewAll")}</button>
          </span>
        )}
      >
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0 ds-table-stack">
            <thead>
              <tr>
                <th>#</th><th>{t("symbol")}</th><th>{t("company")}</th><th>{t("price")}</th><th>{t("score")}</th><th className="d-none d-md-table-cell">{t("demandZone")}</th><th><span className="d-md-none">R:R</span><span className="d-none d-md-inline">{t("riskReward")}</span></th><th className="d-none d-md-table-cell">{t("compareTray")}</th>
              </tr>
            </thead>
            <tbody>
              {props.signalTrust !== "withheld" && props.signals.slice(0, 10).map((s, i) => (
                <tr key={s.symbol} onClick={() => { const st = props.stocks.find((x) => x.symbol === s.symbol); if (st) props.onSelect(st); }} style={{ cursor: "pointer" }}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label={t("symbol")} className="fw-semibold">{s.symbol}</td>
                  <td data-label={t("company")}>{s.name}</td>
                  <td data-label={t("price")}>{inr(s.price)}</td>
                  <td data-label={t("score")}>{s.score}/100</td>
                  <td data-label={t("demandZone")} className="d-none d-md-table-cell">{inr(s.demandLow, 0)}–{inr(s.demandHigh, 0)}</td>
                  <td data-label={t("riskReward")}>{s.rr}:1</td>
                  <td data-label={t("compareTray")} className="d-none d-md-table-cell"><CompareButton t={t} symbol={s.symbol} inCompare={props.compareSyms.includes(s.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} /></td>
                </tr>
              ))}
              {props.signalTrust === "withheld" && !props.loading && (
                <tr><td data-label="" colSpan={8} className="text-secondary">{t("sigWithheld").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length))}</td></tr>
              )}
              {props.signalTrust !== "withheld" && !props.signals.length && (
                <tr><td data-label="" colSpan={8} className="text-secondary">{props.loading ? t("loadExplaining").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length)) : t("noSignals")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="p-3 pt-2">
          <button className="btn btn-sm btn-outline-secondary" onClick={props.onViewRankings}>{t("rankedList")}</button>
        </div>
      </DataTable>
      <div className="row g-3 mb-3">
        <div className="col-md-6">
          <div className="ds-card p-3 h-100">
            <h2 className="ds-card-title">{t("regime")}</h2>
            <p className="fw-semibold mb-1">{t(regimeKey)}</p>
            <p className="small text-secondary mb-1">{props.regime.detail}</p>
            <p className="small text-secondary mb-0">{t("marketStatus")}: {props.statusOpen ? t("marketOpen") : t("marketClosed")} — {props.statusLabel}</p>
          </div>
        </div>
        <div className="col-md-6">
          <div className="ds-card p-3 h-100">
            <h2 className="ds-card-title">{t("dataDepth")} · {t("dataQuality")}</h2>
            {props.loading ? (
              <div>
                <p className="small mb-2">{t("loadExplaining").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length))}</p>
                <Skeleton style={{ width: "100%", height: 8 }} label={t("loading")} />
                <p className="small text-secondary mt-2 mb-0">{t("sourcePrices")}</p>
              </div>
            ) : (
                <div>
                  <p className="small mb-1">
                    {props.sampleMode
                      ? t("sampleData")
                      : `${t("loadedOf").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length))} · ${props.dataBars} ${t("dataDepthNote")} · ${t("asOf")} ${props.dataAsOf}`}
                  </p>
                  <p className="small mb-1">
                    {props.lastRefreshAt ? `${t("lastRefresh")}: ${fmtRefreshTime(props.lastRefreshAt, props.lang)}` : ""}
                  </p>
                  {!props.loading && !props.sampleMode && props.loadedCount > 0 && props.loadedCount < UNIVERSE.length && (
                    <p className="small text-warning mb-1">{t("partialLoad").replace("{n}", String(props.loadedCount))}</p>
                  )}
                  <p className="small text-secondary mb-1">{t("sourcePrices")} · {t("sourceFund")}</p>
                  <p className="small text-secondary mb-0">{t("dataNote")}</p>
                </div>
              )}
          </div>
        </div>
      </div>
      <div className="row g-3 mb-3">
        <div className="col-md-6">
          <div className="ds-card p-3 h-100" data-testid="dashboard-alerts">
            <div className="d-flex justify-content-between align-items-center">
              <h2 className="ds-card-title">{t("dashAlerts")}</h2>
              {props.firedAlerts.filter((f) => !f.read).length > 0 && (
                <StatusPill variant="danger">{props.firedAlerts.filter((f) => !f.read).length} {t("alertFired")}</StatusPill>
              )}
            </div>
            <div className="mt-2">
              <NextBestAction
                emptyText={t("dashAlertsEmpty")}
                items={props.firedAlerts.slice(0, 3).map((f): NextAction => ({
                  id: f.id,
                  title: describeFired(f),
                  strong: !f.read,
                }))}
              />
            </div>
            <button className="btn btn-sm btn-outline-primary mt-2" onClick={props.onViewWatchlists}>{t("dashViewWatchlists")}</button>
          </div>
        </div>
        <div className="col-md-6">
          <div className="ds-card p-3 h-100" data-testid="dashboard-watchlist">
            <h2 className="ds-card-title">{t("dashWatchlist")}</h2>
              {props.watchlists.length === 0 || props.watchlists.every((w) => w.symbols.length === 0) ? (
                <p className="small text-secondary mb-2">{t("dashWatchlistEmpty")}</p>
              ) : (
                <div className="small">
                  {props.watchlists.filter((w) => w.symbols.length > 0).slice(0, 1).map((w) => (
                    <div key={w.id}>
                      <div className="fw-semibold mb-1">{w.name}</div>
                      {w.symbols.slice(0, 5).map((sym) => {
                        const st = props.stocks.find((x) => x.symbol === sym);
                        return (
                          <div key={sym} className="d-flex justify-content-between">
                            <span>{sym}</span>
                            <span>{st ? `${inr(st.price)} · ${t("score")} ${st.score}` : "—"}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
              <button className="btn btn-sm btn-outline-primary mt-2" onClick={props.onViewWatchlists}>{t("dashViewWatchlists")}</button>
          </div>
        </div>
      </div>
      <div className="card mb-3">
        <div className="card-body">
          <h2 className="h6">{t("lookupTitle")}</h2>
          <p className="small text-secondary">{t("lookupHint")}</p>
          <div className="input-group" style={{ maxWidth: 480 }}>
            <input
              className="form-control" value={props.lookupSymbol}
              onChange={(e) => props.setLookupSymbol(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === "Enter") props.onLookup(); }}
              placeholder="RELIANCE" aria-label={t("lookupTitle")}
            />
            <button className="btn btn-primary" onClick={props.onLookup} disabled={props.lookupLoading}>
              {props.lookupLoading ? t("loading") : t("lookup")}
            </button>
          </div>
          {props.lookupError && <div className="alert alert-danger mt-2 mb-0 py-2 small">{props.lookupError}</div>}
          {props.lookupResult && (
            <div className="mt-3">
              <LookupCard t={t} stock={props.lookupResult} lang={props.lang} onMethodology={props.onMethodology} onSelect={props.onSelect} compareSyms={props.compareSyms} onAddToCompare={props.onAddToCompare} onRemoveFromCompare={props.onRemoveFromCompare} />
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}

function LookupCard({ t, stock, lang, onMethodology, onSelect, compareSyms, onAddToCompare, onRemoveFromCompare }: { t: (k: string) => string; stock: Stock; lang: Lang; onMethodology: () => void; onSelect: (s: Stock) => void; compareSyms: string[]; onAddToCompare: (sym: string) => void; onRemoveFromCompare: (sym: string) => void }) {
  return (
    <div className="border rounded p-3">
      <div className="d-flex justify-content-between flex-wrap gap-2">
        <div>
          <strong>{stock.symbol}</strong> — {stock.name} <span className="text-secondary small">({stock.sector})</span>
          <div className="h5 mt-1 mb-0">{inr(stock.price)} <span className={stock.changePct >= 0 ? "text-success small" : "text-danger small"}>{pct(stock.changePct)}</span></div>
        </div>
        <div className="text-end">
          <div className="small text-secondary">{t("score")}</div>
          <div className="h5 mb-0">{stock.score}/100</div>
        </div>
      </div>
      <div className="mt-2"><FlagChips flags={flagStock(stock)} /></div>
      <ScoreBar value={stock.momentum} label={t("momentum")} />
      <ScoreBar value={stock.value} label={t("valueFactor")} />
      <ScoreBar value={stock.quality} label={t("quality")} />
      <ScoreBar value={stock.sdSetup} label={t("sdSetup")} />
      <ExplanationBlock t={t} lang={lang} stock={stock} compact />
      <p className="small text-secondary mt-2 mb-0">{t("delayedPrices")} · {t("asOf")} {stock.dataAsOf || "—"} · <button type="button" className="btn btn-link btn-sm p-0" onClick={onMethodology}>{t("methHowLink")}</button></p>
      <button className="btn btn-sm btn-outline-primary mt-2 me-2" onClick={() => onSelect(stock)}>{t("viewAll")}</button>
      <CompareButton t={t} symbol={stock.symbol} inCompare={compareSyms.includes(stock.symbol)} onAdd={onAddToCompare} onRemove={onRemoveFromCompare} />
    </div>
  );
}

/* ---------------- Signals ---------------- */

function SignalsView(props: {
  t: (k: string) => string;
  initialSector: string;
  signals: Signal[];
  stocks: Stock[];
  minRR: number;
  setMinRR: (v: number) => void;
  loading: boolean;
  signalTrust: "trusted" | "partial" | "withheld";
  loadedCount: number;
  lastRefreshAt: string;
  dataAsOf: string;
  sampleMode: boolean;
  lang: Lang;
  onMethodology: () => void;
  onSelect: (s: Signal) => void;
  compareSyms: string[];
  onAddToCompare: (sym: string) => void;
  onRemoveFromCompare: (sym: string) => void;
}) {
  const { t } = props;
  const [sector, setSector] = useState(props.initialSector);
  const sectorOptions = Array.from(new Set([
    ...props.signals.map((s) => s.sector),
    ...(sector ? [sector] : []),
  ])).sort();
  const displayed = sector ? props.signals.filter((s) => s.sector === sector) : props.signals;
  return (
    <div>
      <h1 className="h4">{t("todaysSignals")}</h1>
      <p className="text-secondary">{t("signalsIntro")}</p>
      <DataStamp t={t} lang={props.lang} lastRefreshAt={props.lastRefreshAt} loadedCount={props.loadedCount} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode} />
      <p className="small"><button type="button" className="btn btn-link btn-sm p-0" onClick={props.onMethodology}>{t("methHowLink")}</button></p>
      <Disclaimer text={t("disclaimerSignals")} />
      {props.loading && (
        <div className="alert alert-info">{t("loadExplaining").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length))}</div>
      )}
      {!props.loading && props.signalTrust === "withheld" && (
        <div className="alert alert-warning" role="alert" data-testid="signals-withheld">
          {t("sigWithheld").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length))}
        </div>
      )}
      {!props.loading && props.signalTrust === "partial" && (
        <div className="alert alert-warning py-2" role="alert" data-testid="signals-partial">
          {t("sigPartial").replace("{n}", String(props.loadedCount)).replace("{total}", String(UNIVERSE.length))}
        </div>
      )}
      <div className="card mb-3">
        <div className="card-body d-flex align-items-center gap-3 flex-wrap">
          <label className="form-label mb-0" htmlFor="minrr">{t("minRR")}</label>
          <select id="minrr" className="form-select w-auto" value={props.minRR} onChange={(e) => props.setMinRR(Number(e.target.value))}>
            <option value={2}>2.0</option>
            <option value={2.5}>2.5</option>
            <option value={3}>3.0</option>
            {/* A prompt can name another bar ("R:R at least 4"); keep it
                selectable instead of showing a blank select. */}
            {![2, 2.5, 3].includes(props.minRR) && <option value={props.minRR}>{props.minRR.toFixed(1)}</option>}
          </select>
          <label className="form-label mb-0" htmlFor="signals-sector">{t("sector")}</label>
          <select id="signals-sector" className="form-select w-auto" value={sector} onChange={(e) => setSector(e.target.value)} aria-label={t("sector")}>
            <option value="">{t("filterSector")}</option>
            {sectorOptions.map((s) => (<option key={s} value={s}>{s}</option>))}
          </select>
          <span className="small text-secondary">{t("adjustRR")}</span>
        </div>
      </div>
      {!props.loading && props.signalTrust !== "withheld" && !props.signals.length && <div className="alert alert-info">{t("noSignals")}</div>}
      {!props.loading && props.signalTrust !== "withheld" && props.signals.length > 0 && !displayed.length && (
        <div className="alert alert-info">{t("noMatches")} ({sector})</div>
      )}
      <div className="row g-3">
        {props.signalTrust !== "withheld" && displayed.map((s) => (
          <div className="col-md-6" key={s.symbol}>
            <div className="card card-lift h-100">
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-start">
                  <div>
                    <h2 className="h6 mb-0">{s.symbol} — {s.name}</h2>
                    <div className="small text-secondary">{s.sector}</div>
                  </div>
                  <div className="text-end">
                    <span className="badge bg-success">{s.score}/100</span>
                    {s.isNewToday && <span className="badge bg-info ms-1">{t("newToday")}</span>}
                  </div>
                </div>
                <div className="mt-2 small">
                  <div>{t("price")}: <strong>{inr(s.price)}</strong> <span className="text-secondary">({t("delayedPrices")})</span> · {t("entry")}: {inr(s.entry)} · {t("stopLoss")}: {inr(s.stop)} · {t("target")}: {inr(s.target)}</div>
                  <div>{t("demandZone")}: {inr(s.demandLow, 0)}–{inr(s.demandHigh, 0)} · {t("riskReward")}: <strong>{s.rr}:1</strong></div>
                </div>
                <div className="mt-2">
                  <ScoreBar value={s.scoreBreakdown.momentum} label={t("momentum")} />
                  <ScoreBar value={s.scoreBreakdown.value} label={t("valueFactor")} />
                  <ScoreBar value={s.scoreBreakdown.quality} label={t("quality")} />
                  <ScoreBar value={s.scoreBreakdown.sdSetup} label={t("sdSetup")} />
                </div>
                <p className="small mt-2 mb-1">{s.reason}</p>
                <p className="small mb-1"><strong>{t("linkage")}:</strong> {s.linkageNote}</p>
                <p className="small text-secondary mb-2"><strong>{t("caution")}:</strong> {s.caution}</p>
                {(() => {
                  const st = props.stocks.find((x) => x.symbol === s.symbol);
                  return st ? <ExplanationBlock t={t} lang={props.lang} stock={st} compact /> : null;
                })()}
                <FlagChips flags={s.flags} />
                <button className="btn btn-sm btn-outline-primary mt-2 me-2" onClick={() => props.onSelect(s)}>{t("viewAll")}</button>
                <span className="d-inline-block mt-2"><CompareButton t={t} symbol={s.symbol} inCompare={props.compareSyms.includes(s.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} /></span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Rankings ---------------- */

function RankingsView(props: { t: (k: string) => string; initialSector: string; initialGroup: string; initialCap: string; initialQuery: string; stocks: Stock[]; loading: boolean; lastRefreshAt: string; dataAsOf: string; sampleMode: boolean; lang: Lang; onMethodology: () => void; onSelect: (s: Stock) => void; compareSyms: string[]; onAddToCompare: (sym: string) => void; onRemoveFromCompare: (sym: string) => void }) {
  const { t } = props;
  const [query, setQuery] = useState(props.initialQuery);
  const [sector, setSector] = useState(props.initialSector);
  const [group, setGroup] = useState(props.initialGroup);
  const [cap, setCap] = useState(props.initialCap);
  const [sortKey, setSortKey] = useState<"score" | "price" | "changePct" | "rsi">("score");
  const [showN, setShowN] = useState(50);
  const filtered = useMemo(() => {
    let list = props.stocks;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((s) => s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
    }
    if (sector) list = list.filter((s) => displaySector(s) === sector);
    if (group) list = list.filter((s) => s.group === group);
    if (cap) list = list.filter((s) => capCategory(s) === cap);
    return [...list].sort((a, b) => b[sortKey] - a[sortKey]);
  }, [props.stocks, query, sector, group, cap, sortKey]);
  return (
    <div>
      <h1 className="h4">{t("rankedList")}</h1>
      <p className="text-secondary">{t("rankedIntro")}</p>
      <DataStamp t={t} lang={props.lang} lastRefreshAt={props.lastRefreshAt} loadedCount={props.stocks.length} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode} />
      <p className="small"><button type="button" className="btn btn-link btn-sm p-0" onClick={props.onMethodology}>{t("methHowLink")}</button></p>
      <UniverseCard t={t} stocks={props.stocks} />
      <div className="card mb-3">
        <div className="card-body d-flex gap-2 flex-wrap">
          <input className="form-control" style={{ maxWidth: 260 }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
          <select className="form-select w-auto" value={sector} onChange={(e) => setSector(e.target.value)} aria-label={t("sector")}>
            <option value="">{t("filterSector")}</option>
            {SECTORS.map((s) => (<option key={s} value={s}>{s}</option>))}
          </select>
          <select className="form-select w-auto" value={group} onChange={(e) => setGroup(e.target.value)} aria-label={t("group")}>
            <option value="">{t("all")}</option>
            <option value="NIFTY 50">NIFTY 50</option>
            <option value="NIFTY Next 50">NIFTY Next 50</option>
            <option value="Midcap / Liquid">Midcap / Liquid</option>
          </select>
          <select className="form-select w-auto" value={cap} onChange={(e) => setCap(e.target.value)} aria-label={t("capCategory")} title={t("capNote")}>
            <option value="">{t("capCategory")}</option>
            <option value="Large">{t("capLarge")}</option>
            <option value="Mid">{t("capMid")}</option>
            <option value="Small">{t("capSmall")}</option>
          </select>
          <select className="form-select w-auto" value={sortKey} onChange={(e) => setSortKey(e.target.value as typeof sortKey)} aria-label={t("score")}>
            <option value="score">{t("score")}</option>
            <option value="price">{t("price")}</option>
            <option value="changePct">{t("change")}</option>
            <option value="rsi">{t("rsi")}</option>
          </select>
        </div>
      </div>
      <div className="table-responsive">
        <table className="table table-hover align-middle table-mobile-compact">
          <thead>
            <tr>
              <th className="d-none d-md-table-cell">#</th><th>{t("symbol")}</th><th className="d-none d-md-table-cell">{t("company")}</th><th className="d-none d-md-table-cell">{t("sector")}</th><th className="d-none d-md-table-cell">{t("capCategory")}</th>
              <th className="text-end">{t("price")}</th><th className="text-end">{t("change")}</th>
              <th className="text-end">{t("score")}</th><th className="text-end d-none d-md-table-cell">{t("rsi")}</th><th>{t("zone")}</th><th className="text-end d-none d-md-table-cell">{t("divYield")}</th><th className="d-none d-md-table-cell">{t("compareTray")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, showN).map((s, i) => (
              <tr key={s.symbol} onClick={() => props.onSelect(s)} style={{ cursor: "pointer" }}>
                <td className="d-none d-md-table-cell">{i + 1}</td>
                <td className="fw-semibold">{s.symbol}</td>
                <td className="d-none d-md-table-cell">{s.name}</td>
                <td className="d-none d-md-table-cell">{displaySector(s)}</td>
                <td className="d-none d-md-table-cell">{t(capLabelKey(capCategory(s)))}</td>
                <td className="text-end">{inr(s.price)}</td>
                <td className={`text-end ${s.changePct >= 0 ? "text-success" : "text-danger"}`}>{pct(s.changePct)}</td>
                <td className="text-end fw-semibold">{s.score}</td>
                <td className="text-end d-none d-md-table-cell">{s.rsi}</td>
                <td><span className={`badge ${s.zone === "demand" ? "bg-success" : s.zone === "supply" ? "bg-danger" : "bg-secondary"}`}><span className="d-md-none">{t(s.zone === "demand" ? "zoneDemandShort" : s.zone === "supply" ? "zoneSupplyShort" : "zone")}</span><span className="d-none d-md-inline">{t(s.zone === "demand" ? "demandZone" : s.zone === "supply" ? "supplyZone" : "zone")}</span></span></td>
                <td className="text-end d-none d-md-table-cell">{s.divYield}%</td>
                <td className="d-none d-md-table-cell"><CompareButton t={t} symbol={s.symbol} inCompare={props.compareSyms.includes(s.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} /></td>
              </tr>
            ))}
            {!filtered.length && (
              <tr><td colSpan={12} className="text-secondary">{props.loading ? t("loadExplaining").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length)) : t("noMatches")}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {filtered.length > showN && (
        <button className="btn btn-outline-primary" onClick={() => setShowN(showN + 50)}>{t("viewAll")} ({filtered.length - showN} {t("all")})</button>
      )}
    </div>
  );
}

/* ---------------- Screens & flags ---------------- */

function ScreensView(props: {
  t: (k: string) => string;
  screens: Record<string, { symbol: string; name: string; sector: string; price: number; score: number; detail: string }[]>;
  stocks: Stock[];
  lastRefreshAt: string;
  dataAsOf: string;
  sampleMode: boolean;
  lang: Lang;
  onSelect: (s: Stock) => void;
  compareSyms: string[];
  onAddToCompare: (sym: string) => void;
  onRemoveFromCompare: (sym: string) => void;
}) {
  const { t } = props;
  const screenDefs = [
    { key: "momentum", labelKey: "momentumScreen" },
    { key: "value", labelKey: "valueScreen" },
    { key: "meanRev", labelKey: "meanRevScreen" },
    { key: "breakout", labelKey: "breakoutScreen" },
  ] as const;
  return (
    <div>
      <h1 className="h4">{t("screensTitle")}</h1>
      <p className="text-secondary">{t("screensIntro")}</p>
      <DataStamp t={t} lang={props.lang} lastRefreshAt={props.lastRefreshAt} loadedCount={props.stocks.length} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode} />
      <div className="row g-3">
        {screenDefs.map((sd) => (
          <div className="col-md-6" key={sd.key}>
            <div className="card h-100">
              <div className="card-header fw-semibold">{t(sd.labelKey)}</div>
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0">
                  <thead><tr><th>{t("symbol")}</th><th>{t("price")}</th><th>{t("score")}</th><th>{t("reason")}</th><th className="d-none d-md-table-cell">{t("compareTray")}</th></tr></thead>
                  <tbody>
                    {(props.screens[sd.key] ?? []).slice(0, 10).map((row) => (
                      <tr key={row.symbol} style={{ cursor: "pointer" }} onClick={() => { const st = props.stocks.find((x) => x.symbol === row.symbol); if (st) props.onSelect(st); }}>
                        <td className="fw-semibold">{row.symbol}</td>
                        <td>{inr(row.price)}</td>
                        <td>{row.score}</td>
                        <td className="small">{row.detail}</td>
                        <td className="d-none d-md-table-cell"><CompareButton t={t} symbol={row.symbol} inCompare={props.compareSyms.includes(row.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} /></td>
                      </tr>
                    ))}
                    {!(props.screens[sd.key] ?? []).length && (
                      <tr><td colSpan={5} className="text-secondary small">{t("noMatches")}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="card mt-3">
        <div className="card-header fw-semibold">{t("flags")}</div>
        <div className="card-body">
          <p className="small text-secondary">{t("screensIntro")}</p>
          <div className="table-responsive">
            <table className="table table-sm table-hover mb-0">
              <thead><tr><th>{t("symbol")}</th><th>{t("price")}</th><th>{t("flags")}</th><th className="d-none d-md-table-cell">{t("compareTray")}</th></tr></thead>
              <tbody>
                {props.stocks.slice(0, 30).map((s) => {
                  const f = flagStock(s);
                  if (!f.length) return null;
                  return (
                    <tr key={s.symbol} style={{ cursor: "pointer" }} onClick={() => props.onSelect(s)}>
                      <td className="fw-semibold">{s.symbol}</td>
                      <td>{inr(s.price)}</td>
                      <td><FlagChips flags={f} /></td>
                      <td className="d-none d-md-table-cell"><CompareButton t={t} symbol={s.symbol} inCompare={props.compareSyms.includes(s.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Company Health (Phase 2) ---------------- */

const HEALTH_BADGE: Record<string, string> = {
  strong: "bg-success",
  ok: "bg-primary",
  watch: "bg-warning text-dark",
  weak: "bg-danger",
  unknown: "bg-secondary",
};

function healthStatusKey(status: string): string {
  return status === "strong" ? "healthStatusStrong" : status === "ok" ? "healthStatusOk" : status === "watch" ? "healthStatusWatch" : status === "weak" ? "healthStatusWeak" : "healthStatusUnknown";
}

function HealthView(props: {
  t: (k: string) => string;
  stocks: Stock[];
  symbol: string;
  onSymbolChange: (sym: string) => void;
  loading: boolean;
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const stock = props.stocks.find((s) => s.symbol === props.symbol) ?? props.stocks[0] ?? null;
  const [fund, setFund] = useState<Fundamentals | null>(null);
  const [fundLoading, setFundLoading] = useState(false);
  const [fundTried, setFundTried] = useState(false);

  // Fundamentals load on demand for the picked stock only — the same
  // Screener.in fetch Compare uses, client-cached 15 min. A slow first
  // load is normal; the price checks render while it is under way.
  useEffect(() => {
    if (!stock) return;
    let alive = true;
    setFund(null);
    setFundTried(false);
    setFundLoading(true);
    fetchFundamentalsCached(stock.yahoo, stock.name).then((f) => {
      if (!alive) return;
      setFund(f);
      setFundTried(true);
      setFundLoading(false);
    });
    return () => { alive = false; };
  }, [stock?.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  const health: CompanyHealth | null = useMemo(
    () => (stock ? computeCompanyHealth(stock, fund) : null),
    [stock, fund],
  );

  return (
    <div>
      <h1 className="h4">{t("healthTitle")}</h1>
      <p className="text-secondary">{t("healthIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />
      <div className="card mb-3">
        <div className="card-body d-flex gap-2 flex-wrap align-items-end">
          <div>
            <label className="form-label" htmlFor="health-pick">{t("healthPick")}</label>
            <select id="health-pick" className="form-select" style={{ minWidth: 260, minHeight: 44 }} value={props.symbol} onChange={(e) => props.onSymbolChange(e.target.value)} data-testid="health-symbol-picker">
              {!props.stocks.some((s) => s.symbol === props.symbol) && (
                <option value={props.symbol}>{props.symbol} — {findUniverse(props.symbol)?.name ?? props.symbol}</option>
              )}
              {props.stocks.map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>))}
            </select>
          </div>
          <span className="small text-secondary">{t("healthPickHint")}</span>
        </div>
      </div>
      {props.loading && !stock && <div className="alert alert-info">{t("loading")}</div>}
      {!stock && !props.loading && <div className="alert alert-info">{t("healthNoStock")}</div>}
      {stock && health && (
        <div data-testid="company-health">
          <div className="card mb-3 border-primary">
            <div className="card-body">
              <div className="d-flex justify-content-between flex-wrap gap-2 align-items-start">
                <div>
                  <h2 className="h5 mb-0">{health.symbol} — {health.name}</h2>
                  <div className="small text-secondary">{health.sector} · {inr(stock.price)} · {t("score")} {stock.score}/100</div>
                </div>
                <div className="text-end">
                  <div className="small text-secondary">{t("healthOverall")}</div>
                  <span className={`badge ${HEALTH_BADGE[health.overall]} fs-6`}>{t(healthStatusKey(health.overall))}{health.overallScore != null ? ` ${health.overallScore}/100` : ""}</span>
                </div>
              </div>
              <p className="small text-secondary mt-2 mb-0">
                {t("healthAsOf")} {health.priceAsOf || "—"} · {t("healthFundAsOf")} {health.fundAsOf ? fmtIst(health.fundAsOf) : t("healthSourceUnavailable")}
                {fundLoading ? ` · ${t("healthLoadingFund")}` : ""}
              </p>
              {fundTried && !fund && !fundLoading && (
                <div className="alert alert-warning py-2 mt-2 mb-0 small">{t("healthFundUnavailable")}</div>
              )}
              {health.sample && <div className="alert alert-info py-2 mt-2 mb-0 small">{t("sampleData")}</div>}
            </div>
          </div>
          <div className="row g-3 mb-3">
            {health.pillars.map((p) => (
              <div className="col-md-6" key={p.id}>
                <div className="card h-100">
                  <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <h3 className="h6 mb-1">{t(p.labelKey)}</h3>
                      <span className={`badge ${HEALTH_BADGE[p.status]}`}>{t(healthStatusKey(p.status))}</span>
                    </div>
                    <p className="small mb-1">{p.detail}</p>
                    <p className="small text-secondary mb-0">
                      {t("source")}: {p.source === "price" ? t("healthSourcePrice") : p.source === "fundamentals" ? t("healthSourceFund") : t("healthSourceUnavailable")}
                      {p.valueText ? ` · ${p.valueText}` : ""}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="row g-3 mb-3">
            <div className="col-md-6">
              <div className="card h-100 border-success">
                <div className="card-header fw-semibold text-success">{t("healthStrengths")}</div>
                <div className="card-body">
                  {health.strengths.length ? (
                    <ul className="small mb-0 ps-3">{health.strengths.map((s, i) => (<li key={i}>{s}</li>))}</ul>
                  ) : <p className="small text-secondary mb-0">—</p>}
                </div>
              </div>
            </div>
            <div className="col-md-6">
              <div className="card h-100 border-warning">
                <div className="card-header fw-semibold text-warning">{t("healthConcerns")}</div>
                <div className="card-body">
                  {health.concerns.length ? (
                    <ul className="small mb-0 ps-3">{health.concerns.map((s, i) => (<li key={i}>{s}</li>))}</ul>
                  ) : <p className="small text-secondary mb-0">—</p>}
                </div>
              </div>
            </div>
          </div>
          {health.dataGaps.length > 0 && (
            <div className="card mb-3">
              <div className="card-header fw-semibold">{t("healthGaps")}</div>
              <div className="card-body">
                <ul className="small mb-0 ps-3">{health.dataGaps.map((g, i) => (<li key={i}>{g}</li>))}</ul>
              </div>
            </div>
          )}
          <button className="btn btn-sm btn-outline-primary" onClick={() => props.onSelect(stock)}>{t("viewAll")}</button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Risk Detector (Phase 2) ---------------- */

const RISK_BADGE: Record<string, string> = {
  high: "bg-danger",
  medium: "bg-warning text-dark",
  low: "bg-info text-dark",
};

function RiskView(props: {
  t: (k: string) => string;
  paper: PaperState;
  stocks: Stock[];
  compareSyms: string[];
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const report = useMemo(() => detectPortfolioRisks(props.paper, props.stocks), [props.paper, props.stocks]);
  const wlFlags = useMemo(() => detectWatchlistRisks(props.compareSyms, props.stocks), [props.compareSyms, props.stocks]);

  return (
    <div>
      <h1 className="h4">{t("riskTitle")}</h1>
      <p className="text-secondary">{t("riskIntro")}</p>
      <Disclaimer text={t("paperNote")} />
      {report.holdings === 0 ? (
        <div className="alert alert-info">{t("riskEmpty")}</div>
      ) : (
        <div data-testid="risk-report">
          <div className="row g-3 mb-3">
            {[
              { label: t("riskTotalValue"), value: inr0(report.totalValue) },
              { label: t("riskInvested"), value: inr0(report.investedValue) },
              { label: t("riskCash"), value: `${inr0(report.cash)} (${report.cashPct.toFixed(0)}%)` },
              { label: t("riskHoldings"), value: String(report.holdings) },
            ].map((c) => (
              <div className="col-6 col-lg-3" key={c.label}>
                <div className="card h-100"><div className="card-body">
                  <div className="small text-secondary">{c.label}</div>
                  <div className="h5 mb-0">{c.value}</div>
                </div></div>
              </div>
            ))}
          </div>
          <div className="card mb-3">
            <div className="card-header fw-semibold d-flex justify-content-between">
              <span>{t("riskFlagsTitle")}</span>
              <span className="small">
                <span className="badge bg-danger me-1">{t("riskHigh")}: {report.highCount}</span>
                <span className="badge bg-warning text-dark me-1">{t("riskMedium")}: {report.mediumCount}</span>
                <span className="badge bg-info text-dark">{t("riskLow")}: {report.lowCount}</span>
              </span>
            </div>
            <div className="card-body">
              {report.flags.length === 0 && <p className="small mb-0">{t("riskNoFlags")}</p>}
              {report.flags.map((f) => (
                <div key={f.id} className="border-bottom py-2">
                  <div>
                    <span className={`badge ${RISK_BADGE[f.severity]} me-2`}>{t(f.severity === "high" ? "riskHigh" : f.severity === "medium" ? "riskMedium" : "riskLow")}</span>
                    <strong className="small">{f.title}</strong>
                  </div>
                  <p className="small text-secondary mb-1 mt-1">{f.detail}</p>
                  {f.symbols.length > 0 && (
                    <div className="small">
                      {f.symbols.map((sym, i) => {
                        const st = props.stocks.find((x) => x.symbol === sym);
                        return (
                          <span key={sym}>
                            {i > 0 && " · "}
                            {st ? <button className="btn btn-link p-0 small" onClick={() => props.onSelect(st)}>{sym}</button> : sym}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="card mb-3">
            <div className="card-header fw-semibold">{t("openPositions")}</div>
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0">
                <thead><tr><th>{t("symbol")}</th><th className="text-end">{t("avgPrice")}</th><th className="text-end">{t("price")}</th><th className="text-end">{t("pnl")}</th><th className="text-end">ATR %</th></tr></thead>
                <tbody>
                  {props.paper.positions.map((p) => {
                    const st = props.stocks.find((x) => x.symbol === p.symbol);
                    const cur = st?.price ?? 0;
                    const pnl = (cur - p.avgPrice) * p.qty;
                    const atrPct = st && st.price > 0 ? (st.atr / st.price) * 100 : null;
                    return (
                      <tr key={p.symbol} style={{ cursor: st ? "pointer" : undefined }} onClick={() => { if (st) props.onSelect(st); }}>
                        <td className="fw-semibold">{p.symbol}</td>
                        <td className="text-end">{inr(p.avgPrice)}</td>
                        <td className="text-end">{cur ? inr(cur) : "—"}</td>
                        <td className={`text-end ${pnl >= 0 ? "text-success" : "text-danger"}`}>{pnl >= 0 ? "+" : ""}{inr0(pnl)}</td>
                        <td className="text-end">{atrPct != null ? `${atrPct.toFixed(1)}%` : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("riskWatchlistTitle")}</div>
        <div className="card-body">
          <p className="small text-secondary">{t("riskWatchlistHint")}</p>
          {props.compareSyms.length === 0 && <p className="small mb-0">{t("riskWatchlistEmpty")}</p>}
          {wlFlags.map((f) => (
            <div key={f.id} className="border-bottom py-2">
              <span className={`badge ${RISK_BADGE[f.severity]} me-2`}>{t(f.severity === "high" ? "riskHigh" : f.severity === "medium" ? "riskMedium" : "riskLow")}</span>
              <strong className="small">{f.title}</strong>
              <p className="small text-secondary mb-0 mt-1">{f.detail}</p>
            </div>
          ))}
          {props.compareSyms.length > 0 && wlFlags.length === 0 && <p className="small mb-0">{t("riskNoFlags")}</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Thesis Tracker (Phase 2) ---------------- */

function ThesisView(props: {
  t: (k: string) => string;
  theses: Thesis[];
  setTheses: (ts: Thesis[]) => void;
  stocks: Stock[];
  paper: PaperState;
  pushToast: (m: string) => void;
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [wSymbol, setWSymbol] = useState("");
  const [wWhy, setWWhy] = useState("");
  const [wChange, setWChange] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const touchX = useRef<number | null>(null);

  const stockFor = (sym: string) => props.stocks.find((s) => s.symbol === sym) ?? null;
  const today = () => new Date().toISOString().slice(0, 10);

  const openNew = () => {
    const first = props.paper.positions[0]?.symbol ?? props.stocks[0]?.symbol ?? "";
    setWSymbol(first);
    setWWhy("");
    setWChange("");
    setEditingId(null);
    setStep(0);
    setWizardOpen(true);
  };

  const openEdit = (th: Thesis) => {
    setWSymbol(th.symbol);
    setWWhy(th.why);
    setWChange(th.changeMyMind);
    setEditingId(th.id);
    setStep(0);
    setWizardOpen(true);
  };

  const canNext = step === 0 ? Boolean(wSymbol) : step === 1 ? wWhy.trim().length >= 10 : wChange.trim().length >= 10;
  const next = () => { if (canNext && step < 2) setStep(step + 1); };
  const back = () => { if (step > 0) setStep(step - 1); };

  const save = () => {
    const st = stockFor(wSymbol);
    if (!st || !wWhy.trim() || !wChange.trim()) return;
    if (editingId) {
      props.setTheses(props.theses.map((th) => th.id === editingId ? { ...th, symbol: st.symbol, name: st.name, why: wWhy.trim(), changeMyMind: wChange.trim(), updated: today() } : th));
    } else {
      const th: Thesis = {
        id: `th-${Date.now()}`, symbol: st.symbol, name: st.name,
        why: wWhy.trim(), changeMyMind: wChange.trim(),
        created: today(), updated: today(),
        priceAtCreation: st.price, scoreAtCreation: st.score, status: "on-track",
      };
      props.setTheses([th, ...props.theses]);
    }
    setWizardOpen(false);
    props.pushToast(t("thesisSaved"));
  };

  const setStatus = (id: string, status: Thesis["status"]) => {
    props.setTheses(props.theses.map((th) => th.id === id ? { ...th, status, updated: today() } : th));
  };

  const remove = (id: string) => {
    if (!window.confirm(t("thesisDeleteConfirm"))) return;
    props.setTheses(props.theses.filter((th) => th.id !== id));
  };

  const reviewCount = props.theses.filter((th) => {
    const check = evaluateThesis(th, stockFor(th.symbol));
    return th.status !== "broken" && check.status === "review";
  }).length;

  return (
    <div>
      <h1 className="h4">{t("thesisTitle")}</h1>
      <p className="text-secondary">{t("thesisIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />
      {reviewCount > 0 && (
        <div className="alert alert-warning" role="alert" data-testid="thesis-review-nudge">
          {reviewCount} {t("thesisReview").toLowerCase()} — {t("thesisNudges")}.
        </div>
      )}

      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("thesisHowTitle")}</div>
        <div className="card-body">
          <div className="row g-2">
            {[t("thesisHow1"), t("thesisHow2"), t("thesisHow3")].map((s, i) => (
              <div className="col-md-4" key={i}>
                <div className={`wizard-step-bg-${i + 1} rounded p-3 h-100`}>
                  <div className="fw-bold mb-1">Step {i + 1}</div>
                  <div className="small">{s}</div>
                </div>
              </div>
            ))}
          </div>
          <p className="small text-secondary mt-2 mb-0">{t("thesisSwipeHint")}</p>
        </div>
      </div>

      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("thesisExampleTitle")}</div>
        <div className="card-body small">
          <p className="mb-1"><strong>{t("thesisWhyLabel")}:</strong> {t("thesisExampleWhy")}</p>
          <p className="mb-1"><strong>{t("thesisChangeLabel")}:</strong> {t("thesisExampleChange")}</p>
          <p className="text-secondary mb-0">{t("thesisExampleNote")}</p>
        </div>
      </div>

      <button className="btn btn-primary mb-3" onClick={openNew}>{t("thesisAdd")}</button>

      {wizardOpen && (
        <div className="card mb-3" data-testid="thesis-wizard">
          <div className={`wizard-step-bg-${step + 1} card-header`}>
            <div className="d-flex justify-content-between align-items-center">
              <span className="fw-semibold">{t(step === 0 ? "thesisStep1" : step === 1 ? "thesisStep2" : "thesisStep3")}</span>
              <span className="small">{step + 1} / 3</span>
            </div>
            <div className="progress mt-2" style={{ height: 6 }}>
              <div className="progress-bar bg-success" style={{ width: `${((step + 1) / 3) * 100}%` }} />
            </div>
          </div>
          <div
            className="card-body wizard-swipe"
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchX.current == null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              touchX.current = null;
              if (dx < -50) next();
              else if (dx > 50) back();
            }}
          >
            {step === 0 && (
              <div>
                <label className="form-label" htmlFor="th-symbol">{t("thesisPickStock")}</label>
                <select id="th-symbol" className="form-select" style={{ maxWidth: 360 }} value={wSymbol} onChange={(e) => setWSymbol(e.target.value)}>
                  {props.paper.positions.length > 0 && (
                    <optgroup label={t("openPositions")}>
                      {props.paper.positions.map((p) => (<option key={p.symbol} value={p.symbol}>{p.symbol} — {p.name}</option>))}
                    </optgroup>
                  )}
                  <optgroup label={t("all")}>
                    {props.stocks.map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>))}
                  </optgroup>
                </select>
                {(() => {
                  const st = stockFor(wSymbol);
                  return st ? (
                    <p className="small text-secondary mt-2 mb-0">
                      {st.name} · {inr(st.price)} · {t("score")} {st.score}/100 · {st.sector}
                    </p>
                  ) : null;
                })()}
              </div>
            )}
            {step === 1 && (
              <div>
                <label className="form-label" htmlFor="th-why">{t("thesisWhyLabel")}</label>
                <textarea id="th-why" className="form-control" rows={4} value={wWhy} onChange={(e) => setWWhy(e.target.value)} placeholder={t("thesisWhyHint")} />
                <p className="small text-secondary mt-1 mb-0">{t("thesisWhyHint")}</p>
              </div>
            )}
            {step === 2 && (
              <div>
                <label className="form-label" htmlFor="th-change">{t("thesisChangeLabel")}</label>
                <textarea id="th-change" className="form-control" rows={4} value={wChange} onChange={(e) => setWChange(e.target.value)} placeholder={t("thesisChangeHint")} />
                <p className="small text-secondary mt-1 mb-0">{t("thesisChangeHint")}</p>
              </div>
            )}
            <div className="d-flex gap-2 mt-3">
              {step > 0 && <button className="btn btn-outline-secondary" onClick={back}>{t("thesisBack")}</button>}
              {step < 2 && <button className="btn btn-primary" onClick={next} disabled={!canNext}>{t("thesisNext")}</button>}
              {step === 2 && <button className="btn btn-success" onClick={save} disabled={!canNext}>{t("thesisSave")}</button>}
              <button className="btn btn-outline-secondary ms-auto" onClick={() => setWizardOpen(false)}>{t("cancel")}</button>
            </div>
          </div>
        </div>
      )}

      {props.theses.length === 0 && !wizardOpen && <div className="alert alert-info">{t("thesisEmpty")}</div>}
      <div className="row g-3">
        {props.theses.map((th) => {
          const st = stockFor(th.symbol);
          const check = evaluateThesis(th, st);
          const shownStatus = th.status === "broken" ? "broken" : check.status;
          return (
            <div className="col-md-6" key={th.id}>
              <div className={`card h-100 ${shownStatus === "review" ? "border-warning" : shownStatus === "broken" ? "border-danger" : "border-success"}`}>
                <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
                  <span className="fw-semibold">{th.symbol} — {th.name}</span>
                  <span className={`badge ${shownStatus === "on-track" ? "bg-success" : shownStatus === "review" ? "bg-warning text-dark" : "bg-danger"}`}>
                    {t(shownStatus === "on-track" ? "thesisOnTrack" : shownStatus === "review" ? "thesisReview" : "thesisBroken")}
                  </span>
                </div>
                <div className="card-body">
                  <p className="small mb-1"><strong>{t("thesisWhyLabel")}:</strong> {th.why}</p>
                  <p className="small mb-2"><strong>{t("thesisChangeLabel")}:</strong> {th.changeMyMind}</p>
                  <p className="small text-secondary mb-2">
                    {t("thesisCreated")} {th.created} · {t("thesisPriceAt")} {inr(th.priceAtCreation)} · {t("thesisScoreAt")} {th.scoreAtCreation}/100
                    {st ? ` · ${t("price")}: ${inr(st.price)} · ${t("score")} ${st.score}/100` : ""}
                    {check.priceChangePct != null ? ` · ${check.priceChangePct >= 0 ? "+" : ""}${check.priceChangePct}%` : ""}
                  </p>
                  {th.status !== "broken" && check.nudges.length > 0 && (
                    <div className="alert alert-warning py-2 small mb-2">
                      <strong>{t("thesisNudges")}:</strong>
                      <ul className="mb-0 ps-3">
                        {check.nudges.map((n, i) => (<li key={i}>{n}</li>))}
                      </ul>
                    </div>
                  )}
                  {th.status !== "broken" && check.nudges.length === 0 && (
                    <p className="small text-success mb-2">{thesisStatusLine(check)}</p>
                  )}
                  <div className="d-flex gap-2 flex-wrap">
                    {st && <button className="btn btn-sm btn-outline-primary" onClick={() => props.onSelect(st)}>{t("viewAll")}</button>}
                    {th.status !== "broken"
                      ? <button className="btn btn-sm btn-outline-danger" onClick={() => setStatus(th.id, "broken")}>{t("thesisMarkBroken")}</button>
                      : <button className="btn btn-sm btn-outline-success" onClick={() => setStatus(th.id, "on-track")}>{t("thesisMarkOnTrack")}</button>}
                    <button className="btn btn-sm btn-outline-secondary" onClick={() => openEdit(th)}>{t("thesisEdit")}</button>
                    <button className="btn btn-sm btn-outline-danger" onClick={() => remove(th.id)}>{t("thesisDelete")}</button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Portfolio Health Monitor ---------------- */

function phealthVerdictKey(v: string): string {
  return v === "strengthened" ? "phealthVerdictStrengthened" : v === "holding" ? "phealthVerdictHolding" : v === "weakened" ? "phealthVerdictWeakened" : "phealthVerdictUnknown";
}

function PortfolioHealthView(props: {
  t: (k: string) => string;
  paper: PaperState;
  stocks: Stock[];
  theses: Thesis[];
  loading: boolean;
  onSelect: (s: Stock) => void;
  onOpenPaper: () => void;
  onOpenThesis: () => void;
}) {
  const { t } = props;
  const [funds, setFunds] = useState<Map<string, Fundamentals | null>>(new Map());
  const [fundsLoading, setFundsLoading] = useState(false);
  const symKey = props.paper.positions.map((p) => p.symbol).join(",");

  // Fundamentals load on demand for the holdings only — the same
  // Screener.in fetch Compare uses, client-cached 15 min. A holding
  // whose fetch fails gets a price-only health read and a stated gap,
  // never a guessed fundamental.
  useEffect(() => {
    if (!symKey) return;
    let alive = true;
    setFundsLoading(true);
    const syms = symKey.split(",");
    Promise.all(syms.map(async (sym) => {
      const st = props.stocks.find((s) => s.symbol === sym);
      if (!st) return [sym, null] as const;
      const f = await fetchFundamentalsCached(st.yahoo, st.name);
      return [sym, f] as const;
    })).then((entries) => {
      if (!alive) return;
      setFunds(new Map(entries));
      setFundsLoading(false);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symKey, props.stocks.length]);

  const report: PortfolioHealthReport = useMemo(
    () => monitorPortfolioHealth(props.paper, props.stocks, props.theses, funds),
    [props.paper, props.stocks, props.theses, funds],
  );

  return (
    <div>
      <h1 className="h4">{t("phealthTitle")}</h1>
      <p className="text-secondary">{t("phealthIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />
      {report.empty ? (
        <div>
          <div className="alert alert-info">{t("phealthEmpty")}</div>
          <p className="small text-secondary">{t("phealthEmptyHint")}</p>
          <button className="btn btn-sm btn-outline-primary" onClick={props.onOpenPaper}>{t("phealthViewPaper")}</button>
        </div>
      ) : (
        <div data-testid="portfolio-health">
          <div className="ds-card p-3 mb-3">
            <div className="d-flex justify-content-between flex-wrap gap-3 align-items-start">
              <div className="flex-grow-1" style={{ minWidth: 220 }}>
                <h2 className="ds-card-title">{t("phealthSummary")}</h2>
                <p className="small mb-0 mt-1">{portfolioHealthLine(report)}</p>
              </div>
              {report.holdings.length > 0 && (() => {
                const healthy = report.holdings.filter((h) => h.verdict === "strengthened" || h.verdict === "holding").length;
                const share = Math.round((healthy / report.holdings.length) * 100);
                return (
                  <AnimatedCircularProgress
                    value={share}
                    size={104}
                    label={`${share}%`}
                    caption={`${healthy}/${report.holdings.length} ${t("riskHoldings")}`}
                  />
                );
              })()}
              <span className={`badge ${report.allLive ? "bg-success" : "bg-warning text-dark"}`}>
                {report.allLive ? `${report.holdings.length} live` : "Some holdings without live data"}
              </span>
            </div>
            <div className="row g-3 mt-2">
              {[
                { label: t("riskTotalValue"), value: report.totalValue, format: (n: number) => inr0(n) },
                { label: t("riskInvested"), value: report.investedValue, format: (n: number) => inr0(n) },
                { label: t("riskCash"), value: report.cash, format: (n: number) => `${inr0(n)} (${report.cashPct.toFixed(0)}%)` },
                { label: t("riskHoldings"), value: report.holdings.length, format: (n: number) => String(Math.round(n)) },
              ].map((c) => (
                <div className="col-6 col-lg-3" key={c.label}>
                  <KpiCard label={c.label} value={c.value} format={c.format} />
                </div>
              ))}
            </div>
            <p className="small text-secondary mt-2 mb-0">
              {t("riskHigh")}: {report.risk.highCount} · {t("riskMedium")}: {report.risk.mediumCount} · {t("riskLow")}: {report.risk.lowCount}
              {report.weightedAtrPct != null ? ` · Holdings move ~${report.weightedAtrPct}% a day on average` : ""}
              {report.downtrendCount ? ` · ${report.downtrendCount} in a downtrend` : ""}
              {fundsLoading ? ` · ${t("phealthFundLoading")}` : ""}
            </p>
          </div>

          <div className="ds-card p-3 mb-3">
            <h2 className="ds-card-title">{t("phealthConcentration")}</h2>
            <div className="mt-2">
              {report.topHolding && (
                <p className="small mb-1">{t("phealthTopHolding")}: <strong>{report.topHolding.symbol}</strong> — {report.topHolding.pct.toFixed(0)}% {t("phealthOfTotal")}.</p>
              )}
              {report.topSector && (
                <p className="small mb-2">{t("phealthTopSector")}: <strong>{report.topSector.sector}</strong> — {report.topSector.pct.toFixed(0)}% {t("phealthSectorShare")}.</p>
              )}
              <div className="table-responsive">
                <table className="table table-sm mb-0">
                  <thead><tr><th>{t("navSectors")}</th><th className="text-end">Value</th><th className="text-end">Share</th><th>Holdings</th></tr></thead>
                  <tbody>
                    {report.sectors.map((s) => (
                      <tr key={s.sector}>
                        <td className="fw-semibold">{s.sector}</td>
                        <td className="text-end">{inr0(s.value)}</td>
                        <td className="text-end" style={{ minWidth: 110 }}>
                          <span className="ds-bar-value">{s.pctOfInvested.toFixed(0)}%</span>
                          <FillBar ratio={s.pctOfInvested / 100} label={`${s.sector}: ${s.pctOfInvested.toFixed(0)}% of invested`} />
                        </td>
                        <td>{s.symbols.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.missingFundamentals.length > 0 && (
                <p className="small text-secondary mb-0 mt-2">{t("phealthMissingFund")}: {report.missingFundamentals.join(", ")} — health reads for these are price-only until fundamentals load.</p>
              )}
            </div>
          </div>

          <h2 className="h5">{t("phealthHoldingsTitle")}</h2>
          {report.holdings.map((h: HoldingHealth) => {
            const st = props.stocks.find((x) => x.symbol === h.symbol);
            return (
              <div className="ds-card p-3 mb-3" key={h.symbol} data-testid={`holding-health-${h.symbol}`}>
                  <div className="d-flex justify-content-between flex-wrap gap-2 align-items-start">
                    <div>
                      <h3 className="h6 mb-0">
                        {st ? <button className="btn btn-link p-0 h6 mb-0" onClick={() => props.onSelect(st)}>{h.symbol} — {h.name}</button> : `${h.symbol} — ${h.name}`}
                      </h3>
                      <div className="small text-secondary">
                        {h.sector} · {h.qty} @ {inr(h.avgPrice)} · {h.live ? `${inr(h.price)} (${h.pnlPct != null ? `${h.pnlPct >= 0 ? "+" : ""}${h.pnlPct}%` : "—"})` : "no live price"}
                        {h.score != null ? ` · ${t("score")} ${h.score}/100` : ""}
                        {h.health?.overallScore != null ? ` · Health ${h.health.overallScore}/100` : ""}
                      </div>
                    </div>
                    <StatusPill variant={h.verdict === "strengthened" ? "success" : h.verdict === "holding" ? "info" : h.verdict === "weakened" ? "danger" : "neutral"}>{t(phealthVerdictKey(h.verdict))}</StatusPill>
                  </div>
                  <p className="small mt-2 mb-1"><strong>{h.verdictLine}</strong></p>
                  <p className="small text-secondary mb-1">{t("phealthThesisLine")}: {h.thesis && h.thesisCheck ? thesisStatusLine(h.thesisCheck) : h.thesis ? "Written — no live data to check it against." : "—"}</p>
                  <h4 className="h6 mt-2 mb-1">{t("phealthWhatChanged")}</h4>
                  <ul className="small mb-2 ps-3">{h.changes.map((c, i) => (<li key={i}>{c}</li>))}</ul>
                  {h.riskFlags.length > 0 && (
                    <div className="mb-2">
                      <h4 className="h6 mb-1">{t("phealthRiskFlags")}</h4>
                      <ul className="small mb-0 ps-3">{h.riskFlags.map((f) => (<li key={f.id}><strong>{f.title}</strong> — {f.detail}</li>))}</ul>
                    </div>
                  )}
                  {h.dataGaps.length > 0 && (
                    <div>
                      <h4 className="h6 mb-1">{t("phealthGaps")}</h4>
                      <ul className="small text-secondary mb-0 ps-3">{h.dataGaps.map((g, i) => (<li key={i}>{g}</li>))}</ul>
                    </div>
                  )}
                  {!h.thesis && h.live && (
                    <button className="btn btn-sm btn-outline-primary mt-2" onClick={props.onOpenThesis}>{t("phealthWriteThesis")}</button>
                  )}
              </div>
            );
          })}
          {props.loading && <div className="alert alert-info">{t("loading")}</div>}
        </div>
      )}
    </div>
  );
}

/* ---------------- Results Intelligence ---------------- */

function resultsVerdictKey(v: string | null): string {
  return v === "stronger" ? "resultsVerdictStronger" : v === "mixed" ? "resultsVerdictMixed" : v === "weaker" ? "resultsVerdictWeaker" : "resultsVerdictUnknown";
}

function ResultsView(props: {
  t: (k: string) => string;
  stocks: Stock[];
  symbol: string;
  onSymbolChange: (sym: string) => void;
  loading: boolean;
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const stock = props.stocks.find((s) => s.symbol === props.symbol) ?? props.stocks[0] ?? null;
  const [fund, setFund] = useState<Fundamentals | null>(null);
  const [fundLoading, setFundLoading] = useState(false);
  const [fundTried, setFundTried] = useState(false);
  const [checkedTick, setCheckedTick] = useState(0);

  // Fundamentals load on demand for the picked stock only — the same
  // Screener.in fetch Compare uses, client-cached 15 min. The
  // quarterly table rides on that same fetch; when it is missing the
  // analysis says so instead of summarising numbers it does not have.
  useEffect(() => {
    if (!stock) return;
    let alive = true;
    setFund(null);
    setFundTried(false);
    setFundLoading(true);
    fetchFundamentalsCached(stock.yahoo, stock.name).then((f) => {
      if (!alive) return;
      setFund(f);
      setFundTried(true);
      setFundLoading(false);
      setCheckedTick((v) => v + 1);
    });
    return () => { alive = false; };
  }, [stock?.symbol]); // eslint-disable-line react-hooks/exhaustive-deps

  const analysis: ResultsAnalysis | null = useMemo(
    () => (stock ? analyzeResults(fund) : null),
    [stock, fund],
  );
  // QoQ bridge (pilot, presentation only): the previous-quarter net
  // profit comes straight from the Screener quarterly table
  // (fund.quarterly.prevQuarter.netProfitCr) — never back-derived
  // from the QoQ percentage, which is rounded to 1 decimal and
  // lands ₹1 cr off the real figure (QA B1). If the real previous
  // quarter is missing, the bridge hides instead of guessing.
  const profitBridge = useMemo(() => {
    if (!analysis?.available) return null;
    const m = analysis.metrics.find((x) => x.id === "profit");
    if (!m || m.qoq == null) return null;
    const prevNum = fund?.quarterly?.prevQuarter?.netProfitCr;
    if (prevNum == null) return null;
    return {
      prevText: `₹${Math.round(prevNum).toLocaleString("en-IN")} cr`,
      latestText: m.latest,
      changePct: m.qoq,
    };
  }, [analysis, fund]);
  const checked = useMemo(
    () => listCachedFundamentals().filter((f) => f.quarterly),
    [checkedTick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div>
      <h1 className="h4">{t("resultsTitle")}</h1>
      <p className="text-secondary">{t("resultsIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />
      <div className="card mb-3">
        <div className="card-body d-flex gap-2 flex-wrap align-items-end">
          <div>
            <label className="form-label" htmlFor="results-pick">{t("resultsPick")}</label>
            <select id="results-pick" className="form-select" style={{ minWidth: 260, minHeight: 44 }} value={props.symbol} onChange={(e) => props.onSymbolChange(e.target.value)} data-testid="results-symbol-picker">
              {!props.stocks.some((s) => s.symbol === props.symbol) && (
                <option value={props.symbol}>{props.symbol} — {findUniverse(props.symbol)?.name ?? props.symbol}</option>
              )}
              {props.stocks.map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>))}
            </select>
          </div>
          <span className="small text-secondary">{t("resultsPickHint")}</span>
        </div>
      </div>
      {props.loading && !stock && <div className="alert alert-info">{t("loading")}</div>}
      {!stock && !props.loading && <div className="alert alert-info">{t("resultsUnavailable")}</div>}
      {fundLoading && (
        <div className="ds-card p-3 mb-3" aria-busy="true">
          <Skeleton style={{ width: "55%", height: 22 }} label={t("resultsLoading")} />
          <Skeleton className="mt-2" style={{ width: "90%", height: 14 }} />
          <Skeleton className="mt-2" style={{ width: "70%", height: 14 }} />
          <p className="small text-secondary mt-2 mb-0">{t("resultsLoading")}</p>
        </div>
      )}
      {stock && analysis && fundTried && !fundLoading && (
        <div data-testid="results-intelligence">
          {!analysis.available ? (
            <div>
              <div className="alert alert-warning">{analysis.verdictLine}</div>
              {analysis.dataGaps.length > 0 && (
                <div className="card mb-3">
                  <div className="card-header fw-semibold">{t("resultsGaps")}</div>
                  <div className="card-body">
                    <ul className="small mb-0 ps-3">{analysis.dataGaps.map((g, i) => (<li key={i}>{g}</li>))}</ul>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div>
              <div className="ds-card p-3 mb-3">
                <div className="d-flex justify-content-between flex-wrap gap-2 align-items-start">
                  <div>
                    <h2 className="ds-card-title">{analysis.symbol} — {stock.name}</h2>
                    <div className="small text-secondary">
                      Latest quarter {analysis.latestLabel}
                      {analysis.prevLabel ? ` · previous ${analysis.prevLabel}` : ""}
                      {analysis.yearAgoLabel ? ` · year ago ${analysis.yearAgoLabel}` : ""}
                    </div>
                  </div>
                  <StatusPill variant={analysis.verdict === "stronger" ? "success" : analysis.verdict === "mixed" ? "warning" : analysis.verdict === "weaker" ? "danger" : "neutral"}>{t(resultsVerdictKey(analysis.verdict))}</StatusPill>
                </div>
                <p className="small mt-2 mb-0"><strong>{analysis.verdictLine}</strong></p>
                <p className="small text-secondary mt-2 mb-0">
                  {t("resultsAsOf")} {analysis.fetchedAt ? fmtIst(analysis.fetchedAt) : "—"} · {t("source")}: {analysis.source} (standalone figures)
                </p>
              </div>
              {profitBridge && analysis.prevLabel && (
                <div className="ds-card p-3 mb-3">
                  <h3 className="ds-card-title">{t("resultsBridge")}</h3>
                  <div className="mt-3">
                    <QoQBridge
                      prevLabel={analysis.prevLabel}
                      latestLabel={analysis.latestLabel}
                      prevText={profitBridge.prevText}
                      latestText={profitBridge.latestText}
                      changePct={profitBridge.changePct}
                      changeLabel={t("resultsTableQoQ")}
                    />
                  </div>
                  <p className="ds-asof mt-3 mb-0">{t("resultsTableQoQ")}</p>
                </div>
              )}
              <DataTable
                title={t("resultsTableLatest")}
                asOf={`${t("resultsAsOf")} ${analysis.fetchedAt ? fmtIst(analysis.fetchedAt) : "—"} · ${t("source")}: ${analysis.source}`}
              >
                <div className="table-responsive">
                  <table className="table table-sm mb-0">
                    <thead><tr><th>{t("resultsTableMetric")}</th><th className="text-end">{analysis.latestLabel}</th><th className="text-end">{t("resultsTableQoQ")}</th><th className="text-end">{t("resultsTableYoY")}</th></tr></thead>
                    <tbody>
                      {analysis.metrics.map((m) => (
                        <tr key={m.id}>
                          <td className="fw-semibold">{m.label}</td>
                          <td className="text-end text-nowrap">{m.latest}</td>
                          <td className="text-end text-nowrap">{m.qoq != null ? `${m.qoq > 0 ? "+" : ""}${m.qoq}${m.id === "opm" ? " pp" : "%"}` : "—"}</td>
                          <td className="text-end text-nowrap">{m.yoy != null ? `${m.yoy > 0 ? "+" : ""}${m.yoy}${m.id === "opm" ? " pp" : "%"}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </DataTable>
              <div className="row g-3 mb-3">
                <div className="col-md-4">
                  <div className="ds-card p-3 h-100">
                    <div className="ds-card-title text-success">{t("resultsImproved")}</div>
                    <div className="mt-2">
                      {analysis.improved.length ? (
                        <ul className="small mb-0 ps-3">{analysis.improved.map((s, i) => (<li key={i}>{s}</li>))}</ul>
                      ) : <p className="small text-secondary mb-0">—</p>}
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="ds-card p-3 h-100">
                    <div className="ds-card-title text-danger">{t("resultsDeteriorated")}</div>
                    <div className="mt-2">
                      {analysis.deteriorated.length ? (
                        <ul className="small mb-0 ps-3">{analysis.deteriorated.map((s, i) => (<li key={i}>{s}</li>))}</ul>
                      ) : <p className="small text-secondary mb-0">—</p>}
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="ds-card p-3 h-100">
                    <div className="ds-card-title">{t("resultsFlat")}</div>
                    <div className="mt-2">
                      {analysis.flat.length ? (
                        <ul className="small mb-0 ps-3">{analysis.flat.map((s, i) => (<li key={i}>{s}</li>))}</ul>
                      ) : <p className="small text-secondary mb-0">—</p>}
                    </div>
                  </div>
                </div>
              </div>
              <div className="alert alert-info small">{t("resultsExpectations")}: {analysis.expectationsNote}</div>
              {analysis.watchItems.length > 0 && (
                <div className="ds-card p-3 mb-3">
                  <div className="ds-card-title text-warning">{t("resultsWatch")}</div>
                  <ul className="small mb-0 ps-3 mt-2">{analysis.watchItems.map((w, i) => (<li key={i}>{w}</li>))}</ul>
                </div>
              )}
              {analysis.dataGaps.length > 0 && (
                <div className="ds-card p-3 mb-3">
                  <div className="ds-card-title">{t("resultsGaps")}</div>
                  <ul className="small mb-0 ps-3 mt-2">{analysis.dataGaps.map((g, i) => (<li key={i}>{g}</li>))}</ul>
                </div>
              )}
              <button className="btn btn-sm btn-outline-primary" onClick={() => props.onSelect(stock)}>{t("viewAll")}</button>
            </div>
          )}
        </div>
      )}
      {checked.length > 0 && (
        <div className="card mt-3">
          <div className="card-header fw-semibold">{t("resultsCheckedSession")}</div>
          <div className="card-body">
            {checked.map((f) => (
              <button key={f.symbol} className="btn btn-sm btn-outline-secondary me-2 mb-2" onClick={() => props.onSymbolChange(f.symbol)}>
                {f.symbol} · {f.quarterly!.latest.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Watchlists & Alerts (Phase 3) ---------------- */

const ALERT_KINDS: { id: AlertKind; labelKey: string }[] = [
  { id: "priceAbove", labelKey: "alertKindPriceAbove" },
  { id: "priceBelow", labelKey: "alertKindPriceBelow" },
  { id: "scoreAbove", labelKey: "alertKindScoreAbove" },
  { id: "scoreBelow", labelKey: "alertKindScoreBelow" },
  { id: "scoreDrop", labelKey: "alertKindScoreDrop" },
  { id: "rsiAbove", labelKey: "alertKindRsiAbove" },
  { id: "rsiBelow", labelKey: "alertKindRsiBelow" },
];

function WatchlistsView(props: {
  t: (k: string) => string;
  stocks: Stock[];
  watchlists: Watchlist[];
  setWatchlists: (w: Watchlist[]) => void;
  alertRules: AlertRule[];
  setAlertRules: (r: AlertRule[]) => void;
  firedAlerts: FiredAlert[];
  setFiredAlerts: (f: FiredAlert[]) => void;
  pushToast: (m: string) => void;
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const [activeId, setActiveId] = useState(props.watchlists[0]?.id ?? "");
  const [newName, setNewName] = useState("");
  const [addSymbol, setAddSymbol] = useState("");
  const [ruleSymbol, setRuleSymbol] = useState("");
  const [ruleKind, setRuleKind] = useState<AlertKind>("priceBelow");
  const [ruleThreshold, setRuleThreshold] = useState(0);

  // Keep the active watchlist valid when lists change (create/delete).
  // Adjusted during render (React's recommended pattern for state that
  // follows a prop) instead of in an effect, so no committed render
  // ever shows a deleted list as active.
  const [prevWatchlists, setPrevWatchlists] = useState(props.watchlists);
  if (prevWatchlists !== props.watchlists) {
    setPrevWatchlists(props.watchlists);
    if (!props.watchlists.length) setActiveId("");
    else if (!props.watchlists.some((w) => w.id === activeId)) setActiveId(props.watchlists[0].id);
  }

  const active = props.watchlists.find((w) => w.id === activeId) ?? props.watchlists[0] ?? null;
  const today = () => new Date().toISOString().slice(0, 10);

  const createWatchlist = () => {
    const name = newName.trim();
    if (!name) return;
    const wl: Watchlist = { id: `wl-${Date.now()}`, name, symbols: [], created: today() };
    props.setWatchlists([...props.watchlists, wl]);
    setActiveId(wl.id);
    setNewName("");
  };

  const deleteWatchlist = (id: string) => {
    if (!window.confirm(t("wlDeleteConfirm"))) return;
    props.setWatchlists(props.watchlists.filter((w) => w.id !== id));
    // Rules on symbols only in this list stay — they are per-symbol,
    // not per-list, so deleting a list never deletes an alert.
  };

  const addToWatchlist = () => {
    const sym = addSymbol.trim().toUpperCase();
    if (!active || !sym) return;
    if (active.symbols.includes(sym)) return;
    props.setWatchlists(props.watchlists.map((w) => w.id === active.id ? { ...w, symbols: [...w.symbols, sym] } : w));
    setAddSymbol("");
  };

  const removeFromWatchlist = (sym: string) => {
    if (!active) return;
    props.setWatchlists(props.watchlists.map((w) => w.id === active.id ? { ...w, symbols: w.symbols.filter((s) => s !== sym) } : w));
  };

  const createRule = () => {
    const sym = (ruleSymbol || active?.symbols[0] || "").trim().toUpperCase();
    if (!sym || ruleThreshold <= 0) return;
    const stock = props.stocks.find((s) => s.symbol === sym) ?? null;
    const rule: AlertRule = {
      id: `ar-${Date.now()}`, symbol: sym, kind: ruleKind, threshold: ruleThreshold,
      baseline: ruleKind === "scoreDrop" && stock ? stock.score : undefined,
      created: today(), enabled: true,
    };
    props.setAlertRules([...props.alertRules, rule]);
    setRuleThreshold(0);
    props.pushToast(t("alertCreate"));
  };

  const toggleRule = (id: string) => {
    props.setAlertRules(props.alertRules.map((r) => r.id === id ? { ...r, enabled: !r.enabled } : r));
  };

  const deleteRule = (id: string) => {
    props.setAlertRules(props.alertRules.filter((r) => r.id !== id));
    props.setFiredAlerts(props.firedAlerts.filter((f) => f.ruleId !== id));
  };

  const unread = props.firedAlerts.filter((f) => !f.read).length;

  return (
    <div>
      <h1 className="h4">{t("wlTitle")}</h1>
      <p className="text-secondary">{t("wlIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />

      <div className="card mb-3">
        <div className="card-body d-flex gap-2 flex-wrap align-items-end">
          <div>
            <label className="form-label" htmlFor="wl-name">{t("wlName")}</label>
            <input id="wl-name" className="form-control" style={{ maxWidth: 300 }} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={t("wlNamePlaceholder")} onKeyDown={(e) => { if (e.key === "Enter") createWatchlist(); }} />
          </div>
          <button className="btn btn-primary" onClick={createWatchlist} disabled={!newName.trim()}>{t("wlCreate")}</button>
        </div>
        {props.watchlists.length > 0 && (
          <div className="card-footer d-flex gap-2 flex-wrap align-items-center">
            <span className="small fw-semibold">{t("wlSelectWatchlist")}:</span>
            {props.watchlists.map((w) => (
              <button key={w.id} className={`btn btn-sm ${active?.id === w.id ? "btn-success" : "btn-outline-secondary"}`} onClick={() => setActiveId(w.id)}>
                {w.name} ({w.symbols.length})
              </button>
            ))}
            {active && props.watchlists.length > 1 && (
              <button className="btn btn-sm btn-outline-danger ms-auto" onClick={() => deleteWatchlist(active.id)}>{t("wlDelete")}</button>
            )}
          </div>
        )}
      </div>

      {props.watchlists.length === 0 && <div className="alert alert-info">{t("wlNoWatchlists")}</div>}
      {active && (
        <div className="card mb-3" data-testid="watchlist-active">
          <div className="card-header fw-semibold">{active.name} · {t("wlSymbols")}: {active.symbols.length}</div>
          <div className="card-body">
            <div className="d-flex gap-2 flex-wrap align-items-end mb-3">
              <div>
                <label className="form-label" htmlFor="wl-add">{t("wlAddSymbol")}</label>
                <select id="wl-add" className="form-select" style={{ minWidth: 240 }} value={addSymbol} onChange={(e) => setAddSymbol(e.target.value)}>
                  <option value="">{t("symbol")}</option>
                  {props.stocks.filter((s) => !active.symbols.includes(s.symbol)).map((s) => (
                    <option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name} ({inr(s.price)})</option>
                  ))}
                </select>
              </div>
              <button className="btn btn-primary" onClick={addToWatchlist} disabled={!addSymbol}>{t("wlAdd")}</button>
            </div>
            {active.symbols.length === 0 ? (
              <p className="small text-secondary mb-0">{t("wlEmpty")}</p>
            ) : (
              <div className="table-responsive">
                <table className="table table-sm table-hover mb-0 table-mobile-compact">
                  <thead><tr><th>{t("symbol")}</th><th className="text-end">{t("price")}</th><th className="text-end">{t("change")}</th><th className="text-end d-none d-md-table-cell">{t("score")}</th><th>{t("zone")}</th><th className="text-end d-none d-md-table-cell">{t("rsi")}</th><th /></tr></thead>
                  <tbody>
                    {active.symbols.map((sym) => {
                      const st = props.stocks.find((x) => x.symbol === sym);
                      return (
                        <tr key={sym} style={{ cursor: st ? "pointer" : undefined }} onClick={() => { if (st) props.onSelect(st); }}>
                          <td className="fw-semibold">{sym}{st ? <span className="text-secondary fw-normal small"> — {st.name}</span> : ""}</td>
                          <td className="text-end">{st ? inr(st.price) : "—"}</td>
                          <td className={`text-end ${st && st.changePct >= 0 ? "text-success" : "text-danger"}`}>{st ? pct(st.changePct) : "—"}</td>
                          <td className="text-end d-none d-md-table-cell">{st ? `${st.score}/100` : "—"}</td>
                          <td>{st ? <span className={`badge ${st.zone === "demand" ? "bg-success" : st.zone === "supply" ? "bg-danger" : "bg-secondary"}`}><span className="d-md-none">{t(st.zone === "demand" ? "zoneDemandShort" : st.zone === "supply" ? "zoneSupplyShort" : "zone")}</span><span className="d-none d-md-inline">{t(st.zone === "demand" ? "demandZone" : st.zone === "supply" ? "supplyZone" : "zone")}</span></span> : "—"}</td>
                          <td className="text-end d-none d-md-table-cell">{st ? st.rsi : "—"}</td>
                          <td><button className="btn btn-sm btn-outline-danger" onClick={(e) => { e.stopPropagation(); removeFromWatchlist(sym); }}>{t("delete")}</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card mb-3" data-testid="alert-rules">
        <div className="card-header fw-semibold">{t("alertTitle")}</div>
        <div className="card-body">
          <p className="small text-secondary">{t("alertIntro")}</p>
          <div className="d-flex gap-2 flex-wrap align-items-end mb-2">
            <div>
              <label className="form-label" htmlFor="al-symbol">{t("alertSymbol")}</label>
              <select id="al-symbol" className="form-select" value={ruleSymbol} onChange={(e) => setRuleSymbol(e.target.value)}>
                <option value="">{t("symbol")}</option>
                {props.stocks.map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>))}
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="al-kind">{t("alertKind")}</label>
              <select id="al-kind" className="form-select" value={ruleKind} onChange={(e) => setRuleKind(e.target.value as AlertKind)}>
                {ALERT_KINDS.map((k) => (<option key={k.id} value={k.id}>{t(k.labelKey)}</option>))}
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="al-threshold">{t("alertThreshold")}</label>
              <input id="al-threshold" type="number" className="form-control" style={{ maxWidth: 140 }} value={ruleThreshold || ""} onChange={(e) => setRuleThreshold(Number(e.target.value))} placeholder={ruleKind.startsWith("price") ? "1500" : ruleKind === "scoreDrop" ? "15" : "70"} />
            </div>
            <button className="btn btn-primary" onClick={createRule} disabled={ruleThreshold <= 0}>{t("alertCreate")}</button>
          </div>
          {ruleKind === "scoreDrop" && <p className="small text-secondary mb-2">{t("alertScoreDropHint")}</p>}
          {props.alertRules.length === 0 ? (
            <p className="small text-secondary mb-0">{t("alertFiredEmpty")}</p>
          ) : (
            <ul className="list-unstyled mb-0">
              {props.alertRules.map((r) => {
                const st = props.stocks.find((x) => x.symbol === r.symbol) ?? null;
                const live = checkRule(r, st);
                return (
                  <li key={r.id} className="small border-bottom py-2 d-flex justify-content-between flex-wrap gap-2 align-items-center">
                    <span>
                      <span className={`badge ${r.enabled ? "bg-success" : "bg-secondary"} me-2`}>{r.enabled ? t("alertEnable") : t("alertDisable")}</span>
                      {describeRule(r)}
                      {st && live.value != null && <span className="text-secondary"> · {t("price")}: {inr(st.price)} · {t("score")}: {st.score} · RSI: {st.rsi}</span>}
                    </span>
                    <span className="d-flex gap-2">
                      <button className="btn btn-sm btn-outline-secondary" onClick={() => toggleRule(r.id)}>{r.enabled ? t("alertDisable") : t("alertEnable")}</button>
                      <button className="btn btn-sm btn-outline-danger" onClick={() => deleteRule(r.id)}>{t("alertDelete")}</button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="card mb-3" data-testid="fired-alerts">
        <div className="card-header fw-semibold d-flex justify-content-between align-items-center flex-wrap gap-2">
          <span>{t("alertFired")}{unread > 0 ? ` (${unread})` : ""}</span>
          <span className="d-flex gap-2">
            {unread > 0 && <button className="btn btn-sm btn-outline-secondary" onClick={() => props.setFiredAlerts(props.firedAlerts.map((f) => ({ ...f, read: true })))}>{t("alertMarkAllRead")}</button>}
            {props.firedAlerts.some((f) => f.read) && (
              <button className="btn btn-sm btn-outline-secondary" onClick={() => props.setFiredAlerts(props.firedAlerts.filter((f) => !f.read))}>{t("alertClearRead")}</button>
            )}
          </span>
        </div>
        <div className="card-body">
          {props.firedAlerts.length === 0 ? (
            <p className="small text-secondary mb-0">{t("alertFiredEmpty")}</p>
          ) : (
            <ul className="list-unstyled mb-0">
              {props.firedAlerts.map((f) => (
                <li key={f.id} className="small border-bottom py-2 d-flex justify-content-between flex-wrap gap-2 align-items-center">
                  <span className={f.read ? "text-secondary" : "fw-semibold"}>
                    {describeFired(f)}
                    <span className="text-secondary"> · {t("alertFiredAt")} {fmtRefreshTime(f.firedAt, "en")}</span>
                  </span>
                  {!f.read && <button className="btn btn-sm btn-outline-secondary" onClick={() => props.setFiredAlerts(props.firedAlerts.map((x) => x.id === f.id ? { ...x, read: true } : x))}>{t("alertMarkRead")}</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI Research (Phase 4) ---------------- */

function ResearchView(props: {
  t: (k: string) => string;
  lang: Lang;
  stocks: Stock[];
  symbol: string;
  onSymbolChange: (sym: string) => void;
  loading: boolean;
  sampleMode: boolean;
  theses: Thesis[];
  watchlists: Watchlist[];
  firedAlerts: FiredAlert[];
  paper: PaperState;
  onAskGenie: () => void;
  onOpenHealth: () => void;
  onOpenResults: () => void;
  onOpenRisk: () => void;
  onOpenThesis: () => void;
  onOpenWatchlists: () => void;
  onOpenCompare: () => void;
}) {
  const { t } = props;
  const wlCount = props.watchlists.reduce((a, w) => a + w.symbols.length, 0);
  const examples = ["researchExample1", "researchExample2", "researchExample3", "researchExample4", "researchExample5", "researchExample6"];
  // Symbol card first (QA M1): the pre-selected stock's analysis leads
  // the view. Exact match only — while it loads, the card shows that
  // symbol loading, never another stock's numbers.
  const stock = props.stocks.find((x) => x.symbol === props.symbol) ?? null;
  const uni = findUniverse(props.symbol);
  const symbolName = stock?.name ?? uni?.name ?? props.symbol;

  return (
    <div>
      <section className="card mb-3 border-primary" data-testid="auri-research-symbol-card" aria-label={`${props.symbol} stock analysis`}>
        <div className="card-body">
          <div className="d-flex justify-content-between flex-wrap gap-2 align-items-start">
            <div>
              <h1 className="h4 mb-1">{props.symbol} — {symbolName}</h1>
              <div className="small text-secondary">
                Stock analysis{stock ? ` · ${stock.sector} · ${stock.group}` : ""}
                {" · "}Prices delayed — free Yahoo data{props.sampleMode ? ", sample data" : ""}
                {stock ? ` · ${t("asOf")} ${stock.dataAsOf || "—"}` : ""}
              </div>
            </div>
            <div>
              <label className="form-label small mb-1" htmlFor="research-pick">Pick a stock</label>
              <select id="research-pick" className="form-select" style={{ minWidth: 240, minHeight: 44 }}
                value={props.symbol} onChange={(e) => props.onSymbolChange(e.target.value)}
                data-testid="auri-research-symbol-picker">
                {!props.stocks.some((x) => x.symbol === props.symbol) && (
                  <option value={props.symbol}>{props.symbol} — {symbolName}</option>
                )}
                {props.stocks.map((x) => (<option key={x.symbol} value={x.symbol}>{x.symbol} — {x.name}</option>))}
              </select>
            </div>
          </div>
          {!stock && (
            <div className="alert alert-info mt-3 mb-0" data-testid="auri-research-symbol-loading" aria-busy={props.loading}>
              {props.loading
                ? `Loading ${props.symbol} stock analysis… its card fills in here as soon as its data arrives.`
                : `${props.symbol} data could not be loaded from the free feed right now — pick another stock above, or ask Auri again in a moment.`}
            </div>
          )}
          {stock && (
            <div className="mt-3">
              <div className="d-flex justify-content-between flex-wrap gap-2">
                <div>
                  <div className="h3 mb-0">{inr(stock.price)}</div>
                  <div className={stock.changePct >= 0 ? "text-success small" : "text-danger small"}>
                    {pct(stock.changePct)} · {t("delayedPrices")} · {t("asOf")} {stock.dataAsOf || "—"}
                  </div>
                </div>
                <div className="text-end">
                  <div className="small text-secondary">{t("score")}</div>
                  <div className="h3 mb-0">{stock.score}/100</div>
                </div>
              </div>
              <div className="mt-3">
                <ScoreBar value={stock.momentum} label={t("momentum")} />
                <ScoreBar value={stock.value} label={t("valueFactor")} />
                <ScoreBar value={stock.quality} label={t("quality")} />
                <ScoreBar value={stock.sdSetup} label={t("sdSetup")} />
              </div>
              <div className="row small mt-3">
                <div className="col-6">{t("demandZone")}: {inr(stock.demandLow, 0)}–{inr(stock.demandHigh, 0)}</div>
                <div className="col-6">{t("supplyZone")}: {inr(stock.supplyLow, 0)}–{inr(stock.supplyHigh, 0)}</div>
                <div className="col-6">{t("rsi")}: {stock.rsi}</div>
                <div className="col-6">ATR: {inr(stock.atr)}</div>
                <div className="col-6">50-DMA: {inr(stock.sma50)}</div>
                <div className="col-6">200-DMA: {stock.bars >= 200 ? inr(stock.sma200) : `${t("missingData")} (${t("barsUsed")}: ${stock.bars})`}</div>
                <div className="col-6">{t("divYield")}: {stock.divYield ? `${stock.divYield}%` : t("missingData")}</div>
                <div className="col-6">{t("mcap")}: {stock.marketCapCr ? mcapCr(stock.marketCapCr) : t("missingData")}</div>
              </div>
              <ExplanationBlock t={t} lang={props.lang} stock={stock} />
              <div className="mt-3">
                <div className="small fw-semibold mb-1">{t("flags")}</div>
                {flagStock(stock).length ? <FlagChips flags={flagStock(stock)} /> : <span className="small text-secondary">{t("noFlags")}</span>}
              </div>
              {stock.sample && <div className="alert alert-info small mt-3 mb-0">{t("sampleData")}</div>}
            </div>
          )}
          <div className="d-flex gap-2 flex-wrap mt-3">
            <button className="btn btn-sm btn-outline-success" style={{ minHeight: 44 }} onClick={props.onOpenHealth}>{t("researchOpenHealth")} · {props.symbol}</button>
            <button className="btn btn-sm btn-outline-success" style={{ minHeight: 44 }} onClick={props.onOpenResults}>Quarterly results · {props.symbol}</button>
            <button className="btn btn-sm btn-outline-success" style={{ minHeight: 44 }} onClick={props.onOpenCompare}>{t("researchOpenCompare")}</button>
          </div>
          <p className="small text-secondary mt-3 mb-0">{t("disclaimerMain")}</p>
        </div>
      </section>
      <h2 className="h5">{t("researchTitle")}</h2>
      <p className="text-secondary">{t("researchIntro")}</p>
      <Disclaimer text={t("disclaimerMain")} />

      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("researchHowTitle")}</div>
        <div className="card-body">
          <div className="row g-2">
            {[t("researchStep1"), t("researchStep2"), t("researchStep3")].map((s, i) => (
              <div className="col-md-4" key={i}>
                <div className={`wizard-step-bg-${i + 1} rounded p-3 h-100`}>
                  <div className="fw-bold mb-1">Step {i + 1}</div>
                  <div className="small">{s}</div>
                </div>
              </div>
            ))}
          </div>
          <button className="btn btn-success mt-3" onClick={props.onAskGenie}>{t("researchAskGenie")}</button>
          <p className="small text-secondary mt-2 mb-0">{t("researchNote")}</p>
        </div>
      </div>

      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("researchExamplesTitle")}</div>
        <div className="card-body">
          <p className="small text-secondary">{t("researchIntro")}</p>
          <ul className="list-unstyled mb-0">
            {examples.map((k) => (
              <li key={k} className="mb-2">
                <button type="button" className="btn btn-link p-0 text-start" onClick={props.onAskGenie}>{t(k)}</button>
              </li>
            ))}
          </ul>
          <p className="small text-secondary mt-2 mb-0">{t("researchNote")}</p>
        </div>
      </div>

      <div className="card mb-3" data-testid="research-counts">
        <div className="card-header fw-semibold">{t("researchCountsTitle")}</div>
        <div className="card-body">
          <div className="row g-3">
            {[
              { label: t("researchCountsTheses"), value: String(props.theses.length) },
              { label: t("researchCountsWatchlists"), value: String(wlCount) },
              { label: t("researchCountsAlerts"), value: String(props.firedAlerts.length) },
              { label: t("researchCountsHoldings"), value: String(props.paper.positions.length) },
            ].map((c) => (
              <div className="col-6 col-lg-3" key={c.label}>
                <div className="card h-100"><div className="card-body">
                  <div className="h5 mb-0">{c.value}</div>
                  <div className="small text-secondary">{c.label}</div>
                </div></div>
              </div>
            ))}
          </div>
          <div className="d-flex gap-2 flex-wrap mt-3">
            <button className="btn btn-sm btn-outline-success" onClick={props.onOpenHealth}>{t("researchOpenHealth")}</button>
            <button className="btn btn-sm btn-outline-success" onClick={props.onOpenRisk}>{t("researchOpenRisk")}</button>
            <button className="btn btn-sm btn-outline-success" onClick={props.onOpenThesis}>{t("researchOpenThesis")}</button>
            <button className="btn btn-sm btn-outline-success" onClick={props.onOpenWatchlists}>{t("researchOpenWatchlists")}</button>
            <button className="btn btn-sm btn-outline-success" onClick={props.onOpenCompare}>{t("researchOpenCompare")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Backtest ---------------- */

function BacktestView(props: { t: (k: string) => string; stocks: Stock[]; initialSymbol?: string }) {
  const { t } = props;
  const [symbol, setSymbol] = useState(props.initialSymbol ?? "RELIANCE");
  // A Genie answer link card (or deep link) landing on a stock while
  // this view is already mounted: follow it instead of staying on the
  // previous symbol. (Dec 8, 2026.) Adjusted during render instead of
  // in an effect, so the previous symbol never paints for a frame.
  const [prevInitialSymbol, setPrevInitialSymbol] = useState(props.initialSymbol);
  if (prevInitialSymbol !== props.initialSymbol) {
    setPrevInitialSymbol(props.initialSymbol);
    if (props.initialSymbol) setSymbol(props.initialSymbol);
  }
  const [strategy, setStrategy] = useState<StrategyId>("trend");
  const [minRR, setMinRR] = useState(MIN_RR_DEFAULT);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReturnType<typeof backtestOnBars> | null>(null);
  const [wf, setWf] = useState<ReturnType<typeof walkForward> | null>(null);
  const [tune, setTune] = useState<ReturnType<typeof autoTune> | null>(null);

  const run = async () => {
    setRunning(true);
    setError("");
    setResult(null); setWf(null); setTune(null);
    try {
      const uni = findUniverse(symbol);
      const yahoo = uni ? uni.yahoo : `${symbol}.NS`;
      const r = await fetch(`/api/history?symbol=${encodeURIComponent(yahoo)}&range=2y`);
      if (!r.ok) throw new Error("no data");
      const j = await r.json();
      const bars: Bar[] = j.bars ?? [];
      if (bars.length < 100) throw new Error("not enough bars");
      setResult(backtestOnBars(strategy, symbol, bars, minRR));
      setWf(walkForward(strategy, symbol, bars, minRR));
      setTune(autoTune(strategy, symbol, bars));
    } catch {
      setError(t("toastLoadFailed"));
    } finally {
      setRunning(false);
    }
  };

  const verdictBadge = (v: string) =>
    v === "pass" ? "bg-success" : v === "watch" ? "bg-warning text-dark" : "bg-danger";

  return (
    <div>
      <h1 className="h4">{t("backtestTitle")}</h1>
      <p className="text-secondary">{t("backtestIntro")}</p>
      <Disclaimer text={t("disclaimerBacktest")} />
      <div className="card mb-3">
        <div className="card-body d-flex gap-2 flex-wrap align-items-end">
          <div>
            <label className="form-label" htmlFor="bt-symbol">{t("symbol")}</label>
            <select id="bt-symbol" className="form-select" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
              {props.stocks.length
                ? props.stocks.slice(0, 200).map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name}</option>))
                : <option value={symbol}>{symbol}</option>}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="bt-strategy">{t("strategy")}</label>
            <select id="bt-strategy" className="form-select" value={strategy} onChange={(e) => setStrategy(e.target.value as StrategyId)}>
              {STRATEGIES.map((s) => (<option key={s.id} value={s.id}>{t(s.labelKey)}</option>))}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="bt-rr">{t("minRR")}</label>
            <select id="bt-rr" className="form-select" value={minRR} onChange={(e) => setMinRR(Number(e.target.value))}>
              <option value={2}>2.0</option>
              <option value={2.5}>2.5</option>
              <option value={3}>3.0</option>
            </select>
          </div>
          <button className="btn btn-primary" onClick={run} disabled={running}>{running ? t("loading") : t("runBacktest")}</button>
        </div>
      </div>
      {error && <div className="alert alert-danger">{error}</div>}
      {result && (
        <div>
          <div className="alert alert-info small">{t("hypothetical")} · {t("barsUsed")}: {result.barsUsed} · {t("window")}: {result.windowLabel}</div>
          <div className="row g-3 mb-3">
            {[
              { label: t("totalReturn"), value: `${result.totalReturnPct}%` },
              { label: t("maxDD"), value: `${result.maxDrawdownPct}%` },
              { label: t("winRate"), value: `${result.winRatePct}%` },
              { label: t("trades"), value: String(result.trades) },
              { label: t("expectancy"), value: `${result.expectancyR}R` },
            ].map((c) => (
              <div className="col-6 col-lg-2" key={c.label}>
                <div className="card h-100"><div className="card-body">
                  <div className="small text-secondary">{c.label}</div>
                  <div className="h5 mb-0">{c.value}</div>
                </div></div>
              </div>
            ))}
            <div className="col-6 col-lg-2">
              <div className="card h-100"><div className="card-body">
                <div className="small text-secondary">{t("verdict")}</div>
                <div><span className={`badge ${verdictBadge(result.verdict)}`}>{t(result.verdict)}</span></div>
              </div></div>
            </div>
          </div>
          <p className="small">{result.note}</p>
          <p className="small text-secondary">{t("portfolioCaveat")}</p>
          {wf && (
            <div className="card mb-3">
              <div className="card-header fw-semibold">{t("walkForward")}</div>
              <div className="card-body">
                <p className="mb-1">{t("inSample")}: {t("expectancy")} {wf.inSample.expectancyR}R, {t("totalReturn")} {wf.inSample.totalReturnPct}%, {t("trades")} {wf.inSample.trades}</p>
                <p className="mb-1">{t("outSample")}: {t("expectancy")} {wf.outSample.expectancyR}R, {t("totalReturn")} {wf.outSample.totalReturnPct}%, {t("trades")} {wf.outSample.trades}</p>
                <p className="mb-0">{t("decay")}: {wf.decayR}R {wf.flagged && <span className="badge bg-warning text-dark ms-1">{wf.flagReason === "negative" ? t("fail") : t("overfit")}</span>}</p>
              </div>
            </div>
          )}
          {tune && (
            <div className="card mb-3">
              <div className="card-header fw-semibold">{t("autoTune")}</div>
              <div className="card-body">
                <p className="mb-1">{t("strategy")}: {t(STRATEGIES.find((s) => s.id === strategy)?.labelKey ?? "strategy")} · {t("minRR")} {tune.best.minRR} · {t("expectancy")} {tune.best.expectancyR}R · {t("trades")} {tune.best.trades}</p>
                <p className="mb-1">{t("outSample")}: {t("expectancy")} {tune.outSample.expectancyR}R, {t("totalReturn")} {tune.outSample.totalReturnPct}%</p>
                {tune.overfit && <div className="alert alert-warning py-2 mb-0 small">{t("overfitNote")}</div>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- Stock detail modal ---------------- */

/* ---------------- Sectors ---------------- */

function SectorsView(props: {
  t: (k: string) => string;
  stocks: Stock[];
  loading: boolean;
  lastRefreshAt: string;
  dataAsOf: string;
  sampleMode: boolean;
  lang: Lang;
  onSelect: (s: Stock) => void;
  onCompareSector: (sector: string) => void;
}) {
  const { t } = props;
  const stats = useMemo(() => sectorStats(props.stocks), [props.stocks]);
  return (
    <div>
      <h1 className="h4">{t("sectorsTitle")}</h1>
      <p className="text-secondary">{t("sectorsIntro")}</p>
      <DataStamp t={t} lang={props.lang} lastRefreshAt={props.lastRefreshAt} loadedCount={props.stocks.length} dataAsOf={props.dataAsOf} sampleMode={props.sampleMode} />
      <p className="small text-secondary">{t("capNote")}</p>
      {!stats.length && (
        <div className="alert alert-info">{props.loading ? t("loadExplaining").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length)) : t("noMatches")}</div>
      )}
      <div className="row g-3">
        {stats.map((s) => (
          <div className="col-md-6 col-lg-4" key={s.sector}>
            <div className="card card-lift h-100">
              <div className="card-header d-flex justify-content-between align-items-center">
                <span className="fw-semibold">{s.sector}</span>
                <span className="badge bg-secondary">{t("sectorStocks").replace("{n}", String(s.count))}</span>
              </div>
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-baseline">
                  <div>
                    <div className="small text-secondary">{t("sectorChange")}</div>
                    <div className={`h5 mb-0 ${s.avgChange >= 0 ? "text-success" : "text-danger"}`}>{pct(s.avgChange)}</div>
                  </div>
                  <div className="text-end">
                    <div className="small text-secondary">{t("sectorScore")}</div>
                    <div className="h5 mb-0">{s.avgScore}/100</div>
                  </div>
                </div>
                <div className="small mt-2">
                  {t("sectorBreadth")}: {s.advancers} {t("advancers")} · {s.decliners} {t("decliners")}
                </div>
                <div className="mt-2">
                  <ScoreBar value={s.avgValue} label={t("valueFactor")} />
                  <ScoreBar value={s.avgQuality} label={t("quality")} />
                  <ScoreBar value={s.avgMomentum} label={t("momentum")} />
                  <ScoreBar value={s.avgSdSetup} label={t("sdSetup")} />
                </div>
                <div className="small mt-2">
                  <strong>{t("sectorTop")}:</strong>{" "}
                  {s.top.map((st, i) => (
                    <span key={st.symbol}>
                      {i > 0 && " · "}
                      <button className="btn btn-link p-0 small" onClick={() => props.onSelect(st)}>{st.symbol} {st.score}/100</button>
                    </span>
                  ))}
                </div>
                <div className="small mt-1">
                  <strong>{t("sectorLeaders")}:</strong>{" "}
                  {s.leaders.map((st) => `${st.symbol} ${pct(st.changePct)}`).join(" · ")}
                </div>
                {s.laggards.length > 0 ? (
                  <div className="small">
                    <strong>{t("sectorLaggards")}:</strong>{" "}
                    {s.laggards.map((st) => `${st.symbol} ${pct(st.changePct)}`).join(" · ")}
                  </div>
                ) : s.count === 1 ? (
                  // "Only stock" is only true for a 1-stock sector. A
                  // 2-stock sector has both stocks as leaders (laggards
                  // excludes leaders), so it must show no laggard line
                  // at all — never the "only stock" line.
                  <div className="small text-secondary">{t("sectorOnlyStock")}</div>
                ) : null}
              </div>
              <div className="card-footer">
                <button className="btn btn-sm btn-outline-success" onClick={() => props.onCompareSector(s.sector)}>
                  {t("compareTop3")} — {s.sector}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Today's Market Summary ---------------- */

function AnalystTakePanel(props: {
  t: (k: string) => string;
  lang: Lang;
  stocks: Stock[];
  indices: IndexQuote[];
  signals: Signal[];
  regimeLabel: string;
  dataAsOf: string;
  sampleMode: boolean;
  loading: boolean;
  minRR: number;
}) {
  const { t } = props;
  const take = useMemo(
    () => buildAnalystTake(props.stocks, props.indices, props.signals, props.regimeLabel, props.dataAsOf, props.sampleMode, props.minRR),
    [props.stocks, props.indices, props.signals, props.regimeLabel, props.dataAsOf, props.sampleMode, props.minRR],
  );
  const locale = props.lang === "te" ? "te-IN" : props.lang === "gu" ? "gu-IN" : "en-CA";
  // The time stamp is client-only (Dec 27 lint round, 19 -> 16): the
  // server snapshot is null, so server-prerendered HTML and the first
  // client render agree (no hydration mismatch) and only the stable
  // data date shows; React re-reads the client snapshot right after
  // hydration. The snapshot is the current minute bucket (a primitive,
  // referentially stable within the minute; the stamp only ever shows
  // hour:minute, so display precision is unchanged).
  const nowMinute = useSyncExternalStore(
    () => () => {},
    () => Math.floor(Date.now() / 60000),
    () => null,
  );
  const stamp = useMemo(() => {
    const now = nowMinute === null ? null : new Date(nowMinute * 60000);
    if (!take.asOfDate) return "";
    try {
      const d = new Date(`${take.asOfDate}T12:00:00`);
      const datePart = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", dateStyle: "medium" }).format(d);
      if (!now) return datePart;
      const timePart = new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(now);
      return `${datePart} · ${timePart} IST`;
    } catch {
      return take.asOfDate;
    }
  }, [take.asOfDate, locale, nowMinute]);

  // Market news — the headline of the snapshot. Fetched once on mount
  // (client-cached 15 min); independent of the stock data load, so it
  // shows even while quotes are still loading. A failed feed shows an
  // honest line, never filler.
  const [news, setNews] = useState<MarketNewsResult | null>(null);
  const [newsState, setNewsState] = useState<"loading" | "ready" | "unavailable">("loading");
  useEffect(() => {
    let alive = true;
    fetchMarketNewsCached().then((data) => {
      if (!alive) return;
      if (data) { setNews(data); setNewsState("ready"); }
      else setNewsState("unavailable");
    });
    return () => { alive = false; };
  }, []);

  const newsTime = (pubDate: string) => {
    if (!pubDate) return "";
    try {
      const d = new Date(pubDate);
      if (Number.isNaN(d.getTime())) return "";
      return new Intl.DateTimeFormat(locale, { timeZone: "Asia/Kolkata", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
    } catch {
      return "";
    }
  };

  const watchLine = (w: NonNullable<AnalystTake["watch"][number]>) => {
    if (w.kind === "vix") {
      const levelKey = w.level === "calm" ? "atVixCalm" : w.level === "elevated" ? "atVixElevated" : "atVixHigh";
      return t("atWatchVix").replace("{v}", String(w.vix ?? "—")).replace("{level}", t(levelKey));
    }
    if (w.kind === "oversold") return t("atWatchOversold").replace("{n}", String(w.count ?? 0)).replace("{names}", (w.names ?? []).join(", "));
    if (w.kind === "overbought") return t("atWatchOverbought").replace("{n}", String(w.count ?? 0)).replace("{names}", (w.names ?? []).join(", "));
    return t("atWatchDemand").replace("{n}", String(w.count ?? 0)).replace("{names}", (w.names ?? []).join(", "));
  };

  return (
    <div className="card mb-3 border-primary">
      <div className="card-header d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span className="fw-semibold">{t("atTitle")}</span>
        <span className="small text-secondary">{stamp ? `${t("atAsOf")} ${stamp}` : ""}</span>
      </div>
      <div className="card-body">
        <div className="mb-2">
          <p className="mb-1">
            <strong>{t("atNewsTitle")}</strong>
          </p>
          {newsState === "loading" && <p className="small text-secondary mb-0">{t("atNewsLoading")}</p>}
          {newsState === "unavailable" && <p className="small text-secondary mb-0">{t("atNewsUnavailable")}</p>}
          {newsState === "ready" && news && (
            <div className="small">
              {news.items.map((item) => {
                const ts = newsTime(item.pubDate);
                return (
                  <p className="mb-1" key={item.link || item.title}>
                    {item.link ? (
                      <a href={item.link} target="_blank" rel="noopener noreferrer">{item.title}</a>
                    ) : (
                      item.title
                    )}{" "}
                    <span className="text-secondary">— {item.source}{ts ? ` · ${ts} IST` : ""}</span>
                  </p>
                );
              })}
              <p className="small text-secondary mb-0">{t("atNewsNote")}</p>
            </div>
          )}
        </div>
        <hr className="my-2" />
        {props.loading && <p className="small text-secondary mb-0">{t("loadExplaining").replace("{n}", String(props.stocks.length)).replace("{total}", String(UNIVERSE.length))}</p>}
        {!props.loading && !take.hasData && <p className="small mb-0">{t("atNoData")}</p>}
        {!props.loading && take.hasData && (
          <div className="small">
            <p className="mb-1">
              <strong>{t("atBreadthHeadline").replace("{n}", String(take.breadthPct))}</strong> —{" "}
              {t(take.breadthBand === "narrow" ? "atBreadthNarrow" : take.breadthBand === "broad" ? "atBreadthBroad" : "atBreadthMixed")}
            </p>
            <p className="mb-1 text-secondary">
              {t(take.regimeKey)} · {t("atAvgScore")} {take.avgScore}/100
            </p>
            {take.topSignals.length > 0 && (
              <p className="mb-1">
                <strong>{t("atTopSignals")}:</strong>{" "}
                {take.topSignals.map((s) => `${s.symbol} ${s.score}/100`).join(" · ")}
              </p>
            )}
            {take.noSignals && (
              <p className="mb-1">{t("atWatchNoSignals").replace("{rr}", String(take.minRR))}</p>
            )}
            {take.leaders.length > 0 && (
              <p className="mb-1">
                <strong>{t("atLeaders")}:</strong>{" "}
                {take.leaders.map((l) => `${l.sector} ${pct(l.changePct)}`).join(" · ")}
              </p>
            )}
            {take.laggards.length > 0 && (
              <p className="mb-1">
                <strong>{t("atLaggards")}:</strong>{" "}
                {take.laggards.map((l) => `${l.sector} ${pct(l.changePct)}`).join(" · ")}
              </p>
            )}
            {take.watch.length > 0 && (
              <p className="mb-0">
                <strong>{t("atWatch")}:</strong>{" "}
                {take.watch.map((w) => watchLine(w)).join(" · ")}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="card-footer small text-secondary">{t("atDisclaimer")}</div>
    </div>
  );
}

/* ---------------- Compare ---------------- */

const CONF_LABEL: Record<ConfluenceCheck["id"], string> = {
  cheap: "cmpConfCheap",
  growing: "cmpConfGrowing",
  uptrend: "cmpConfUptrend",
  sector: "cmpConfSector",
  demand: "cmpConfDemand",
  notOverbought: "cmpConfRSI",
};

const BREAKDOWN_LABEL: Record<"value" | "quality" | "momentum" | "sdSetup", string> = {
  value: "valueFactor",
  quality: "quality",
  momentum: "momentum",
  sdSetup: "sdSetup",
};

/**
 * Fetch /api/history with client-side retries (3 attempts, backoff).
 * The server route already retries Yahoo 4×, but a 502 / network blip
 * still reaches the client as a single failed response — without a
 * client retry the stock lands in "failed" and its technicals sit at
 * "Not available" until the user re-adds it.
 */
async function fetchHistoryRetry(symbol: string, range: "6mo" | "2y"): Promise<{ bars: Bar[]; meta: Record<string, unknown>; fetchedAt?: string }> {
  const delays = [0, 1000, 2500];
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await new Promise((r) => setTimeout(r, delays[attempt]));
    try {
      const r = await fetch(`/api/history?symbol=${encodeURIComponent(symbol)}&range=${range}`);
      if (!r.ok) throw new Error(`history ${r.status}`);
      return (await r.json()) as { bars: Bar[]; meta: Record<string, unknown>; fetchedAt?: string };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("history failed");
}

/** Format an ISO fetch timestamp as "29 Nov 2026, 4:32 p.m. IST" for the per-stock as-of stamp. */
function fmtIst(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const datePart = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(d);
  const timePart = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
  return `${datePart}, ${timePart} IST`;
}

function CompareView(props: {
  t: (k: string) => string;
  stocks: Stock[];
  indices: IndexQuote[];
  regimeLabel: string;
  minRR: number;
  /** Bumped by the parent on every data refresh — the compare view
   * re-pulls fresh data for its stocks when this changes. */
  dataVersion: number;
  compareSyms: string[];
  onAdd: (sym: string) => void;
  onRemove: (sym: string) => void;
  onClear: () => void;
  onEnsureStock: (sym: string) => Promise<Stock | null>;
  onSelect: (s: Stock) => void;
  pushToast: (m: string) => void;
  /** Return to the view Compare was opened from (dashboard, sector…). */
  onBack: () => void;
}) {
  const { t } = props;
  const [statsMap, setStatsMap] = useState<Record<string, CompareStats>>({});
  const [failedSyms, setFailedSyms] = useState<string[]>([]);
  const [loadingSyms, setLoadingSyms] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [sectorFilter, setSectorFilter] = useState("");
  // Bump to re-pull fresh data for every compared stock (Refresh button).
  const [refreshTick, setRefreshTick] = useState(0);
  // Bump to re-attempt a single failed stock (per-stock Retry button).
  const [retryTick, setRetryTick] = useState(0);
  const busyRef = useRef(new Set<string>());
  const lastDataVersion = useRef(props.dataVersion);

  // Re-score a compared stock from FRESH 2-year bars, never from the
  // universe data loaded at page load. The page-load scores go stale
  // (and a symbol that failed to load at page load has no scores at
  // all), which is how technicals ended up "Not available" in compare.
  // Returns null when the fresh fetch fails after retries.
  const fetchFreshStock = async (sym: string): Promise<Stock | null> => {
    const uni = findUniverse(sym);
    const existing = props.stocks.find((s) => s.symbol === sym);
    const yahoo = uni?.yahoo ?? existing?.yahoo ?? `${sym}.NS`;
    const j = await fetchHistoryRetry(yahoo, "2y");
    const bars: Bar[] = (j.bars ?? []).map((b: Bar) => ({ ...b }));
    if (bars.length < 30) return null;
    const meta = j.meta ?? {};
    const price = (meta.price as number) ?? bars[bars.length - 1].close;
    // Day change is strictly last close vs the previous trading day's close.
    // meta.prevClose (Yahoo chartPreviousClose) is the close BEFORE the
    // requested range — ~2 years back for a 2y fetch — so it must never
    // be used as the day-change base (it once produced +149% "day" moves).
    const prevClose = bars[bars.length - 2]?.close ?? price;
    const extras: QuoteExtras = {
      trailingPE: null, dividendYield: null, marketCap: null,
      fiftyTwoWeekHigh: (meta.fiftyTwoWeekHigh as number | null) ?? null,
      fiftyTwoWeekLow: (meta.fiftyTwoWeekLow as number | null) ?? null,
    };
    const s = scoreStock(sym, bars, extras, price, prevClose);
    return {
      ...s, symbol: sym, yahoo,
      name: uni?.name ?? existing?.name ?? (typeof meta.longName === "string" ? meta.longName : sym),
      sector: uni?.sector ?? existing?.sector ?? "—",
      group: uni?.group ?? existing?.group ?? "Midcap / Liquid",
      volume: (meta.volume as number) ?? s.volume,
      // As-of stamp carries the fetch date AND time (IST), not just the
      // last bar's date — the header shows when this stock was pulled.
      dataAsOf: typeof j.fetchedAt === "string" && j.fetchedAt ? fmtIst(j.fetchedAt) : (bars[bars.length - 1]?.date ?? s.dataAsOf),
    };
  };

  // Re-pull the whole comparison: clear every cached stat and let the
  // effect below fetch all compared symbols fresh.
  const refreshCompare = () => {
    setStatsMap({});
    setFailedSyms([]);
    setRefreshTick((v) => v + 1);
  };

  // Re-attempt one failed stock: drop it from the failed list and let
  // the effect below fetch it fresh.
  const retrySym = (sym: string) => {
    setFailedSyms((p) => p.filter((s) => s !== sym));
    setRetryTick((v) => v + 1);
  };

  useEffect(() => {
    // A page-level data refresh invalidates every cached comparison —
    // the comparison must never keep stale stats after a refresh.
    if (lastDataVersion.current !== props.dataVersion) {
      lastDataVersion.current = props.dataVersion;
      setStatsMap({});
    }
    for (const sym of props.compareSyms) {
      if (statsMap[sym] || failedSyms.includes(sym) || busyRef.current.has(sym)) continue;
      busyRef.current.add(sym);
      setLoadingSyms((p) => (p.includes(sym) ? p : [...p, sym]));
      (async () => {
        try {
          // Always pull the latest data for this stock: fresh 2-year
          // bars re-score it (price, RSI, SMAs, ATR, zone, trend) and
          // fresh 2-year bars drive the technical factors. Nothing here
          // reuses the page-load universe data or a cached bar set.
          const stock = await fetchFreshStock(sym);
          if (!stock) throw new Error("no stock");
          // Fundamentals (Screener.in + Google News tone) are fetched on
          // demand for the compared stocks only — never the whole universe.
          // Cached client-side (15 min) and warmed when the stock joins
          // the tray, so repeat visits do not re-pay the slow first fetch.
          // They load in the background and merge in when ready; the table
          // shows a loading spinner until then, and "Not available" only
          // if the fetch genuinely fails.
          const fundPromise: Promise<Fundamentals | null> = fetchFundamentalsCached(stock.yahoo, stock.name);
          const hist2y = await fetchHistoryRetry(stock.yahoo, "2y");
          const bars = (hist2y.bars ?? []) as Bar[];
          if (bars.length < 30) throw new Error("short bars");
          const cs = buildCompareStats(stock, bars, props.indices, props.regimeLabel, props.minRR);
          setStatsMap((p) => ({ ...p, [sym]: cs }));
          const fund = await fundPromise;
          setStatsMap((p) =>
            p[sym]
              ? { ...p, [sym]: { ...p[sym], fundamentals: fund ?? p[sym].fundamentals, fundStatus: fund ? "ready" : "unavailable" } }
              : p,
          );
        } catch {
          setFailedSyms((p) => (p.includes(sym) ? p : [...p, sym]));
        } finally {
          busyRef.current.delete(sym);
          setLoadingSyms((p) => p.filter((s) => s !== sym));
        }
      })();
    }
    setStatsMap((p) => {
      const next: Record<string, CompareStats> = {};
      for (const sym of props.compareSyms) if (p[sym]) next[sym] = p[sym];
      return next;
    });
    setFailedSyms((p) => p.filter((s) => props.compareSyms.includes(s)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.compareSyms, props.dataVersion, refreshTick, retryTick]);

  const ordered = props.compareSyms.map((s) => statsMap[s]).filter((x): x is CompareStats => Boolean(x));
  const pick = suggestPick(ordered);
  const sectorsInPlay = Array.from(new Set(ordered.map((cs) => displaySector(cs.stock))));

  const bestFor = (def: FactorDef): number | null => {
    if (def.better == null) return null;
    const nums = ordered
      .map((cs) => factorCell(def, cs))
      .filter((c) => c.available && c.numeric != null)
      .map((c) => c.numeric as number);
    if (!nums.length) return null;
    return def.better === "high" ? Math.max(...nums) : Math.min(...nums);
  };

  const addFromQuery = async () => {
    const q = query.trim().toUpperCase();
    if (!q) return;
    const stock = await props.onEnsureStock(q);
    if (!stock) { props.pushToast(t("unknownSymbol")); return; }
    props.onAdd(stock.symbol);
    setQuery("");
  };

  const compareTopInSector = () => {
    if (!sectorFilter) return;
    const top = [...props.stocks]
      .filter((s) => displaySector(s) === sectorFilter)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    if (!top.length) { props.pushToast(t("noMatches")); return; }
    for (const s of top) props.onAdd(s.symbol);
  };

  const pickerOptions = UNIVERSE.filter((u) => !sectorFilter || u.sector === sectorFilter);

  return (
    <div>
      <button type="button" className="btn btn-sm btn-outline-secondary mb-2" onClick={props.onBack}>{t("compareBack")}</button>
      <h1 className="h4">{t("compareTitle")}</h1>
      <p className="text-secondary">{t("compareIntro")}</p>
      <div className="alert alert-warning disclaimer" role="alert">{t("disclaimerCompare")}</div>

      <div className="card mb-3">
        <div className="card-body">
          <div className="d-flex gap-2 flex-wrap align-items-end">
            <div>
              <label className="form-label" htmlFor="cmp-sector">{t("sectorFilter")}</label>
              <select id="cmp-sector" className="form-select" value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
                <option value="">{t("all")}</option>
                {SECTORS.map((s) => (<option key={s} value={s}>{s}</option>))}
              </select>
            </div>
            <div className="flex-grow-1" style={{ minWidth: 220 }}>
              <label className="form-label" htmlFor="cmp-query">{t("compareSearchPlaceholder")}</label>
              <input
                id="cmp-query" className="form-control" list="compare-universe"
                value={query} onChange={(e) => setQuery(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === "Enter") void addFromQuery(); }}
                placeholder="RELIANCE" aria-label={t("compareSearchPlaceholder")}
              />
              <datalist id="compare-universe">
                {pickerOptions.map((u) => (<option key={u.symbol} value={u.symbol}>{u.name}</option>))}
              </datalist>
            </div>
            <button className="btn btn-primary" onClick={() => void addFromQuery()}>{t("compareAdd")}</button>
            {sectorFilter && (
              <button className="btn btn-outline-success" onClick={compareTopInSector}>
                {t("compareWithinSector")}
              </button>
            )}
            {props.compareSyms.length > 0 && (
              <button className="btn btn-outline-primary" onClick={refreshCompare} disabled={loadingSyms.length > 0}>
                {t("compareRefresh")}
              </button>
            )}
          </div>
          <p className="small text-secondary mt-2 mb-0">{t("comparePickHint")}</p>
          {props.compareSyms.length > 0 && (
            <div className="mt-2 d-flex gap-2 flex-wrap align-items-center">
              <span className="small fw-semibold">{t("compareSelected")} ({props.compareSyms.length}/{COMPARE_MAX}):</span>
              {props.compareSyms.map((sym) => (
                <span key={sym} className="badge bg-secondary d-inline-flex align-items-center gap-1">
                  {sym}
                  <button type="button" className="btn-close btn-close-white" style={{ fontSize: "0.6rem" }} aria-label={`${t("compareRemove")} ${sym}`} onClick={() => props.onRemove(sym)} />
                </span>
              ))}
              <button className="btn btn-sm btn-outline-secondary" onClick={props.onClear}>{t("compareClear")}</button>
            </div>
          )}
        </div>
      </div>

      {props.compareSyms.length < 2 && (
        <div className="alert alert-info">{t("compareNeedTwo")}</div>
      )}
      {loadingSyms.length > 0 && (
        <div className="alert alert-info">{t("comparePulling")} {loadingSyms.join(", ")}…</div>
      )}
      {failedSyms.length > 0 && (
        <div className="alert alert-danger">
          {t("compareLoadFailed")} — {failedSyms.join(", ")}
          {failedSyms.map((sym) => (
            <span key={sym} className="ms-2">
              <button className="btn btn-sm btn-outline-danger" onClick={() => retrySym(sym)}>{t("compareRetry")} {sym}</button>
              <button className="btn btn-sm btn-outline-danger ms-1" onClick={() => props.onRemove(sym)}>{t("compareRemove")} {sym}</button>
            </span>
          ))}
        </div>
      )}
      {sectorsInPlay.length > 1 && (
        <div className="alert alert-info">{t("compareSectorNote").replace("{sectors}", sectorsInPlay.join(", "))}</div>
      )}

      {ordered.length >= 2 && (
        <div>
          {pick ? (
            <div className="card mb-3 border-success">
              <div className="card-header bg-success text-white fw-semibold">{t("compareSuggested")}: {pick.stock.symbol} — {pick.stock.name}</div>
              <div className="card-body">
                <div className="small text-secondary">{t("compareComposite")}: {pick.composite}/100</div>
                <p className="mb-1 mt-2"><strong>{t("compareWhy")}:</strong></p>
                <ul className="small mb-2">
                  {pick.confluence.map((c) => (<li key={c.id}>✓ {t(CONF_LABEL[c.id])}</li>))}
                </ul>
                <div className="small">
                  {t("entry")}: {inr(pick.entry)} · {t("stopLoss")}: {inr(pick.stop)} · {t("target")}: {inr(pick.target)} · {t("riskReward")}: {pick.rr}:1
                </div>
              </div>
            </div>
          ) : (
            <div className="alert alert-info">{t("compareNoPick")}</div>
          )}

          <div className="card mb-3">
            <div className="card-header fw-semibold">{t("compareComposite")}</div>
            <div className="table-responsive">
              <table className="table table-sm align-middle mb-0">
                <thead>
                  <tr>
                    <th style={{ minWidth: 200 }}>{t("compareFactor")}</th>
                    {ordered.map((cs) => (<th key={cs.stock.symbol} style={{ minWidth: 140 }}>{cs.stock.symbol}</th>))}
                  </tr>
                </thead>
                <tbody>
                  {(["value", "quality", "momentum", "sdSetup"] as const).map((key) => (
                    <tr key={key}>
                      <td>
                        <div className="fw-semibold">{t(BREAKDOWN_LABEL[key])}</div>
                        <div className="small text-secondary">{t("compareWeight")}: {Math.round(COMPARE_WEIGHTS[key] * 100)}%</div>
                      </td>
                      {ordered.map((cs) => {
                        const b = cs.breakdown.find((x) => x.key === key)!;
                        return <td key={cs.stock.symbol}>{b.score}/100 → {b.contribution}</td>;
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="fw-semibold">{t("compareComposite")}</td>
                    {ordered.map((cs) => {
                      const best = Math.max(...ordered.map((o) => o.composite));
                      return (
                        <td key={cs.stock.symbol} className={cs.composite === best ? "compare-best" : ""}>
                          <strong>{cs.composite}/100</strong>
                          {cs.composite === best && <span className="badge bg-success ms-1">{t("compareBest")}</span>}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="card-footer small text-secondary">{t("compareScoreNote")}</div>
          </div>

          {FACTOR_GROUPS.map((g) => (
            <div className="card mb-3" key={g.id}>
              <div className="card-header fw-semibold">{t(g.labelKey)}</div>
              <div className="table-responsive">
                <table className="table table-sm align-middle mb-0">
                  <thead>
                    <tr>
                      <th style={{ minWidth: 220 }}>{t("compareFactor")}</th>
                      {ordered.map((cs) => (
                        <th key={cs.stock.symbol} style={{ minWidth: 160 }}>
                          <button className="btn btn-link p-0 fw-semibold text-decoration-none" onClick={() => props.onSelect(cs.stock)}>{cs.stock.symbol}</button>
                          <div className="small fw-normal text-secondary">{cs.stock.name}</div>
                          <div className="small fw-normal">{inr(cs.stock.price)} · {displaySector(cs.stock)} · {t(capLabelKey(capCategory(cs.stock)))}</div>
                          <div className="small fw-normal text-secondary">{t("asOf")} {cs.dataAsOf || "—"}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {FACTOR_DEFS.filter((d) => d.group === g.id).map((def) => {
                      const best = bestFor(def);
                      return (
                        <tr key={def.id}>
                          <td>
                            <div className="fw-semibold">{t(def.labelKey)}</div>
                            <div className="small text-secondary">{t(def.explKey)}</div>
                          </td>
                          {ordered.map((cs) => {
                            const cell = factorCell(def, cs);
                            const isBest = cell.available && cell.numeric != null && best != null && cell.numeric === best;
                            return (
                              <td key={cs.stock.symbol} className={isBest ? "compare-best" : ""}>
                                {cell.loading ? (
                                  <span className="text-secondary">
                                    <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true" />
                                    {t("loading")}
                                  </span>
                                ) : cell.available ? (
                                  <>
                                    {cell.display}
                                    {cell.source && <div className="small text-secondary">{cell.source}</div>}
                                  </>
                                ) : (
                                  <span className="text-secondary">{t("compareNotAvailable")}</span>
                                )}
                                {isBest && <span className="badge bg-success ms-1">{t("compareBest")}</span>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {g.id === "sentiment" && (
                <div className="card-footer small text-secondary">{t("compareNotAvailableNote")}</div>
              )}
            </div>
          ))}
          <p className="small text-secondary">{t("dataNote")}</p>
          <p className="small text-secondary">{t("cmpFundSourceNote")}</p>
        </div>
      )}
    </div>
  );
}

function StockDetailModal(props: { t: (k: string) => string; stock: Stock; indices: IndexQuote[]; lang: Lang; onMethodology: () => void; onClose: () => void; compareSyms: string[]; onAddToCompare: (sym: string) => void; onRemoveFromCompare: (sym: string) => void; onOpenHealth: (s: Stock) => void }) {
  const { t, stock: s } = props;
  return (
    <div className="modal-backdrop-custom" onClick={props.onClose}>
      <div className="modal-dialog-custom" onClick={(e) => e.stopPropagation()}>
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <span className="fw-semibold">{s.symbol} — {s.name}</span>
            <button className="btn btn-sm btn-outline-secondary" onClick={props.onClose} aria-label={t("close")}>✕</button>
          </div>
          <div className="card-body">
            <div className="d-flex justify-content-between flex-wrap gap-2">
              <div>
                <div className="h4 mb-0">{inr(s.price)}</div>
                <div className={s.changePct >= 0 ? "text-success small" : "text-danger small"}>{pct(s.changePct)} · {s.sector} · {s.group}</div>
                <div className="small text-secondary">{t("delayedPrices")} · {t("asOf")} {s.dataAsOf || "—"}</div>
              </div>
              <div className="text-end">
                <div className="small text-secondary">{t("score")}</div>
                <div className="h4 mb-0">{s.score}/100</div>
                <button type="button" className="btn btn-link btn-sm p-0" onClick={props.onMethodology}>{t("methHowLink")}</button>
              </div>
            </div>
            <div className="mt-3">
              <ScoreBar value={s.momentum} label={t("momentum")} />
              <ScoreBar value={s.value} label={t("valueFactor")} />
              <ScoreBar value={s.quality} label={t("quality")} />
              <ScoreBar value={s.sdSetup} label={t("sdSetup")} />
            </div>
            <div className="row small mt-3">
              <div className="col-6">{t("demandZone")}: {inr(s.demandLow, 0)}–{inr(s.demandHigh, 0)}</div>
              <div className="col-6">{t("supplyZone")}: {inr(s.supplyLow, 0)}–{inr(s.supplyHigh, 0)}</div>
              <div className="col-6">{t("rsi")}: {s.rsi}</div>
              <div className="col-6">ATR: {inr(s.atr)}</div>
              <div className="col-6">50-DMA: {inr(s.sma50)}</div>
              <div className="col-6">200-DMA: {s.bars >= 200 ? inr(s.sma200) : `${t("missingData")} (${t("barsUsed")}: ${s.bars})`}</div>
              <div className="col-6">{t("divYield")}: {s.divYield ? `${s.divYield}%` : t("missingData")}</div>
              <div className="col-6">{t("mcap")}: {s.marketCapCr ? mcapCr(s.marketCapCr) : t("missingData")}</div>
              <div className="col-6">{t("barsUsed")}: {s.bars}</div>
              <div className="col-6">{t("asOf")}: {s.dataAsOf || "—"}</div>
            </div>
            <ExplanationBlock t={t} lang={props.lang} stock={s} />
            <div className="mt-3">
              <div className="small fw-semibold mb-1">{t("flags")}</div>
              {flagStock(s).length ? <FlagChips flags={flagStock(s)} /> : <span className="small text-secondary">{t("noFlags")}</span>}
            </div>
            <div className="mt-3 d-flex gap-2 flex-wrap align-items-center">
              <CompareButton t={t} symbol={s.symbol} inCompare={props.compareSyms.includes(s.symbol)} onAdd={props.onAddToCompare} onRemove={props.onRemoveFromCompare} />
              <button className="btn btn-sm btn-outline-success" onClick={() => props.onOpenHealth(s)}>{t("navHealth")}</button>
              <span className="small text-secondary">{displaySector(s)} · {t(capLabelKey(capCategory(s)))}</span>
            </div>
            {s.sample && <div className="alert alert-info small mt-3 mb-0">{t("sampleData")}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Paper trading ---------------- */

function PaperView(props: {
  t: (k: string) => string;
  paper: PaperState;
  setPaper: (p: PaperState) => void;
  stocks: Stock[];
  signals: Signal[];
  pushToast: (m: string) => void;
}) {
  const { t, paper, setPaper, pushToast } = props;
  const [buyOpen, setBuyOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [buySymbol, setBuySymbol] = useState("");
  const [buyAmount, setBuyAmount] = useState(10000);
  const [sellPos, setSellPos] = useState<PaperPosition | null>(null);

  // Escape closes the buy/sell popups — same as their ✕ and backdrop tap.
  useEffect(() => {
    if (!buyOpen && !sellPos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setBuyOpen(false);
        setSellPos(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [buyOpen, sellPos]);
  const [sellQty, setSellQty] = useState(0);
  const [basketAmount, setBasketAmount] = useState(50000);
  const [gttSymbol, setGttSymbol] = useState("");
  const [gttKind, setGttKind] = useState<"TARGET" | "STOP">("TARGET");
  const [gttPrice, setGttPrice] = useState(0);
  const [gttQty, setGttQty] = useState(0);

  const priceOf = (sym: string) => props.stocks.find((s) => s.symbol === sym)?.price ?? 0;
  const positionsValue = paper.positions.reduce((a, p) => a + p.qty * priceOf(p.symbol), 0);
  const invested = paper.positions.reduce((a, p) => a + p.qty * p.avgPrice, 0);
  const totalValue = paper.cash + positionsValue;
  const realised = paper.journal
    .filter((j) => j.side === "SELL")
    .reduce((a, j) => {
      // Nearest earlier buy (journal is newest-first, so the first match is nearest).
      const buy = paper.journal.find((b) => b.side === "BUY" && b.symbol === j.symbol && b.date <= j.date);
      return a + (buy ? j.value - buy.price * j.qty : 0);
    }, 0);

  // Tax estimate from journal sells (FIFO match to the nearest earlier buy).
  const taxRows = useMemo(() => {
    let stcgGain = 0;
    let ltcgGain = 0;
    let sttTotal = 0;
    const buys = [...paper.journal].filter((j) => j.side === "BUY");
    for (const sell of paper.journal.filter((j) => j.side === "SELL")) {
      const buy = buys.filter((b) => b.symbol === sell.symbol && b.date <= sell.date).sort((a, b) => b.date.localeCompare(a.date))[0];
      const gain = buy ? sell.value - buy.price * sell.qty : 0;
      const days = buy ? Math.max(0, Math.round((new Date(sell.date).getTime() - new Date(buy.date).getTime()) / 86400000)) : 0;
      if (gain > 0) {
        if (days > 365) ltcgGain += gain;
        else stcgGain += gain;
      }
      sttTotal += sell.value * 0.001;
    }
    const stcgTax = stcgGain * 0.2 * 1.04;
    const ltcgTaxable = Math.max(0, ltcgGain - 125000);
    const ltcgTax = ltcgTaxable * 0.125 * 1.04;
    return { stcgGain, ltcgGain, stcgTax, ltcgTax, sttTotal, totalTax: stcgTax + ltcgTax + sttTotal };
  }, [paper.journal]);

  const doBuy = (symbol: string, amount: number, note = "") => {
    const stock = props.stocks.find((s) => s.symbol === symbol);
    if (!stock || amount <= 0) return false;
    if (amount > paper.cash) return false;
    const qty = Math.floor((amount / stock.price) * 10000) / 10000;
    if (qty <= 0) return false;
    const value = qty * stock.price;
    const today = new Date().toISOString().slice(0, 10);
    const existing = paper.positions.find((p) => p.symbol === symbol);
    const positions = existing
      ? paper.positions.map((p) => p.symbol === symbol ? { ...p, qty: p.qty + qty, avgPrice: (p.avgPrice * p.qty + value) / (p.qty + qty) } : p)
      : [...paper.positions, { symbol, name: stock.name, qty, avgPrice: stock.price, buyDate: today }];
    setPaper({
      ...paper,
      cash: paper.cash - value,
      positions,
      journal: [{ id: `j-${Date.now()}-${symbol}`, date: today, symbol, name: stock.name, side: "BUY", qty, price: stock.price, value, note }, ...paper.journal],
    });
    return true;
  };

  const confirmBuy = () => {
    const ok = doBuy(buySymbol || props.stocks[0]?.symbol || "", buyAmount);
    if (ok) { pushToast(t("toastBought")); setBuyOpen(false); }
  };

  const confirmSell = () => {
    if (!sellPos) return;
    const price = priceOf(sellPos.symbol);
    const qty = Math.min(sellQty, sellPos.qty);
    if (qty <= 0 || price <= 0) return;
    const value = qty * price;
    const today = new Date().toISOString().slice(0, 10);
    const remaining = sellPos.qty - qty;
    const positions = remaining > 0
      ? paper.positions.map((p) => (p.symbol === sellPos.symbol ? { ...p, qty: remaining } : p))
      : paper.positions.filter((p) => p.symbol !== sellPos.symbol);
    setPaper({
      ...paper,
      cash: paper.cash + value,
      positions,
      journal: [{ id: `j-${Date.now()}-${sellPos.symbol}-s`, date: today, symbol: sellPos.symbol, name: sellPos.name, side: "SELL", qty, price, value, note: "" }, ...paper.journal],
    });
    pushToast(t("toastSold"));
    setSellPos(null);
  };

  const buyBasket = () => {
    const legs = props.signals.slice(0, 5);
    if (!legs.length) return;
    const per = basketAmount / legs.length;
    let bought = 0;
    let next = { ...paper };
    for (const leg of legs) {
      const stock = props.stocks.find((s) => s.symbol === leg.symbol);
      if (!stock || per > next.cash) continue;
      const qty = Math.floor((per / stock.price) * 10000) / 10000;
      if (qty <= 0) continue;
      const value = qty * stock.price;
      const today = new Date().toISOString().slice(0, 10);
      const existing = next.positions.find((p) => p.symbol === leg.symbol);
      next = {
        ...next,
        cash: next.cash - value,
        positions: existing
          ? next.positions.map((p) => p.symbol === leg.symbol ? { ...p, qty: p.qty + qty, avgPrice: (p.avgPrice * p.qty + value) / (p.qty + qty) } : p)
          : [...next.positions, { symbol: leg.symbol, name: stock.name, qty, avgPrice: stock.price, buyDate: today }],
        journal: [{ id: `j-${Date.now()}-${leg.symbol}-b`, date: today, symbol: leg.symbol, name: stock.name, side: "BUY", qty, price: stock.price, value, note: "Basket" }, ...next.journal],
      };
      bought++;
    }
    setPaper(next);
    if (bought) pushToast(t("toastBought"));
  };

  const armGtt = () => {
    const pos = paper.positions.find((p) => p.symbol === gttSymbol);
    if (!pos || gttPrice <= 0 || gttQty <= 0) return;
    setPaper({
      ...paper,
      gtts: [...paper.gtts, {
        id: `g-${Date.now()}`, symbol: pos.symbol, name: pos.name, kind: gttKind,
        triggerPrice: gttPrice, qty: Math.min(gttQty, pos.qty),
        created: new Date().toISOString().slice(0, 10), status: "ARMED",
      }],
    });
    pushToast(t("toastGttArmed"));
  };

  const buyPrice = priceOf(buySymbol || props.stocks[0]?.symbol || "");
  const buyShares = buyPrice > 0 ? Math.floor((buyAmount / buyPrice) * 10000) / 10000 : 0;

  return (
    <div>
      <h1 className="h4">{t("paperTitle")}</h1>
      <p className="text-secondary">{t("paperIntro")}</p>
      <Disclaimer text={t("paperNote")} />
      <div className="row g-3 mb-3">
        {[
          { label: t("cash"), value: inr0(paper.cash) },
          { label: t("totalValue"), value: inr0(totalValue) },
          { label: t("invested"), value: inr0(invested) },
          { label: t("realisedPnl"), value: `${realised >= 0 ? "+" : ""}${inr0(realised)}` },
        ].map((c) => (
          <div className="col-6 col-lg-3" key={c.label}>
            <div className="card h-100"><div className="card-body">
              <div className="small text-secondary">{c.label}</div>
              <div className="h5 mb-0">{c.value}</div>
            </div></div>
          </div>
        ))}
      </div>
      <div className="d-flex gap-2 flex-wrap mb-3">
        <button className="btn btn-success" onClick={() => { setBuySymbol(props.signals[0]?.symbol || props.stocks[0]?.symbol || ""); setBuyOpen(true); }}>{t("openBuyTicket")}</button>
        {/* In-app confirm card, not window.confirm: native dialogs are
            auto-dismissed/suppressed in embedded webviews and test
            browsers, which made Reset a silent no-op there. */}
        <button className="btn btn-outline-danger" onClick={() => setResetOpen(true)}>{t("resetPaper")}</button>
      </div>
      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("openPositions")}</div>
        <div className="table-responsive">
          <table className="table table-hover mb-0 table-mobile-compact">
            <thead><tr><th>{t("symbol")}</th><th>{t("qty")}</th><th className="d-none d-md-table-cell">{t("avgPrice")}</th><th>{t("price")}</th><th>{t("pnl")}</th><th /></tr></thead>
            <tbody>
              {paper.positions.map((p) => {
                const cur = priceOf(p.symbol);
                const pnl = (cur - p.avgPrice) * p.qty;
                return (
                  <tr key={p.symbol}>
                    <td className="fw-semibold">{p.symbol}</td>
                    <td>{num(p.qty, 4)}</td>
                    <td className="d-none d-md-table-cell">{inr(p.avgPrice)}</td>
                    <td>{inr(cur)}</td>
                    <td className={pnl >= 0 ? "text-success" : "text-danger"}>{pnl >= 0 ? "+" : ""}{inr0(pnl)}</td>
                    <td><button className="btn btn-sm btn-outline-danger" onClick={() => { setSellPos(p); setSellQty(p.qty); }}>{t("sellAll")}</button></td>
                  </tr>
                );
              })}
              {!paper.positions.length && <tr><td colSpan={6} className="text-secondary">{t("noPositions")}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="row g-3 mb-3">
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-header fw-semibold">{t("gtt")}</div>
            <div className="card-body">
              <p className="small text-secondary">{t("gttIntro")}</p>
              {paper.positions.length > 0 && (
                <div className="d-flex gap-2 flex-wrap mb-3">
                  <select className="form-select w-auto" value={gttSymbol} onChange={(e) => { setGttSymbol(e.target.value); const pos = paper.positions.find((p) => p.symbol === e.target.value); if (pos) { setGttPrice(Math.round(priceOf(pos.symbol) * 1.1 * 100) / 100); setGttQty(pos.qty); } }} aria-label={t("symbol")}>
                    <option value="">{t("symbol")}</option>
                    {paper.positions.map((p) => (<option key={p.symbol} value={p.symbol}>{p.symbol}</option>))}
                  </select>
                  <select className="form-select w-auto" value={gttKind} onChange={(e) => setGttKind(e.target.value as "TARGET" | "STOP")} aria-label={t("status")}>
                    <option value="TARGET">{t("target")}</option>
                    <option value="STOP">{t("stopLoss")}</option>
                  </select>
                  <input type="number" className="form-control w-auto" style={{ maxWidth: 140 }} value={gttPrice || ""} onChange={(e) => setGttPrice(Number(e.target.value))} placeholder={t("targetPrice")} aria-label={t("targetPrice")} />
                  <input type="number" className="form-control w-auto" style={{ maxWidth: 110 }} value={gttQty || ""} onChange={(e) => setGttQty(Number(e.target.value))} placeholder={t("qty")} aria-label={t("qty")} />
                  <button className="btn btn-outline-primary" onClick={armGtt}>{t("armGtt")}</button>
                </div>
              )}
              {paper.gtts.length ? (
                <ul className="list-unstyled mb-0">
                  {paper.gtts.map((g) => (
                    <li key={g.id} className="small border-bottom py-1">
                      {g.symbol} · {g.kind} {inr(g.triggerPrice)} · {num(g.qty, 4)} {t("shares")} · <span className={`badge ${g.status === "ARMED" ? "bg-success" : "bg-secondary"}`}>{t(g.status === "ARMED" ? "armed" : "fired")}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="small text-secondary mb-0">{t("noGtt")}</p>}
            </div>
          </div>
        </div>
        <div className="col-md-6">
          <div className="card h-100">
            <div className="card-header fw-semibold">{t("basket")}</div>
            <div className="card-body">
              <p className="small text-secondary">{t("basketIntro")}</p>
              <div className="d-flex gap-2 align-items-center flex-wrap">
                <input type="number" className="form-control w-auto" style={{ maxWidth: 160 }} value={basketAmount} onChange={(e) => setBasketAmount(Number(e.target.value))} aria-label={t("amount")} />
                <button className="btn btn-success" onClick={buyBasket} disabled={!props.signals.length}>{t("buyBasket")}</button>
              </div>
              <p className="small text-secondary mt-2 mb-0">{t("todaysSignals")}: {props.signals.slice(0, 5).map((s) => s.symbol).join(", ") || "—"}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("taxPanel")}</div>
        <div className="card-body">
          <p className="small text-secondary">{t("taxIntro")}</p>
          <div className="row small">
            <div className="col-12 col-sm-6 col-md-3">{t("stcg")}: {inr0(taxRows.stcgGain)} → {t("estimatedTax")} {inr0(taxRows.stcgTax)}</div>
            <div className="col-12 col-sm-6 col-md-3">{t("ltcg")}: {inr0(taxRows.ltcgGain)} → {t("estimatedTax")} {inr0(taxRows.ltcgTax)}</div>
            <div className="col-12 col-sm-6 col-md-3">STT (0.1%): {inr0(taxRows.sttTotal)}</div>
            <div className="col-12 col-sm-6 col-md-3"><strong>{t("estimatedTax")}: {inr0(taxRows.totalTax)}</strong></div>
          </div>
          <p className="small text-secondary mt-2 mb-0">{TAX_NOTE}</p>
        </div>
      </div>
      <div className="card">
        <div className="card-header fw-semibold">{t("journal")}</div>
        <div className="table-responsive">
          <table className="table table-sm table-hover mb-0 table-mobile-compact">
            <thead><tr><th>{t("date")}</th><th>{t("symbol")}</th><th>{t("status")}</th><th className="text-end">{t("qty")}</th><th className="text-end">{t("price")}</th><th className="text-end d-none d-md-table-cell">{t("value")}</th><th className="d-none d-md-table-cell">{t("note")}</th></tr></thead>
            <tbody>
              {paper.journal.slice(0, 50).map((j) => (
                <tr key={j.id}>
                  <td className="text-nowrap">{j.date}</td>
                  <td className="fw-semibold">{j.symbol}</td>
                  <td><span className={`badge ${j.side === "BUY" ? "bg-success" : "bg-danger"}`}>{j.side}</span></td>
                  <td className="text-end">{num(j.qty, 4)}</td>
                  <td className="text-end">{inr(j.price)}</td>
                  <td className="text-end d-none d-md-table-cell">{inr0(j.value)}</td>
                  <td className="small d-none d-md-table-cell">{j.note}</td>
                </tr>
              ))}
              {!paper.journal.length && <tr><td colSpan={7} className="text-secondary">{t("noTrades")}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {resetOpen && (
        <AuriConfirmCard
          title={t("resetPaper")}
          lines={[t("resetConfirm"), "Paper only — no broker, no live order, no real money."]}
          confirmLabel={t("resetPaper")}
          onCancel={() => setResetOpen(false)}
          onConfirm={() => {
            setPaper(defaultPaper());
            setBuyOpen(false);
            setSellPos(null);
            setResetOpen(false);
            pushToast(t("toastReset"));
          }}
        />
      )}
      {buyOpen && (
        <div className="modal-backdrop-custom" onClick={() => setBuyOpen(false)}>
          <div className="modal-dialog-custom" onClick={(e) => e.stopPropagation()}>
            <div className="card">
              <div className="card-header d-flex justify-content-between align-items-center">
                <span className="fw-semibold">{t("buyTicket")}</span>
                <button className="btn btn-sm btn-outline-secondary" onClick={() => setBuyOpen(false)} aria-label={t("close")}>✕</button>
              </div>
              <div className="card-body">
                <label className="form-label" htmlFor="buy-symbol">{t("symbol")}</label>
                <select id="buy-symbol" className="form-select mb-3" value={buySymbol} onChange={(e) => setBuySymbol(e.target.value)}>
                  {props.stocks.slice(0, 200).map((s) => (<option key={s.symbol} value={s.symbol}>{s.symbol} — {s.name} ({inr(s.price)})</option>))}
                </select>
                <label className="form-label" htmlFor="buy-amount">{t("amount")}</label>
                <input id="buy-amount" type="number" className="form-control mb-2" value={buyAmount} onChange={(e) => setBuyAmount(Number(e.target.value))} />
                <p className="small">{t("price")}: {inr(buyPrice)} · {t("shares")}: {num(buyShares, 4)} · {t("cash")}: {inr0(paper.cash)}</p>
                <button className="btn btn-success" onClick={confirmBuy} disabled={buyAmount <= 0 || buyAmount > paper.cash || buyShares <= 0}>{t("confirmBuy")}</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {sellPos && (
        <div className="modal-backdrop-custom" onClick={() => setSellPos(null)}>
          <div className="modal-dialog-custom" onClick={(e) => e.stopPropagation()}>
            <div className="card">
              <div className="card-header d-flex justify-content-between align-items-center">
                <span className="fw-semibold">{t("sellTicket")} — {sellPos.symbol}</span>
                <button className="btn btn-sm btn-outline-secondary" onClick={() => setSellPos(null)} aria-label={t("close")}>✕</button>
              </div>
              <div className="card-body">
                <label className="form-label" htmlFor="sell-qty">{t("qty")} ({t("shares")}: {num(sellPos.qty, 4)})</label>
                <input id="sell-qty" type="number" className="form-control mb-2" value={sellQty} onChange={(e) => setSellQty(Number(e.target.value))} />
                <p className="small">{t("price")}: {inr(priceOf(sellPos.symbol))} · {t("value")}: {inr0(sellQty * priceOf(sellPos.symbol))}</p>
                <button className="btn btn-danger" onClick={confirmSell} disabled={sellQty <= 0}>{t("confirmSell")}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Rule builder ---------------- */

function evalCondition(s: Stock, c: RuleCondition): boolean {
  const v = c.value.trim();
  if (c.field === "zone") return c.op === "eq" ? s.zone === v.toLowerCase() : s.zone !== v.toLowerCase();
  if (c.field === "priceVsSma50") {
    const above = s.price > s.sma50;
    return v.toLowerCase() === "above" ? above : !above;
  }
  const n = Number(v);
  if (Number.isNaN(n)) return false;
  const actual = c.field === "rsi" ? s.rsi : c.field === "score" ? s.score : c.field === "changePct" ? s.changePct : s.divYield;
  if (c.op === "lt") return actual < n;
  if (c.op === "gt") return actual > n;
  return actual === n;
}

function RulesView(props: {
  t: (k: string) => string;
  rules: SavedRule[];
  setRules: (r: SavedRule[]) => void;
  stocks: Stock[];
  pushToast: (m: string) => void;
  onSelect: (s: Stock) => void;
}) {
  const { t } = props;
  const [name, setName] = useState("");
  const [conds, setConds] = useState<RuleCondition[]>([{ id: "c1", field: "rsi", op: "lt", value: "30" }]);
  const [evalId, setEvalId] = useState<string | null>(null);
  const [condSeq, setCondSeq] = useState(2);

  const addCondition = () => {
    setConds([...conds, { id: `c${condSeq}`, field: "score", op: "gt", value: "60" }]);
    setCondSeq(condSeq + 1);
  };

  const saveRule = () => {
    if (!name.trim() || !conds.length) return;
    const rule: SavedRule = { id: `r-${Date.now()}`, name: name.trim(), conditions: conds, created: new Date().toISOString().slice(0, 10) };
    props.setRules([...props.rules, rule]);
    setName("");
    setConds([{ id: `c${condSeq}`, field: "rsi", op: "lt", value: "30" }]);
    setCondSeq(condSeq + 1);
    setEvalId(rule.id);
    props.pushToast(t("toastRuleSaved"));
  };

  const evaluated = useMemo(() => {
    if (!evalId) return null;
    const rule = props.rules.find((r) => r.id === evalId);
    if (!rule) return null;
    const matches = props.stocks.filter((s) => rule.conditions.every((c) => evalCondition(s, c)));
    return { rule, matches };
  }, [evalId, props.rules, props.stocks]);

  return (
    <div>
      <h1 className="h4">{t("rulesTitle")}</h1>
      <p className="text-secondary">{t("rulesIntro")}</p>
      <Disclaimer text={t("noOrdersNote")} />
      <div className="card mb-3">
        <div className="card-body">
          <label className="form-label" htmlFor="rule-name">{t("ruleName")}</label>
          <input id="rule-name" className="form-control mb-3" style={{ maxWidth: 360 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Oversold quality" />
          {conds.map((c, i) => (
            <div key={c.id} className="d-flex gap-2 flex-wrap mb-2 align-items-center">
              <span className="small text-secondary">{t("condition")} {i + 1}</span>
              <select className="form-select w-auto" value={c.field} onChange={(e) => setConds(conds.map((x) => x.id === c.id ? { ...x, field: e.target.value as RuleCondition["field"] } : x))} aria-label={t("field")}>
                <option value="rsi">{t("rsi")}</option>
                <option value="score">{t("score")}</option>
                <option value="priceVsSma50">{t("price")} vs 50-DMA</option>
                <option value="zone">{t("zone")}</option>
                <option value="changePct">{t("change")}%</option>
                <option value="divYield">{t("divYield")}</option>
              </select>
              <select className="form-select w-auto" value={c.op} onChange={(e) => setConds(conds.map((x) => x.id === c.id ? { ...x, op: e.target.value as RuleCondition["op"] } : x))} aria-label={t("operator")}>
                <option value="lt">&lt;</option>
                <option value="gt">&gt;</option>
                <option value="eq">=</option>
              </select>
              <input className="form-control w-auto" style={{ maxWidth: 140 }} value={c.value} onChange={(e) => setConds(conds.map((x) => x.id === c.id ? { ...x, value: e.target.value } : x))} aria-label={t("ruleValue")} placeholder={c.field === "zone" ? "demand" : c.field === "priceVsSma50" ? "above" : "30"} />
              <button className="btn btn-sm btn-outline-danger" onClick={() => setConds(conds.filter((x) => x.id !== c.id))}>{t("delete")}</button>
            </div>
          ))}
          <div className="d-flex gap-2 mt-2">
            <button className="btn btn-outline-secondary" onClick={addCondition}>{t("addCondition")}</button>
            <button className="btn btn-primary" onClick={saveRule}>{t("addRule")}</button>
          </div>
        </div>
      </div>
      {props.rules.length === 0 && <div className="alert alert-info">{t("ruleBuilderEmpty")}</div>}
      <div className="row g-3">
        {props.rules.map((r) => (
          <div className="col-md-6" key={r.id}>
            <div className="card h-100">
              <div className="card-body">
                <div className="d-flex justify-content-between">
                  <h2 className="h6 mb-1">{r.name}</h2>
                  <button className="btn btn-sm btn-outline-danger" onClick={() => props.setRules(props.rules.filter((x) => x.id !== r.id))}>{t("delete")}</button>
                </div>
                <p className="small text-secondary mb-2">
                  {r.conditions.map((c) => `${c.field} ${c.op === "lt" ? "<" : c.op === "gt" ? ">" : "="} ${c.value}`).join(" · ")}
                </p>
                <button className="btn btn-sm btn-outline-primary" onClick={() => setEvalId(r.id)}>{t("evaluate")}</button>
                {evaluated?.rule.id === r.id && (
                  <div className="mt-2">
                    <div className="small fw-semibold mb-1">{t("matches")}: {evaluated.matches.length}</div>
                    {evaluated.matches.length ? (
                      <ul className="list-unstyled mb-0 small">
                        {evaluated.matches.slice(0, 10).map((s) => (
                          <li key={s.symbol}><a href="#" onClick={(e) => { e.preventDefault(); props.onSelect(s); }}>{s.symbol}</a> — {s.name} ({inr(s.price)}, {t("score")} {s.score})</li>
                        ))}
                      </ul>
                    ) : <p className="small text-secondary mb-0">{t("noMatches")}</p>}
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Learn & tax ---------------- */

function LearnView(props: { t: (k: string) => string }) {
  const { t } = props;
  return (
    <div>
      <h1 className="h4">{t("learnTitle")}</h1>
      <MethodologySection t={t} />
      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("taxRef")}</div>
        <div className="card-body">
          <p className="mb-1">{t("taxRefBody")}</p>
          <p className="small text-secondary mb-0">{t("sttNote")}</p>
          <p className="small text-secondary mt-2 mb-0">{t("disclaimerTax")}</p>
        </div>
      </div>
      <div className="card mb-3">
        <div className="card-header fw-semibold">{t("holidays")} · {t("marketHours")}</div>
        <div className="table-responsive">
          <table className="table table-sm mb-0">
            <thead><tr><th>{t("date")}</th><th>{t("reason")}</th></tr></thead>
            <tbody>
              {NSE_HOLIDAYS_2026.map((h) => (
                <tr key={h.date}><td>{h.date} ({h.day})</td><td>{h.name}</td></tr>
              ))}
              {NSE_WEEKEND_FESTIVALS_2026.map((h) => (
                <tr key={h.date}><td>{h.date} ({h.day})</td><td>{h.name}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card-footer small text-secondary">{t("marketHours")} · {t("universeNote")}</div>
      </div>
      <h2 className="h5">{t("lessons")}</h2>
      <div className="row g-3">
        {LEARN_LESSONS.map((l) => (
          <div className="col-md-6" key={l.title}>
            <div className="card h-100"><div className="card-body">
              <h3 className="h6">{l.title}</h3>
              <p className="small mb-0">{l.body}</p>
            </div></div>
          </div>
        ))}
      </div>
    </div>
  );
}
