/**
 * Fundamentals from alternative free sources — server-side only.
 *
 * Yahoo's v7 quote endpoint 401s without an authenticated session, so
 * P/E, P/B, ROE, growth, debt, cash flow, promoter holding, dividend
 * yield and market cap are NOT available from Yahoo. This module fetches
 * them from the sources that were verified (Nov 29, 2026, with real
 * calls from the dev environment) to actually return data for Indian
 * stocks, with no key and no browser:
 *
 *  - Screener.in company pages (server-rendered HTML): Stock P/E, book
 *    value, dividend yield, market cap, ROCE, ROE, yearly sales growth,
 *    net-profit growth, OPM, borrowings / net worth (debt-to-equity),
 *    free cash flow, promoter holding (latest quarter).
 *  - Google News RSS: headline tone, scored by a simple keyword rule —
 *    a confirming weight only, never a trigger.
 *
 * Sources that were tested and do NOT work, so are NOT wired:
 *  - NSE India API (403 even with full browser headers).
 *  - Yahoo v6/v7/v10 quote endpoints (401/404 without auth).
 *  - Moneycontrol (200 but 1.4 MB of JS-heavy HTML; Screener already
 *    covers every field it would give).
 *  - Alpha Vantage / FMP / EODHD / Finnhub free tiers: all need an API
 *    key, and no key is available to verify them with — they are NOT
 *    wired. If an owner key is ever added, wire it as an extra fallback
 *    behind an env key (ALPHA_VANTAGE_API_KEY) and verify it live.
 *
 * Rules: only fetch for the stocks actually being viewed/compared —
 * never the whole 200-stock universe at once. Server-side cache with a
 * 1-hour TTL, one retry on failure. Every field is nullable; anything
 * a source does not provide stays null and the UI shows "Not available"
 * — never fabricated, never guessed. EV/EBITDA, analyst ratings,
 * put-call ratio and per-stock FII/DII flows remain unavailable: no
 * verified free source provides them.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** One quarter from the Screener.in quarterly-results table. */
export interface QuarterData {
  label: string; // e.g. "Sep 2026"
  /** Sales, ₹ crore. */
  salesCr: number | null;
  /** Net profit, ₹ crore. */
  netProfitCr: number | null;
  /** Operating profit margin, %. */
  opmPct: number | null;
  /** Earnings per share, ₹. */
  eps: number | null;
}

/**
 * Quarterly results from the same Screener.in company page — the
 * `#quarters` table, standalone figures. Latest quarter is the last
 * column; the previous quarter is one column back; the year-ago
 * quarter is four columns back. Null when the table is missing or
 * has no usable sales row — the UI then says results are unavailable
 * instead of summarising numbers it does not have.
 */
export interface QuarterlyResults {
  latest: QuarterData;
  prevQuarter: QuarterData | null;
  yearAgo: QuarterData | null;
}

export interface Fundamentals {
  symbol: string;
  pe: number | null;
  /** Price / book value, from Screener book value + the live price. */
  pb: number | null;
  /** Dividend yield, %. */
  divYield: number | null;
  /** Market cap, ₹ crore. */
  marketCapCr: number | null;
  /** Return on equity, %. */
  roe: number | null;
  /** Return on capital employed, %. */
  roce: number | null;
  /** Sales growth year on year (latest yearly P&L), %. */
  salesGrowth: number | null;
  /** Net-profit growth year on year (latest yearly P&L), % — a stand-in
   *  for EPS growth, labelled as such in the UI. */
  epsGrowth: number | null;
  /** Operating profit margin, latest year, %. */
  opm: number | null;
  /** Debt-to-equity: borrowings / (equity capital + reserves). */
  debtToEquity: number | null;
  /** Free cash flow, latest year, ₹ crore. */
  fcfCr: number | null;
  /** Promoter holding, latest quarter, %. */
  promoter: number | null;
  /** Quarterly results (latest / previous / year-ago quarter), or null
   *  when the Screener.in quarterly table could not be read. */
  quarterly: QuarterlyResults | null;
  /** Headline tone, -100..+100, rule-based on Google News titles. */
  newsTone: number | null;
  newsToneLabel: string | null;
  newsCount: number;
  source: string;
  fetchedAt: string;
}

