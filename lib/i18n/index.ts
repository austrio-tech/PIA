// The site's two languages. English is the default; the choice lives in a cookie (see server.ts).

import type { TierKey } from "../difficulty.ts";
import { ar } from "./ar.ts";
import { en, type Messages } from "./en.ts";

export type { Messages };
export type Lang = "en" | "ar";
export const LANG_COOKIE = "pia_lang";

const MESSAGES: Record<Lang, Messages> = { en, ar };

export const isLang = (v: unknown): v is Lang => v === "en" || v === "ar";
export const messagesFor = (lang: Lang): Messages => MESSAGES[lang];
export const dirOf = (lang: Lang): "ltr" | "rtl" => (lang === "ar" ? "rtl" : "ltr");

/** A rank's name for display. The database and RANKS keep the English one. */
export const rankName = (t: Messages, name: string): string => (t.ranks as Record<string, string>)[name] ?? name;
export const tierName = (t: Messages, key: TierKey): string => t.tiers[key];
export const badgeText = (t: Messages, b: { key: string; name: string; description: string }) =>
  (t.badges as Record<string, { name: string; description: string }>)[b.key] ?? b;

/** "23 Dec 2026" / "23 ديسمبر 2026" (Western digits and calendar in both, like the numbers in the missions). */
export const fmtDate = (lang: Lang, d: string | Date | null): string =>
  d
    ? new Date(d).toLocaleDateString(lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", {
        day: "numeric",
        month: lang === "ar" ? "long" : "short",
        year: "numeric",
      })
    : "";
