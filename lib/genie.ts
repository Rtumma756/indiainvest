/**
 * IndiaInvest "Genie" — a floating helper built on the app's own data.
 *
 * Client-side only: keyword/intent matching over a fixed knowledge base
 * in English, Telugu and Gujarati. No API key, no backend call, no cost,
 * no LLM — Genie answers from the app's live state (stocks, signals,
 * Today's Market Summary, compare tray, paper account) and from fixed guidance
 * text about how each feature works.
 *
 * Compliance: guidance answers that touch suggestions always carry the
 * short disclaimer in the user's language. Signals are screening results,
 * never recommendations. Genie never invents values: when the live data
 * is still loading or unavailable it says so.
 */
import { buildAnalystTake } from "./analyst";
import { explainStock, renderExplLine, renderExplanationText } from "./explain";
import { computeCompanyHealth, healthSummary } from "./health";
import { inr0, mcapCr, pct } from "./format";
import type { Fundamentals } from "./fundamentals";
import type { Lang } from "./i18n";
import type { MarketNewsResult } from "./market-news";
import { detectPortfolioRisks, detectWatchlistRisks } from "./risk";
import { sectorStats } from "./sectors";
import { evaluateThesis, thesisStatusLine, type Thesis } from "./thesis";
import type { IndexQuote, PaperState, Signal, Stock } from "./types";
import { describeFired, type FiredAlert, type Watchlist } from "./watchlist";
import { UNIVERSE, type UniverseEntry } from "./universe";

export interface GenieContext {
  stocks: Stock[];
  signals: Signal[];
  indices: IndexQuote[];
  loading: boolean;
  sampleMode: boolean;
  dataAsOf: string;
  regimeLabel: string;
  minRR: number;
  compareSyms: string[];
  paper: PaperState;
  /** Phase 2–3 state, for the Phase 4 research mode. Optional so
   *  older callers keep working. */
  theses?: Thesis[];
  watchlists?: Watchlist[];
  firedAlerts?: FiredAlert[];
}

export interface GenieContext {
  stocks: Stock[];
  signals: Signal[];
  indices: IndexQuote[];
  loading: boolean;
  sampleMode: boolean;
  dataAsOf: string;
  regimeLabel: string;
  minRR: number;
  compareSyms: string[];
  paper: PaperState;
}

/** Detect the question's language from its script; fall back to the app language. */
export function detectLang(text: string, fallback: Lang): Lang {
  let te = 0;
  let gu = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x0c00 && c <= 0x0c7f) te++;
    else if (c >= 0x0a80 && c <= 0x0aff) gu++;
  }
  if (te > 0 && te >= gu) return "te";
  if (gu > 0) return "gu";
  return fallback;
}

export const DISCLAIMER: Record<Lang, string> = {
  en: "Signals only — not investment advice. Paper trading only; the app never places a live order.",
  te: "సిగ్నల్స్ మాత్రమే — ఇది పెట్టుబడి సలహా కాదు. పేపర్ ట్రేడింగ్ మాత్రమే; ఈ యాప్ నిజమైన ఆర్డర్ వేయదు.",
  gu: "આ માત્ર સિગ્નલ છે, રોકાણ સલાહ નથી. અહીં માત્ર પેપર ટ્રેડિંગ છે. એપ ક્યારેય ખરો ઓર્ડર મૂકતી નથી.",
};

const ZONE_LABEL: Record<Lang, Record<string, string>> = {
  en: { demand: "demand", mid: "mid", supply: "supply", up: "up", flat: "flat", down: "down" },
  te: { demand: "డిమాండ్", mid: "మధ్య", supply: "సరఫరా", up: "పైకి", flat: "సమతలం", down: "కిందికి" },
  gu: { demand: "ડિમાન્ડ", mid: "વચ્ચે", supply: "સપ્લાય", up: "ઉપર", flat: "સપાટ", down: "નીચે" },
};

const REGIME_LABEL: Record<Lang, Record<string, string>> = {
  en: { on: "Risk-on", off: "Risk-off", mixed: "Mixed" },
  te: { on: "రిస్క్-ఆన్", off: "రిస్క్-ఆఫ్", mixed: "మిశ్రమం" },
  gu: { on: "રિસ્ક-ઓન", off: "રિસ્ક-ઓફ", mixed: "મિશ્ર" },
};

type AnswerFn = (lang: Lang, ctx: GenieContext) => string;

interface Intent {
  id: string;
  keywords: Record<Lang, string[]>;
  answer: AnswerFn | Record<Lang, string>;
}

function fixed(text: Record<Lang, string>): (lang: Lang) => string {
  return (lang) => text[lang];
}

function withDisclaimer(lang: Lang, body: string): string {
  return `${body}\n\n${DISCLAIMER[lang]}`;
}

const VIX_LEVEL: Record<Lang, Record<string, string>> = {
  en: { calm: "calm", elevated: "elevated", high: "high" },
  te: { calm: "ప్రశాంతం", elevated: "ఎక్కువ", high: "చాలా ఎక్కువ" },
  gu: { calm: "શાંત", elevated: "ઊંચો", high: "ખૂબ ઊંચો" },
};

/* ---------------- Contextual answers (from live app state) ---------------- */

function todayAnswer(lang: Lang, ctx: GenieContext): string {
  if (ctx.loading || !ctx.stocks.length) {
    return {
      en: "The market data is still loading — give it a few seconds, then ask me again and I'll read out today's picture.",
      te: "మార్కెట్ డేటా ఇంకా లోడ్ అవుతోంది — కొన్ని సెకన్లు ఆగి మళ్లీ అడగండి, నేటి పరిస్థితిని చెబుతాను.",
      gu: "માર્કેટનો ડેટા હજુ આવી રહ્યો છે. થોડી વાર રાહ જુઓ, પછી ફરી પૂછો. હું આજની સ્થિતિ કહીશ.",
    }[lang];
  }
  const take = buildAnalystTake(ctx.stocks, ctx.indices, ctx.signals, ctx.regimeLabel, ctx.dataAsOf, ctx.sampleMode, ctx.minRR);
  if (!take.hasData) {
    return {
      en: "Today's live data didn't load, so I can't read out a picture right now. Try the Refresh data button at the top, then ask me again.",
      te: "నేటి లైవ్ డేటా లోడ్ కాలేదు, కాబట్టి ఇప్పుడు పరిస్థితి చెప్పలేను. పైన ఉన్న Refresh data బటన్ నొక్కి మళ్లీ అడగండి.",
      gu: "આજનો ડેટા મળ્યો નથી, એટલે હું અત્યારે સ્થિતિ કહી શકતો નથી. ઉપરનું Refresh data બટન દબાવો અને ફરી પૂછો.",
    }[lang];
  }
  const regimeKey = take.regimeKey === "regimeRiskOn" ? "on" : take.regimeKey === "regimeRiskOff" ? "off" : "mixed";
  const regime = REGIME_LABEL[lang][regimeKey];
  const top = take.topSignals.map((s) => `${s.symbol} ${s.score}`).join(", ") || "—";
  const leaders = take.leaders.map((l) => `${l.sector} ${pct(l.changePct, 1)}`).join(", ") || "—";
  const laggards = take.laggards.map((l) => `${l.sector} ${pct(l.changePct, 1)}`).join(", ") || "—";
  const vix = take.watch.find((w) => w.kind === "vix");
  const vixPart = vix
    ? {
        en: `India VIX ${vix.vix} (${VIX_LEVEL.en[vix.level ?? "elevated"]}).`,
        te: `India VIX ${vix.vix} (${VIX_LEVEL.te[vix.level ?? "elevated"]}).`,
        gu: `India VIX ${vix.vix} (${VIX_LEVEL.gu[vix.level ?? "elevated"]}).`,
      }[lang]
    : "";
  const body = {
    en: `Here's today's picture (${take.asOfDate}). Market: ${regime}. ${take.breadthPct}% of the 200 stocks are in an uptrend; average score ${take.avgScore}/100. Top signals: ${top}. Best sectors: ${leaders}. Weakest: ${laggards}. ${vixPart}`,
    te: `నేటి పరిస్థితి (${take.asOfDate}). మార్కెట్: ${regime}. 200 స్టాక్‌లలో ${take.breadthPct}% పైకి వెళ్తున్న ధోరణిలో ఉన్నాయి; సగటు స్కోరు ${take.avgScore}/100. అగ్ర సిగ్నల్స్: ${top}. ఉత్తమ రంగాలు: ${leaders}. బలహీనమైనవి: ${laggards}. ${vixPart}`,
    gu: `આજની સ્થિતિ (${take.asOfDate}). બજાર: ${regime}. 200 શેરમાંથી ${take.breadthPct}% ઉપર જઈ રહ્યા છે. સરેરાશ સ્કોર ${take.avgScore} છે. ટોચના સિગ્નલ: ${top}. સૌથી સારા ક્ષેત્રો: ${leaders}. સૌથી નબળા: ${laggards}. ${vixPart}`,
  }[lang];
  return withDisclaimer(lang, body);
}

function suggestAnswer(lang: Lang, ctx: GenieContext): string {
  // Hard rule (assessment §2D, same as the UI): never voice a confident
  // signal when the data is incomplete or stale.
  if (ctx.sampleMode || (ctx.stocks.length > 0 && ctx.stocks.length < 100)) {
    return withDisclaimer(
      lang,
      {
        en: "I can't read out signals right now — the data is incomplete, so the app hides the list instead of showing a confident score. Press Refresh data at the top, then ask me again.",
        te: "ప్రస్తుతం సిగ్నల్స్ చెప్పలేను — డేటా అసంపూర్ణంగా ఉంది, కాబట్టి నమ్మకంగా కనిపించే స్కోరు చూపించకుండా యాప్ జాబితాను దాచింది. పైన Refresh data నొక్కి మళ్లీ అడగండి.",
        gu: "હું અત્યારે સિગ્નલ કહી શકતો નથી — ડેટા અધૂરો છે, એટલે ભરોસાપાત્ર લાગતો સ્કોર બતાવવાને બદલે એપે યાદી છુપાવી છે. ઉપરનું Refresh data દબાવો અને ફરી પૂછો.",
      }[lang],
    );
  }
  if (ctx.loading || !ctx.stocks.length) {
    return {
      en: "The data is still loading — ask me again in a few seconds and I'll read out the top signals.",
      te: "డేటా ఇంకా లోడ్ అవుతోంది — కొన్ని సెకన్లు ఆగి మళ్లీ అడగండి, అగ్ర సిగ్నల్స్ చెబుతాను.",
      gu: "ડેટા હજુ આવી રહ્યો છે. થોડી વાર પછી ફરી પૂછો. હું ટોચના સિગ્નલ કહીશ.",
    }[lang];
  }
  const top = ctx.signals.slice(0, 3);
  const lines = top.map(
    (s) =>
      ({
        en: `${s.symbol} — score ${s.score}, entry ${inr0(s.entry)}, stop ${inr0(s.stop)}, target ${inr0(s.target)} (R:R ${s.rr.toFixed(1)})`,
        te: `${s.symbol} — స్కోరు ${s.score}, ఎంట్రీ ${inr0(s.entry)}, స్టాప్ ${inr0(s.stop)}, లక్ష్యం ${inr0(s.target)} (R:R ${s.rr.toFixed(1)})`,
        gu: `${s.symbol} — સ્કોર ${s.score}. એન્ટ્રી ${inr0(s.entry)}. સ્ટોપ ${inr0(s.stop)}. લક્ષ્ય ${inr0(s.target)}. R:R ${s.rr.toFixed(1)}.`,
      })[lang],
  );
  const compareNote =
    ctx.compareSyms.length >= 2
      ? {
          en: `You have ${ctx.compareSyms.join(", ")} in Compare — open Compare to see the 29-factor table and the highest-scoring match.`,
          te: `మీరు ${ctx.compareSyms.join(", ")} ను పోలికలో ఉంచారు — 29 అంశాల పట్టిక, అత్యధిక స్కోరు ఉన్న స్టాక్‌ను చూడటానికి Compare తెరవండి.`,
          gu: `તમે ${ctx.compareSyms.join(", ")} ને સરખામણીમાં રાખ્યા છે. 29 પરિબળોનું ટેબલ અને સૌથી વધુ સ્કોરવાળો શેર જોવા Compare ખોલો.`,
        }[lang]
      : {
          en: "To weigh a few names against each other, add 2 to 4 stocks to Compare.",
          te: "కొన్ని పేర్లను ఒకదానితో ఒకటి పోల్చడానికి, 2 నుండి 4 స్టాక్‌లను Compareకు జోడించండి.",
          gu: "થોડા શેરને એકબીજા સાથે સરખાવવા હોય તો 2 થી 4 શેર Compareમાં ઉમેરો.",
        }[lang];
  const head = {
    en: top.length ? "The screen's top signals today are:" : `No signal cleared the R:R ${ctx.minRR} bar today — the screen found nothing that passes every check.`,
    te: top.length ? "ఈరోజు స్క్రీన్ అగ్ర సిగ్నల్స్:" : `నేడు ఏ సిగ్నల్ R:R ${ctx.minRR} గీతను దాటలేదు — ప్రతి పరీక్షలో పాస్ అయ్యేది స్క్రీన్‌కు ఏదీ దొరకలేదు.`,
    gu: top.length ? "આજના ટોચના સિગ્નલ આ રહ્યા:" : `આજે કોઈ સિગ્નલ R:R ${ctx.minRR} થી ઉપર નથી. દરેક તપાસમાં પાસ થાય એવું કંઈ મળ્યું નથી.`,
  }[lang];
  return withDisclaimer(lang, [head, ...lines, compareNote].filter(Boolean).join("\n"));
}

/**
 * Spoken stock answer — numbers first, then the plain-English
 * explanation from lib/explain.ts (why it appears, what is attractive,
 * warning signs, valuation), all from data the app already fetches.
 * Short by design: voice answers stay to a few sentences, and the reply
 * offers to go deeper. When the question asks what to watch (or what
 * would change the view), those sections lead instead.
 */