const SCREENER_OVERRIDES: Record<string, string> = {
  // Screener slugs that differ from the NSE symbol.
  "L&T": "LT",
};

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** "18,71,008" / "41.2" / "+20%" / "₹ 1,383" -> number, or null. */
function toNum(s: string | undefined | null): number | null {
  if (s == null) return null;
  const cleaned = s.replace(/,/g, "").replace(/%/g, "").replace(/₹/g, "").trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** A table cell that is a plain number (optionally signed, optionally %). "Mar 2026" must NOT match. */
function isNumericCell(s: string): boolean {
  return /^[+-]?[\d,]+(\.\d+)?\s*%?$/.test(s.trim());
}

interface TableRow {
  label: string;
  nums: string[];
}

/** Rows of the first table inside the section with the given id. Defensive: returns [] when the section is missing. */
function sectionRows(html: string, sectionId: string): TableRow[] {
  const i = html.indexOf(`id="${sectionId}"`);
  if (i < 0) return [];
  const seg = html.slice(i, i + 40000);
  const trs = seg.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  const out: TableRow[] = [];
  for (const tr of trs) {
    const cells = [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => stripTags(m[1]));
    if (!cells.length) continue;
    const label = cells[0].replace(/\+$/, "").trim();
    const nums = cells.slice(1).filter(isNumericCell);
    if (nums.length) out.push({ label, nums });
  }
  return out;
}

function rowByLabel(rows: TableRow[], label: string): TableRow | undefined {
  return rows.find((r) => r.label === label);
}

function lastNum(row: TableRow | undefined): number | null {
  if (!row || !row.nums.length) return null;
  return toNum(row.nums[row.nums.length - 1]);
}

interface AlignedRow {
  label: string;
  /** One entry per data column, positionally aligned with `labels`
   *  (null where the cell is empty or non-numeric — a gap never
   *  shifts later columns). */
  values: (number | null)[];
}

interface AlignedTable {
  /** Data-column labels (first cell of the header row is the empty
   *  row-label column and is dropped). */
  labels: string[];
  rows: AlignedRow[];
}

/**
 * A table inside the section with the given id, parsed with column
 * alignment kept: every row keeps one value per data column, so a
 * missing cell cannot silently shift the quarter a figure belongs
 * to. Defensive: empty table when the section or table is missing.
 */
function sectionTable(html: string, sectionId: string): AlignedTable {
  const i = html.indexOf(`id="${sectionId}"`);
  if (i < 0) return { labels: [], rows: [] };
  const seg = html.slice(i, i + 60000);
  const tm = seg.match(/<table[\s\S]*?<\/table>/);
  if (!tm) return { labels: [], rows: [] };
  const trs = tm[0].match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  if (!trs.length) return { labels: [], rows: [] };
  const cellsOf = (tr: string) =>
    [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => stripTags(m[1]));
  const header = cellsOf(trs[0] ?? "");
  const labels = header.slice(1).map((h) => h.trim()).filter(Boolean);
  const rows: AlignedRow[] = [];
  for (const tr of trs.slice(1)) {
    const cells = cellsOf(tr);
    if (!cells.length) continue;
    const label = cells[0].replace(/\+$/, "").trim();
    if (!label) continue;
    rows.push({ label, values: cells.slice(1).map((c) => toNum(c)) });
  }
  return { labels, rows };
}

/** Quarterly results from the `#quarters` table. Null when the table
 *  is missing, has fewer than two quarter columns, or has no usable
 *  sales row — never a partial quarter stitched from wrong columns. */
function parseQuarterly(html: string): QuarterlyResults | null {
  const table = sectionTable(html, "quarters");
  const n = table.labels.length;
  if (n < 2) return null;
  const row = (label: string) => table.rows.find((r) => r.label === label);
  const sales = row("Sales");
  if (!sales || sales.values[n - 1] == null) return null;
  const at = (r: AlignedRow | undefined, col: number): number | null =>
    r && col >= 0 && col < r.values.length ? r.values[col] : null;
  const quarter = (col: number): QuarterData => ({
    label: table.labels[col] ?? "",
    salesCr: at(sales, col),
    netProfitCr: at(row("Net Profit"), col),
    opmPct: at(row("OPM %"), col),
    eps: at(row("EPS in Rs"), col),
  });
  return {
    latest: quarter(n - 1),
    prevQuarter: quarter(n - 2),
    yearAgo: n >= 5 ? quarter(n - 5) : null,
  };
}

/** Top-ratios list (#top-ratios): label -> first number in that row. */
function parseTopRatios(html: string): Record<string, number> {
  const out: Record<string, number> = {};
  const m = html.match(/id="top-ratios"([\s\S]*?)<\/ul>/);
  if (!m) return out;
  const lis = m[1].match(/<li[\s\S]*?<\/li>/g) ?? [];
  for (const li of lis) {
    const nameM = li.match(/<span class="name">([\s\S]*?)<\/span>/);
    const numM = li.match(/<span class="number">([\s\S]*?)<\/span>/);
    if (!nameM || !numM) continue;
    const label = stripTags(nameM[1]);
    const n = toNum(numM[1]);
    if (n != null) out[label] = n;
  }
  return out;
}

async function fetchText(url: string, timeoutMs: number): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8" }, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Word stems only — one entry per stem; the matcher adds s/es/ed/ing. */
const POS_WORDS = [
  "gain", "rise", "up", "surge", "jump", "rally", "record", "profit", "beat",
  "upgrade", "strong", "growth", "robust", "high", "hit", "cross", "bullish",
  "positive", "rebound", "soar", "climb", "outperform", "dividend", "bonus",
];
const NEG_WORDS = [
  "fall", "down", "drop", "plunge", "crash", "slump", "loss", "miss", "downgrade",
  "sell", "weak", "decline", "worry", "probe", "fraud", "default", "bearish",
  "negative", "tumble", "slide", "slip", "cut",
];

/**
 * Rule-based headline tone. Each headline contributes at most +1 / 0 / -1
 * (more positive stems than negative stems, or the reverse), so one loud
 * headline cannot dominate and a repeated word is never double-counted.
 * Score = average net × 100, -100..+100. A keyword rule, not a human
 * read — the UI says so.
 */
function scoreTone(titles: string[]): { score: number; label: string; count: number } {
  const stemRe = (w: string) => new RegExp(`\\b${w}(s|es|ed|ing)?\\b`, "i");
  const posRes = POS_WORDS.map(stemRe);
  const negRes = NEG_WORDS.map(stemRe);
  let net = 0;
  for (const t of titles) {
    const p = posRes.filter((r) => r.test(t)).length;
    const n = negRes.filter((r) => r.test(t)).length;
    net += p > n ? 1 : n > p ? -1 : 0;
  }
  const score = Math.round((net / titles.length) * 100);
  const label = score >= 20 ? "Positive" : score <= -20 ? "Negative" : "Mixed";
  return { score, label, count: titles.length };
}

async function fetchNewsTone(query: string): Promise<{ score: number; label: string; count: number } | null> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const xml = await fetchText(url, 8000);
  if (!xml) return null;
  const titles = [...xml.matchAll(/<title>([\s\S]*?)<\/title>/g)]
    .map((m) => stripTags(m[1]).replace(/\s+-\s+[^-]+$/, "").trim())
    .slice(1, 11)
    .filter(Boolean);
  if (!titles.length) return null;
  return scoreTone(titles);
}

