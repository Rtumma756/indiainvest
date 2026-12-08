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