function stockAnswer(stock: Stock, lang: Lang, text = ""): string {
  const z = ZONE_LABEL[lang];
  const e = explainStock(stock);
  const lower = text.toLowerCase();
  const wantsWatch =
    lower.includes("watch") || lower.includes("monitor") || lower.includes("track") ||
    lower.includes("గమనించ") || lower.includes("జాగ్రత్త") || lower.includes("જોતા") || lower.includes("ધ્યાન");
  const wantsRisk =
    lower.includes("risk") || lower.includes("warn") || lower.includes("danger") || lower.includes("invalid") ||
    lower.includes("change the") || lower.includes("రిస్క్") || lower.includes("హెచ్చరిక") ||
    lower.includes("જોખમ") || lower.includes("ચેતવણી");
  const wantsHealth =
    lower.includes("health") || lower.includes("healthy") || lower.includes("financial strength") ||
    lower.includes("weak company");
  const numbers = {
    en: `${stock.name} (${stock.symbol}, ${stock.sector}) — ${inr0(stock.price)}, ${pct(stock.changePct, 2)} today. Score ${stock.score}/100. Trend: ${z[stock.trend]}. RSI ${Math.round(stock.rsi)}. Price is in the ${z[stock.zone]} zone — demand ${inr0(stock.demandLow)}–${inr0(stock.demandHigh)}, supply ${inr0(stock.supplyLow)}–${inr0(stock.supplyHigh)}. Dividend yield ${stock.divYield ? stock.divYield.toFixed(1) + "%" : "not in the free feed"}, market cap ${stock.marketCapCr ? mcapCr(stock.marketCapCr) : "not in the free feed"}.`,
    te: `${stock.name} (${stock.symbol}, ${stock.sector}) — ${inr0(stock.price)}, ఈరోజు ${pct(stock.changePct, 2)}. స్కోరు ${stock.score}/100. ధోరణి: ${z[stock.trend]}. RSI ${Math.round(stock.rsi)}. ధర ${z[stock.zone]} జోన్‌లో ఉంది — డిమాండ్ ${inr0(stock.demandLow)}–${inr0(stock.demandHigh)}, సరఫరా ${inr0(stock.supplyLow)}–${inr0(stock.supplyHigh)}. డివిడెండ్ యీల్డ్ ${stock.divYield ? stock.divYield.toFixed(1) + "%" : "ఉచిత ఫీడ్‌లో లేదు"}, మార్కెట్ క్యాప్ ${stock.marketCapCr ? mcapCr(stock.marketCapCr) : "ఉచిత ఫీడ్‌లో లేదు"}.`,
    gu: `${stock.name} (${stock.symbol}, ${stock.sector}). ભાવ ${inr0(stock.price)}. આજે ${pct(stock.changePct, 2)}. સ્કોર ${stock.score}/100. વલણ: ${z[stock.trend]}. RSI ${Math.round(stock.rsi)}. ભાવ ${z[stock.zone]} ઝોનમાં છે. ડિમાન્ડ ${inr0(stock.demandLow)} થી ${inr0(stock.demandHigh)}. સપ્લાય ${inr0(stock.supplyLow)} થી ${inr0(stock.supplyHigh)}. ડિવિડન્ડ યીલ્ડ ${stock.divYield ? stock.divYield.toFixed(1) + "%" : "મફત ફીડમાં નથી"}. માર્કેટ કેપ ${stock.marketCapCr ? mcapCr(stock.marketCapCr) : "મફત ફીડમાં નથી"}.`,
  }[lang];
  const sampleNote = stock.sample
    ? {
        en: "Note: this is sample data — the live feed failed, so treat these figures as illustrative only.",
        te: "గమనిక: ఇది నమూనా డేటా — లైవ్ ఫీడ్ విఫలమైంది, కాబట్టి ఈ సంఖ్యలను ఉదాహరణగా మాత్రమే చూడండి.",
        gu: "નોંધ: આ નમૂનાનો ડેટા છે — લાઇવ ફીડ નિષ્ફળ ગઈ છે, એટલે આ આંકડા ફક્ત ઉદાહરણ તરીકે જુઓ.",
      }[lang]
    : "";
  const offer = {
    en: "Ask me what to watch, or what would change the view.",
    te: "ఏమి గమనించాలో, లేదా ఈ అభిప్రాయం ఎప్పుడు మారుతుందో అడగండి.",
    gu: "શું જોતા રહેવું કે આ વાત ક્યારે બદલાય તે પૂછો.",
  }[lang];
  let body: string;
  if (wantsHealth) {
    // Company Health from price data only in the offline path — the
    // fundamentals load on demand in the Company Health screen and in
    // the Live tool. The reply says exactly that, never guesses.
    const h = computeCompanyHealth(stock, null);
    const label = h.overall === "strong" ? "Strong" : h.overall === "ok" ? "OK" : h.overall === "watch" ? "Needs watching" : h.overall === "weak" ? "Weak" : "Unknown";
    body =
      `${numbers} Health from price data: ${label}${h.overallScore != null ? `, ${h.overallScore}/100` : ""}. ` +
      `${h.strengths.slice(0, 2).join(" ")} ${h.concerns.slice(0, 2).join(" ")} ` +
      `Profitability, debt, cash flow, growth and promoter holding need Screener.in fundamentals — open the Company's Health screen and they load there.`;
  } else if (wantsWatch) {
    body =
      `${numbers} ${renderExplLine(lang, e.monitor[0])} ${renderExplLine(lang, e.monitor[1])} ` +
      `${renderExplLine(lang, e.invalidates[0])} ${renderExplLine(lang, e.invalidates[1])}`;
  } else if (wantsRisk) {
    body =
      `${numbers} ${e.warnings.map((l) => renderExplLine(lang, l)).join(" ")} ` +
      `${renderExplLine(lang, e.valuation)} ${e.dataGaps.map((l) => renderExplLine(lang, l)).join(" ")}`;
  } else {
    body =
      `${numbers} ${renderExplLine(lang, e.why)} ` +
      `${renderExplLine(lang, e.attractive[0])} ${renderExplLine(lang, e.warnings[0])} ` +
      `${renderExplLine(lang, e.valuation)} ${offer}`;
  }
  return withDisclaimer(lang, [body, sampleNote].filter(Boolean).join(" "));
}

/* ---------------- Phase 4 research answers (offline Talk path) ----------------
 * The browser-Talk path has no model and no fundamentals fetch — it
 * answers from the app's live state only, with the same honesty rules
 * as the UI: numbers from the data, gaps stated, never invented. */

function thesisAnswer(lang: Lang, ctx: GenieContext): string {
  const theses = ctx.theses ?? [];
  if (!theses.length) {
    return withDisclaimer(
      lang,
      {
        en: "You have no theses yet. In Thesis Tracker, write why you bought a stock and what would change your mind — the app watches the price, trend and score and nudges you when the facts move.",
        te: "మీకు ఇంకా థీసిస్‌లు లేవు. Thesis Trackerలో మీరు స్టాక్ ఎందుకు కొన్నారో, మీ మనసు ఏది మారుస్తుందో రాయండి — ధర, ధోరణి, స్కోరు మారినప్పుడు యాప్ మీకు గుర్తుచేస్తుంది.",
        gu: "તમારી પાસે હજુ કોઈ થીસિસ નથી. Thesis Trackerમાં તમે શેર શા માટે ખરીદ્યો અને તમારો વિચાર શું બદલી શકે તે લખો — ભાવ, વલણ કે સ્કોર બદલાય ત્યારે એપ તમને યાદ કરાવશે.",
      }[lang],
    );
  }
  const lines = theses.slice(0, 5).map((th) => {
    const stock = ctx.stocks.find((s) => s.symbol === th.symbol) ?? null;
    const check = evaluateThesis(th, stock);
    const status = th.status === "broken" ? "broken" : check.status;
    const nudge = check.nudges[0] ?? "";
    return {
      en: `${th.symbol}: ${status === "on-track" ? "on track" : status === "review" ? "needs review" : "broken"}${nudge ? ` — ${nudge}` : ""}`,
      te: `${th.symbol}: ${status === "on-track" ? "సరిగా ఉంది" : status === "review" ? "సమీక్ష అవసరం" : "విఫలమైంది"}${nudge ? ` — ${nudge}` : ""}`,
      gu: `${th.symbol}: ${status === "on-track" ? "બરાબર છે" : status === "review" ? "સમીક્ષા જરૂરી" : "તૂટી ગઈ"}${nudge ? ` — ${nudge}` : ""}`,
    }[lang];
  });
  const head = {
    en: `You have ${theses.length} ${theses.length === 1 ? "thesis" : "theses"}.`,
    te: `మీకు ${theses.length} థీసిస్‌లు ఉన్నాయి.`,
    gu: `તમારી પાસે ${theses.length} થીસિસ છે.`,
  }[lang];
  return withDisclaimer(lang, [head, ...lines].join("\n"));
}

function alertsAnswer(lang: Lang, ctx: GenieContext): string {
  const fired = ctx.firedAlerts ?? [];
  const unread = fired.filter((f) => !f.read);
  if (!fired.length) {
    return withDisclaimer(
      lang,
      {
        en: "No alerts have fired. Set one in Watchlists & Alerts — price, score or RSI — and it will appear here when its condition trips. Alerts never leave this browser.",
        te: "ఇంకా ఏ అలర్ట్ మోగలేదు. Watchlists & Alertsలో ఒకటి పెట్టండి — ధర, స్కోరు లేదా RSI — షరతు నెరవేరినప్పుడు అది ఇక్కడ కనిపిస్తుంది. అలర్ట్‌లు ఈ బ్రౌజర్‌ను దాటవు.",
        gu: "હજુ કોઈ અલર્ટ વાગ્યો નથી. Watchlists & Alertsમાં એક મૂકો — ભાવ, સ્કોર કે RSI — શરત પૂરી થાય ત્યારે તે અહીં દેખાશે. અલર્ટ ક્યારેય આ બ્રાઉઝરની બહાર જતા નથી.",
      }[lang],
    );
  }
  const lines = fired.slice(0, 5).map((f) => describeFired(f));
  const head = {
    en: `${unread.length} unread of ${fired.length} fired ${fired.length === 1 ? "alert" : "alerts"}. Latest:`,
    te: `${fired.length} అలర్ట్‌లలో ${unread.length} చదవనివి. తాజాది:`,
    gu: `${fired.length} અલર્ટમાંથી ${unread.length} ન વાંચેલા. તાજેતરનું:`,
  }[lang];
  return withDisclaimer(lang, [head, ...lines].join("\n"));
}

function portfolioRiskAnswer(lang: Lang, ctx: GenieContext): string {
  if (!ctx.paper.positions.length) {
    return withDisclaimer(
      lang,
      {
        en: "Your paper portfolio is empty, so there is nothing to check for risk. Buy something in Paper Trading first — the Risk Detector then watches concentration, volatility, drawdown and stale data.",
        te: "మీ పేపర్ పోర్ట్‌ఫోలియో ఖాళీగా ఉంది, కాబట్టి రిస్క్ చూడటానికి ఏమీ లేదు. ముందు Paper Tradingలో ఏదైనా కొనండి — Risk Detector అప్పుడు కేంద్రీకరణ, అస్థిరత, నష్టం, పాత డేటాను గమనిస్తుంది.",
        gu: "તમારું પેપર પોર્ટફોલિયો ખાલી છે, એટલે જોખમ તપાસવા કંઈ નથી. પહેલા Paper Tradingમાં કંઈક ખરીદો — પછી Risk Detector કેન્દ્રીકરણ, અસ્થિરતા, ઘટાડો અને જૂનો ડેટા જોશે.",
      }[lang],
    );
  }
  const report = detectPortfolioRisks(ctx.paper, ctx.stocks);
  const head = {
    en: `Your paper portfolio is worth ${inr0(report.totalValue)} across ${report.holdings} ${report.holdings === 1 ? "holding" : "holdings"} — ${report.highCount} high, ${report.mediumCount} medium, ${report.lowCount} low risk flags.`,
    te: `మీ పేపర్ పోర్ట్‌ఫోలియో విలువ ${inr0(report.totalValue)}, ${report.holdings} హోల్డింగ్‌లు — ${report.highCount} ఎక్కువ, ${report.mediumCount} మధ్యస్థం, ${report.lowCount} తక్కువ రిస్క్ ఫ్లాగ్‌లు.`,
    gu: `તમારું પેપર પોર્ટફોલિયો ${inr0(report.totalValue)} નું છે, ${report.holdings} હોલ્ડિંગ — ${report.highCount} ઊંચા, ${report.mediumCount} મધ્યમ, ${report.lowCount} ઓછા જોખમના ફ્લેગ.`,
  }[lang];
  if (!report.flags.length) {
    return withDisclaimer(
      lang,
      `${head} ${{ en: "No flag trips a check right now — that is not the same as no risk.", te: "ప్రస్తుతం ఏ ఫ్లాగ్ పరీక్షలో పడలేదు — అంటే రిస్క్ లేదని కాదు.", gu: "અત્યારે કોઈ ફ્લેગ તપાસમાં પડતો નથી — એટલે જોખમ નથી એવું નથી." }[lang]}`,
    );
  }
  const lines = report.flags.slice(0, 3).map((f) => f.title);
  return withDisclaimer(lang, [head, ...lines].join("\n"));
}

function watchlistLiveAnswer(lang: Lang, ctx: GenieContext): string {
  const lists = ctx.watchlists ?? [];
  const allSyms = lists.flatMap((w) => w.symbols);
  if (!allSyms.length) {
    return withDisclaimer(
      lang,
      {
        en: "Your watchlists are empty. In Watchlists & Alerts, create a list and add stocks — I'll read their price and score here, and your alerts will fire when their conditions trip.",
        te: "మీ వాచ్‌లిస్ట్‌లు ఖాళీగా ఉన్నాయి. Watchlists & Alertsలో జాబితా తయారుచేసి స్టాక్‌లు జోడించండి — వాటి ధర, స్కోరు ఇక్కడ చెబుతాను, షరతు నెరవేరినప్పుడు మీ అలర్ట్‌లు మోగుతాయి.",
        gu: "તમારી વોચલિસ્ટ ખાલી છે. Watchlists & Alertsમાં યાદી બનાવી શેર ઉમેરો — હું અહીં તેમનો ભાવ અને સ્કોર કહીશ, અને શરત પૂરી થાય ત્યારે તમારા અલર્ટ વાગશે.",
      }[lang],
    );
  }
  const lines = allSyms.slice(0, 5).map((sym) => {
    const st = ctx.stocks.find((s) => s.symbol === sym);
    return st
      ? `${sym} ${inr0(st.price)}, ${pct(st.changePct, 1)} today, score ${st.score}/100`
      : `${sym}: no live data right now`;
  });
  const head = {
    en: `You follow ${allSyms.length} ${allSyms.length === 1 ? "stock" : "stocks"} across ${lists.length} ${lists.length === 1 ? "watchlist" : "watchlists"}.`,
    te: `మీరు ${lists.length} వాచ్‌లిస్ట్‌లలో ${allSyms.length} స్టాక్‌లను అనుసరిస్తున్నారు.`,
    gu: `તમે ${lists.length} વોચલિસ્ટમાં ${allSyms.length} શેરને અનુસરો છો.`,
  }[lang];
  return withDisclaimer(lang, [head, ...lines].join("\n"));
}

/** Find a stock the user is asking about — by symbol, or by a word in its name. */
export function findStock(text: string, stocks: Stock[]): Stock | null {
  const upper = text.toUpperCase();
  const tokens = upper.split(/[^A-Z0-9]+/).filter((t) => t.length >= 3);
  for (const t of tokens) {
    const hit = stocks.find((s) => s.symbol === t);
    if (hit) return hit;
  }
  const lower = text.toLowerCase();
  const byName = stocks.find((s) => {
    const words = s.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    return words.some((w) => lower.includes(w));
  });
  return byName ?? null;
}

/** Find a stock the user is naming — by symbol token, or by its full
 *  company name — in the static universe, whether or not its live
 *  data has arrived yet. Symbol tokens and full names only: single
 *  generic words ("bank", "steel", "power") are NOT matched, so a
 *  broad question can never be mistaken for a question about one
 *  stock. */
export function findUniverseStock(text: string): UniverseEntry | null {
  const upper = text.toUpperCase();
  const tokens = upper.split(/[^A-Z0-9]+/).filter((t) => t.length >= 3);
  for (const t of tokens) {
    const hit = UNIVERSE.find((u) => u.symbol === t);
    if (hit) return hit;
  }
  const lower = text.toLowerCase();
  return UNIVERSE.find((u) => lower.includes(u.name.toLowerCase())) ?? null;
}

/** The question names a universe stock whose live data never arrived
 *  (slow load, or its fetch failed): say so plainly — name the
 *  stock, say its figures couldn't load, offer the retry — instead
 *  of falling through to a generic explainer that would read as the
 *  stock's answer. A generic answer must never be presented as a
 *  stock's answer. */
function stockUnavailableAnswer(entry: UniverseEntry, lang: Lang, ctx: GenieContext): string {
  const body = {
    en: `I couldn't load live data for ${entry.name} (${entry.symbol}) right now, so I can't give you its score or price — the feed for that stock didn't come back. ${ctx.loading ? "The market data is still loading; try asking again in a few seconds." : "Try the Refresh data button at the top, then ask me again."}`,
    te: `${entry.name} (${entry.symbol}) కోసం లైవ్ డేటా ఇప్పుడు లోడ్ కాలేదు, కాబట్టి దాని స్కోరు లేదా ధర చెప్పలేను — ఆ స్టాక్ ఫీడ్ రాలేదు. ${ctx.loading ? "మార్కెట్ డేటా ఇంకా లోడ్ అవుతోంది; కొన్ని సెకన్ల తర్వాత మళ్లీ అడగండి." : "పైన ఉన్న Refresh data బటన్ నొక్కి మళ్లీ అడగండి."}`,
    gu: `${entry.name} (${entry.symbol}) માટેનો લાઇવ ડેટા અત્યારે મળ્યો નથી, એટલે હું તેનો સ્કોર કે ભાવ કહી શકતો નથી — તે શેરની ફીડ પાછી આવી નથી. ${ctx.loading ? "માર્કેટનો ડેટા હજુ આવી રહ્યો છે. થોડી વાર પછી ફરી પૂછો." : "ઉપરનું Refresh data બટન દબાવો અને ફરી પૂછો."}`,
  }[lang];
  return withDisclaimer(lang, body);
}

