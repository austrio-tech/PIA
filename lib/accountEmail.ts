// Account emails: "confirm your email" and "reset your password" links, the welcome email, the admin's "new agent"
// notice and follow notifications. A link carries a random token; the database keeps only its SHA-256, so a
// leaked database can't be used to reset anyone's password.
//
// Every email goes through sendMail() (or deliver(), for a batch that checked mailRoom() first), which keeps to a
// daily budget: the instructor's Apps Script runs on a personal Gmail account (about 100 recipients a day). Confirm
// and reset links always go; the welcome email and the admin notice stop when 10% of the day's budget is left;
// follow notifications stop at 30%; "new missions" announcements (lib/announce.ts) at 40%.

import { createHash, randomBytes } from "node:crypto";
import { q } from "./db.ts";
import { adminEmails, recentAttempts, recordAttempt } from "./auth.ts";
import {
  newAgentAdminMessage,
  promotionMessage,
  resetEmailMessage,
  sendGoogleEmail,
  siteUrl,
  verifyEmailMessage,
  welcomeEmailMessage,
  type EmailResult,
} from "./email.ts";

export type TokenKind = "verify" | "reset";
const LIFETIME_MINUTES: Record<TokenKind, number> = { verify: 3 * 24 * 60, reset: 60 };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------- the daily budget ----------

export type MailKind = "essential" | "notice" | "follow" | "announce";
const RESERVE: Record<MailKind, number> = { essential: 0, notice: 0.1, follow: 0.3, announce: 0.4 };
const MAX_FOLLOW_EMAILS_PER_PROMOTION = 20;

export function emailDailyLimit(): number {
  const n = Number(process.env.EMAIL_DAILY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
}

/** Emails sent in the last 24 hours, and the ones held back. For the Admin page. */
export async function emailStats(): Promise<{ sent: number; limit: number; skippedNotices: number; skippedFollows: number }> {
  const [sent, notices, follows] = await Promise.all([
    recentAttempts("mail", "sent", 24 * 60),
    recentAttempts("mail-skipped", "notice", 24 * 60),
    q<{ n: number }>(
      "select coalesce(sum(emails_skipped), 0)::int as n from rank_ups where created_at > now() - interval '24 hours'",
    ),
  ]);
  return { sent, limit: emailDailyLimit(), skippedNotices: notices, skippedFollows: follows[0]?.n ?? 0 };
}

type MailResult = EmailResult & { skipped?: boolean };

/** How many more emails of this kind today's budget allows (essential ones always go). */
export async function mailRoom(kind: MailKind): Promise<number> {
  if (kind === "essential") return Infinity;
  const limit = emailDailyLimit();
  const sent = await recentAttempts("mail", "sent", 24 * 60);
  return Math.max(0, limit - Math.ceil(limit * RESERVE[kind]) - sent);
}

/** Send one email to one address and count it. Callers check the budget first (sendMail, or mailRoom for a batch). */
export async function deliver(to: string, subject: string, html: string): Promise<EmailResult> {
  const res = await sendGoogleEmail(to, subject, html); // one recipient per email: nobody sees anyone else's address
  if (res.success) await recordAttempt("mail", "sent");
  return res;
}

async function sendMail(kind: MailKind, to: string, subject: string, html: string): Promise<MailResult> {
  if ((await mailRoom(kind)) <= 0) {
    if (kind === "notice") await recordAttempt("mail-skipped", kind); // follow skips are counted on rank_ups
    return { success: false, skipped: true, message: "Held back: the day's email budget is nearly used up." };
  }
  return deliver(to, subject, html);
}

// ---------- link tokens ----------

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

// ---------- the emails ----------

type Agent = { id: number; email: string; codename: string };

export async function sendVerification(user: Agent): Promise<EmailResult> {
  const token = await issueToken(user.id, "verify", user.email);
  const msg = verifyEmailMessage(user.codename, `${await siteUrl()}/verify-email?token=${token}`);
  const res = await sendMail("essential", user.email, msg.subject, msg.html);
  if (!res.success) console.error(`[email] verification for user ${user.id} failed: ${res.message}`);
  return res;
}

export async function sendPasswordReset(user: Agent): Promise<EmailResult> {
  const token = await issueToken(user.id, "reset", user.email);
  const msg = resetEmailMessage(user.codename, `${await siteUrl()}/reset?token=${token}`);
  const res = await sendMail("essential", user.email, msg.subject, msg.html);
  if (!res.success) console.error(`[email] password reset for user ${user.id} failed: ${res.message}`);
  return res;
}

/** After an agent confirms their email for the first time. */
export async function sendWelcome(user: Agent & { agentId: string }): Promise<void> {
  const msg = welcomeEmailMessage(user.codename, user.agentId, `${await siteUrl()}/dashboard`);
  const res = await sendMail("notice", user.email, msg.subject, msg.html);
  if (!res.success && !res.skipped) console.error(`[email] welcome for user ${user.id} failed: ${res.message}`);
}

/** "A new agent joined", to every address in ADMIN_EMAILS. */
export async function notifyAdminsOfNewAgent(user: Agent & { agentId: string }): Promise<void> {
  const admins = adminEmails();
  if (!admins.length) return;
  const [{ n: total }] = await q<{ n: number }>("select count(*)::int as n from users");
  const msg = newAgentAdminMessage({
    codename: user.codename,
    agentId: user.agentId,
    email: user.email,
    total,
    link: `${await siteUrl()}/admin#agents`,
  });
  for (const admin of admins) {
    const res = await sendMail("notice", admin, msg.subject, msg.html);
    if (!res.success && !res.skipped) console.error(`[email] new-agent notice failed: ${res.message}`);
  }
}

/**
 * Tell an agent's followers about a promotion (followers with a confirmed email who haven't turned these off),
 * within the budget and at most 20 per promotion. Writes the sent and skipped counts on the rank_ups row.
 */
export async function notifyFollowers(
  rankUpId: number,
  agent: { id: number; codename: string; agentId: string },
  rank: string,
  points: number,
): Promise<void> {
  const followers = await q<{ id: number; email: string }>(
    `select u.id, u.email from follows f join users u on u.id = f.follower_id
      where f.followee_id = $1 and u.notify_follows and u.email_verified_at is not null
      order by f.created_at`,
    [agent.id],
  );
  if (!followers.length) return;
  const base = await siteUrl();
  const msg = promotionMessage({
    codename: agent.codename,
    rank,
    points,
    link: `${base}/agents/${agent.agentId}`,
    settings: `${base}/account`,
  });
  let sent = 0;
  let skipped = 0;
  for (const [i, f] of followers.entries()) {
    if (i >= MAX_FOLLOW_EMAILS_PER_PROMOTION) {
      skipped += followers.length - i;
      break;
    }
    const res = await sendMail("follow", f.email, msg.subject, msg.html);
    if (res.success) sent++;
    else {
      skipped++;
      if (!res.skipped) console.error(`[email] follow notice to user ${f.id} failed: ${res.message}`);
    }
  }
  await q("update rank_ups set emails_sent = $1, emails_skipped = $2 where id = $3", [sent, skipped, rankUpId]);
}
