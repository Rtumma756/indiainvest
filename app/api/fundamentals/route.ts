import { NextResponse } from "next/server";
import { fetchFundamentals } from "../../../lib/fundamentals";

/**
 * GET /api/fundamentals?symbol=RELIANCE.NS&name=Reliance%20Industries
 * Fundamentals for ONE stock, fetched on demand (compare/detail only —
 * never the whole universe). Screener.in + Google News tone; cached
 * server-side for 1 hour. 502 when no source returns usable data.
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") ?? "").trim();
  const name = (searchParams.get("name") ?? "").trim() || undefined;
  if (!symbol) {
    return NextResponse.json({ error: "symbol required" }, { status: 400 });
  }
  const fund = await fetchFundamentals(symbol, name);
  if (!fund) {
    return NextResponse.json({ error: "no data", symbol }, { status: 502 });
  }
  return NextResponse.json(fund);
}