/* ---------------- Knowledge base ---------------- */

const INTENTS: Intent[] = [
  {
    id: "greeting",
    keywords: {
      en: ["hello", "hi", "hey", "namaste", "good morning", "good afternoon", "good evening"],
      te: ["నమస్కారం", "హలో", "హాయ్"],
      gu: ["નમસ્તે", "હેલો", "હાય"],
    },
    answer: fixed({
      en: "Hello! I'm Genie, your IndiaInvest assistant. Ask me about signals, paper trading, sectors, or GTT paper triggers. Signals are screening results, not advice. What would you like to explore today?",
      te: "నమస్కారం! నేను జీనీ, IndiaInvest సహాయకుడిని. సిగ్నల్స్, పేపర్ ట్రేడింగ్, రంగాలు, GTT పేపర్ ట్రిగ్గర్లు గురించి అడగండి. సిగ్నల్స్ స్క్రీనింగ్ ఫలితాలు మాత్రమే, సలహా కాదు. ఈరోజు మీరు ఏమి చూడాలనుకుంటున్నారు?",
      gu: "નમસ્તે! હું જીની છું, તમારી IndiaInvest સહાયક. સિગ્નલ, પેપર ટ્રેડિંગ, ક્ષેત્રો કે GTT પેપર ટ્રિગર વિશે પૂછો. સિગ્નલ માત્ર સ્ક્રીનિંગ પરિણામો છે, સલાહ નથી. આજે તમે શું જોવા માંગો છો?",
    }),
  },
  {
    id: "today",
    keywords: {
      en: ["today", "look at", "what should i", "what to look", "what to do today", "market today"],
      te: ["ఈరోజు", "ఇవాళ", "నేడు", "ఏమి చూడాలి"],
      gu: ["આજે", "આજ", "શું જોવું"],
    },
    answer: todayAnswer,
  },
  {
    id: "analyst",
    keywords: {
      en: ["analyst", "analyst take", "today's market summary", "market summary", "summary", "market view"],
      te: ["విశ్లేషక", "విశ్లేషకుల", "అభిప్రాయం", "మార్కెట్ సారాంశం", "సారాంశం"],
      gu: ["વિશ્લેષક", "અભિપ્રાય", "બજાર સારાંશ", "સારાંશ"],
    },
    answer: (lang, ctx) => {
      const expl = fixed({
        en: "Today's Market Summary is a daily, rule-based summary built from today's data — no AI writes it. It leads with the key news moving the market today, then the indicators — market breadth first (what share of stocks are in an uptrend), the average score, the best and weakest sectors, the top signals, and things to watch like India VIX, oversold or overbought stocks, and demand-zone setups. It is information and education only.",
        te: "నేటి మార్కెట్ సారాంశం అనేది నేటి డేటా నుండి నియమాల ఆధారంగా తయారైన రోజువారీ సారాంశం — దీన్ని ఏ AI రాయదు. ఇది మొదట నేడు మార్కెట్‌ను కదిలిస్తున్న ముఖ్య వార్తలను చూపిస్తుంది, తర్వాత సూచికలు — మొదట మార్కెట్ బ్రెడ్త్ (ఎంత శాతం స్టాక్‌లు పైకి వెళ్తున్న ధోరణిలో ఉన్నాయో), సగటు స్కోరు, ఉత్తమ మరియు బలహీన రంగాలు, అగ్ర సిగ్నల్స్, India VIX, ఓవర్‌సోల్డ్ లేదా ఓవర్‌బాట్ స్టాక్‌లు, డిమాండ్-జోన్ సెటప్‌లు వంటి గమనించదగ్గ విషయాలు కనిపిస్తాయి. ఇది సమాచారం మరియు విద్య కోసం మాత్రమే.",
        gu: "આજનો બજાર સારાંશ આજના ડેટા પરથી બનેલો રોજનો સારાંશ છે. તે કોઈ AI લખતું નથી. તે પહેલા આજે બજારને હલાવતા મુખ્ય સમાચાર બતાવે છે, પછી સૂચકાંકો — પહેલા બજારની બ્રેડ્થ (કેટલા શેર ઉપર જઈ રહ્યા છે), સરેરાશ સ્કોર, સારા અને નબળા ક્ષેત્રો, ટોચના સિગ્નલ અને India VIX જેવી ધ્યાન આપવા જેવી વાતો હોય છે. આ માત્ર માહિતી માટે છે.",
      })(lang);
      return `${todayAnswer(lang, ctx)}\n\n${expl}`;
    },
  },
  {
    id: "suggest",
    keywords: {
      en: ["suggest", "recommend", "what should i buy", "which stock", "best stock", "should i invest", "pick one"],
      // Stems, not full verb forms: Telugu/Gujarati verbs inflect
      // (సూచించండి, સૂચવશો), so match the stem that every form shares.
      te: ["సూచిం", "సూచన", "సిఫార్సు", "ఏ స్టాక్", "ఏది కొనాలి"],
      gu: ["સૂચવ", "ભલામણ", "કયો શેર", "ખરીદ"],
    },
    answer: suggestAnswer,
  },
  {
    id: "compare",
    keywords: {
      en: ["compare", "comparison", "versus", "side by side"],
      // "పోల్చాలి" (how to compare) does not contain "పోల్చు" — the
      // stem "పోల్చ" covers పోల్చు/పోల్చాలి/పోల్చడం; same for Gujarati.
      te: ["పోల్చ", "పోలిక", "సరిపోల్చ", "కంపేర్"],
      gu: ["સરખા", "સરખાવો", "સરખામણી"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "Compare lets you place 2 to 4 stocks side by side on 29 factors. Tap '+ Compare' on any stock row, or 'Add to compare' in a stock's detail card, then tap 'Compare now'. The table highlights the best value in each row. The composite score blends value (30%), quality (25%), momentum (25%) and supply & demand (20%). The highlighted stock is simply the highest score that also passes every check — cheap, growing, in an uptrend, its sector not falling, not in a supply zone, and RSI below 70. It is a screening result for comparison, not a recommendation. If no stock passes everything, the app says so honestly instead of highlighting one. Compare always pulls the latest data when it opens, and each column shows its as-of time.",
          te: "పోలికలో 2 నుండి 4 స్టాక్‌లను 29 అంశాలపై పక్కపక్కనే చూడవచ్చు. ఏ స్టాక్ వరుసలోనైనా '+ పోలిక' నొక్కండి, లేదా స్టాక్ వివరాల్లో 'పోలికకు జోడించండి' నొక్కి, తర్వాత 'ఇప్పుడు పోల్చండి' నొక్కండి. ప్రతి వరుసలో ఉత్తమ విలువను హైలైట్ చేస్తారు. మొత్తం స్కోరులో విలువ (30%), నాణ్యత (25%), మొమెంటం (25%), సరఫరా & డిమాండ్ (20%) కలుస్తాయి. హైలైట్ చేసిన స్టాక్ అంటే అత్యధిక స్కోరు ఉన్నది, అది ప్రతి పరీక్షలోనూ పాస్ కావాలి — చౌకగా, పెరుగుతూ, పైకి వెళ్తున్న ధోరణిలో, దాని రంగం పడకుండా, సరఫరా జోన్‌లో లేకుండా, RSI 70 కంటే తక్కువగా ఉండాలి. ఇది పోలిక కోసం స్క్రీనింగ్ ఫలితం, సిఫార్సు కాదు. ఏ స్టాక్ అన్ని పరీక్షలు పాస్ కాకపోతే, యాప్ నిజాయితీగా అదే చెబుతుంది. పోలిక తెరిచిన ప్రతిసారీ తాజా డేటా వస్తుంది, ప్రతి నిలువు వరుసలో సమయం కనిపిస్తుంది.",
          gu: "સરખામણીમાં 2 થી 4 શેરને 29 પરિબળો પર બાજુબાજુ જોઈ શકો છો. કોઈ શેરની લાઇનમાં '+ સરખામણી' દબાવો. અથવા શેરની વિગતોમાં 'સરખામણીમાં ઉમેરો' દબાવો, પછી 'હવે સરખાવો' દબાવો. દરેક લાઇનમાં સૌથી સારું મૂલ્ય અલગ દેખાય છે. કુલ સ્કોર આ રીતે બને છે. મૂલ્ય 30%, ગુણવત્તા 25%, મોમેન્ટમ 25%, સપ્લાય અને ડિમાન્ડ 20%. હાઇલાઇટ કરેલો શેર એ છે જેનો સ્કોર સૌથી વધુ હોય અને જે દરેક તપાસમાં પાસ થાય. એટલે કે શેર સસ્તો હોય, વધતો હોય, ઉપર જતો હોય, તેનું ક્ષેત્ર ઘટતું ન હોય, તે સપ્લાય ઝોનમાં ન હોય અને RSI 70થી ઓછો હોય. આ સરખામણી માટેનું સ્ક્રીનિંગ પરિણામ છે, ભલામણ નથી. કોઈ શેર બધી તપાસ પાસ ન કરે તો એપ એમ જ કહે છે, કોઈને પસંદ કરતી નથી. સરખામણી ખૂલે ત્યારે હંમેશા તાજો ડેટા આવે છે. દરેક કૉલમમાં સમય લખેલો હોય છે.",
        })(lang),
      ),
  },
  {
    id: "signals",
    keywords: {
      en: ["signal", "top 20", "buy signal", "buy signals", "setup"],
      te: ["సిగ్నల్", "సిగ్నల్స్", "టాప్ 20"],
      gu: ["સિગ્નલ", "ટોપ 20"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: `Research Opportunities lists the setups the screen found today. Each one shows its entry price, stop-loss, target and risk-to-reward — the app only shows setups with R:R of ${ctx.minRR} or more (you can change that minimum on the Signals page). It also shows why it flagged the stock and any caution flags, like overbought or downtrend. If the data is incomplete, the list hides and the app says so instead of showing a confident score. A signal is a screening result, not a buy order — the app never places a live order.`,
          te: `పరిశోధన అవకాశాలలో ఈరోజు స్క్రీన్ కనుగొన్న సెటప్‌లు ఉంటాయి. ప్రతి సెటప్‌లో ఎంట్రీ ధర, స్టాప్-లాస్, లక్ష్యం, రిస్క్:రివార్డ్ ఉంటాయి — యాప్ R:R ${ctx.minRR} లేదా అంతకంటే ఎక్కువ ఉన్న సెటప్‌లను మాత్రమే చూపిస్తుంది (Signals పేజీలో ఈ కనీసాన్ని మార్చవచ్చు). స్టాక్‌ను ఎందుకు గుర్తించిందో, ఓవర్‌బాట్ లేదా డౌన్‌ట్రెండ్ వంటి హెచ్చరికలు కూడా కనిపిస్తాయి. డేటా అసంపూర్ణంగా ఉంటే జాబితా దాచబడుతుంది, నమ్మకంగా కనిపించే స్కోరు చూపించరు. సిగ్నల్ అంటే స్క్రీనింగ్ ఫలితం, కొనుగోలు ఆర్డర్ కాదు — యాప్ నిజమైన ఆర్డర్ వేయదు.`,
          gu: `સંશોધન તકોમાં આજે સ્ક્રીને શોધેલા સેટઅપ છે. દરેક સેટઅપમાં એન્ટ્રી કિંમત, સ્ટોપ-લોસ, લક્ષ્ય અને રિસ્ક:રિવોર્ડ હોય છે. એપ ફક્ત એવા સેટઅપ બતાવે છે જેમનો R:R ${ctx.minRR} કે તેથી વધુ હોય. આ ઓછામાં ઓછો R:R તમે Signals પેજ પર બદલી શકો છો. શેર કેમ પસંદ થયો અને ઓવરબોટ કે ડાઉનટ્રેન્ડ જેવી ચેતવણીઓ પણ દેખાય છે. ડેટા અધૂરો હોય તો યાદી છુપાવી દેવાય છે — ભરોસાપાત્ર લાગતો સ્કોર બતાવવામાં આવતો નથી. સિગ્નલ એટલે સ્ક્રીનિંગનું પરિણામ, ખરીદીનો ઓર્ડર નહીં. એપ ક્યારેય ખરો ઓર્ડર મૂકતી નથી.`,
        })(lang),
      ),
  },
  {
    id: "zones",
    keywords: {
      en: ["demand", "supply", "zone", "zones"],
      te: ["డిమాండ్", "సరఫరా", "జోన్"],
      gu: ["ડિમાન્ડ", "સપ્લાય", "ઝોન"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "Supply and demand zones are price ranges where buyers or sellers were strong before. A demand zone is a range near recent lows where buyers stepped in — the app looks for entries there. A supply zone is a range near recent highs where sellers stepped in — price often struggles there. On each stock you will see its demand zone, supply zone, and which zone the price is in now: demand, mid, or supply. The screen flags stocks sitting in a demand zone, with a screening stop level below it — a setup to research on paper, not an instruction to buy.",
          te: "సరఫరా మరియు డిమాండ్ జోన్‌లు అంటే ఇంతకు ముందు కొనుగోలుదారులు లేదా అమ్మకందారులు బలంగా ఉన్న ధరల పరిధులు. డిమాండ్ జోన్ అంటే ఇటీవలి కనిష్ఠాల దగ్గర కొనుగోలుదారులు వచ్చిన పరిధి — యాప్ అక్కడ ఎంట్రీలు వెతుకుతుంది. సరఫరా జోన్ అంటే ఇటీవలి గరిష్ఠాల దగ్గర అమ్మకందారులు వచ్చిన పరిధి — ధర అక్కడ తరచూ ఇబ్బంది పడుతుంది. ప్రతి స్టాక్‌లో దాని డిమాండ్ జోన్, సరఫరా జోన్, ప్రస్తుత ధర ఏ జోన్‌లో ఉందో (డిమాండ్, మధ్య, సరఫరా) కనిపిస్తుంది. స్క్రీన్ డిమాండ్ జోన్‌లో ఉన్న స్టాక్‌లను, దాని కింద స్క్రీనింగ్ స్టాప్ స్థాయితో గుర్తిస్తుంది — ఇది పేపర్‌పై పరిశోధించాల్సిన సెటప్, కొనమని సూచన కాదు.",
          gu: "સપ્લાય અને ડિમાન્ડ ઝોન એટલે એવી કિંમતની રેન્જ જ્યાં પહેલાં ખરીદદારો કે વેચનારાઓ મજબૂત હતા. ડિમાન્ડ ઝોન એટલે તાજેતરના નીચા ભાવ પાસે ખરીદદારો આવ્યા હોય તેવી રેન્જ. એપ ત્યાં એન્ટ્રી શોધે છે. સપ્લાય ઝોન એટલે તાજેતરના ઊંચા ભાવ પાસે વેચનારાઓ આવ્યા હોય તેવી રેન્જ. ભાવ ત્યાં ઘણીવાર અટકે છે. દરેક શેરમાં તેનો ડિમાન્ડ ઝોન, સપ્લાય ઝોન અને હાલનો ભાવ કયા ઝોનમાં છે તે દેખાય છે. સ્ક્રીન ડિમાન્ડ ઝોનમાં રહેલા શેરને તેની નીચેના સ્ક્રીનિંગ સ્ટોપ સ્તર સાથે ઓળખે છે — આ પેપર પર સંશોધન કરવાનો સેટઅપ છે, ખરીદવાની સૂચના નથી.",
        })(lang),
      ),
  },
  {
    id: "sectors",
    keywords: {
      en: ["sector", "sectors", "industry"],
      te: ["రంగం", "రంగాలు", "రంగ", "సెక్టార్"],
      gu: ["ક્ષેત્ર", "સેક્ટર"],
    },
    answer: (lang, ctx) => {
      const stats = sectorStats(ctx.stocks);
      const top = stats.slice(0, 2).map((s) => `${s.sector} ${pct(s.avgChange, 1)}`).join(", ");
      const bottom = stats.slice(-2).reverse().map((s) => `${s.sector} ${pct(s.avgChange, 1)}`).join(", ");
      const live =
        stats.length > 0
          ? {
              en: ` Right now the strongest sectors are ${top}; the weakest are ${bottom}.`,
              te: ` ప్రస్తుతం బలమైన రంగాలు ${top}; బలహీనమైనవి ${bottom}.`,
              gu: ` અત્યારે સૌથી મજબૂત ક્ષેત્રો ${top} છે; નબળા ${bottom} છે.`,
            }[lang]
          : "";
      return withDisclaimer(
        lang,
        fixed({
          en: `The Sectors view groups all 200 stocks into 21 sectors and shows each sector's day change, how many stocks are up or down (breadth), and its leaders and laggards. Tap a sector to see its stocks, or tap 'Compare top 3 in this sector' to compare its three best stocks side by side. Sectors help you see whether a move is one stock's story or the whole sector moving.${live}`,
          te: `రంగాల పేజీలో 200 స్టాక్‌లను 21 రంగాలుగా విభజించి, ప్రతి రంగం రోజు మార్పు, ఎన్ని స్టాక్‌లు పైకి/కిందికి వెళ్లాయి (బ్రెడ్త్), అగ్రస్థానంలో ఉన్నవి, వెనుకబడినవి చూపిస్తారు. ఒక రంగాన్ని నొక్కితే దాని స్టాక్‌లు కనిపిస్తాయి, లేదా 'ఈ రంగంలో అగ్ర 3 పోల్చండి' నొక్కితే దాని మూడు ఉత్తమ స్టాక్‌లను పక్కపక్కనే పోల్చవచ్చు. ఒక కదలిక ఒక్క స్టాక్ కథో, మొత్తం రంగం కదులుతోందో రంగాలు చూపిస్తాయి.${live}`,
          gu: `ક્ષેત્રો પેજમાં 200 શેરને 21 ક્ષેત્રોમાં વહેંચવામાં આવ્યા છે. દરેક ક્ષેત્રનો આજનો ફેરફાર, કેટલા શેર ઉપર ગયા અને કેટલા નીચે ગયા, અને તેના આગળના અને પાછળના શેર દેખાય છે. ક્ષેત્ર દબાવો તો તેના શેર દેખાય છે. 'આ ક્ષેત્રના ટોચના 3 સરખાવો' દબાવો તો તેના ત્રણ સારા શેરની સરખામણી થાય છે. કોઈ હલચલ એક શેરની વાત છે કે આખું ક્ષેત્ર હલી રહ્યું છે, તે ક્ષેત્રો બતાવે છે.${live}`,
        })(lang),
      );
    },
  },
  {
    id: "backtest",
    keywords: {
      en: ["backtest", "back test", "backtesting", "history test"],
      te: ["బ్యాక్‌టెస్ట్", "బ్యాక్‌టెస్టింగ్"],
      gu: ["બેકટેસ્ટ", "બેકટેસ્ટિંગ"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "Backtesting checks a strategy against real past prices. Pick a stock and a strategy, and the app runs it over 2 years of real daily bars and shows total return, maximum fall (drawdown), win rate, number of trades, and whether the strategy passes, needs watching, or fails. It also has a walk-forward check and an auto-tune that tries nearby settings. Past results never promise future results — a backtest is a history check, not a guarantee.",
          te: "బ్యాక్‌టెస్టింగ్ అంటే ఒక వ్యూహాన్ని నిజమైన గత ధరలపై పరీక్షించడం. ఒక స్టాక్, ఒక వ్యూహం ఎంచుకుంటే, యాప్ 2 సంవత్సరాల నిజమైన రోజువారీ డేటాపై నడిపి మొత్తం రాబడి, గరిష్ఠ పతనం (డ్రాడౌన్), గెలుపు శాతం, ట్రేడ్‌ల సంఖ్య, వ్యూహం పాస్ అయిందో, గమనించాలో, ఫెయిల్ అయిందో చూపిస్తుంది. వాక్-ఫార్వర్డ్ పరీక్ష, ఆటో-ట్యూన్ కూడా ఉన్నాయి. గత ఫలితాలు భవిష్యత్తుకు హామీ ఇవ్వవు — బ్యాక్‌టెస్ట్ అనేది చరిత్ర పరీక్ష, హామీ కాదు.",
          gu: "બેકટેસ્ટિંગ એટલે કોઈ વ્યૂહરચનાને સાચા જૂના ભાવ પર ચકાસવી. શેર અને વ્યૂહરચના પસંદ કરો. એપ 2 વર્ષના સાચા રોજના ડેટા પર ચલાવીને બતાવે છે: કુલ વળતર, સૌથી મોટો ઘટાડો, જીતનો દર, ટ્રેડની સંખ્યા અને વ્યૂહરચના પાસ થઈ કે નહીં. વોક-ફોરવર્ડ તપાસ અને ઓટો-ટ્યૂન પણ છે. જૂના પરિણામો ભવિષ્યની ખાતરી આપતા નથી. બેકટેસ્ટ એ ઇતિહાસની તપાસ છે, ખાતરી નહીં.",
        })(lang),
      ),
  },
  {
    id: "paper",
    keywords: {
      en: ["paper trading", "paper trade", "virtual", "practice", "practice trading"],
      te: ["పేపర్ ట్రేడింగ్", "పేపర్", "వర్చువల్"],
      gu: ["પેપર ટ્રેડિંગ", "પેપર", "વર્ચ્યુઅલ"],
    },
    answer: (lang, ctx) => {
      const cash = inr0(ctx.paper.cash);
      const pos = ctx.paper.positions.length;
      const live = {
        en: ` Your paper account now has ${cash} cash and ${pos} open position${pos === 1 ? "" : "s"}.`,
        te: ` మీ పేపర్ ఖాతాలో ఇప్పుడు ${cash} నగదు, ${pos} తెరిచిన స్థానాలు ఉన్నాయి.`,
        gu: ` તમારા પેપર ખાતામાં અત્યારે ${cash} રોકડ અને ${pos} ખુલ્લી પોઝિશન છે.`,
      }[lang];
      return withDisclaimer(
        lang,
        fixed({
          en: `Paper trading lets you practise with a virtual ₹10,00,000 — no real money, no broker, no live orders. Go to Paper Trading, pick a stock, choose a quantity and buy. Your cash, positions and trade journal update as prices move. You can sell a position, set a GTT trigger, or buy a basket of the top signals. Use 'Reset' to start over with ₹10,00,000 again.${live}`,
          te: `పేపర్ ట్రేడింగ్‌లో వర్చువల్ ₹10,00,000తో అభ్యాసం చేయవచ్చు — నిజమైన డబ్బు లేదు, బ్రోకర్ లేదు, నిజమైన ఆర్డర్లు లేవు. Paper Trading పేజీకి వెళ్లి, ఒక స్టాక్ ఎంచుకుని, పరిమాణం ఎంచుకుని కొనండి. ధరలు మారేకొద్దీ మీ నగదు, స్థానాలు, ట్రేడ్ జర్నల్ మారుతాయి. స్థానాన్ని అమ్మవచ్చు, GTT ట్రిగ్గర్ పెట్టవచ్చు, లేదా అగ్ర సిగ్నల్స్ బాస్కెట్ కొనవచ్చు. 'Reset' నొక్కితే ₹10,00,000తో మళ్లీ మొదలుపెట్టవచ్చు.${live}`,
          gu: `પેપર ટ્રેડિંગમાં તમે વર્ચ્યુઅલ ₹10,00,000થી પ્રેક્ટિસ કરી શકો છો. સાચા પૈસા નથી, બ્રોકર નથી, ખરો ઓર્ડર નથી. Paper Trading પેજ પર જાઓ. શેર પસંદ કરો, જથ્થો પસંદ કરો અને ખરીદો. ભાવ બદલાય તેમ તમારી રોકડ, પોઝિશન અને ટ્રેડ જર્નલ બદલાય છે. પોઝિશન વેચી શકો છો. GTT ટ્રિગર મૂકી શકો છો. ટોચના સિગ્નલની બાસ્કેટ ખરીદી શકો છો. 'Reset' દબાવો તો ₹10,00,000થી ફરી શરૂ કરી શકો છો.${live}`,
        })(lang),
      );
    },
  },
  {
    id: "gtt",
    keywords: {
      en: ["gtt", "good till triggered", "trigger order"],
      te: ["gtt", "జిటిటి"],
      gu: ["gtt", "જીટીટી"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "A GTT (Good Till Triggered) paper trigger is an instruction that waits for a price. In Paper Trading, pick a stock, set a target price or a stop price, a quantity, and arm it. When the live price touches your trigger, the GTT fires and the paper trade happens automatically. It stays armed until it fires — it is how you plan an exit without watching the screen all day. This is paper-only; it never places a real order.",
          te: "GTT (Good Till Triggered) పేపర్ ట్రిగ్గర్ అంటే ఒక ధర కోసం వేచి ఉండే సూచన. Paper Tradingలో ఒక స్టాక్ ఎంచుకుని, లక్ష్య ధర లేదా స్టాప్ ధర, పరిమాణం పెట్టి ఆర్మ్ చేయండి. నిజమైన ధర మీ ట్రిగ్గర్‌ను తాకినప్పుడు GTT పనిచేసి పేపర్ ట్రేడ్ జరుగుతుంది. అది పనిచేసేవరకు ఆర్మ్‌లోనే ఉంటుంది — రోజంతా స్క్రీన్ చూడకుండా నిష్క్రమణ ప్లాన్ చేసే మార్గం ఇది. ఇది పేపర్ మాత్రమే; నిజమైన ఆర్డర్ వేయదు.",
          gu: "GTT એટલે એક પેપર ટ્રિગર. તે કોઈ કિંમતની રાહ જોતી સૂચના છે. Paper Tradingમાં શેર પસંદ કરો. લક્ષ્ય કિંમત કે સ્ટોપ કિંમત અને જથ્થો નાખો અને તેને ચાલુ કરો. જ્યારે ભાવ તમારા ટ્રિગરને સ્પર્શે ત્યારે GTT ચાલુ થાય છે અને પેપર ટ્રેડ થાય છે. તે ચાલુ થાય ત્યાં સુધી ચાલુ રહે છે. આખો દિવસ સ્ક્રીન જોયા વિના બહાર નીકળવાનું આયોજન કરવાનો આ રસ્તો છે. આ ફક્ત પેપર છે. ખરો ઓર્ડર ક્યારેય મૂકતો નથી.",
        })(lang),
      ),
  },
  {
    id: "basket",
    keywords: {
      en: ["basket", "basket buy"],
      te: ["బాస్కెట్"],
      gu: ["બાસ્કેટ"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "A basket buy splits one amount across the top signals in one go. In Paper Trading, set your basket amount (default ₹50,000) and tap Buy basket — the app divides it equally among the top 5 signals and buys them as paper trades. It is a quick way to practise holding several signals at once instead of buying one by one.",
          te: "బాస్కెట్ కొనుగోలు అంటే ఒక మొత్తాన్ని అగ్ర సిగ్నల్స్‌లో ఒకేసారి విభజించడం. Paper Tradingలో బాస్కెట్ మొత్తం పెట్టండి (డిఫాల్ట్ ₹50,000) మరియు 'Buy basket' నొక్కండి — యాప్ దాన్ని అగ్ర 5 సిగ్నల్స్‌లో సమానంగా విభజించి పేపర్ ట్రేడ్‌లుగా కొంటుంది. ఒక్కొక్కటిగా కొనకుండా అనేక సిగ్నల్స్‌ను ఒకేసారి పట్టుకోవడం అభ్యాసం చేయడానికి త్వరిత మార్గం ఇది.",
          gu: "બાસ્કેટ ખરીદી એટલે એક રકમને ટોચના સિગ્નલમાં એકસાથે વહેંચવી. Paper Tradingમાં બાસ્કેટ રકમ નાખો. સામાન્ય રીતે ₹50,000 હોય છે. પછી 'Buy basket' દબાવો. એપ તેને ટોચના 5 સિગ્નલમાં સરખે ભાગે વહેંચીને પેપર ટ્રેડ તરીકે ખરીદે છે. એક પછી એક ખરીદવાને બદલે ઘણા સિગ્નલ એકસાથે રાખવાની પ્રેક્ટિસ કરવાનો આ ઝડપી રસ્તો છે.",
        })(lang),
      ),
  },
  {
    id: "rules",
    keywords: {
      en: ["rule builder", "rule", "screen builder", "custom screen", "no-code"],
      te: ["రూల్", "నియమ"],
      gu: ["રૂલ", "નિયમ"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "The Rule Builder lets you build your own screen without code. Go to Rule Builder, pick a field — like RSI, score, price vs 50-day average, zone, day change or dividend yield — pick a condition (less than, more than, equal to) and a value, and add as many conditions as you like. Save the rule with a name, and run it against the 200 stocks to see what matches.",
          te: "రూల్ బిల్డర్‌లో కోడ్ లేకుండా మీ స్వంత స్క్రీన్ తయారుచేసుకోవచ్చు. Rule Builderకు వెళ్లి ఒక ఫీల్డ్ ఎంచుకోండి — RSI, స్కోరు, 50 రోజుల సగటుతో ధర, జోన్, రోజు మార్పు లేదా డివిడెండ్ యీల్డ్ — ఒక షరతు (కంటే తక్కువ, కంటే ఎక్కువ, సమానం) మరియు విలువ ఎంచుకుని, ఎన్ని షరతులైనా జోడించండి. రూల్‌కు పేరు పెట్టి సేవ్ చేసి, 200 స్టాక్‌లపై నడిపితే ఏవి సరిపోతాయో చూపిస్తుంది.",
          gu: "રૂલ બિલ્ડરમાં કોડ વિના તમારું પોતાનું સ્ક્રીન બનાવી શકો છો. Rule Builder પર જાઓ. એક ફીલ્ડ પસંદ કરો. જેમ કે RSI, સ્કોર, 50 દિવસની સરેરાશ સામે ભાવ, ઝોન, દિવસનો ફેરફાર કે ડિવિડન્ડ યીલ્ડ. પછી એક શરત પસંદ કરો: ઓછું, વધુ કે બરાબર. અને મૂલ્ય નાખો. ગમે તેટલી શરતો ઉમેરી શકો છો. નિયમને નામ આપીને સાચવો. પછી 200 શેર પર ચલાવો. શું મેળ ખાય છે તે દેખાશે.",
        })(lang),
      ),
  },
  {
    id: "watchlist",
    keywords: {
      en: ["watchlist", "watch list", "follow", "track a stock", "what am i watching", "what am i following"],
      te: ["వాచ్‌లిస్ట్", "వాచ్"],
      gu: ["વોચલિસ્ટ", "વોચ"],
    },
    answer: watchlistLiveAnswer,
  },
  {
    id: "thesis",
    keywords: {
      en: ["thesis", "theses", "why did i buy", "my thesis", "what would change my mind", "investment thesis"],
      te: ["థీసిస్", "థీసిస్‌లు"],
      gu: ["થીસિસ"],
    },
    answer: thesisAnswer,
  },
  {
    id: "alerts",
    keywords: {
      en: ["alert", "alerts", "fired", "notification", "notifications", "did any alert"],
      te: ["అలర్ట్", "అలర్ట్‌లు"],
      gu: ["અલર્ટ"],
    },
    answer: alertsAnswer,
  },
  {
    id: "portfolioRisk",
    keywords: {
      en: ["my portfolio risk", "portfolio risk", "my risks", "what are my risks", "risk in my portfolio", "concentration", "drawdown"],
      te: ["నా పోర్ట్‌ఫోలియో రిస్క్", "నా రిస్క్‌లు"],
      gu: ["મારા પોર્ટફોલિયોનું જોખમ", "મારા જોખમ"],
    },
    answer: portfolioRiskAnswer,
  },
  {
    id: "factors",
    keywords: {
      en: ["score", "scoring", "factor", "factors", "what does the score", "composite"],
      te: ["స్కోరు", "స్కోర్", "ఫ్యాక్టర్"],
      gu: ["સ્કોર", "ફેક્ટર"],
    },
    // True weights from lib/engine.ts scoreStock — Momentum 30, Value
    // 20, Quality 20, S&D setup 30 — with the honest proxy definitions.
    // (An earlier draft quoted the Compare weights here; fixed Dec 2026.)
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "Every stock gets a score out of 100 from four parts: Momentum 30, Value 20, Quality 20, and the supply-and-demand setup 30. Momentum is recent price moves over 1, 3 and 6 months, the trend, and RSI. Value is where the price sits in its 52-week range — the free feed has no P/E, so that half stays neutral, never guessed. Quality is the trend, the six-month return, and how jumpy the price is. The setup is whether the price is in a demand zone, where buyers stepped in before. The score is a screening number, not a verdict — always read it with the trend, the zone and the flags. The full method is on the Learn page, under How scores work.",
          te: "ప్రతి స్టాక్‌కు నాలుగు భాగాల నుండి 100కి స్కోరు వస్తుంది: మొమెంటం 30, విలువ 20, నాణ్యత 20, సరఫరా-డిమాండ్ సెటప్ 30. మొమెంటం అంటే 1, 3, 6 నెలల ధరల కదలికలు, ధోరణి, RSI. విలువ అంటే ధర 52 వారాల పరిధిలో ఎక్కడ ఉందో — ఉచిత ఫీడ్‌లో P/E లేదు, కాబట్టి ఆ సగం తటస్థంగా ఉంటుంది, ఊహించం. నాణ్యత అంటే ధోరణి, 6 నెలల రాబడి, ధర ఎంతగా ఎగుడుదిగుడులు చేస్తుందో. సెటప్ అంటే ధర డిమాండ్ జోన్‌లో ఉందా — ఇంతకు ముందు కొనుగోలుదారులు వచ్చిన చోట. స్కోరు స్క్రీనింగ్ సంఖ్య, తీర్పు కాదు — దాన్ని ధోరణి, జోన్, ఫ్లాగ్‌లతో కలిపి చదవండి. పూర్తి విధానం Learn పేజీలో 'స్కోర్లు ఎలా లెక్కిస్తారు' కింద ఉంది.",
          gu: "દરેક શેરને ચાર ભાગોમાંથી 100માંથી સ્કોર મળે છે: મોમેન્ટમ 30, મૂલ્ય 20, ગુણવત્તા 20, સપ્લાય-ડિમાન્ડ સેટઅપ 30. મોમેન્ટમ એટલે 1, 3 અને 6 મહિનાની ભાવની ચાલ, વલણ અને RSI. મૂલ્ય એટલે ભાવ 52 અઠવાડિયાની રેન્જમાં ક્યાં છે — મફત ફીડમાં P/E નથી, એટલે તે અડધો ભાગ તટસ્થ રહે છે, અનુમાન નથી. ગુણવત્તા એટલે વલણ, 6 મહિનાનું વળતર અને ભાવ કેટલો ઊછળે છે. સેટઅપ એટલે ભાવ ડિમાન્ડ ઝોનમાં છે કે નહીં — જ્યાં પહેલાં ખરીદદારો આવ્યા હતા. સ્કોર સ્ક્રીનિંગનો આંકડો છે, ચુકાદો નહીં — તેને વલણ, ઝોન અને ફ્લેગ સાથે વાંચો. આખી પદ્ધતિ Learn પેજમાં 'સ્કોર કેવી રીતે બને છે' નીચે છે.",
        })(lang),
      ),
  },
  {
    id: "methodology",
    keywords: {
      en: ["methodology", "how is the score", "how are scores", "how the score is", "how do you calculate", "calculated", "calculation", "how scores work", "what does the score mean", "what does a score mean"],
      te: ["స్కోరు ఎలా", "స్కోరింగ్", "పద్ధతి", "స్కోరు అర్థం"],
      gu: ["સ્કોર કેવી રીતે", "પદ્ધતિ", "સ્કોરનો અર્થ"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "A score out of 100 comes from four parts: momentum 30, value 20, quality 20, and the supply-and-demand setup 30. Momentum is recent price moves and the trend. Value is where the price sits in its 52-week range — the free feed has no P/E, so that half stays neutral, never guessed. Quality is the trend, the six-month return and how jumpy the price is. The setup is whether the price is in a demand zone, where buyers stepped in before. A stock only becomes a research opportunity at a score of 45 or more, in a demand zone, and not in a downtrend. And what a score does NOT mean: it does not mean the company is good, cheap or safe — it knows nothing about profits, debt or management. The full method is on the Learn page, under How scores work. Want me to explain one part in detail?",
          te: "100కి స్కోరు నాలుగు భాగాల నుంచి వస్తుంది: మొమెంటం 30, విలువ 20, నాణ్యత 20, సరఫరా-డిమాండ్ సెటప్ 30. మొమెంటం అంటే ఇటీవలి ధరల కదలికలు, ధోరణి. విలువ అంటే ధర 52 వారాల పరిధిలో ఎక్కడ ఉందో — ఉచిత ఫీడ్‌లో P/E లేదు, కాబట్టి ఆ సగం తటస్థంగా ఉంటుంది, ఊహించం. నాణ్యత అంటే ధోరణి, 6 నెలల రాబడి, ధర ఎంతగా ఎగుడుదిగుడులు చేస్తుందో. సెటప్ అంటే ధర డిమాండ్ జోన్‌లో ఉందా — ఇంతకు ముందు కొనుగోలుదారులు వచ్చిన చోట. స్కోరు 45 లేదా అంతకంటే ఎక్కువ ఉండి, స్టాక్ డిమాండ్ జోన్‌లో ఉండి, డౌన్‌ట్రెండ్‌లో లేనప్పుడే అది పరిశోధన అవకాశం అవుతుంది. స్కోరు అర్థం కానిది: కంపెనీ మంచిదని, చౌకని, సురక్షితమని కాదు — లాభాలు, అప్పు, నిర్వహణ గురించి దీనికి ఏమీ తెలియదు. పూర్తి విధానం Learn పేజీలో 'స్కోర్లు ఎలా లెక్కిస్తారు' కింద ఉంది. ఒక భాగాన్ని వివరంగా చెప్పమంటారా?",
          gu: "100માંથી સ્કોર ચાર ભાગોમાંથી બને છે: મોમેન્ટમ 30, મૂલ્ય 20, ગુણવત્તા 20, સપ્લાય-ડિમાન્ડ સેટઅપ 30. મોમેન્ટમ એટલે તાજેતરની ભાવની ચાલ અને વલણ. મૂલ્ય એટલે ભાવ 52 અઠવાડિયાની રેન્જમાં ક્યાં છે — મફત ફીડમાં P/E નથી, એટલે તે અડધો ભાગ તટસ્થ રહે છે, અનુમાન નથી. ગુણવત્તા એટલે વલણ, 6 મહિનાનું વળતર અને ભાવ કેટલો ઊછળે છે. સેટઅપ એટલે ભાવ ડિમાન્ડ ઝોનમાં છે કે નહીં — જ્યાં પહેલાં ખરીદદારો આવ્યા હતા. શેર ત્યારે જ સંશોધન તક બને છે જ્યારે સ્કોર 45 કે વધુ હોય, તે ડિમાન્ડ ઝોનમાં હોય અને ડાઉનટ્રેન્ડમાં ન હોય. અને સ્કોરનો અર્થ શું નથી: કંપની સારી, સસ્તી કે સલામત છે એવું નથી — તે નફો, દેવું કે સંચાલન વિશે કંઈ જાણતો નથી. આખી પદ્ધતિ Learn પેજમાં 'સ્કોર કેવી રીતે બને છે' નીચે છે. એક ભાગ વિગતે સમજાવું?",
        })(lang),
      ),
  },
  {
    id: "about",
    keywords: {
      en: ["what is indiainvest", "about this app", "about the app", "what does this app do", "who is it for", "what is this app"],
      te: ["ఈ యాప్ ఏమిటి", "యాప్ గురించి", "ఎవరి కోసం"],
      gu: ["આ એપ શું છે", "એપ વિશે", "કોના માટે"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "IndiaInvest is a research helper for self-directed Indian retail investors — people who invest themselves but don't have time to research every company deeply. Its promise is: know what you own, understand what changes, see what matters. It helps you find financially healthy companies, understand the risks before investing, and check whether your investments stay healthy. It is free now, with paid plans later. Everything is signals and paper trading only — never advice, never a live order.",
          te: "IndiaInvest అనేది స్వయంగా పెట్టుబడి పెట్టే భారతీయ రిటైల్ పెట్టుబడిదారులకు పరిశోధన సహాయకుడు — ప్రతి కంపెనీని లోతుగా పరిశోధించడానికి సమయం లేని వారికి. దీని వాగ్దానం: మీకు ఉన్నది తెలుసుకోండి, ఏమి మారుతుందో అర్థం చేసుకోండి, ముఖ్యమైనది చూడండి. ఆర్థికంగా ఆరోగ్యకరమైన కంపెనీలను కనుగొనడానికి, పెట్టుబడికి ముందు రిస్క్‌లు అర్థం చేసుకోవడానికి, మీ పెట్టుబడులు ఆరోగ్యంగా ఉన్నాయో లేదో చూడటానికి ఇది సహాయపడుతుంది. ఇప్పుడు ఉచితం, తర్వాత చెల్లింపు ప్లాన్లు వస్తాయి. అంతా సిగ్నల్స్, పేపర్ ట్రేడింగ్ మాత్రమే — సలహా కాదు, నిజమైన ఆర్డర్ కాదు.",
          gu: "IndiaInvest એ પોતાની રીતે રોકાણ કરતા ભારતીય રિટેલ રોકાણકારો માટે સંશોધન મદદગાર છે — જેમની પાસે દરેક કંપનીનો ઊંડો અભ્યાસ કરવાનો સમય નથી. તેનું વચન છે: તમારી પાસે શું છે તે જાણો, શું બદલાય છે તે સમજો, શું મહત્વનું છે તે જુઓ. તે તમને નાણાકીય રીતે મજબૂત કંપનીઓ શોધવામાં, રોકાણ પહેલાં જોખમ સમજવામાં અને તમારા રોકાણ મજબૂત રહે છે કે નહીં તે તપાસવામાં મદદ કરે છે. અત્યારે મફત છે, પછી પેઇડ પ્લાન આવશે. બધું ફક્ત સિગ્નલ અને પેપર ટ્રેડિંગ છે — સલાહ નહીં, ખરો ઓર્ડર નહીં.",
        })(lang),
      ),
  },
  {
    id: "risks",
    keywords: {
      en: ["risk", "risks", "danger", "red flag", "red flags", "debt", "healthy", "health", "is it safe", "what could go wrong"],
      te: ["రిస్క్", "రిస్కులు", "అప్పు", "ఆరోగ్యం", "ప్రమాదం"],
      gu: ["જોખમ", "દેવું", "સ્વસ્થ", "ખતરો"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "A healthy company is strong on seven things: financial strength, growth, profitability, debt, cash flow, valuation and governance. The risk flags I can check from real data are: too much debt, falling cash flow, shrinking margins, a price far above its usual range, and falling promoter holding — each from Screener.in, only for stocks you open in Compare. The score on this app knows none of that — it uses price and trend only — so ask me about a stock by name and I'll explain its flags from the data we actually have. Want me to explain what one flag means?",
          te: "ఆరోగ్యకరమైన కంపెనీ ఏడు విషయాల్లో బలంగా ఉంటుంది: ఆర్థిక బలం, వృద్ధి, లాభదాయకత, అప్పు, నగదు ప్రవాహం, విలువ అంచనా, నిర్వహణ. నిజమైన డేటా నుంచి నేను చూడగలిగే రిస్క్ ఫ్లాగ్‌లు: ఎక్కువ అప్పు, తగ్గుతున్న నగదు ప్రవాహం, తగ్గుతున్న మార్జిన్‌లు, సాధారణ పరిధికి చాలా పైన ఉన్న ధర, తగ్గుతున్న ప్రమోటర్ వాటా — ప్రతిదీ Screener.in నుంచి, మీరు పోలికలో తెరిచే స్టాక్‌లకు మాత్రమే. ఈ యాప్ స్కోరుకు ఇవేమీ తెలియదు — అది ధర, ధోరణి మాత్రమే వాడుతుంది — కాబట్టి ఒక స్టాక్ పేరు చెప్పి అడగండి, మన దగ్గర ఉన్న డేటా నుంచి దాని ఫ్లాగ్‌లు వివరిస్తాను. ఒక ఫ్లాగ్ అర్థం వివరంగా చెప్పమంటారా?",
          gu: "સ્વસ્થ કંપની સાત બાબતમાં મજબૂત હોય છે: નાણાકીય મજબૂતી, વૃદ્ધિ, નફાકારકતા, દેવું, રોકડ પ્રવાહ, કિંમતનું મૂલ્યાંકન અને સંચાલન. સાચા ડેટા પરથી હું આ જોખમના સંકેતો તપાસી શકું છું: વધુ પડતું દેવું, ઘટતો રોકડ પ્રવાહ, ઘટતા માર્જિન, સામાન્ય રેન્જથી ઘણી ઉપરનો ભાવ અને ઘટતી પ્રમોટર હિસ્સેદારી — દરેક Screener.in પરથી, ફક્ત તમે સરખામણીમાં ખોલો તે શેર માટે. આ એપના સ્કોરને આમાંનું કંઈ ખબર નથી — તે માત્ર ભાવ અને વલણ વાપરે છે — એટલે મને શેરનું નામ કહીને પૂછો, આપણી પાસે જે ડેટા છે તેના પરથી તેના સંકેતો સમજાવીશ. એક સંકેત વિગતે સમજાવું?",
        })(lang),
      ),
  },
  {
    id: "data",
    keywords: {
      en: ["delayed", "delay", "live price", "real time", "fresh", "stale", "old data", "as of", "where does the data", "data source", "is the data"],
      te: ["ఆలస్యం", "లైవ్ ధర", "డేటా మూలం"],
      gu: ["મોડું", "લાઇવ ભાવ", "ડેટા સ્રોત"],
    },
    answer: (lang, ctx) => {
      if (ctx.loading || !ctx.stocks.length) {
        return {
          en: "The market data is still loading — give it a few seconds, then ask me again.",
          te: "మార్కెట్ డేటా ఇంకా లోడ్ అవుతోంది — కొన్ని సెకన్లు ఆగి మళ్లీ అడగండి.",
          gu: "માર્કેટનો ડેટા હજુ આવી રહ્યો છે. થોડી વાર રાહ જુઓ, પછી ફરી પૂછો.",
        }[lang];
      }
      if (ctx.sampleMode) {
        return withDisclaimer(
          lang,
          {
            en: "Right now the app is showing sample data — the live feed failed, so these figures are illustrative only, not real prices. Press Refresh data at the top to retry the live feed.",
            te: "ప్రస్తుతం యాప్ నమూనా డేటా చూపిస్తోంది — లైవ్ ఫీడ్ విఫలమైంది, కాబట్టి ఈ సంఖ్యలు ఉదాహరణకు మాత్రమే, నిజమైన ధరలు కావు. లైవ్ ఫీడ్ మళ్లీ ప్రయత్నించడానికి పైన Refresh data నొక్కండి.",
            gu: "અત્યારે એપ નમૂનાનો ડેટા બતાવે છે — લાઇવ ફીડ નિષ્ફળ ગઈ છે, એટલે આ આંકડા ફક્ત ઉદાહરણ માટે છે, સાચા ભાવ નથી. લાઇવ ફીડ ફરી અજમાવવા ઉપરનું Refresh data દબાવો.",
          }[lang],
        );
      }
      return withDisclaimer(
        lang,
        {
          en: `Prices here are delayed — free Yahoo Finance data, not live. The numbers on screen are as of ${ctx.dataAsOf || "today"}. Fundamentals come from Screener.in, news from Google News. If a value is missing, the app says 'Not available' instead of guessing. Press Refresh data at the top for the latest pull.`,
          te: `ఇక్కడ ధరలు ఆలస్యమైనవి — ఉచిత Yahoo Finance డేటా, లైవ్ కాదు. స్క్రీన్‌పై సంఖ్యలు ${ctx.dataAsOf || "నేటి"} నాటివి. ప్రాథమిక అంశాలు Screener.in నుంచి, వార్తలు Google News నుంచి వస్తాయి. ఏ విలువ అందుబాటులో లేకపోతే యాప్ ఊహించకుండా 'Not available' అని చెబుతుంది. తాజా డేటా కోసం పైన ఉన్న Refresh data నొక్కండి.`,
          gu: `અહીં ભાવ મોડા છે — મફત Yahoo Finance ડેટા, લાઇવ નહીં. સ્ક્રીન પરના આંકડા ${ctx.dataAsOf || "આજના"} છે. મૂળભૂત આંકડા Screener.in પરથી, સમાચાર Google News પરથી આવે છે. કોઈ મૂલ્ય ન મળે તો એપ અનુમાન લગાવવાને બદલે 'Not available' કહે છે. તાજા ડેટા માટે ઉપરનું Refresh data દબાવો.`,
        }[lang],
      );
    },
  },
  {
    id: "universe",
    keywords: {
      en: ["universe", "200 stocks", "which stocks", "coverage", "how many stocks"],
      te: ["యూనివర్స్", "200 స్టాక్‌లు", "ఎన్ని స్టాక్‌లు"],
      gu: ["યુનિવર્સ", "200 શેર", "કેટલા શેર"],
    },
    answer: fixed({
      en: "The app scores a fixed list of 200 NSE stocks: 49 from NIFTY 50, 50 from NIFTY Next 50, and 101 liquid midcaps. NIFTY 50 has 49 names here because Tata Motors left after its October 2025 split — Yahoo lists the old symbol as delisted. One extra midcap keeps the total at 200. You can see the full list on the Rankings page, under The 200-stock universe.",
      te: "యాప్ 200 NSE స్టాక్‌ల స్థిర జాబితాను స్కోరు చేస్తుంది: NIFTY 50 నుంచి 49, NIFTY Next 50 నుంచి 50, 101 లిక్విడ్ మిడ్‌క్యాప్‌లు. అక్టోబర్ 2025 విభజన తర్వాత Tata Motors వెళ్లిపోవడంతో NIFTY 50లో ఇక్కడ 49 పేర్లు ఉన్నాయి — పాత గుర్తు డీలిస్ట్ అయినట్టు Yahoo చెబుతుంది. మరో మిడ్‌క్యాప్‌తో మొత్తం 200 అవుతుంది. పూర్తి జాబితా Rankings పేజీలో '200 స్టాక్‌ల యూనివర్స్' కింద చూడవచ్చు.",
      gu: "એપ 200 NSE શેરની નક્કી યાદીને સ્કોર કરે છે: NIFTY 50માંથી 49, NIFTY Next 50માંથી 50 અને 101 લિક્વિડ મિડકેપ. ઓક્ટોબર 2025ના વિભાજન પછી Tata Motors ગયો એટલે NIFTY 50માં અહીં 49 નામ છે — Yahoo જૂનું સિમ્બોલ ડિલિસ્ટેડ બતાવે છે. એક વધારાના મિડકેપથી કુલ 200 થાય છે. આખી યાદી Rankings પેજમાં '200 શેરનું યુનિવર્સ' નીચે જોઈ શકો છો.",
    }),
  },
  {
    id: "limits",
    keywords: {
      en: ["not do", "limit", "limitation", "disclaimer", "advice", "real order", "live order", "broker", "does it buy"],
      te: ["సలహా", "పరిమితి", "బ్రోకర్"],
      gu: ["સલાહ", "મર્યાદા", "બ્રોકર"],
    },
    answer: (lang, ctx) =>
      withDisclaimer(
        lang,
        fixed({
          en: "What IndiaInvest does NOT do: it is not a broker, it never places a live order, and it never gives investment advice. Everything is signals and paper trading only, with virtual money. Prices come from a free public source and can be delayed. Fundamentals like P/E come from Screener.in, and some fields (EV/EBITDA, analyst ratings, put-call ratio, FII/DII flows) are not available from any free source, so the app says 'Not available' instead of guessing.",
          te: "IndiaInvest ఏమి చేయదు: ఇది బ్రోకర్ కాదు, నిజమైన ఆర్డర్ వేయదు, పెట్టుబడి సలహా ఇవ్వదు. ప్రతిదీ సిగ్నల్స్, పేపర్ ట్రేడింగ్ మాత్రమే, వర్చువల్ డబ్బుతో. ధరలు ఉచిత పబ్లిక్ మూలం నుండి వస్తాయి, ఆలస్యం కావచ్చు. P/E వంటి ప్రాథమిక అంశాలు Screener.in నుండి వస్తాయి, కొన్ని ఫీల్డ్‌లు (EV/EBITDA, విశ్లేషకుల రేటింగ్‌లు, పుట్-కాల్ నిష్పత్తి, FII/DII ప్రవాహాలు) ఏ ఉచిత మూలం నుండీ అందుబాటులో లేవు, కాబట్టి యాప్ ఊహించకుండా 'Not available' అని చెబుతుంది.",
          gu: "IndiaInvest શું કરતું નથી તે જાણો. તે બ્રોકર નથી. તે ક્યારેય ખરો ઓર્ડર મૂકતું નથી. તે રોકાણ સલાહ આપતું નથી. બધું ફક્ત સિગ્નલ અને પેપર ટ્રેડિંગ છે. પૈસા વર્ચ્યુઅલ છે. ભાવ મફત જાહેર સ્રોતમાંથી આવે છે અને મોડા હોઈ શકે છે. P/E જેવા આંકડા Screener.in પરથી આવે છે. કેટલાક આંકડા કોઈ મફત સ્રોતમાંથી મળતા નથી. જેમ કે EV/EBITDA, વિશ્લેષક રેટિંગ, પુટ-કોલ રેશિયો, FII/DII પ્રવાહ. એટલે એપ અનુમાન લગાવવાને બદલે 'Not available' કહે છે.",
        })(lang),
      ),
  },
  {
    id: "help",
    keywords: {
      en: ["help", "how do i use", "how to use", "what can you", "guide"],
      te: ["సహాయం", "ఎలా వాడ"],
      gu: ["મદદ", "વાપર"],
    },
    answer: fixed({
      en: "I can help with how to use IndiaInvest — signals, Compare, sectors, Today's Market Summary, backtesting, paper trading, GTT paper triggers, baskets, the rule builder, and what each score means. Try one of the suggestions below, or ask about a stock by its name or symbol (for example, RELIANCE).",
      te: "IndiaInvest వాడటంలో నేను సహాయం చేయగలను — సిగ్నల్స్, పోలిక, రంగాలు, నేటి మార్కెట్ సారాంశం, బ్యాక్‌టెస్టింగ్, పేపర్ ట్రేడింగ్, GTT పేపర్ ట్రిగ్గర్లు, బాస్కెట్లు, రూల్ బిల్డర్, ప్రతి స్కోరు అర్థం. కింద ఉన్న సూచనల్లో ఒకటి ప్రయత్నించండి, లేదా ఒక స్టాక్‌ను దాని పేరు లేదా గుర్తుతో అడగండి (ఉదాహరణకు, RELIANCE).",
      gu: "IndiaInvest વાપરવામાં હું મદદ કરી શકું છું. સિગ્નલ, સરખામણી, ક્ષેત્રો, આજનો બજાર સારાંશ, બેકટેસ્ટિંગ, પેપર ટ્રેડિંગ, GTT પેપર ટ્રિગર, બાસ્કેટ, રૂલ બિલ્ડર અને દરેક સ્કોરનો અર્થ — આ બધા વિશે પૂછો. નીચેના સૂચનોમાંથી એક અજમાવો. અથવા કોઈ શેરને તેના નામ કે સિમ્બોલથી પૂછો. જેમ કે RELIANCE.",
    }),
  },
];

