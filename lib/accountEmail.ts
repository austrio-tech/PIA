// Account emails: "confirm your email" and "reset your password" links.
// A link carries a random token; the database keeps only its SHA-256, so a
// leaked database can't be used to reset anyone's password.

import { createHash, randomBytes } from "node:crypto";
import { q } from "./db.ts";
import { resetEmailMessage, sendGoogleEmail, siteUrl, verifyEmailMessage, type EmailResult } from "./email.ts";

export type TokenKind = "verify" | "reset";
const LIFETIME_MINUTES: Record<TokenKind, number> = { verify: 3 * 24 * 60, reset: 60 };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** A fresh link token. Any older link of the same kind for this agent stops working. */
async function issueToken(userId: number, kind: TokenKind, email: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await q("delete from email_tokens where (user_id = $1 and kind = $2) or expires_at < now()", [userId, kind]);
  await q(
    `insert into email_tokens (token_hash, user_id, kind, email, expires_at)
     values ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
    [sha256(token), userId, kind, email, LIFETIME_MINUTES[kind]],
  );
  return token;
}

export type TokenOwner = { userId: number; email: string; codename: string };

/** Look a link up without using it (the reset page shows its form only for a live link). */
export async function peekToken(token: string, kind: TokenKind): Promise<TokenOwner | null> {
  if (!token || token.length > 100) return null;
  const rows = await q<{ user_id: number; email: string; codename: string }>(
    `select t.user_id, t.email, u.codename from email_tokens t join users u on u.id = t.user_id
      where t.token_hash = $1 and t.kind = $2 and t.expires_at > now() and u.email = t.email`,
    [sha256(token), kind],
  );
  return rows[0] ? { userId: rows[0].user_id, email: rows[0].email, codename: rows[0].codename } : null;
}

/** Use a link: it works once. Returns its owner, or null if it's unknown, used, expired or out of date. */
export async function takeToken(token: string, kind: TokenKind): Promise<TokenOwner | null> {
  const owner = await peekToken(token, kind);
  if (!owner) return null;
  const gone = await q("delete from email_tokens where token_hash = $1 returning 1", [sha256(token)]);
  return gone.length ? owner : null; // someone else used it a moment ago
}

export async function sendVerification(user: { id: number; email: string; codename: string }): Promise<EmailResult> {
  const token = await issueToken(user.id, "verify", user.email);
  const msg = verifyEmailMessage(user.codename, `${await siteUrl()}/verify-email?token=${token}`);
  const res = await sendGoogleEmail(user.email, msg.subject, msg.html);
  if (!res.success) console.error(`[email] verification for user ${user.id} failed: ${res.message}`);
  return res;
}

export async function sendPasswordReset(user: { id: number; email: string; codename: string }): Promise<EmailResult> {
  const token = await issueToken(user.id, "reset", user.email);
  const msg = resetEmailMessage(user.codename, `${await siteUrl()}/reset?token=${token}`);
  const res = await sendGoogleEmail(user.email, msg.subject, msg.html);
  if (!res.success) console.error(`[email] password reset for user ${user.id} failed: ${res.message}`);
  return res;
}
