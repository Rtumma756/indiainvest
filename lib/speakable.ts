/**
 * Speakable text — turns Genie's written reply into something that sounds
 * natural when read out loud, in English, Telugu or Gujarati.
 *
 * The written bubble keeps the full answer; the spoken version is a
 * simplified transform of it:
 *  - numbers become words (Indian grouping: lakh / crore), including
 *    decimals ("41.2" -> "forty-one point two"), negatives and percents;
 *  - currency becomes words ("₹18,71,008 Cr" -> "eighteen lakh
 *    seventy-one thousand eight crore rupees", and the same in Telugu /
 *    Gujarati words — never English words inside a Telugu/Gujarati
 *    sentence);
 *  - tickers and acronyms are spelled letter by letter ("AXISBANK" ->
 *    "A X I S B A N K", "RSI" -> "R S I");
 *  - markdown, bullets, symbols and parenthetical English expansions
 *    (in Telugu/Gujarati) are stripped;
 *  - the result is split into short sentence chunks so Genie speaks with
 *    natural pauses instead of one long robotic utterance.
 *
 * Pure functions — no browser APIs — so they are unit-tested directly.
 */
import type { Lang } from "./i18n";

const EN_ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
  "seventeen", "eighteen", "nineteen",
];
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

const TE_ONES = [
  "సున్నా", "ఒకటి", "రెండు", "మూడు", "నాలుగు", "ఐదు", "ఆరు", "ఏడు", "ఎనిమిది", "తొమ్మిది",
  "పది", "పదకొండు", "పన్నెండు", "పదమూడు", "పద్నాలుగు", "పదిహేను", "పదహారు",
  "పదిహేడు", "పద్దెనిమిది", "పంతొమ్మిది",
];
const TE_TENS = ["", "", "ఇరవై", "ముప్పై", "నలభై", "యాభై", "అరవై", "డెబ్బై", "ఎనభై", "తొంభై"];

/** Gujarati 0–99 is irregular — a full table, not tens + ones. */
const GU_99 = [
  "શૂન્ય", "એક", "બે", "ત્રણ", "ચાર", "પાંચ", "છ", "સાત", "આઠ", "નવ",
  "દસ", "અગિયાર", "બાર", "તેર", "ચૌદ", "પંદર", "સોળ", "સત્તર", "અઢાર", "ઓગણીસ",
  "વીસ", "એકવીસ", "બાવીસ", "ત્રેવીસ", "ચોવીસ", "પચ્ચીસ", "છવ્વીસ", "સત્તાવીસ", "અઠ્ઠાવીસ", "ઓગણત્રીસ",
  "ત્રીસ", "એકત્રીસ", "બત્રીસ", "તેત્રીસ", "ચોત્રીસ", "પાંત્રીસ", "છત્રીસ", "સાડત્રીસ", "અડત્રીસ", "ઓગણચાલીસ",
  "ચાલીસ", "એકતાલીસ", "બેતાલીસ", "તેતાલીસ", "ચુંમાલીસ", "પિસ્તાલીસ", "છેતાલીસ", "સુડતાલીસ", "અડતાલીસ", "ઓગણપચાસ",
  "પચાસ", "એકાવન", "બાવન", "ત્રેપન", "ચોપન", "પંચાવન", "છપ્પન", "સત્તાવન", "અઠ્ઠાવન", "ઓગણસાઠ",
  "સાઠ", "એકસઠ", "બાસઠ", "ત્રેસઠ", "ચોસઠ", "પાંસઠ", "છાસઠ", "સડસઠ", "અડસઠ", "ઓગણસિત્તેર",
  "સિત્તેર", "એકોતેર", "બોતેર", "તોતેર", "ચુમોતેર", "પંચોતેર", "છોતેર", "સિત્યોતેર", "ઇઠ્યોતેર", "ઓગણએંસી",
  "એંસી", "એક્યાસી", "બ્યાસી", "ત્યાસી", "ચોર્યાસી", "પંચાસી", "છ્યાસી", "સિત્યાસી", "ઇઠ્યાસી", "ઓગણનેવું",
  "નેવું", "એકાણું", "બાણું", "ત્રાણું", "ચોરાણું", "પંચાણું", "છન્નું", "સત્તાણું", "અઠ્ઠાણું", "નવ્વાણું",
];