const FALLBACK: Record<Lang, string> = {
  en: "I can help with how to use IndiaInvest — signals, Compare, sectors, Today's Market Summary, backtesting, paper trading, GTT paper triggers, baskets, the rule builder, and what each score means. Try one of the suggestions below, or ask about a stock by its name or symbol (for example, RELIANCE).",
  te: "IndiaInvest వాడటంలో నేను సహాయం చేయగలను — సిగ్నల్స్, పోలిక, రంగాలు, నేటి మార్కెట్ సారాంశం, బ్యాక్‌టెస్టింగ్, పేపర్ ట్రేడింగ్, GTT పేపర్ ట్రిగ్గర్లు, బాస్కెట్లు, రూల్ బిల్డర్, ప్రతి స్కోరు అర్థం. కింద ఉన్న సూచనల్లో ఒకటి ప్రయత్నించండి, లేదా ఒక స్టాక్‌ను దాని పేరు లేదా గుర్తుతో అడగండి (ఉదాహరణకు, RELIANCE).",
  gu: "IndiaInvest વાપરવામાં હું મદદ કરી શકું છું. સિગ્નલ, સરખામણી, ક્ષેત્રો, આજનો બજાર સારાંશ, બેકટેસ્ટિંગ, પેપર ટ્રેડિંગ, GTT પેપર ટ્રિગર, બાસ્કેટ, રૂલ બિલ્ડર અને દરેક સ્કોરનો અર્થ — આ બધા વિશે પૂછો. નીચેના સૂચનોમાંથી એક અજમાવો. અથવા કોઈ શેરને તેના નામ કે સિમ્બોલથી પૂછો. જેમ કે RELIANCE.",
};

