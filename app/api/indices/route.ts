import { NextResponse } from "next/server";
import { fetchChart } from "../../../lib/yahoo";
import { INDEX_TICKERS } from "../../../lib/universe";

/** GET /api/indices — NIFTY 50, SENSEX, NIFTY Bank, NIFTY IT (from chart meta + last two closes). */
export async function GET() {
  const results = await Promise.allSettled(INDEX_TICKERS.map((ix) => fetchChart(ix.symbol, "5d")));
  const indices = INDEX_TICKERS.map((ix, i) => {
    const res = results[i];
    if (res.status !== "fulfilled" || !res.value) {
      return { symbol: ix.symbol, name: ix.name, price: 0, changePct: 0, asOf: "" };
    }
    const bars = res.value.bars;
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2];
    const price = res.value.meta.price || last?.close || 0;
    const prevClose = prev?.close || res.value.meta.prevClose || price;
    return {
      symbol: ix.symbol,
      name: ix.name,
      price,
      changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : 0,
      asOf: last?.date ?? "",
    };
  });
  return NextResponse.json({ indices, fetchedAt: new Date().toISOString() });
}
