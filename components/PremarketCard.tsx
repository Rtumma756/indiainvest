"use client";

import { useEffect, useState } from "react";
import { num, pct } from "../lib/format";
import {
  confidenceWord,
  fmtShortDate,
  msUntilNextOpenRefresh,
  verdictDir,
  type PremarketChip,
  type PremarketData,
  type Verdict,
} from "../lib/premarket";

/**
 * Pre-market signal card — verdict first, answer in ~2 seconds.
 * Leads the dashboard. Every value is live from /api/premarket; nothing
 * is hardcoded. If a value cannot be fetched its chip shows "unavailable"
 * instead of a stale or fake number. Tap to expand for the chart, the
 * second gap measure (GIFT vs its own prev close — the futures-basis
 * check), sources and recent signals.
 * Refreshes every 10 minutes and again at 9:15:30 IST after the pre-open.
 */

const HISTORY_KEY = "indiainvest-premarket-history";

interface HistoryEntry {
  date: string;
  verdict: Verdict;
  movePct: number;
}

function readHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const arr = raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

const CHIP_LABEL: Record<PremarketChip["id"], string> = {
  fii: "fiiFlow",
  vix: "indiaVix",
  brent: "brentLabel",
  us: "usFutures",
};

const DIR_CLASS: Record<PremarketChip["dir"], string> = {
  bullish: "text-success",
  bearish: "text-danger",
  neutral: "text-warning",
};

function verdictMeta(v: Verdict): { arrow: string; wordKey: string; textClass: string; borderClass: string } {
  if (v === "gap-up") return { arrow: "▲", wordKey: "gapUp", textClass: "text-success", borderClass: "border-success" };
  if (v === "gap-down") return { arrow: "▼", wordKey: "gapDown", textClass: "text-danger", borderClass: "border-danger" };
  return { arrow: "—", wordKey: "flat", textClass: "text-warning", borderClass: "border-warning" };
}

function planKey(v: Verdict, phase: PremarketData["phase"]): string {
  const post = phase === "open";
  if (v === "gap-down") return post ? "planGapDownPost" : "planGapDownPre";
  if (v === "gap-up") return post ? "planGapUpPost" : "planGapUpPre";
  return post ? "planFlatPost" : "planFlatPre";
}

/** Format a chip's day-change base close the same way as its display value. */
function fmtBaseClose(chip: PremarketChip): string {
  if (chip.baseClose == null) return "—";
  if (chip.id === "brent") return `$${chip.baseClose.toFixed(2)}`;
  if (chip.id === "us") return chip.baseClose.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return chip.baseClose.toFixed(2);
}