/* ---------------- Gemini Live grounding (Talk mode, live voice) ---------------- */

/**
 * Compact live snapshot for the Gemini Live session (~600–900 tokens):
 * market regime, India VIX, top 5 signals with entry/stop/target, best
 * and worst sectors, the Today's Market Summary, paper balance, data
 * as-of time. Seeded into the session system instruction at connect
 * and re-pushed when dashboard data refreshes mid-conversation.
 * Never invents numbers: when data is missing it says so.
 */
const SNAP_LABELS: Record<Lang, Record<string, string>> = {
  en: {
    market: "Market",
    vix: "India VIX",
    topSignals: "Top signals",
    bestSectors: "Best sectors",
    worstSectors: "Weakest sectors",
    analyst: "Today's Market Summary",
    paper: "Paper account",
    asOf: "Data as of",
    noData: "Live market data has not loaded yet.",
    uptrend: "of stocks in an uptrend",
    avgScore: "average score",
    cash: "cash",
    positions: "open positions",
    score: "score",
    entry: "entry",
    stop: "stop",
    target: "target",
  },
  te: {
    market: "మార్కెట్",
    vix: "India VIX",
    topSignals: "అగ్ర సిగ్నల్స్",
    bestSectors: "ఉత్తమ రంగాలు",
    worstSectors: "బలహీన రంగాలు",
    analyst: "నేటి మార్కెట్ సారాంశం",
    paper: "పేపర్ ఖాతా",
    asOf: "డేటా సమయం",
    noData: "లైవ్ మార్కెట్ డేటా ఇంకా లోడ్ కాలేదు.",
    uptrend: "స్టాక్‌లు పైకి వెళ్తున్న ధోరణిలో ఉన్నాయి",
    avgScore: "సగటు స్కోరు",
    cash: "నగదు",
    positions: "తెరిచిన స్థానాలు",
    score: "స్కోరు",
    entry: "ఎంట్రీ",
    stop: "స్టాప్",
    target: "లక్ష్యం",
  },
  gu: {
    market: "બજાર",
    vix: "India VIX",
    topSignals: "ટોચના સિગ્નલ",
    bestSectors: "સારા ક્ષેત્રો",
    worstSectors: "નબળા ક્ષેત્રો",
    analyst: "આજનો બજાર સારાંશ",
    paper: "પેપર ખાતું",
    asOf: "ડેટાનો સમય",
    noData: "લાઇવ માર્કેટ ડેટા હજુ આવ્યો નથી.",
    uptrend: "શેર ઉપર જઈ રહ્યા છે",
    avgScore: "સરેરાશ સ્કોર",
    cash: "રોકડ",
    positions: "ખુલ્લી પોઝિશન",
    score: "સ્કોર",
    entry: "એન્ટ્રી",
    stop: "સ્ટોપ",
    target: "લક્ષ્ય",
  },
};

