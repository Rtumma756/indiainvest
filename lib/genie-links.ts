/**
 * Genie answer link cards (Genie-first home, Dec 8, 2026).
 *
 * Pure derivation only: given a finished turn (user text + Genie's
 * reply) and the app's loaded stocks, pick 1–3 tappable destinations
 * on EXISTING screens. No new screens, no new routes — a link is a
 * { view, symbol? } pair the parent maps to setView / setDetail
 * (deep links ?view=&symbol= resolve the same way on load).
 *
 * Source labelling lives with the caller: app-data answers are
 * "From IndiaInvest", general-knowledge answers "General answer".
 * The model may only quote numbers it was given (snapshot / tools);
 * these links never invent a figure — they only point at screens
 * that show the live data with its own as-of stamp.
 */
import type { Stock } from "./types";

export type AnswerLinkView =
  | "dashboard"
  | "signals"
  | "results"
  | "backtest"
  | "health"
  | "paper"
  | "sectors";

export interface AnswerLink {
  /** i18n key for the card label. */
  labelKey: string;
  view: AnswerLinkView;
  /** Stock the destination is about, when there is one. */
  symbol?: string;
}

export interface AnswerLinks {
  /** Stock mentioned in the turn, if any. */
  symbol?: string;
  links: AnswerLink[];
}

/** Find stocks mentioned in either side of the turn: an exact
 *  symbol token (TCS, RELIANCE) or a company-name mention. */
export function findMentionedStock(
  userText: string,
  modelText: string,
  stocks: Stock[],
): Stock | undefined {
  const hay = ` ${userText} ${modelText} `.toUpperCase();
  const tokens = hay.split(/[^A-Z0-9&]+/).filter(Boolean);
  const bySymbol = stocks.find((s) => tokens.includes(s.symbol.toUpperCase()));
  if (bySymbol) return bySymbol;
  const words = hay.replace(/[^A-Z ]/g, " ");
  return stocks.find((s) => {
    const name = (s.name ?? "").toUpperCase();
    return name.length > 3 && words.includes(` ${name} `);
  });
}

export function deriveAnswerLinks(
  userText: string,
  modelText: string,
  stocks: Stock[],
  researchMode: boolean,
): AnswerLinks {
  const stock = findMentionedStock(userText, modelText, stocks);
  const links: AnswerLink[] = [];
  if (stock) {
    links.push({ labelKey: "genieLinkStock", view: "dashboard", symbol: stock.symbol });
    links.push({ labelKey: "genieLinkResults", view: "results", symbol: stock.symbol });
    links.push({
      labelKey: researchMode ? "genieLinkHealth" : "genieLinkBacktest",
      view: researchMode ? "health" : "backtest",
      symbol: stock.symbol,
    });
  } else if (researchMode) {
    links.push({ labelKey: "genieLinkHealth", view: "health" });
    links.push({ labelKey: "genieLinkSignals", view: "signals" });
    links.push({ labelKey: "genieLinkPaper", view: "paper" });
  } else {
    links.push({ labelKey: "genieLinkSignals", view: "signals" });
    links.push({ labelKey: "genieLinkPaper", view: "paper" });
  }
  return { symbol: stock?.symbol, links: links.slice(0, 3) };
}

/** Condensed 2–3-line summary of a finished reply, for the answer
 *  card (Dec 8, 2026 fix): the first two or three sentences of the
 *  reply, capped at ~280 characters at a word boundary. Pure text
 *  shaping — no new content, nothing invented. An empty reply
 *  summarises to "". */
export function summarizeReply(modelText: string): string {
  const flat = modelText.replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const sentences = flat.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [flat];
  let out = "";
  let cutShort = false;
  for (const s of sentences.slice(0, 3)) {
    const piece = s.trim();
    if (!piece) continue;
    const next = out ? `${out} ${piece}` : piece;
    if (next.length > 280) {
      cutShort = true;
      break;
    }
    out = next;
  }
  if (!out) {
    // One very long first sentence: cut it at a word boundary.
    const cut = flat.slice(0, 280);
    const lastSpace = cut.lastIndexOf(" ");
    out = (lastSpace > 120 ? cut.slice(0, lastSpace) : cut).trim();
    cutShort = flat.length > out.length;
  } else if (sentences.length > 3) {
    cutShort = true;
  }
  return cutShort ? `${out}…` : out;
}
