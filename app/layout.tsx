import type { Metadata } from "next";
import Link from "next/link";
import { IBM_Plex_Sans_Arabic, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { getCurrentUser } from "@/lib/auth.ts";
import { logout } from "./actions/auth.ts";
import "./globals.css";
import { setLang } from "./actions/lang.ts";
import { LangProvider } from "@/components/LangProvider.tsx";
import { dirOf } from "@/lib/i18n/index.ts";
import { getI18n } from "@/lib/i18n/server.ts";

const sans = Space_Grotesk({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });
// Arabic letters only, and only downloaded by a page that shows some. No fallback of its own: Latin text goes on to
// Space Grotesk (see :lang(ar) in globals.css).
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic",
  preload: false,
  adjustFontFallback: false,
});

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.titles.site, description: t.titles.description };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, { lang, t }] = await Promise.all([getCurrentUser(), getI18n()]);
  const other = lang === "ar" ? "en" : "ar";
  return (
    <html lang={lang} dir={dirOf(lang)} className={`${sans.variable} ${mono.variable} ${arabic.variable}`}>
      <body>
        <header className="topbar">
          <div className="wrap">
            <Link href={user ? "/dashboard" : "/"} className="brand">
              <span className="brand-mark">PIA</span>
              <span className="brand-name">
                {t.nav.agency} <span>/ {t.nav.portal}</span>
              </span>
            </Link>
            <nav className="nav">
              {user ? (
                <>
                  <Link href="/dashboard">{t.nav.missions}</Link>
                  <Link href="/handler">{t.nav.handler}</Link>
                  <Link href="/agents">{t.nav.agents}</Link>
                  {user.isAdmin && <Link href="/admin">{t.nav.admin}</Link>}
                  <Link href="/account">{t.nav.account}</Link>
                  <form action={logout}>
                    <button className="linklike" type="submit">{t.nav.signOut}</button>
                  </form>
                </>
              ) : (
                <>
                  <Link href="/login">{t.nav.signIn}</Link>
                  <Link href="/signup">{t.nav.join}</Link>
                </>
              )}
              <form action={setLang}>
                <input type="hidden" name="lang" value={other} />
                <button className="lang-btn" type="submit" lang={other} dir={dirOf(other)}>
                  {other === "ar" ? "العربية" : "English"}
                </button>
              </form>
            </nav>
          </div>
        </header>
        <LangProvider lang={lang}>
          <main>{children}</main>
        </LangProvider>
        <footer className="site">
          <div className="wrap">{t.nav.footer}</div>
        </footer>
      </body>
    </html>
  );
}
