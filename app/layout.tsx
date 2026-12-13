import type { Metadata } from "next";
import Link from "next/link";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { getCurrentUser } from "@/lib/auth.ts";
import { logout } from "./actions/auth.ts";
import "./globals.css";

const sans = Space_Grotesk({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "PIA Agent Portal",
  description: "Learn Python one classified mission at a time.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <header className="topbar">
          <div className="wrap">
            <Link href={user ? "/dashboard" : "/"} className="brand">
              <span className="brand-mark">PIA</span>
              <span className="brand-name">
                Python Intelligence Agency <span>/ Agent Portal</span>
              </span>
            </Link>
            <nav className="nav">
              {user ? (
                <>
                  <Link href="/dashboard">Missions</Link>
                  <Link href="/handler">Handler</Link>
                  <Link href="/agents">Agents</Link>
                  {user.isAdmin && <Link href="/admin">Admin</Link>}
                  <Link href="/account">Account</Link>
                  <form action={logout}>
                    <button className="linklike" type="submit">Sign out</button>
                  </form>
                </>
              ) : (
                <>
                  <Link href="/login">Sign in</Link>
                  <Link href="/signup">Join</Link>
                </>
              )}
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site">
          <div className="wrap">Python Intelligence Agency. Free training for new agents.</div>
        </footer>
      </body>
    </html>
  );
}
