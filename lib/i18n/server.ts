// The visitor's language, on the server: from the pia_lang cookie, English without one.

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LANG_COOKIE, isLang, messagesFor, type Lang, type Messages } from "./index.ts";

export async function getLang(): Promise<Lang> {
  const value = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(value) ? value : "en";
}

export async function getI18n(): Promise<{ lang: Lang; t: Messages }> {
  const lang = await getLang();
  return { lang, t: messagesFor(lang) };
}

export async function pageTitle(key: keyof Messages["titles"]): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: `${t.titles[key]} | ${t.titles.site}` };
}
