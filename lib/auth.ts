// Accounts and sessions. Passwords are hashed with scrypt (Node's crypto, no
// extra packages). A session is a random token in an httpOnly cookie; the
// database stores only its SHA-256, so a leaked database can't log anyone in.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { q } from "./db.ts";
import { emailConfigured } from "./email.ts";

const COOKIE = "pia_session";
const SESSION_DAYS = 30;

export type User = {
  id: number;
  email: string;
  codename: string;
  agent_id: string;
  created_at: string;
  emailVerified: boolean;
  isAdmin: boolean;
  adminPending: boolean; // listed in ADMIN_EMAILS but the email isn't confirmed yet
};

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const key = await scryptAsync(password, Buffer.from(salt, "base64"));
  const want = Buffer.from(hash, "base64");
  return key.length === want.length && timingSafeEqual(key, want);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

const AGENT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I

export function newAgentId(): string {
  let id = "PIA-";
  for (let i = 0; i < 5; i++) id += AGENT_ALPHABET[randomInt(AGENT_ALPHABET.length)];
  return id;
}

/** A readable temporary password for admin resets, e.g. "amber-falcon-4821". */
export function tempPassword(): string {
  const words = ["amber", "falcon", "cobalt", "raven", "orbit", "cipher", "nova", "ember", "atlas", "quartz", "delta", "echo"];
  const pick = () => words[randomInt(words.length)];
  return `${pick()}-${pick()}-${randomInt(1000, 10000)}`;
}

export async function createSession(userId: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  // This agent's expired sessions are dead weight: drop them as they sign in (indexed by user_id).
  await q("delete from sessions where user_id = $1 and expires_at < now()", [userId]);
  await q("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)", [
    sha256(token),
    userId,
    expires.toISOString(),
  ]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) await q("delete from sessions where token_hash = $1", [sha256(token)]);
  store.delete(COOKIE);
}

/** The signed-in user, or null. Cached for the duration of one request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await q<Omit<User, "isAdmin" | "adminPending">>(
    `select u.id, u.email, u.codename, u.agent_id, u.created_at,
            (u.email_verified_at is not null) as "emailVerified"
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  if (!rows[0]) return null;
  // Once email is set up, an admin email only counts after it's been confirmed, so someone who signs up
  // with the instructor's address first can't take over the Admin page.
  const listed = adminEmails().includes(rows[0].email);
  const isAdmin = listed && (rows[0].emailVerified || !emailConfigured());
  return { ...rows[0], isAdmin, adminPending: listed && !isAdmin };
});

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/dashboard");
  return user;
}

/** Simple throttle: how many attempts of a kind for a subject in the last N minutes. */
export async function recentAttempts(kind: string, subject: string, minutes: number): Promise<number> {
  const rows = await q<{ n: number }>(
    `select count(*)::int as n from attempts
      where kind = $1 and subject = $2 and created_at > now() - make_interval(mins => $3)`,
    [kind, subject, minutes],
  );
  return rows[0]?.n ?? 0;
}

export async function recordAttempt(kind: string, subject: string): Promise<void> {
  await q("insert into attempts (kind, subject) values ($1, $2)", [kind, subject]);
  // Tidy up old rows now and then (about 1 call in 50), not on every attempt: with many users a
  // delete on every write would be wasted work. The index on created_at keeps it quick.
  if (Math.random() < 0.02) await q("delete from attempts where created_at < now() - interval '2 days'");
}