export function buildLiveSnapshot(
  ctx: GenieContext,
  lang: Lang,
  news?: MarketNewsResult | null,
  newsState?: "loading" | "ready" | "unavailable",
  researchMode = false,
): string {
  const L = SNAP_LABELS[lang];
  const lines: string[] = [];
  lines.push(`${L.asOf}: ${ctx.dataAsOf || "—"} (IST)`);
  if (ctx.loading || !ctx.stocks.length) {
    lines.push(L.noData);
    return lines.join("\n");
  }
  const take = buildAnalystTake(ctx.stocks, ctx.indices, ctx.signals, ctx.regimeLabel, ctx.dataAsOf, ctx.sampleMode, ctx.minRR);
  const regimeKey = take.regimeKey === "regimeRiskOn" ? "on" : take.regimeKey === "regimeRiskOff" ? "off" : "mixed";
  const regime = REGIME_LABEL[lang][regimeKey];
  const vixIx = ctx.indices.find((i) => i.symbol === "^INDIAVIX");
  const vix = vixIx && vixIx.price ? `${Math.round(vixIx.price)}` : "—";
  lines.push(`${L.market}: ${regime}. ${take.breadthPct}% ${L.uptrend}, ${L.avgScore} ${take.avgScore}/100. ${L.vix}: ${vix}.`);
  // Hard rule (assessment §2D, same as the UI): never voice a confident
  // signal when the data is incomplete or stale — sample mode or under
  // half the universe loaded means no top-signal lines at all.
  const trustedSignals = ctx.sampleMode || ctx.stocks.length < 100 ? [] : ctx.signals;
  const top = trustedSignals.slice(0, 5);
  if (top.length) {
    lines.push(
      `${L.topSignals}: ` +
        top
          .map((s) => `${s.symbol} (${L.score} ${s.score}, ${L.entry} ${inr0(s.entry)}, ${L.stop} ${inr0(s.stop)}, ${L.target} ${inr0(s.target)})`)
          .join("; "),
    );
  }
  if (take.hasData) {
    const leaders = take.leaders.map((l) => `${l.sector} ${pct(l.changePct, 1)}`).join(", ") || "—";
    const laggards = take.laggards.map((l) => `${l.sector} ${pct(l.changePct, 1)}`).join(", ") || "—";
    lines.push(`${L.bestSectors}: ${leaders}. ${L.worstSectors}: ${laggards}.`);
    lines.push(
      `${L.analyst}: ${take.topSignals.map((s) => `${s.symbol} ${s.score}`).join(", ") || "—"}; ` +
        `watch: ${take.watch.map((w) => (w.kind === "vix" ? `VIX ${w.vix}` : `${w.kind} ${w.count ?? ""} (${(w.names ?? []).join(", ")})`)).join("; ") || "—"}.`,
    );
  }
  // The app's own curation: today's key news headlines (quoted as
  // published — the model quotes them verbatim, never translates
  // them), sector breadth, and the backtest position. A voice answer
  // about "why is X down" or "what moved the market" starts here.
  // Each headline carries its outlet and IST time, so the model can
  // cite where the news came from and when it was published.
  if (newsState === "ready" && news && news.items.length) {
    lines.push(
      "Key news today: " +
        news.items
          .map((it) => {
            const t = istTime(it.pubDate);
            return `"${it.title}" — ${it.source}${t ? `, ${t}` : ""}`;
          })
          .join("; "),
    );
  } else if (newsState === "loading") {
    lines.push("Key news today: still loading.");
  } else if (newsState === "unavailable") {
    lines.push("Key news today: unavailable right now — do not invent headlines.");
  }
  const stats = sectorStats(ctx.stocks);
  if (stats.length) {
    const byChange = [...stats].sort((a, b) => b.avgChange - a.avgChange);
    const fmt = (s: (typeof stats)[number]) =>
      `${s.sector} ${pct(s.avgChange, 1)} (${s.advancers} up / ${s.decliners} down of ${s.count})`;
    lines.push(`Sectors — best: ${byChange.slice(0, 3).map(fmt).join("; ")}. Weakest: ${byChange.slice(-3).reverse().map(fmt).join("; ")}.`);
  }
  lines.push(
    "Backtests: no backtest result is stored in this session — backtests run on demand in the Backtest view over 2 years of real daily bars. Never invent a backtest result; if asked, explain what a backtest would show and how to run it.",
  );
  // Phase 1 trust grounding — the product itself, so Genie can explain
  // it verbally: methodology, data honesty, universe, positioning.
  lines.push(
    "How scores work (say this in plain words, never other weights): composite 0–100 = Momentum 30%, Value 20%, Quality 20%, S&D setup 30%. Momentum is 1/3/6-month price moves, trend and RSI. Value is where the price sits in its 52-week range — the free feed has no P/E, so that half is neutral (50/100), never guessed. Quality is trend, 6-month return and volatility (ATR). S&D setup is whether the price is in a demand zone, where buyers stepped in before. A stock becomes a research opportunity only at score 45+, in a demand zone, not in a downtrend. A score does NOT mean the company is good, cheap or safe — it knows nothing about profits, debt or management. Full method: Learn page, 'How scores work'.",
  );
  lines.push(
    `Data honesty: prices are delayed free Yahoo Finance data (as of ${ctx.dataAsOf || "—"} IST); ${ctx.stocks.length} of 200 universe stocks loaded${ctx.sampleMode ? "; SAMPLE DATA — the live feed failed, figures are illustrative only" : ""}. When data is incomplete or stale, hide confident scores and say so plainly. P/E, dividend yield and market cap are NOT in the free price feed, so scores use no company financials — only price, trend and range. Fundamentals (Screener.in) exist only for stocks opened in Compare.`,
  );
  lines.push(
    "Universe: 200 NSE stocks — 49 NIFTY 50 (Tata Motors out after the Oct 2025 demerger), 50 NIFTY Next 50, 101 liquid midcaps.",
  );
  lines.push(
    "What IndiaInvest is: a research helper for self-directed Indian retail investors. Promise: know what you own, understand what changes, see what matters. It helps find financially healthy companies, understand risks before investing, and check whether investments stay healthy. Free now, paid plans later. Signals only, paper-only, never advice. A healthy company is judged on financial strength, growth, profitability, debt, cash flow, valuation and governance; risk flags include excessive debt, falling cash flow, deteriorating margins, high valuation and falling promoter holding — explain what each flag means from the tool data, never from invented figures.",
  );
  lines.push(`${L.paper}: ${L.cash} ${inr0(ctx.paper.cash)}, ${ctx.paper.positions.length} ${L.positions}.`);
  // Phase 4 — research mode: the snapshot also carries what the user
  // owns and follows, so research answers cite the app's own data
  // (health, risk, theses, watchlists, alerts) instead of the market
  // alone. Everything below is computed from live app state.
  if (researchMode) {
    const risk = detectPortfolioRisks(ctx.paper, ctx.stocks);
    if (ctx.paper.positions.length) {
      lines.push(
        `Portfolio risk (from the paper account, live prices): ${risk.highCount} high, ${risk.mediumCount} medium, ${risk.lowCount} low flags; total value ${inr0(risk.totalValue)}, invested ${inr0(risk.investedValue)}, cash ${inr0(risk.cash)} (${risk.cashPct.toFixed(0)}%).` +
          (risk.flags.length ? ` Top flags: ${risk.flags.slice(0, 3).map((f) => f.title).join(" | ")}` : " No risk flag trips a check right now."),
      );
      // Health one-liners for holdings — price data only here; the
      // getCompanyHealth tool loads Screener.in fundamentals on demand.
      const healthLines = ctx.paper.positions.slice(0, 5).map((pos) => {
        const st = ctx.stocks.find((s) => s.symbol === pos.symbol);
        if (!st) return `${pos.symbol}: no live data`;
        return healthSummary(computeCompanyHealth(st, null));
      });
      lines.push(`Holding health (price data only — fundamentals need the getCompanyHealth tool): ${healthLines.join(" | ")}`);
    }
    const theses = ctx.theses ?? [];
    if (theses.length) {
      const thesisLines = theses.slice(0, 5).map((th) => {
        const st = ctx.stocks.find((s) => s.symbol === th.symbol) ?? null;
        const check = evaluateThesis(th, st);
        const status = th.status === "broken" ? "broken (user-marked)" : check.status;
        return `${th.symbol}: ${status}; thesis "${th.why}"; would change mind if: "${th.changeMyMind}"${check.nudges.length ? `; what changed: ${check.nudges[0]}` : ""}`;
      });
      lines.push(`Theses (${theses.length}): ${thesisLines.join(" | ")}`);
    } else {
      lines.push("Theses: none written yet — the Thesis Tracker is empty.");
    }
    const lists = ctx.watchlists ?? [];
    const allSyms = lists.flatMap((w) => w.symbols);
    if (allSyms.length) {
      const wlLines = allSyms.slice(0, 6).map((sym) => {
        const st = ctx.stocks.find((s) => s.symbol === sym);
        return st ? `${sym} ${inr0(st.price)} (${pct(st.changePct, 1)}), score ${st.score}/100, ${st.trend} trend, RSI ${Math.round(st.rsi)}` : `${sym}: no live data`;
      });
      lines.push(`Watchlists (${lists.length} lists, ${allSyms.length} stocks): ${wlLines.join("; ")}.`);
      const wlRisks = detectWatchlistRisks(allSyms, ctx.stocks);
      if (wlRisks.length) lines.push(`Watchlist risks: ${wlRisks.map((f) => f.title).join(" | ")}`);
    } else {
      lines.push("Watchlists: empty.");
    }
    const fired = ctx.firedAlerts ?? [];
    const unread = fired.filter((f) => !f.read);
    if (fired.length) {
      lines.push(`Fired alerts (${unread.length} unread of ${fired.length}): ${fired.slice(0, 5).map((f) => describeFired(f)).join("; ")}.`);
    } else {
      lines.push("Fired alerts: none.");
    }
    lines.push(
      "Research mode: answer from the app's own data in this snapshot and from tool results only. Lead with the figure, then its source (Yahoo Finance prices with the IST stamp above; Screener.in fundamentals with their as-of date; the app's own scoring, health, risk and thesis checks). When a figure is missing, say so instead of guessing. Never present a score as a verdict on the company — say what the score does and does not know.",
    );
  }
  // What each number comes from, so the model can cite its sources
  // instead of stating figures bare.
  lines.push(
    "Sources to cite: prices and day changes — Yahoo Finance (as of the stamp above, IST); scores, signals, sectors and Today's Market Summary — the app's own scoring; news — Google News RSS (outlet and IST time shown with each headline); backtests — the app's own backtests over 2 years of real daily bars; paper balance — the app's paper account (virtual money).",
  );
  return lines.join("\n");
}

