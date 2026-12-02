/**
 * Pre-market signal — pure logic (no I/O, no React).
 *
 * Verdict rule (fixed thresholds, defined once):
 *   GIFT Nifty move vs the previous NIFTY 50 close:
 *   above +0.5% -> gap-up, between -0.5% and +0.5% -> flat, below -0.5% -> gap-down.
 * The verdict is always shown with a colour, an arrow AND a word together,
 * so colour-blind users are not left out.
 *
 * Chips are coloured by what the move means for Indian markets
 * (green = favourable, red = unfavourable, yellow = neutral), NOT by the
 * raw direction of the number: Brent up is red for India (costlier crude),
 * VIX up is red (more fear), FII buying is green, US futures flat is yellow.
 *
 * Honesty note: GIFT Nifty is a futures contract, so it normally trades at
 * a small premium to the NIFTY 50 spot close (the futures basis). The
 * verdict follows the spec measure (GIFT vs NIFTY close), but the card's
 * expanded view also shows GIFT vs its OWN previous close, so the basis
 * is visible and nobody is misled by it.
 */

export type Verdict = "gap-up" | "flat" | "gap-down";
export type ChipDir = "bullish" | "bearish" | "neutral";

export interface PremarketChip {
  id: "fii" | "vix" | "brent" | "us";
  /** Display value, e.g. "+₹604 Cr", "16.10", "$96.22", "7,420.50". */
  display: string;
  /** Day change in % (null when not applicable, e.g. FII net flow). */
  changePct: number | null;
  dir: ChipDir;
  /** Date the figure covers, e.g. "1 Dec 2026" for the FII flow. */
  date?: string;
  /** IST time the quote is as of, e.g. "7:12 PM" — from Yahoo
   * regularMarketTime. Daily figures (FII) carry a date instead. */
  asOf?: string | null;
  /** The close the day change is measured against: its date (ISO) and
   * value. Rendered in the expanded view so a move is never unexplained. */
  baseDate?: string | null;
  baseClose?: number | null;
  available: boolean;
}

export interface PremarketData {
  fetchedAt: string; // ISO timestamp of the server fetch
  istTime: string; // e.g. "6:22 PM" — fetch time in IST
  istDate: string; // e.g. "2 Dec 2026"
  phase: "premarket" | "open"; // premarket = before the 9:15 IST open
  gift: {
    price: number;
    prevClose: number; // GIFT's own previous close
    prevCloseDate: string | null; // date of GIFT's own previous close (ISO)
    lastTrade: string; // e.g. "6:22 PM IST" — the quote's own time, not the fetch time
    session: string; // e.g. "Session 2 Normal Market Open"
    moveVsNiftyPct: number; // (gift - niftyClose) / niftyClose — the verdict measure
    moveVsOwnPct: number; // (gift - giftPrevClose) / giftPrevClose — the basis check
  } | null;
  nifty: { close: number; closeDate: string } | null;
  chips: PremarketChip[];
  verdict: Verdict | null; // null when GIFT is unavailable
  /** i18n keys for the why-line fragments, in display order (max 3). */
  drivers: string[];
  confidence: { agree: number; total: number; dir: "bullish" | "bearish" | "neutral" } | null;
  chart: { points: [number, number][] } | null; // GIFT 5-day points, [epochMs, price]
}

export const VERDICT_UP = 0.5;
export const VERDICT_DOWN = -0.5;

/** "2026-12-02" -> "2 Dec 2026". Pure; used for every date the
 *  pre-market card shows (close dates, day-change bases). */
export function fmtShortDate(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return iso;
  return `${d} ${months[m - 1]} ${y}`;
}

export function verdictFor(movePct: number): Verdict {
  if (movePct > VERDICT_UP) return "gap-up";
  if (movePct < VERDICT_DOWN) return "gap-down";
  return "flat";
}

export function verdictDir(v: Verdict): "bullish" | "bearish" | "neutral" {
  return v === "gap-up" ? "bullish" : v === "gap-down" ? "bearish" : "neutral";
}

/** Fixed driver thresholds — a chip only earns a why-line fragment when it moves enough to matter. */
export const DRIVER_THRESHOLDS = {
  brentPct: 1, // Brent day move >= 1%
  vixPct: 3, // VIX day move >= 3%
  fiiCr: 500, // FII net flow >= ₹500 Cr either way
  usPct: 0.5, // US futures day move >= 0.5%
} as const;