const WORDS = {
  en: {
    point: "point",
    minus: "minus",
    percent: "percent",
    rupees: "rupees",
    croreRupees: "crore rupees",
    hundred: "hundred",
    thousand: "thousand",
    lakh: "lakh",
    crore: "crore",
    riskReward: "risk to reward",
    outOf100: (n: string) => `${n} out of one hundred`,
    rangeTo: "to",
  },
  te: {
    point: "పాయింట్",
    minus: "మైనస్",
    percent: "శాతం",
    rupees: "రూపాయలు",
    croreRupees: "కోట్ల రూపాయలు",
    hundred: "వంద",
    thousand: "వెయ్యి",
    lakh: "లక్ష",
    crore: "కోటి",
    riskReward: "రిస్క్ మరియు రివార్డ్",
    outOf100: (n: string) => `వందకు ${n}`,
    rangeTo: "నుంచి",
  },
  gu: {
    point: "પોઇન્ટ",
    minus: "માઇનસ",
    percent: "ટકા",
    rupees: "રૂપિયા",
    croreRupees: "કરોડ રૂપિયા",
    hundred: "સો",
    thousand: "હજાર",
    lakh: "લાખ",
    crore: "કરોડ",
    riskReward: "રિસ્ક અને રિવોર્ડ",
    outOf100: (n: string) => `સોમાંથી ${n}`,
    rangeTo: "થી",
  },
} as const;

/** Group unit word; Telugu inflects by count, English/Gujarati do not. */
function unitWord(kind: "hundred" | "thousand" | "lakh" | "crore", count: number, lang: Lang): string {
  if (lang !== "te") return WORDS[lang][kind];
  if (count === 1) return WORDS.te[kind];
  return kind === "hundred" ? "వందలు" : kind === "thousand" ? "వేలు" : kind === "lakh" ? "లక్షలు" : "కోట్లు";
}

function under100(n: number, lang: Lang): string {
  if (lang === "gu") return GU_99[n];
  const ones = lang === "te" ? TE_ONES : EN_ONES;
  const tens = lang === "te" ? TE_TENS : EN_TENS;
  if (n < 20) return ones[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o === 0 ? tens[t] : `${tens[t]} ${ones[o]}`;
}

function integerToWords(n: number, lang: Lang): string {
  if (n === 0) return under100(0, lang);
  if (n < 0) return `${WORDS[lang].minus} ${integerToWords(-n, lang)}`;
  if (n < 100) return under100(n, lang);
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rest = n % 100;
    const head = `${under100(h, lang)} ${unitWord("hundred", h, lang)}`;
    if (rest === 0) return head;
    const joiner = lang === "en" ? " and " : " ";
    return `${head}${joiner}${integerToWords(rest, lang)}`;
  }
  if (n < 100000) {
    const th = Math.floor(n / 1000);
    const rest = n % 1000;
    const head = `${integerToWords(th, lang)} ${unitWord("thousand", th, lang)}`;
    return rest === 0 ? head : `${head} ${integerToWords(rest, lang)}`;
  }
  if (n < 10000000) {
    const lk = Math.floor(n / 100000);
    const rest = n % 100000;
    const head = `${integerToWords(lk, lang)} ${unitWord("lakh", lk, lang)}`;
    return rest === 0 ? head : `${head} ${integerToWords(rest, lang)}`;
  }
  const cr = Math.floor(n / 10000000);
  const rest = n % 10000000;
  const head = `${integerToWords(cr, lang)} ${unitWord("crore", cr, lang)}`;
  return rest === 0 ? head : `${head} ${integerToWords(rest, lang)}`;
}

/** "41.2" -> "forty-one point two"; "-0.97" -> "minus zero point nine seven". */
export function numberToWords(value: number, lang: Lang): string {
  if (!Number.isFinite(value)) return "";
  if (Number.isInteger(value)) return integerToWords(value, lang);
  const sign = value < 0 ? `${WORDS[lang].minus} ` : "";
  const abs = Math.abs(value);
  const intPart = Math.floor(abs);
  const frac = String(abs).split(".")[1] ?? "";
  const digits = frac
    .split("")
    .map((d) => under100(Number(d), lang))
    .join(" ");
  return `${sign}${integerToWords(intPart, lang)} ${WORDS[lang].point} ${digits}`;
}