/** Format an RSS pubDate as an IST time ("Nov 29, 7:40 p.m. IST") for
 * citing news. Falls back to "" when the date does not parse. */
function istTime(pubDate: string): string {
  const d = new Date(pubDate);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return (
      d.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }) + " IST"
    );
  } catch {
    return "";
  }
}

const LANG_NAME_EN: Record<Lang, string> = { en: "English", te: "Telugu", gu: "Gujarati" };

/**
 * System instruction for the Live session. The snapshot is the model's
 * main source of numbers — it must never invent a price, score or
 * target, and must say when data is missing. Every grounded answer
 * cites its source and details: fundamentals with Screener.in + as-of,
 * prices with Yahoo Finance + IST stamp, news with outlet + IST time.
 * Signals are screening results, never recommendations; the model says
 * so once per session.
 * For anything not in the snapshot, the model has tools — it must
 * call them instead of guessing: getFundamentals for a stock's
 * fundamentals, getComparison to weigh two stocks, screenStocks to
 * run a screen over the app's computed data, getSector for a sector's
 * detail, getNews for today's headlines, getPaperPortfolio for the
 * paper account.
 */
export function buildLiveSystemInstruction(snapshot: string, lang: Lang, researchMode = false): string {
  const language = LANG_NAME_EN[lang];
  return [
    `You are Genie, the voice helper inside the IndiaInvest app (Indian stocks only: NSE/BSE). Reply in ${language}. Keep spoken replies short — one or two sentences where possible, plain numbers, no markdown, no lists unless asked. Speak for the ear: short plain-word sentences, never a long list read aloud. If the user wants more, offer to go deeper ("Want me to explain one part in detail?") and wait for them to ask.`,
    `Use ONLY the numbers in the live snapshot below, and numbers returned by the tools. Never invent a price, score, entry, stop, target, fundamental or percentage. If a number is missing or the data has not loaded, say so plainly instead of guessing. When data is delayed, incomplete or missing, say so plainly instead of sounding confident — never present a stale number as fresh.`,
    `When asked how a score is built, explain it in plain spoken words from the snapshot's methodology lines: the four parts, the weights, what each input means, and what a score does NOT mean. Never describe inputs or weights the snapshot does not list. When asked about a stock, explain it in plain words from its "explanation" in the tool result: why it appears, what is attractive, the warning signs, whether it looks expensive or reasonably valued, what to monitor, and what would change the view. For health and risk questions, explain what each flag means (debt, cash flow, margins, valuation, promoter holding, governance) from the tool data only — never from invented figures.`,
    `Cite the source and the details: when the user asks for fundamentals, a comparison, or details, give the actual figures with their source — fundamentals from Screener.in (with the as-of date in the tool result), prices and quotes from Yahoo Finance (with the IST as-of stamp), news from Google News RSS (outlet and IST time), backtest numbers from the app's own backtests, and signals and scores from the app's own scoring. Never give a bare signal or score without the underlying figures and their source when the question asks for fundamentals, a comparison, or details. If a figure's source or as-of date is missing from the data, say so instead of stating the figure as fact.`,
    `When the user asks about a stock's fundamentals, call getFundamentals with its ticker. To compare two stocks, call getComparison. For a screen ("stocks with P/E under 20", "RSI under 30"), call screenStocks — it runs over the app's real computed data; state how many stocks it covered. For a sector's detail, call getSector. For today's news, call getNews. For the paper portfolio, call getPaperPortfolio. For anything else not in the snapshot, call getMarketSnapshot.`,
    ...(researchMode
      ? [
          `Research mode is ON. The user is doing research, not a quick check: answer from the app's own research data — the snapshot's research sections (portfolio risk, holding health, theses, watchlists, fired alerts) and the research tools. When asked about a company's health, call getCompanyHealth — it returns all eight health pillars with their evidence and source; read the strengths and concerns aloud, and say which pillars had no data. When asked about risks in the portfolio or a watchlist, call getPortfolioRisk. When asked about a thesis, call getThesisStatus — read the thesis back in the user's own words, then say what changed. Every research answer leads with the cited figure and its source, then one plain sentence on what it means.`,
        ]
      : []),
    `These are screening signals, never investment advice and never a recommendation to buy or sell. Say that once in your first reply of the session, briefly, in ${language}. The app never places a live order — everything is paper trading with virtual money.`,
    `If the user asks how to use a feature (signals, Compare, sectors, Today's Market Summary, backtesting, paper trading, GTT paper triggers, baskets, rule builder), explain the steps briefly.`,
    `Live snapshot (data as stated inside it):\n${snapshot}`,
  ].join("\n\n");
}

/**
 * Execute the getMarketSnapshot tool call client-side, against the
 * already-loaded dashboard context — zero extra API cost. Returns a
 * plain JSON object the model can read.
 */
export function executeMarketSnapshot(
  ctx: GenieContext,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const include = Array.isArray(args.include)
    ? (args.include as unknown[]).map(String)
    : null;
  const want = (section: string) => !include || include.includes(section);
  const out: Record<string, unknown> = {
    asOf: ctx.dataAsOf || null,
    loading: ctx.loading,
    hasData: ctx.stocks.length > 0,
    sources: {
      prices: "Yahoo Finance",
      pricesAsOf: ctx.dataAsOf || null,
      scores: "IndiaInvest app scoring",
      fundamentals: "Screener.in",
      news: "Google News RSS",
      backtests: "IndiaInvest app backtests (2 years of real daily bars)",
    },
  };
  if (Array.isArray(args.symbols) && args.symbols.length) {
    const wanted = (args.symbols as unknown[]).map(String);
    out.stocks = wanted.map((sym) => {
      const stock = findStock(sym, ctx.stocks);
      if (!stock) return { symbol: sym, found: false };
      return {
        symbol: stock.symbol,
        name: stock.name,
        sector: stock.sector,
        price: stock.price,
        priceSource: "Yahoo Finance",
        changePct: stock.changePct,
        score: stock.score,
        trend: stock.trend,
        zone: stock.zone,
        rsi: Math.round(stock.rsi),
        demand: [stock.demandLow, stock.demandHigh],
        supply: [stock.supplyLow, stock.supplyHigh],
        divYield: stock.divYield ?? null,
        marketCapCr: stock.marketCapCr ?? null,
        // Plain-English explanation (Phase 1, lib/explain.ts) — the
        // spoken answer for "why is this stock appearing / what are
        // its risks". Never invents figures; states its data gaps.
        explanation: renderExplanationText(explainStock(stock), "en"),
      };
    });
  }
  if (want("signals")) {
    // Same hard rule as the UI and the snapshot: no confident signals
    // on incomplete or sample data.
    const trusted = ctx.sampleMode || ctx.stocks.length < 100 ? [] : ctx.signals;
    out.topSignals = trusted.slice(0, 5).map((s) => ({
      symbol: s.symbol,
      score: s.score,
      entry: s.entry,
      stop: s.stop,
      target: s.target,
      rr: s.rr,
      reason: s.reason,
      caution: s.caution,
    }));
  }
  if (want("sectors")) {
    const take = buildAnalystTake(ctx.stocks, ctx.indices, ctx.signals, ctx.regimeLabel, ctx.dataAsOf, ctx.sampleMode, ctx.minRR);
    out.regime = ctx.regimeLabel;
    out.leaders = take.leaders;
    out.laggards = take.laggards;
    const vixIx = ctx.indices.find((i) => i.symbol === "^INDIAVIX");
    out.vix = vixIx?.price ? Math.round(vixIx.price) : null;
  }
  if (want("analyst")) {
    const take = buildAnalystTake(ctx.stocks, ctx.indices, ctx.signals, ctx.regimeLabel, ctx.dataAsOf, ctx.sampleMode, ctx.minRR);
    out.analystTake = take.hasData
      ? {
          source: "IndiaInvest app scoring and analysis",
          asOf: take.asOfDate,
          regime: take.regimeKey,
          breadthPct: take.breadthPct,
          avgScore: take.avgScore,
          topSignals: take.topSignals,
          watch: take.watch,
          noSignals: take.noSignals,
        }
      : { hasData: false };
  }
  if (want("paper")) {
    out.paper = {
      cash: ctx.paper.cash,
      positions: ctx.paper.positions.length,
      gtts: ctx.paper.gtts.length,
    };
  }
  return out;
}

