/**
 * Voice selection — pick the best voice on the device for a language,
 * never the default and never a mismatched language.
 *
 * Ranking per language: voices whose name contains Natural / Enhanced /
 * Premium first, then Google voices for that language, then the system
 * default for that language. Only voices whose lang actually matches the
 * reply language are ever returned — Telugu text is never spoken by an
 * English voice or vice versa. Voices load async, so callers re-read
 * getVoices() on every speak (and the app warms the list on
 * voiceschanged); ranking is pure, so it is unit-tested directly.
 */
import type { Lang } from "./i18n";

export function speechLang(lang: Lang): string {
  return lang === "te" ? "te-IN" : lang === "gu" ? "gu-IN" : "en-IN";
}

export function rankVoices(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice[] {
  const prefix = lang === "te" ? "te" : lang === "gu" ? "gu" : "en";
  const target = speechLang(lang).toLowerCase();
  return voices
    .filter((v) => v.lang.toLowerCase().startsWith(prefix))
    .map((v) => {
      const name = v.name.toLowerCase();
      let score = 0;
      if (name.includes("natural")) score += 40;
      if (name.includes("enhanced") || name.includes("premium")) score += 30;
      if (name.includes("google")) score += 20;
      if (v.lang.toLowerCase() === target) score += 5;
      if (v.default) score += 1;
      return { voice: v, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((s) => s.voice);
}

/** Best voice for the language, or null when the device has none. */
export function pickVoice(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | null {
  return rankVoices(voices, lang)[0] ?? null;
}

/** Does the device have any voice at all for this language? */
export function hasVoiceFor(voices: SpeechSynthesisVoice[], lang: Lang): boolean {
  return rankVoices(voices, lang).length > 0;
}