/** Tickers / acronyms that are spoken as words, not spelled out. */
const SPELL_EXCEPTIONS = new Set(["NIFTY", "SENSEX", "INDIA"]);

/**
 * Turn written text into short speakable sentence chunks in the given
 * language. The written text is never modified — only the spoken copy.
 */
export function toSpeakableChunks(text: string, lang: Lang): string[] {
  const w = WORDS[lang];
  let s = text;
  s = s.replace(/https?:\/\/\S+/g, " ");
  s = s.replace(/[*#`_~|]/g, " ");
  // Parentheticals: in Telugu/Gujarati drop English expansions in brackets
  // ("GTT (Good Till Triggered)") — the sentence already explains it.
  // In English keep the words, drop the brackets.
  if (lang === "en") s = s.replace(/\(([^)]*)\)/g, " $1 ");
  else s = s.replace(/\([^)]*[A-Za-z][^)]*\)/g, " ");
  // R:R, P/E, D/E
  s = s.replace(/\bR:R\b/g, ` ${w.riskReward} `);
  s = s.replace(/\bP\/E\b/g, " P E ");
  s = s.replace(/\bD\/E\b/g, " D E ");
  // Ranges: "₹1,153–₹1,228" -> "₹1,153 to ₹1,228"; other dashes -> comma.
  s = s.replace(/(\d)\s*[–—]\s*(\d)/g, `$1 ${w.rangeTo} $2`);
  s = s.replace(/[–—]/g, ", ");
  // Spell tickers and acronyms letter by letter ("AXISBANK" -> "A X I S B A N K").
  s = s.replace(/\b[A-Z]{2,}\b/g, (tok) => (SPELL_EXCEPTIONS.has(tok) ? tok : tok.split("").join(" ")));
  // Currency with crore: "₹18,71,008 Cr" -> words + "crore rupees".
  s = s.replace(/₹\s*([\d,]+(?:\.\d+)?)\s*Cr\b/g, (_m, num: string) => {
    const v = parseFloat(num.replace(/,/g, ""));
    return ` ${numberToWords(v, lang)} ${w.croreRupees} `;
  });
  // Plain currency: "₹1,383" -> words + "rupees".
  s = s.replace(/₹\s*([\d,]+(?:\.\d+)?)/g, (_m, num: string) => {
    const v = parseFloat(num.replace(/,/g, ""));
    return ` ${numberToWords(v, lang)} ${w.rupees} `;
  });
  // Percents: "78%" -> words + "percent".
  s = s.replace(/(-?[\d,]+(?:\.\d+)?)%/g, (_m, num: string) => {
    const v = parseFloat(num.replace(/,/g, ""));
    return ` ${numberToWords(v, lang)} ${w.percent} `;
  });
  // Scores: "68/100" -> "sixty-eight out of one hundred".
  s = s.replace(/(\d+)\s*\/\s*100/g, (_m, num: string) => {
    const v = parseInt(num, 10);
    return ` ${w.outOf100(numberToWords(v, lang))} `;
  });
  // Remaining numbers -> words.
  s = s.replace(/-?\d[\d,]*(\.\d+)?/g, (tok) => {
    const v = parseFloat(tok.replace(/,/g, ""));
    return ` ${numberToWords(v, lang)} `;
  });
  // Drop leftover symbols that read badly out loud.
  s = s.replace(/[₹%+<>=/\\]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  if (!s) return [];
  // Split into sentences, then split over-long ones at commas.
  const sentences = s.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= 180) {
      chunks.push(sentence);
      continue;
    }
    let current = "";
    for (const part of sentence.split(/,\s*/)) {
      if ((current + ", " + part).trim().length > 180 && current) {
        chunks.push(current.trim());
        current = part;
      } else {
        current = current ? `${current}, ${part}` : part;
      }
    }
    if (current.trim()) chunks.push(current.trim());
  }
  return chunks.filter(Boolean);
}