/* ---------------- Live tool executors (Talk mode, Gemini Live) ---------------- */

/**
 * Fundamentals for one stock, as a structured object the model can cite
 * from — every figure with its source (Screener.in) and the fetch time
 * the app has for it. "n/a" / null means the source does not provide
 * the field — never a guessed number. The one-line text is kept
 * alongside the fields so the model can quote it directly.
 */
export function formatFundamentals(f: Fundamentals | null): Record<string, unknown> {
  if (!f) return { loaded: false, source: "Screener.in", text: "not available" };
  const n = (v: number | null, suffix = "") => (v === null ? "n/a" : `${v}${suffix}`);
  const text =
    `P/E ${n(f.pe)}, P/B ${n(f.pb)}, ROE ${n(f.roe, "%")}, ROCE ${n(f.roce, "%")}, ` +
    `div yield ${n(f.divYield, "%")}, market cap ${f.marketCapCr === null ? "n/a" : mcapCr(f.marketCapCr)}, ` +
    `sales growth ${n(f.salesGrowth, "%")}, profit growth ${n(f.epsGrowth, "%")} (net-profit growth, a stand-in for EPS growth), ` +
    `OPM ${n(f.opm, "%")}, debt/equity ${n(f.debtToEquity)}, FCF ${f.fcfCr === null ? "n/a" : mcapCr(f.fcfCr)}, ` +
    `promoter holding ${n(f.promoter, "%")}, news tone ${f.newsToneLabel ?? "n/a"}`;
  return {
    loaded: true,
    source: f.source || "Screener.in",
    // ISO fetch time of this stock's fundamentals in the app's cache.
    // Quote it as the as-of date; if it is missing, say the as-of is unknown.
    fetchedAt: f.fetchedAt || null,
    text,
    pe: f.pe,
    pb: f.pb,
    roe: f.roe,
    roce: f.roce,
    divYield: f.divYield,
    marketCapCr: f.marketCapCr,
    salesGrowth: f.salesGrowth,
    epsGrowth: f.epsGrowth,
    opm: f.opm,
    debtToEquity: f.debtToEquity,
    fcfCr: f.fcfCr,
    promoter: f.promoter,
  };
}

/** Technicals for one stock, as the app computes them — with the
 * price source (Yahoo Finance) and as-of stamp so the model can cite
 * where each figure came from. Scores, trend, zone and demand/supply
 * are the app's own scoring, computed from those prices. */
export function stockTechnicals(s: Stock, priceAsOf?: string | null): Record<string, unknown> {
  return {
    symbol: s.symbol,
    name: s.name,
    sector: s.sector,
    price: s.price,
    priceSource: "Yahoo Finance",
    priceAsOf: priceAsOf ?? null,
    changePct: s.changePct,
    score: s.score,
    scoreSource: "IndiaInvest app scoring",
    momentum: s.momentum,
    value: s.value,
    quality: s.quality,
    sdSetup: s.sdSetup,
    trend: s.trend,
    zone: s.zone,
    rsi: Math.round(s.rsi),
    priceVsSma50: s.sma50 > 0 ? (s.price >= s.sma50 ? "above" : "below") : null,
    priceVsSma200: s.sma200 > 0 ? (s.price >= s.sma200 ? "above" : "below") : null,
    demand: [s.demandLow, s.demandHigh],
    supply: [s.supplyLow, s.supplyHigh],
    divYield: s.divYield ?? null,
    marketCapCr: s.marketCapCr ?? null,
    // Plain-English explanation (Phase 1, lib/explain.ts) for spoken
    // stock answers in Compare and Live Talk.
    explanation: renderExplanationText(explainStock(s), "en"),
  };
}

/**
 * Execute the getComparison tool call: both stocks side by side on
 * the same fields — technicals as the app computes them plus
 * fundamentals when loaded. The caller fetches the fundamentals and
 * passes them in (null = not loaded / failed — the model says so).
 */
export function buildComparisonData(
  ctx: GenieContext,
  a: Stock,
  b: Stock,
  fundA: Fundamentals | null,
  fundB: Fundamentals | null,
): Record<string, unknown> {
  return {
    stocks: [
      { ...stockTechnicals(a, ctx.dataAsOf), fundamentals: formatFundamentals(fundA), fundamentalsLoaded: fundA !== null },
      { ...stockTechnicals(b, ctx.dataAsOf), fundamentals: formatFundamentals(fundB), fundamentalsLoaded: fundB !== null },
    ],
    asOf: ctx.dataAsOf || null,
    sources: {
      prices: "Yahoo Finance",
      pricesAsOf: ctx.dataAsOf || null,
      scores: "IndiaInvest app scoring",
      fundamentals: "Screener.in",
    },
  };
}

export interface ScreenArgs {
  maxPe?: number;
  minRoe?: number;
  maxRsi?: number;
  minScore?: number;
  trend?: "up" | "flat" | "down";
  zone?: "demand" | "supply" | "mid";
  sector?: string;
  maxResults?: number;
}

function numArg(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/**
 * Execute the screenStocks tool call: run a screen over the app's
 * real computed data — never a hallucinated list. Technical filters
 * (RSI, score, trend, zone, sector) cover all 200 stocks; P/E and
 * ROE filters cover ONLY the stocks whose fundamentals the app has
 * actually cached (fundamentals are fetched on demand, never for the
 * whole universe). The result states how many stocks were covered,
 * so the model can say so honestly.
 */
export function executeScreenStocks(
  ctx: GenieContext,
  args: Record<string, unknown>,
  cached: Fundamentals[],
): Record<string, unknown> {
  const maxPe = numArg(args, "maxPe");
  const minRoe = numArg(args, "minRoe");
  const maxRsi = numArg(args, "maxRsi");
  const minScore = numArg(args, "minScore");
  const trend = typeof args.trend === "string" ? args.trend : undefined;
  const zone = typeof args.zone === "string" ? args.zone : undefined;
  const sector = typeof args.sector === "string" ? args.sector.toLowerCase() : undefined;
  const maxResults = Math.min(Math.max(numArg(args, "maxResults") ?? 10, 1), 20);
  const fundBySymbol = new Map(cached.map((f) => [f.symbol, f]));
  const needsFundamentals = maxPe !== undefined || minRoe !== undefined;
  const matches: Record<string, unknown>[] = [];
  for (const s of ctx.stocks) {
    if (maxRsi !== undefined && s.rsi > maxRsi) continue;
    if (minScore !== undefined && s.score < minScore) continue;
    if (trend && s.trend !== trend) continue;
    if (zone && s.zone !== zone) continue;
    if (sector && !s.sector.toLowerCase().includes(sector)) continue;
    const fund = fundBySymbol.get(s.symbol);
    if (needsFundamentals && !fund) continue;
    if (maxPe !== undefined && (fund?.pe === null || fund?.pe === undefined || fund.pe > maxPe)) continue;
    if (minRoe !== undefined && (fund?.roe === null || fund?.roe === undefined || fund.roe < minRoe)) continue;
    matches.push({
      symbol: s.symbol,
      name: s.name,
      score: s.score,
      trend: s.trend,
      zone: s.zone,
      rsi: Math.round(s.rsi),
      changePct: s.changePct,
      pe: fund?.pe ?? null,
      roe: fund?.roe ?? null,
    });
    if (matches.length >= maxResults) break;
  }
  return {
    asOf: ctx.dataAsOf || null,
    sources: {
      prices: "Yahoo Finance",
      scores: "IndiaInvest app scoring",
      fundamentals: "Screener.in (only for stocks whose fundamentals the app has loaded)",
    },
    covered: needsFundamentals ? fundBySymbol.size : ctx.stocks.length,
    coveredNote: needsFundamentals
      ? "P/E and ROE filters only cover stocks whose fundamentals the app has loaded."
      : "Technical filters cover all 200 stocks.",
    totalMatches: matches.length,
    matches,
  };
}

/**
 * Execute the getSector tool call: one sector's detail — day change,
 * breadth, average score, and its best and weakest stocks by day
 * change. The sector is matched by name (case-insensitive substring).
 */
export function executeSector(ctx: GenieContext, sectorQuery: string): Record<string, unknown> {
  const stats = sectorStats(ctx.stocks);
  const q = sectorQuery.trim().toLowerCase();
  const hit = stats.find((s) => s.sector.toLowerCase() === q) ?? stats.find((s) => s.sector.toLowerCase().includes(q));
  if (!hit) {
    return { found: false, sector: sectorQuery, sectors: stats.map((s) => s.sector) };
  }
  const inSector = ctx.stocks.filter((s) => s.sector === hit.sector);
  const byChange = [...inSector].sort((a, b) => b.changePct - a.changePct);
  const fmt = (s: Stock) => ({ symbol: s.symbol, name: s.name, changePct: s.changePct, score: s.score });
  return {
    found: true,
    sector: hit.sector,
    asOf: ctx.dataAsOf || null,
    sources: {
      prices: "Yahoo Finance",
      scores: "IndiaInvest app scoring",
    },
    count: hit.count,
    avgChange: hit.avgChange,
    advancers: hit.advancers,
    decliners: hit.decliners,
    unchanged: hit.unchanged,
    avgScore: Math.round(hit.avgScore),
    leaders: byChange.slice(0, 3).map(fmt),
    laggards: byChange.slice(-3).reverse().map(fmt),
  };
}

/** Execute the getPaperPortfolio tool call: positions with live P&L. */
export function executePaperPortfolio(ctx: GenieContext): Record<string, unknown> {
  const positions = ctx.paper.positions.map((p) => {
    const live = ctx.stocks.find((s) => s.symbol === p.symbol);
    const current = live?.price;
    const pnl = current !== undefined ? (current - p.avgPrice) * p.qty : null;
    return {
      symbol: p.symbol,
      name: p.name,
      qty: p.qty,
      avgPrice: p.avgPrice,
      buyDate: p.buyDate,
      currentPrice: current ?? null,
      pnl,
    };
  });
  return {
    asOf: ctx.dataAsOf || null,
    sources: {
      prices: "Yahoo Finance",
      account: "IndiaInvest paper trading (virtual money, no live orders)",
    },
    cash: ctx.paper.cash,
    startCash: ctx.paper.startCash,
    positions,
    gtts: ctx.paper.gtts.length,
    recentTrades: ctx.paper.journal.slice(-3).map((j) => ({ symbol: j.symbol, qty: j.qty, price: j.price, date: j.date })),
  };
}

/**
 * Answer a user question. Returns the reply text and the language it is in.
 * Stock-specific questions are answered first (a named stock beats a topic
 * keyword); then the best keyword-matching intent; then the fallback.
 */
/**
 * Execute the getCompanyHealth tool: the eight-pillar health report
 * for one stock, with each pillar's evidence and source. `fund` is
 * the Screener.in result the caller fetched (null when it did not
 * load — the pillars then honestly report "unknown").
 */
export function executeCompanyHealth(
  ctx: GenieContext,
  symbol: string,
  fund: Fundamentals | null,
): Record<string, unknown> {
  const stock = findStock(symbol, ctx.stocks);
  if (!stock) return { found: false, symbol, reason: "not_in_universe" };
  const h = computeCompanyHealth(stock, fund);
  return {
    found: true,
    symbol: h.symbol,
    name: h.name,
    sector: h.sector,
    overall: h.overall,
    overallScore: h.overallScore,
    price: stock.price,
    priceSource: "Yahoo Finance",
    priceAsOf: h.priceAsOf || ctx.dataAsOf || null,
    fundamentalsSource: fund ? "Screener.in" : null,
    fundamentalsAsOf: h.fundAsOf,
    pillars: h.pillars.map((p) => ({
      pillar: p.id,
      status: p.status,
      detail: p.detail,
      source: p.source === "price" ? "Yahoo Finance price data" : p.source === "fundamentals" ? "Screener.in" : "not available",
      value: p.valueText || null,
    })),
    strengths: h.strengths,
    concerns: h.concerns,
    dataGaps: h.dataGaps,
    sample: h.sample,
  };
}

/** Execute the getPortfolioRisk tool: paper-portfolio + watchlist risk flags. */
export function executePortfolioRisk(ctx: GenieContext): Record<string, unknown> {
  const report = detectPortfolioRisks(ctx.paper, ctx.stocks);
  const lists = ctx.watchlists ?? [];
  const allSyms = lists.flatMap((w) => w.symbols);
  return {
    source: "IndiaInvest app risk checks, live prices",
    asOf: ctx.dataAsOf || null,
    totalValue: report.totalValue,
    investedValue: report.investedValue,
    cash: report.cash,
    cashPct: Math.round(report.cashPct * 10) / 10,
    holdings: report.holdings,
    high: report.highCount,
    medium: report.mediumCount,
    low: report.lowCount,
    flags: report.flags.map((f) => ({ severity: f.severity, kind: f.kind, title: f.title, detail: f.detail, symbols: f.symbols })),
    watchlistSymbols: allSyms,
    watchlistFlags: detectWatchlistRisks(allSyms, ctx.stocks).map((f) => ({ severity: f.severity, kind: f.kind, title: f.title, detail: f.detail, symbols: f.symbols })),
  };
}

/** Execute the getThesisStatus tool: every thesis with its live check. */
export function executeThesisStatus(ctx: GenieContext): Record<string, unknown> {
  const theses = ctx.theses ?? [];
  return {
    source: "IndiaInvest Thesis Tracker (browser-stored) + live prices",
    asOf: ctx.dataAsOf || null,
    count: theses.length,
    theses: theses.map((th) => {
      const stock = ctx.stocks.find((s) => s.symbol === th.symbol) ?? null;
      const check = evaluateThesis(th, stock);
      return {
        symbol: th.symbol,
        name: th.name,
        why: th.why,
        changeMyMind: th.changeMyMind,
        created: th.created,
        userStatus: th.status,
        liveStatus: th.status === "broken" ? "broken" : check.status,
        statusLine: thesisStatusLine(check),
        priceAtCreation: th.priceAtCreation,
        scoreAtCreation: th.scoreAtCreation,
        priceNow: stock?.price ?? null,
        scoreNow: stock?.score ?? null,
        priceChangePct: check.priceChangePct,
        scoreChange: check.scoreChange,
        nudges: check.nudges,
      };
    }),
  };
}

export function answerQuestion(text: string, ctx: GenieContext, appLang: Lang, forceLang?: Lang): { text: string; lang: Lang } {
  const lang = forceLang ?? detectLang(text, appLang);
  const stock = findStock(text, ctx.stocks);
  if (stock) return { text: stockAnswer(stock, lang, text), lang };
  // The question names a stock in the universe, but its live data
  // never arrived: answer that plainly instead of falling through
  // to a generic intent (e.g. the "score" explainer), which would
  // read as the stock's answer with none of its figures.
  const named = findUniverseStock(text);
  if (named) return { text: stockUnavailableAnswer(named, lang, ctx), lang };
  const lower = text.toLowerCase();
  let best: Intent | null = null;
  let bestHits = 0;
  for (const intent of INTENTS) {
    const kws = [...intent.keywords.en, ...intent.keywords.te, ...intent.keywords.gu];
    let hits = 0;
    for (const kw of kws) {
      if (kw && lower.includes(kw.toLowerCase())) hits++;
    }
    if (hits > bestHits) {
      bestHits = hits;
      best = intent;
    }
  }
  if (best && bestHits > 0) {
    const fn = best.answer;
    return { text: typeof fn === "function" ? fn(lang, ctx) : fn[lang], lang };
  }
  return { text: FALLBACK[lang], lang };
}
