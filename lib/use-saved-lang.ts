"use client";

/**
 * Saved language, hydration-safe (Dec 26, 2026 lint cleanup).
 *
 * The server snapshot is DEFAULT_LANG, so server HTML and the first
 * client render agree; React then re-reads the client snapshot
 * (localStorage) right after hydration — the same value the old
 * mount effect set, without a set-state-in-effect. The snapshot is
 * a primitive string, so it is referentially stable between reads.
 * No subscription: like the effect it replaces, this reads the
 * saved value once per mount/render pass and never listens for
 * cross-tab changes. Callers that let the user change language
 * keep their own override state on top (LanguageProvider).
 */
import { useSyncExternalStore } from "react";
import { DEFAULT_LANG, LANG_STORAGE_KEY, type Lang } from "./i18n";

const subscribeNever = () => () => {};

function savedLangSnapshot(): Lang {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "te" || saved === "gu" || saved === "en") return saved;
  } catch {
    /* storage unavailable — keep the default */
  }
  return DEFAULT_LANG;
}

export function useSavedLang(): Lang {
  return useSyncExternalStore(
    subscribeNever,
    savedLangSnapshot,
    () => DEFAULT_LANG,
  );
}
