import { NextResponse } from "next/server";
import { fetchChart } from "../../../lib/yahoo";
import {
  chipDir,
  confidenceFor,
  driversFor,
  istParts,
  verdictFor,
  type PremarketChip,
  type PremarketData,
} from "../../../lib/premarket";

/**
 * GET /api/premarket — the pre-market signal card's data, all live.
 *
 * Sources (all free, no keys):
 * - GIFT Nifty: giftniftytoday.com (NSE IX quote, server-rendered page with
 *   stable data-tg / data-g hooks) + its /api/chart?range=5d for the chart.
 *   Yahoo Finance has NO GIFT Nifty symbol (verified: symbol search returns
 *   0 quotes), and NSE's own site 403s datacenter IPs, so this page is the
 *   live source. If it fails to parse, the card shows GIFT as unavailable
 *   rather than a stale or invented number.
 * - NIFTY 50 close, India VIX, Brent, US futures: Yahoo Finance v8 chart.
 *   Day changes come from the last two daily bars (chartPreviousClose is
 *   unreliable for futures — ES=F's was a stale contract-roll value).
 * - FII flow: NSE's provisional daily cash-market figures, republished by
 *   JustTicks (NSE 403s from servers). Parsed from the server-rendered
 *   "Latest" table row and validated (net = buy - sell for both FII and
 *   DII, date within 10 days, NIFTY close cross-checked against Yahoo).
 *   FII figures publish after the close (~6-7:30 PM IST), so the card
 *   always shows the latest session WITH its date — never today's guess.
 *
 * 60-second server cache: fresh enough for a morning signal, light on the
 * sources. Any single source failing only blanks its own chip.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const CACHE_TTL_MS = 60 * 1000;
let cache: { at: number; data: PremarketData } | null = null;

async function fetchText(url: string, timeoutMs = 8000): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/json" }, signal: ctrl.signal, next: { revalidate: 0 } });
    clearTimeout(t);
    if (!res.ok) return null;
    return res.text();
  } catch {
    return null;
  }
}

const num = (s: string | undefined | null): number | null => {
  if (!s) return null;
  const v = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(v) ? v : null;
};

/** Parse the GIFT Nifty quote out of giftniftytoday.com's server-rendered page. */
function parseGift(html: string): { price: number; prevClose: number; lastTrade: string; session: string } | null {
  const price = num(html.match(/data-tg="price">([\d,]+\.\d+)</)?.[1]);
  const prevClose = num(html.match(/data-g="prevClose">([\d,]+\.\d+)</)?.[1]);
  const lastTrade = html.match(/data-g="ts">([^<]+)</)?.[1]?.trim() ?? "";
  const session = html.match(/data-status-label>([^<]+)</)?.[1]?.trim() ?? "";
  if (price == null || prevClose == null) return null;
  // Sanity: a real GIFT Nifty quote lives in this band and never moves 10% in a day.
  if (price < 15000 || price > 35000 || prevClose < 15000 || prevClose > 35000) return null;
  if (Math.abs(price / prevClose - 1) > 0.1) return null;
  return { price, prevClose, lastTrade, session };
}

/** Parse the GIFT 5-day chart points out of the site's JSON chart endpoint. */
function parseGiftChart(text: string): [number, number][] | null {
  try {
    const j = JSON.parse(text) as { points?: unknown };
    if (!Array.isArray(j.points)) return null;
    const pts = (j.points as unknown[])
      .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] as [number, number] : null))
      .filter((p): p is [number, number] => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 15000 && p[1] < 35000);
    if (pts.length < 10) return null;
    return pts.slice(-150);
  } catch {
    return null;
  }
}

interface FiiRow {
  date: string; // "01 Dec 2026"
  fiiNet: number; // ₹ crore
  diiNet: number; // ₹ crore
  niftyClose: number;
}

