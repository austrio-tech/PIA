"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { q } from "@/lib/db.ts";
import { emailConfigured } from "@/lib/email.ts";
import { notifyAdminsOfNewAgent, sendPasswordReset, sendVerification, takeToken } from "@/lib/accountEmail.ts";
import {
  createSession,
  destroySession,
  hashPassword,
  newAgentId,
  recentAttempts,
  recordAttempt,
  requireUser,
  verifyPassword,
} from "@/lib/auth.ts";
import type { Messages } from "@/lib/i18n/index.ts";
import { getI18n } from "@/lib/i18n/server.ts";

export type FormState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODENAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{1,22}[A-Za-z0-9]$/;

function field(fd: FormData, name: string) {
  return String(fd.get(name) ?? "");
}

function checkPassword(password: string, m: Messages["authMsg"]): string | null {
  if (password.length < 8) return m.passwordShort;
  if (password.length > 200) return m.passwordLong;
  return null;
}

export async function signup(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = field(fd, "email").trim().toLowerCase();
  const codename = field(fd, "codename").trim().replace(/\s+/g, " ");
  const password = field(fd, "password");
  const values = { email, codename };
  const m = (await getI18n()).t.authMsg;

  if (!EMAIL_RE.test(email) || email.length > 200) return { error: m.badEmail, values };
  if (!CODENAME_RE.test(codename))
    return { error: m.badCodename, values };
  const bad = checkPassword(password, m);
  if (bad) return { error: bad, values };

  const taken = await q<{ email: string }>(
    "select email from users where email = $1 or lower(codename) = lower($2)",
    [email, codename],
  );
  if (taken.length) {
    return taken.some((t) => t.email === email)
      ? { error: m.emailTaken, values }
      : { error: m.codenameTaken, values };
  }

  const hash = await hashPassword(password);
  let userId: number | null = null;
  let agentId = "";
  for (let i = 0; i < 5 && userId === null; i++) {
    try {
      const rows = await q<{ id: number; agent_id: string }>(
        "insert into users (email, codename, agent_id, password_hash) values ($1, $2, $3, $4) returning id, agent_id",
        [email, codename, newAgentId(), hash],
      );
      userId = rows[0].id;
      agentId = rows[0].agent_id;
    } catch {
      // Either a rare agent ID clash (retry with a new one) or someone just took the email/codename.
      const again = await q("select 1 from users where email = $1 or lower(codename) = lower($2)", [email, codename]);
      if (again.length) return { error: m.justTaken, values };
    }
  }
  if (userId === null) return { error: m.createFailed, values };

  if (emailConfigured()) {
    const newUser = { id: userId, email, codename, agentId };
    // After the page is sent, so sign-up stays quick. The confirm link goes first: it always gets a place in the
    // day's email budget, the admin's notice only while there's room.
    after(async () => {
      await sendVerification(newUser);
      await notifyAdminsOfNewAgent(newUser);
    });
  }
  await createSession(userId);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function login(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = field(fd, "email").trim().toLowerCase();
  const password = field(fd, "password");
  const m = (await getI18n()).t.authMsg;
  if (!email || !password) return { error: m.needBoth, values: { email } };

  if ((await recentAttempts("login", email, 15)) >= 8)
    return { error: m.tooManyLogins, values: { email } };

  const rows = await q<{ id: number; password_hash: string }>(
    "select id, password_hash from users where email = $1",
    [email],
  );
  const ok = rows[0] ? await verifyPassword(password, rows[0].password_hash) : (await hashPassword(password), false);
  if (!ok) {
    await recordAttempt("login", email);
    return { error: m.wrongLogin, values: { email } };
  }

  await createSession(rows[0].id);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  await destroySession();
  revalidatePath("/", "layout");
  redirect("/");
}

export async function changePassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const m = (await getI18n()).t.authMsg;
  const current = field(fd, "current");
  const next = field(fd, "next");
  const bad = checkPassword(next, m);
  if (bad) return { error: bad };

  const rows = await q<{ password_hash: string }>("select password_hash from users where id = $1", [user.id]);
  if (!rows[0] || !(await verifyPassword(current, rows[0].password_hash)))
    return { error: m.wrongCurrent };

  await q("update users set password_hash = $1 where id = $2", [await hashPassword(next), user.id]);
  // Sign out every other device, keep this one signed in.
  await q("delete from sessions where user_id = $1", [user.id]);
  await createSession(user.id);
  return { ok: m.changed };
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

/** "Forgot your password?": email a one-hour reset link. */
export async function requestPasswordReset(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = field(fd, "email").trim().toLowerCase();
  const values = { email };
  const m = (await getI18n()).t.authMsg;
  if (!emailConfigured()) return { error: m.resetOff, values };
  if (!EMAIL_RE.test(email) || email.length > 200) return { error: m.badEmail, values };

  const ip = await clientIp();
  if ((await recentAttempts("reset-ip", ip, 60)) >= 10) return { error: m.tooManyRequests, values };
  await recordAttempt("reset-ip", ip);
  const sent = m.resetSent;
  if ((await recentAttempts("reset-mail", email, 60)) >= 3) return { ok: sent, values };
  await recordAttempt("reset-mail", email);

  const rows = await q<{ id: number; codename: string }>("select id, codename from users where email = $1", [email]);
  if (rows[0]) {
    const res = await sendPasswordReset({ id: rows[0].id, email, codename: rows[0].codename });
    if (!res.success) return { error: m.resetSendFailed, values };
  }
  return { ok: sent, values };
}

/** The form behind a reset link: set a new password, sign out everywhere, sign in here. */
export async function resetPasswordWithToken(_prev: FormState, fd: FormData): Promise<FormState> {
  const m = (await getI18n()).t.authMsg;
  const token = field(fd, "token");
  const password = field(fd, "password");
  if (password !== field(fd, "confirm")) return { error: m.mismatch };
  const bad = checkPassword(password, m);
  if (bad) return { error: bad };

  const owner = await takeToken(token, "reset");
  if (!owner) return { error: m.linkUsed };

  // The link reached their inbox, so the address is confirmed too.
  await q(
    "update users set password_hash = $1, email_verified_at = coalesce(email_verified_at, now()) where id = $2",
    [await hashPassword(password), owner.userId],
  );
  await q("delete from sessions where user_id = $1", [owner.userId]);
  await q("delete from attempts where kind = 'login' and subject = $1", [owner.email]);
  await createSession(owner.userId);
  revalidatePath("/", "layout");
  redirect("/dashboard?password=reset");
}

/** Send the "confirm your email" link again. */
export async function resendVerification(_prev: FormState): Promise<FormState> {
  const user = await requireUser();
  const m = (await getI18n()).t.authMsg;
  if (user.emailVerified) return { ok: m.alreadyConfirmed };
  if (!emailConfigured()) return { error: m.emailOff };
  if ((await recentAttempts("verify-mail", String(user.id), 60)) >= 3)
    return { error: m.sentEnough };
  await recordAttempt("verify-mail", String(user.id));
  const res = await sendVerification(user);
  return res.success
    ? { ok: m.sentTo(user.email) }
    : { error: m.sendFailed };
}