interface CacheEntry {
  at: number;
  data: Fundamentals | null;
}
const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 60 * 1000;

/**
 * Fetch fundamentals for one symbol from Screener.in (+ Google News tone).
 * Returns null when Screener gives nothing usable — the UI then shows
 * "Not available" for those fields. Never throws.
 */
export async function fetchFundamentals(symbol: string, displayName?: string): Promise<Fundamentals | null> {
  const sym = symbol.replace(/\.NS$|\.BO$/i, "").toUpperCase();
  const hit = cache.get(sym);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;
  const slug = SCREENER_OVERRIDES[sym] ?? sym;
  const url = `https://www.screener.in/company/${encodeURIComponent(slug)}/`;
  // Google News tone does not depend on the Screener page, so start it
  // in parallel with the Screener fetch instead of after it — the two
  // round trips used to add up (up to ~30s per symbol on first load).
  const tonePromise = fetchNewsTone(`${displayName ?? sym} stock`);
  let page: string | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await sleep(1500);
    page = await fetchText(url, 10000);
    if (page) break;
  }
  if (!page || !page.includes("top-ratios")) {
    cache.set(sym, { at: Date.now(), data: null });
    return null;
  }

  const ratios = parseTopRatios(page);
  const price = ratios["Current Price"] ?? null;
  const bookValue = ratios["Book Value"] ?? null;
  const pe = ratios["Stock P/E"] ?? null;

  const pl = sectionRows(page, "profit-loss");
  const bs = sectionRows(page, "balance-sheet");
  const cf = sectionRows(page, "cash-flow");
  const sh = sectionRows(page, "shareholding");

  const salesGrowth = lastNum(rowByLabel(pl, "Sales growth"));
  const netProfitRow = rowByLabel(pl, "Net Profit");
  let epsGrowth: number | null = null;
  if (netProfitRow && netProfitRow.nums.length >= 2) {
    const latest = toNum(netProfitRow.nums[netProfitRow.nums.length - 1]);
    const prev = toNum(netProfitRow.nums[netProfitRow.nums.length - 2]);
    if (latest != null && prev != null && prev !== 0) {
      epsGrowth = Math.round(((latest - prev) / Math.abs(prev)) * 1000) / 10;
    }
  }
  const opm = lastNum(rowByLabel(pl, "OPM %"));
  const borrowings = lastNum(rowByLabel(bs, "Borrowings"));
  const equityCap = lastNum(rowByLabel(bs, "Equity Capital"));
  const reserves = lastNum(rowByLabel(bs, "Reserves"));
  const netWorth = (equityCap ?? 0) + (reserves ?? 0);
  const debtToEquity =
    borrowings != null && netWorth > 0 ? Math.round((borrowings / netWorth) * 100) / 100 : null;
  const fcfCr = lastNum(rowByLabel(cf, "Free Cash Flow"));
  const promoterRow = sh.find((r) => r.label.startsWith("Promoters"));
  const promoter = lastNum(promoterRow);

  const tone = await tonePromise;

  const fund: Fundamentals = {
    symbol: sym,
    quarterly: parseQuarterly(page),
    pe,
    pb: price != null && bookValue != null && bookValue !== 0 ? Math.round((price / bookValue) * 100) / 100 : null,
    divYield: ratios["Dividend Yield"] ?? null,
    marketCapCr: ratios["Market Cap"] ?? null,
    roe: ratios["ROE"] ?? null,
    roce: ratios["ROCE"] ?? null,
    salesGrowth,
    epsGrowth,
    opm,
    debtToEquity,
    fcfCr,
    promoter,
    newsTone: tone?.score ?? null,
    newsToneLabel: tone?.label ?? null,
    newsCount: tone?.count ?? 0,
    source: "Screener.in",
    fetchedAt: new Date().toISOString(),
  };
  cache.set(sym, { at: Date.now(), data: fund });
  return fund;
}