export interface DriverInputs {
  brentChangePct: number | null;
  vixChangePct: number | null;
  fiiNetCr: number | null;
  usChangePct: number | null;
}

/** Build the why-line driver keys from the chips. Neutral US is included
 * as a steadying offset only when another driver is present. */
export function driversFor(d: DriverInputs): string[] {
  const out: string[] = [];
  if (d.brentChangePct != null && d.brentChangePct >= DRIVER_THRESHOLDS.brentPct) out.push("driverCrudeUp");
  else if (d.brentChangePct != null && d.brentChangePct <= -DRIVER_THRESHOLDS.brentPct) out.push("driverCrudeDown");
  if (d.vixChangePct != null && d.vixChangePct >= DRIVER_THRESHOLDS.vixPct) out.push("driverVixUp");
  else if (d.vixChangePct != null && d.vixChangePct <= -DRIVER_THRESHOLDS.vixPct) out.push("driverVixDown");
  if (d.fiiNetCr != null && d.fiiNetCr >= DRIVER_THRESHOLDS.fiiCr) out.push("driverFiiBought");
  else if (d.fiiNetCr != null && d.fiiNetCr <= -DRIVER_THRESHOLDS.fiiCr) out.push("driverFiiSold");
  if (d.usChangePct != null && d.usChangePct >= DRIVER_THRESHOLDS.usPct) out.push("driverUsUp");
  else if (d.usChangePct != null && d.usChangePct <= -DRIVER_THRESHOLDS.usPct) out.push("driverUsDown");
  else if (d.usChangePct != null && out.length > 0) out.push("driverUsFlat");
  if (out.length === 0) return ["driverNone"];
  return out.slice(0, 3);
}

/** Chip direction uses the SAME thresholds as the drivers, so a chip never
 * shows red while the why line ignores it (or vice versa). */
export function chipDir(id: PremarketChip["id"], changePct: number | null, fiiNetCr?: number | null): ChipDir {
  if (id === "fii") {
    if (fiiNetCr == null) return "neutral";
    if (fiiNetCr >= DRIVER_THRESHOLDS.fiiCr) return "bullish";
    if (fiiNetCr <= -DRIVER_THRESHOLDS.fiiCr) return "bearish";
    return "neutral";
  }
  if (changePct == null) return "neutral";
  const t = id === "vix" ? DRIVER_THRESHOLDS.vixPct : id === "brent" ? DRIVER_THRESHOLDS.brentPct : DRIVER_THRESHOLDS.usPct;
  if (id === "brent" || id === "vix") {
    // Up is bad for India for Brent (costlier crude) and VIX (more fear).
    if (changePct >= t) return "bearish";
    if (changePct <= -t) return "bullish";
    return "neutral";
  }
  if (changePct >= t) return "bullish";
  if (changePct <= -t) return "bearish";
  return "neutral";
}

export function confidenceFor(chips: PremarketChip[], verdict: Verdict): PremarketData["confidence"] {
  const dir = verdictDir(verdict);
  const available = chips.filter((c) => c.available);
  if (!available.length) return null;
  const agree = available.filter((c) => c.dir === dir).length;
  return { agree, total: available.length, dir };
}

export function confidenceWord(agree: number, total: number): "confidenceWeak" | "confidenceMixed" | "confidenceStrong" {
  if (total <= 0) return "confidenceWeak";
  if (agree <= 1) return "confidenceWeak";
  if (agree === 2) return "confidenceMixed";
  return "confidenceStrong";
}

/* ---------------- IST helpers ---------------- */

/** IST parts for a Date, using the IANA zone (no manual UTC+5:30 math). */
export function istParts(d: Date): { ymd: string; dateStr: string; timeStr: string; minutes: number } {
  const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
  const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
  const numFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
  const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
  const hm = hmFmt.format(d).split(":");
  return {
    ymd: numFmt.format(d),
    dateStr: dateFmt.format(d),
    timeStr: timeFmt.format(d),
    minutes: Number(hm[0]) * 60 + Number(hm[1]),
  };
}

/** Milliseconds until the next 9:15:30 IST — the refresh point after the pre-open. */
export function msUntilNextOpenRefresh(now: Date): number {
  // 9:15:30 IST = 03:45:30 UTC.
  const target = new Date(now);
  target.setUTCHours(3, 45, 30, 0);
  if (target.getTime() <= now.getTime()) target.setUTCDate(target.getUTCDate() + 1);
  return target.getTime() - now.getTime();
}