function Chart({ points, stroke }: { points: [number, number][]; stroke: string }) {
  if (points.length < 2) return null;
  const prices = points.map((p) => p[1]);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = max - min || 1;
  const w = 260;
  const h = 80;
  const xy = points.map(([ts, p], i) => {
    const x = (i / (points.length - 1)) * w;
    const y = h - 6 - ((p - min) / span) * (h - 12);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="w-100" style={{ height: 80 }} role="img" aria-label="GIFT Nifty, last 5 days">
      <polyline points={xy.join(" ")} fill="none" stroke={stroke} strokeWidth="2" />
    </svg>
  );
}

export default function PremarketCard({ t }: { t: (key: string) => string }) {
  const [data, setData] = useState<PremarketData | null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const load = async () => {
    try {
      const res = await fetch("/api/premarket", { cache: "no-store" });
      if (!res.ok) throw new Error(`premarket ${res.status}`);
      const d = (await res.json()) as PremarketData;
      setData(d);
      setError(false);
      // Record today's signal for the history view (one entry per IST date).
      if (d.verdict && d.gift) {
        const prev = readHistory();
        if (!prev.some((h) => h.date === d.istDate)) {
          const next = [{ date: d.istDate, verdict: d.verdict, movePct: d.gift.moveVsNiftyPct }, ...prev].slice(0, 7);
          try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
          } catch {
            /* storage unavailable — history just won't persist */
          }
          setHistory(next);
        }
      }
    } catch {
      setError(true);
    }
  };

  useEffect(() => {
    setHistory(readHistory());
    load();
    const poll = window.setInterval(load, 10 * 60 * 1000);
    // Re-fetch just after the 9:15 pre-open so the card shows the opening verdict.
    const once = window.setTimeout(load, msUntilNextOpenRefresh(new Date()));
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(once);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRetry = () => {
    setError(false);
    setData(null);
    load();
  };

  // The trading day every day-change on the card is measured against.
  const basisDate = data?.chips.find((c) => c.baseDate)?.baseDate ?? null;

  return (
    <div className="card mb-3" data-testid="premarket-card">
      <div className="card-header d-flex justify-content-between align-items-center">
        <span className="fw-semibold">
          {t(data?.phase === "open" ? "premarketOpenTitle" : "premarketTitle")}
        </span>
        <span className="d-flex align-items-center gap-2">
          {data && (
            <span className="small text-secondary">
              {t("asOf")} {data.istTime} IST
            </span>
          )}
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={onRetry} aria-label={t("refresh")}>
            ↻
          </button>
        </span>
      </div>

      {!data && !error && (
        <div className="card-body">
          <p className="text-secondary mb-0">{t("premarketLoading")}</p>
        </div>
      )}

      {!data && error && (
        <div className="card-body">
          <p className="mb-2">{t("premarketError")}</p>
          <button type="button" className="btn btn-sm btn-outline-primary" onClick={onRetry}>
            {t("retry")}
          </button>
        </div>
      )}

      {data && (
        <div className="card-body">
          {!data.gift || !data.verdict ? (
            <div>
              <p className="fw-semibold mb-1">{t("giftUnavailable")}</p>
              <p className="small text-secondary mb-0">
                {t("asOf")} {data.istTime} IST
              </p>
            </div>
          ) : (
            <div>
              <div className={`d-flex align-items-baseline gap-2 flex-wrap ${verdictMeta(data.verdict).textClass}`}>
                <span style={{ fontSize: "1.6rem", lineHeight: 1 }} aria-hidden="true">
                  {verdictMeta(data.verdict).arrow}
                </span>
                <span className="h4 mb-0 fw-bold">{t(verdictMeta(data.verdict).wordKey)}</span>
                <span className="fw-semibold">{pct(data.gift.moveVsNiftyPct)}</span>
              </div>
              <p className="mb-1 mt-2">
                <span className="fw-semibold">{t("giftNiftyLabel")} {num(data.gift.price, 2)}</span>
                <span className="text-secondary small">
                  {" "}· {t("vsNiftyClose")} {data.nifty ? num(data.nifty.close, 2) : "—"}
                  {data.nifty ? ` (${fmtShortDate(data.nifty.closeDate)})` : ""}
                </span>
              </p>
              <p className="small text-secondary mb-2">
                {t("lastTrade")} {data.gift.lastTrade || data.istTime}
                {data.gift.session ? ` · ${data.gift.session}` : ""}
              </p>
              <p className="mb-2">
                <span className="fw-semibold">{t("whyLabel")}: </span>
                {data.drivers.map((d) => t(d)).join(", ")}
              </p>
              {data.confidence && (
                <p className="small mb-2">
                  <span className="fw-semibold">{t("confidenceLabel")}: </span>
                  {data.confidence.agree} of {data.confidence.total} {t(verdictDir(data.verdict) === "bullish" ? "bullishWord" : verdictDir(data.verdict) === "bearish" ? "bearishWord" : "neutralWord")} —{" "}
                  {t(confidenceWord(data.confidence.agree, data.confidence.total))}
                </p>
              )}
            </div>
          )}

          {/* Supporting chips — at most 4, each with a name, a value and a colour. */}
          <div className="row g-2 mt-1">
            {data.chips.map((chip) => {
              const arrow =
                chip.id === "fii"
                  ? chip.display.startsWith("+")
                    ? "▲"
                    : chip.display.startsWith("−")
                      ? "▼"
                      : "—"
                  : chip.changePct == null
                    ? "—"
                    : chip.changePct >= 0
                      ? "▲"
                      : "▼";
              return (
                <div className="col-6" key={chip.id}>
                  <div className={`border rounded p-2 h-100 ${chip.available ? "" : "opacity-75"}`}>
                    <div className="small text-secondary">{t(CHIP_LABEL[chip.id])}</div>
                    {chip.available ? (
                      <div className={`fw-semibold ${DIR_CLASS[chip.dir]}`}>
                        {arrow} {chip.display}
                        {chip.changePct != null && <span className="small"> · {pct(chip.changePct)}</span>}
                      </div>
                    ) : (
                      <div className="fw-semibold text-secondary">{t("chipUnavailable")}</div>
                    )}
                    {chip.id === "fii" && chip.date && <div className="small text-secondary">{chip.date}</div>}
                    {chip.id !== "fii" && chip.asOf && (
                      <div className="small text-secondary">
                        {t("asOf")} {chip.asOf} IST
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {data.verdict && (
            <p className="mb-0 mt-2">
              <span className="fw-semibold">{t("planLabel")}: </span>
              {t(planKey(data.verdict, data.phase))}
            </p>
          )}

          <button
            type="button"
            className="btn btn-sm btn-link p-0 mt-2"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? `▴ ${t("hideDetails")}` : `▾ ${t("tapDetails")}`}
          </button>

          {expanded && (
            <div className="mt-2 pt-2 border-top">
              {data.chart?.points && (
                <div className="mb-2">
                  <div className="small text-secondary mb-1">{t("giftNiftyLabel")} · 5d</div>
                  <Chart points={data.chart.points} stroke={data.verdict === "gap-up" ? "#198754" : data.verdict === "gap-down" ? "#dc3545" : "#ffc107"} />
                  {/* Visible values on the chart: first → last close of the
                      5-day line, computed live from the same points. */}
                  <div className="small text-secondary mt-1">
                    {num(data.chart.points[0][1], 2)} → {num(data.chart.points[data.chart.points.length - 1][1], 2)}
                  </div>
                </div>
              )}
              {data.gift && (
                <p className="small text-secondary mb-1">
                  {t("giftOwnMove")}: {pct(data.gift.moveVsOwnPct)} ({num(data.gift.prevClose, 2)}
                  {data.gift.prevCloseDate ? ` · ${fmtShortDate(data.gift.prevCloseDate)}` : ""})
                </p>
              )}
              {basisDate && (
                <p className="small text-secondary mb-1">{t("pmDayBasis").replace("{date}", fmtShortDate(basisDate))}</p>
              )}
              {data.chips
                .filter((c) => c.available && c.baseClose != null && c.baseDate)
                .map((c) => (
                  <p key={c.id} className="small text-secondary mb-1">
                    {t(CHIP_LABEL[c.id])}: {fmtBaseClose(c)} · {fmtShortDate(c.baseDate as string)}
                  </p>
                ))}
              <p className="small text-secondary mb-1">
                <span className="fw-semibold">{t("sourcesLabel")}: </span>
                {t("giftNiftyLabel")} — giftniftytoday.com (NSE IX); NIFTY 50, India VIX, Brent, US futures — Yahoo Finance;{" "}
                {t("fiiFlow")} — NSE provisional, via JustTicks
                {data.chips[0]?.date ? ` (${data.chips[0].date})` : ""}.
              </p>
              {history.length > 0 && (
                <div className="mb-1">
                  <div className="small fw-semibold">{t("recentSignals")}</div>
                  {history.slice(0, 5).map((h) => (
                    <div key={h.date} className="small text-secondary">
                      {h.date} — {t(verdictMeta(h.verdict).wordKey)} {pct(h.movePct)}
                    </div>
                  ))}
                </div>
              )}
              <p className="small text-secondary mb-0">{t("signalOnly")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