/** Parse the latest FII/DII row out of JustTicks' server-rendered table. */
function parseFii(html: string): FiiRow | null {
  const tag = html.indexOf('rowTag">Latest');
  if (tag < 0) return null;
  const rowStart = html.lastIndexOf("<tr>", tag);
  const rowEnd = html.indexOf("</tr>", tag);
  if (rowStart < 0 || rowEnd < 0) return null;
  const row = html.slice(rowStart, rowEnd);
  const dateM = row.match(/(\d{2} [A-Za-z]{3} \d{4})/);
  // Strip style attributes first: the net bars carry width:4.0338...% values
  // that are not data and would corrupt the column order.
  const clean = row.replace(/style="[^"]*"/g, "");
  const nums = [...clean.matchAll(/(-?[\d,]+\.\d+)/g)].map((m) => num(m[1]));
  // Row order: FII buy, FII sell, FII net, DII buy, DII sell, DII net,
  // Combined net, NIFTY close, NIFTY chg%.
  if (!dateM || nums.length < 8 || nums.some((n) => n == null)) return null;
  const [fiiBuy, fiiSell, fiiNet, diiBuy, diiSell, diiNet, combined, niftyClose] = nums as number[];
  // Validate: net must equal buy - sell (within rounding) for both sides,
  // and combined must equal FII net + DII net.
  if (Math.abs(fiiBuy - fiiSell - fiiNet) > 1 || Math.abs(diiBuy - diiSell - diiNet) > 1) return null;
  if (Math.abs(fiiNet + diiNet - combined) > 1) return null;
  if (Math.abs(fiiNet) > 100000 || Math.abs(diiNet) > 100000) return null;
  const d = new Date(dateM[1]);
  if (Number.isNaN(d.getTime())) return null;
  if (Date.now() - d.getTime() > 10 * 24 * 3600 * 1000 || d.getTime() > Date.now() + 24 * 3600 * 1000) return null;
  return { date: dateM[1], fiiNet, diiNet, niftyClose };
}

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return NextResponse.json(cache.data);
  }

  const now = new Date();
  const ist = istParts(now);
  const phase: PremarketData["phase"] = ist.minutes < 9 * 60 + 15 ? "premarket" : "open";

  const [niftyRes, vixRes, brentRes, esRes, giftHtml, giftChartText, fiiHtml] = await Promise.all([
    fetchChart("^NSEI", "5d"),
    fetchChart("^INDIAVIX", "5d"),
    fetchChart("BZ=F", "5d"),
    fetchChart("ES=F", "5d"),
    fetchText("https://giftniftytoday.com/"),
    fetchText("https://giftniftytoday.com/api/chart?range=5d"),
    fetchText("https://justticks.in/fii-dii-data"),
  ]);

  /* ---- NIFTY 50 reference close ---- */
  let nifty: PremarketData["nifty"] = null;
  let niftyPrevDate: string | null = null;
  if (niftyRes) {
    const bars = niftyRes.bars;
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2];
    // Today's daily bar exists before the close (in-progress price) — the
    // reference is only today's bar once the market has closed (15:45 IST
    // to let the bar settle). On a holiday there is no today bar at all,
    // so the last bar IS the latest close.
    const ref = last && last.date === ist.ymd && ist.minutes < 15 * 60 + 45 ? prev ?? last : last;
    if (ref) {
      nifty = { close: ref.close, closeDate: ref.date };
      const refIdx = bars.indexOf(ref);
      niftyPrevDate = bars[refIdx - 1]?.date ?? null;
    }
  }

  /* ---- GIFT Nifty ---- */
  const giftRaw = giftHtml ? parseGift(giftHtml) : null;
  const chartPoints = giftChartText ? parseGiftChart(giftChartText) : null;
  let gift: PremarketData["gift"] = null;
  if (giftRaw && nifty) {
    gift = {
      price: giftRaw.price,
      prevClose: giftRaw.prevClose,
      // GIFT's own previous close is dated on the NSE calendar — the
      // trading day before the NIFTY reference close.
      prevCloseDate: niftyPrevDate,
      lastTrade: giftRaw.lastTrade,
      session: giftRaw.session,
      moveVsNiftyPct: ((giftRaw.price - nifty.close) / nifty.close) * 100,
      moveVsOwnPct: ((giftRaw.price - giftRaw.prevClose) / giftRaw.prevClose) * 100,
    };
  }

  /* ---- Day-change helper: live price vs the previous daily close ----
   * The quote's own as-of time (Yahoo regularMarketTime, IST) and the
   * base close's date/value travel with the result, so the card can show
   * them — a quote without its time, and a day change without its base,
   * is what made two loads look inconsistent. */
  const dayChange = (res: Awaited<ReturnType<typeof fetchChart>>): { price: number; changePct: number; asOf: string | null; baseDate: string | null; baseClose: number | null } | null => {
    if (!res) return null;
    const bars = res.bars;
    const prev = bars[bars.length - 2];
    const price = res.meta.price || bars[bars.length - 1]?.close || 0;
    if (!price || !prev) return null;
    return {
      price,
      changePct: ((price - prev.close) / prev.close) * 100,
      asOf: res.meta.marketTime ? istParts(new Date(res.meta.marketTime * 1000)).timeStr : null,
      baseDate: prev.date,
      baseClose: prev.close,
    };
  };

  const vix = dayChange(vixRes);
  const brent = dayChange(brentRes);
  const es = dayChange(esRes);

  /* ---- FII flow (latest session, with its date) ---- */
  const fii = fiiHtml ? parseFii(fiiHtml) : null;
  // Cross-check: the row's NIFTY close should match Yahoo's bar for that date.
  // If the sources disagree, do not show a number we cannot trust.
  const fiiTrusted = fii && (!niftyRes || (() => {
    const bar = niftyRes.bars.find((b) => {
      const d = new Date(`${fii.date} UTC`);
      return !Number.isNaN(d.getTime()) && b.date === d.toISOString().slice(0, 10);
    });
    return !bar || Math.abs(bar.close - fii.niftyClose) / bar.close <= 0.01;
  })()) ? fii : null;

  const chips: PremarketChip[] = [
    fiiTrusted
      ? {
          id: "fii",
          display: `${fiiTrusted.fiiNet >= 0 ? "+" : "−"}₹${Math.abs(Math.round(fiiTrusted.fiiNet)).toLocaleString("en-IN")} Cr`,
          changePct: null,
          dir: chipDir("fii", null, fiiTrusted.fiiNet),
          date: fiiTrusted.date,
          available: true,
        }
      : { id: "fii", display: "", changePct: null, dir: "neutral", available: false },
    vix
      ? { id: "vix", display: vix.price.toFixed(2), changePct: vix.changePct, dir: chipDir("vix", vix.changePct), asOf: vix.asOf, baseDate: vix.baseDate, baseClose: vix.baseClose, available: true }
      : { id: "vix", display: "", changePct: null, dir: "neutral", available: false },
    brent
      ? { id: "brent", display: `$${brent.price.toFixed(2)}`, changePct: brent.changePct, dir: chipDir("brent", brent.changePct), asOf: brent.asOf, baseDate: brent.baseDate, baseClose: brent.baseClose, available: true }
      : { id: "brent", display: "", changePct: null, dir: "neutral", available: false },
    es
      ? { id: "us", display: es.price.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), changePct: es.changePct, dir: chipDir("us", es.changePct), asOf: es.asOf, baseDate: es.baseDate, baseClose: es.baseClose, available: true }
      : { id: "us", display: "", changePct: null, dir: "neutral", available: false },
  ];

  const verdict = gift ? verdictFor(gift.moveVsNiftyPct) : null;
  const drivers = driversFor({
    brentChangePct: brent?.changePct ?? null,
    vixChangePct: vix?.changePct ?? null,
    fiiNetCr: fiiTrusted?.fiiNet ?? null,
    usChangePct: es?.changePct ?? null,
  });
  const confidence = verdict ? confidenceFor(chips, verdict) : null;

  const data: PremarketData = {
    fetchedAt: now.toISOString(),
    istTime: ist.timeStr,
    istDate: ist.dateStr,
    phase,
    gift,
    nifty,
    chips,
    verdict,
    drivers,
    confidence,
    chart: chartPoints ? { points: chartPoints } : null,
  };
  cache = { at: Date.now(), data };
  return NextResponse.json(data);
}
