"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { DEFAULT_LANG, LANG_STORAGE_KEY, translate, type Lang } from "../lib/i18n";
import { useSavedLang } from "../lib/use-saved-lang";

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
}

const Ctx = createContext<LangCtx>({ lang: DEFAULT_LANG, setLang: () => {}, t: (k) => translate(DEFAULT_LANG, k) });

export function LanguageProvider({ children }: { children: ReactNode }) {
  // Saved language via useSyncExternalStore (server snapshot =
  // DEFAULT_LANG, client snapshot = localStorage after hydration);
  // an explicit pick overrides it for this session and persists.
  const savedLang = useSavedLang();
  const [override, setLangState] = useState<Lang | null>(null);
  const lang = override ?? savedLang;
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, l);
    } catch {
      /* ignore */
    }
  };
  const t = (key: string) => translate(lang, key);
  return <Ctx.Provider value={{ lang, setLang, t }}>{children}</Ctx.Provider>;
}

export function useLang(): LangCtx {
  return useContext(Ctx);
}
