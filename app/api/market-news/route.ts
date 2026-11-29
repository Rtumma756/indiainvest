import { NextResponse } from "next/server";
import { fetchMarketNews } from "../../../lib/market-news";

/** GET /api/market-news — top market-moving headlines, verbatim from Google News RSS. */
export async function GET() {
  const data = await fetchMarketNews();
  if (!data) return NextResponse.json({ error: "unavailable" }, { status: 502 });
  return NextResponse.json(data);
}
