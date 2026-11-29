import { NextResponse } from "next/server";
import { fetchChart } from "../../../lib/yahoo";

/** GET /api/history?symbol=RELIANCE.NS&range=6mo|2y — daily OHLCV bars. */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") ?? "").trim();
  const range = searchParams.get("range") === "2y" ? "2y" : searchParams.get("range") === "5d" ? "5d" : "6mo";
  if (!symbol) {
    return NextResponse.json({ error: "symbol required" }, { status: 400 });
  }
  const chart = await fetchChart(symbol, range);
  if (!chart) {
    return NextResponse.json({ error: "no data", symbol }, { status: 502 });
  }
  return NextResponse.json({ ...chart, fetchedAt: new Date().toISOString() });
}
