"use client";

// Gives client components the page's language: const { t } = useI18n().

import { createContext, useContext } from "react";
import { messagesFor, type Lang } from "@/lib/i18n/index.ts";

const LangContext = createContext<Lang>("en");

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export function useI18n() {
  const lang = useContext(LangContext);
  return { lang, t: messagesFor(lang) };
}
