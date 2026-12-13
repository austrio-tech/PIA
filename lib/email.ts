// Sending email through the instructor's Google Apps Script web app: a port of
// the send_google_email() helper from their Python app. The script receives
// { token, to, subject, body (HTML), name, attachments } and answers with text
// containing "Success" when the mail went out.
//
//   GOOGLE_SCRIPT_URL  the script's web-app URL (.../exec)
//   EMAIL_TOKEN        the shared secret the script checks
//   EMAIL_FROM_NAME    the "From" name (default "PIA Agent Portal")

import { headers } from "next/headers";
import { TIERS } from "./difficulty.ts";

export type EmailAttachment = { fileName: string; mimeType: string; data: Uint8Array };
export type EmailResult = { success: boolean; message: string };

export function emailConfigured(): boolean {
  return Boolean(process.env.GOOGLE_SCRIPT_URL && process.env.EMAIL_TOKEN);
}

export async function sendGoogleEmail(
  to: string | string[],
  subject: string,
  htmlBody: string,
  attachments: EmailAttachment[] = [],
): Promise<EmailResult> {
  const url = process.env.GOOGLE_SCRIPT_URL;
  const token = process.env.EMAIL_TOKEN;
  if (!url || !token) return { success: false, message: "Email is not set up (GOOGLE_SCRIPT_URL / EMAIL_TOKEN)." };

  const recipients = Array.isArray(to) ? to.join(",") : to;
  const payload = {
    token,
    to: recipients,
    subject,
    body: htmlBody,
    name: process.env.EMAIL_FROM_NAME || "PIA Agent Portal",
    attachments: attachments.map((a) => ({
      fileName: a.fileName,
      mimeType: a.mimeType || "application/octet-stream",
      content: Buffer.from(a.data).toString("base64"),
    })),
  };

  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it, like requests does.
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (text.includes("Success")) {
      const n = recipients.split(",").length;
      return { success: true, message: `Email sent to ${n} recipient(s)` };
    }
    return { success: false, message: `Script error: ${text.slice(0, 300)}` };
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : String(e) };
  }
}

const withScheme = (u: string) => (u.startsWith("http") ? u : `https://${u}`).replace(/\/+$/, "");

/**
 * The site's address for links in emails: SITE_URL if set, else the address this request came in on, else Vercel's
 * production URL. The request's own address comes before Vercel's production URL because Vercel stores that URL in
 * each deployment when it's built: after a domain is renamed it points to an address that no longer exists. On Vercel
 * a request only reaches the site through one of its own domains, so the host can't be another site's.
 */
export async function siteUrl(): Promise<string> {
  if (process.env.SITE_URL) return withScheme(process.env.SITE_URL);
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (host) {
      const local = host.startsWith("localhost") || host.startsWith("127.") || host.startsWith("[::1]");
      const proto = h.get("x-forwarded-proto") ?? (local ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    // Not inside a request: fall through.
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return withScheme(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  return "http://localhost:3000";
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A plain, email-client-safe layout: inline styles, one button, the link spelled out too. `items` (HTML) are shown
 * as a list of cards after the lines; `after` lines follow the list.
 */
function layout(opts: {
  heading: string;
  lines: string[];
  items?: string[];
  after?: string[];
  button: string;
  link: string;
  footer: string;
}): string {
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2933">${t}</p>`;
  const item = (t: string) =>
    `<div style="margin:0 0 10px;padding:10px 14px;border:1px solid #e5e7eb;border-left:3px solid #f2b33d;border-radius:6px;font-size:15px;line-height:1.5;color:#1f2933">${t}</div>`;
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:10px;border:1px solid #e5e7eb;padding:28px">
<div style="font:700 12px Consolas,monospace;letter-spacing:2px;color:#b7791f;margin-bottom:10px">PYTHON INTELLIGENCE AGENCY</div>
<h1 style="margin:0 0 16px;font-size:22px;color:#111827">${opts.heading}</h1>
${opts.lines.map(p).join("\n")}
${(opts.items ?? []).map(item).join("\n")}
${(opts.after ?? []).map(p).join("\n")}
<p style="margin:22px 0"><a href="${esc(opts.link)}" style="display:inline-block;background:#f2b33d;color:#1a1305;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px">${opts.button}</a></p>
<p style="margin:0 0 14px;font-size:13px;color:#6b7280">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(opts.link)}</span></p>
<p style="margin:18px 0 0;font-size:13px;color:#6b7280">${opts.footer}</p>
</div></body></html>`;
}

export function verifyEmailMessage(codename: string, link: string) {
  return {
    subject: "Confirm your email for the PIA Agent Portal",
    html: layout({
      heading: `Welcome aboard, ${esc(codename)}.`,
      lines: [
        "Confirm this is your email address, so you can reset your password yourself if you ever forget it.",
      ],
      button: "Confirm my email",
      link,
      footer: "The link works for 3 days. If you didn't join the Agency, ignore this email.",
    }),
  };
}

export function welcomeEmailMessage(codename: string, agentId: string, link: string) {
  return {
    subject: `Welcome to the Agency, ${codename}`,
    html: layout({
      heading: `You're in, ${esc(codename)}.`,
      lines: [
        `Your email is confirmed and your agent number is <b>${esc(agentId)}</b>.`,
        "Each mission is a small Python program to finish: download it, fill in the blanks until every test passes, " +
          "then enter the debrief code pytest prints. The payoff is built from your own code.",
        `Missions come in six levels: ${TIERS.map((t) => `${t.name} (${t.points} pts)`).join(", ")}. ` +
          "Start at any level you like. Points raise your rank.",
      ],
      button: "Open my missions",
      link,
      footer: "Stuck on a mission? Every one has a field guide, and the Handler gives hints (never answers).",
    }),
  };
}

export function newAgentAdminMessage(a: { codename: string; agentId: string; email: string; total: number; link: string }) {
  return {
    subject: `New agent: ${a.codename} (${a.agentId})`,
    html: layout({
      heading: "A new agent joined",
      lines: [
        `<b>${esc(a.codename)}</b>, agent ${esc(a.agentId)}, signed up with ${esc(a.email)}.`,
        `${a.total} agent${a.total === 1 ? "" : "s"} enlisted so far.`,
      ],
      button: "Open the Admin page",
      link: a.link,
      footer: "You get this because your address is in ADMIN_EMAILS.",
    }),
  };
}

export function promotionMessage(p: { codename: string; rank: string; points: number; link: string; settings: string }) {
  return {
    subject: `${p.codename} is now a ${p.rank}`,
    html: layout({
      heading: `${esc(p.codename)} was promoted`,
      lines: [`An agent you follow reached <b>${esc(p.rank)}</b> with ${p.points} points.`],
      button: `See ${esc(p.codename)}'s profile`,
      link: p.link,
      footer: `You follow ${esc(p.codename)}. To stop these emails, untick them on your Account page: ${esc(p.settings)}`,
    }),
  };
}

export type NewMissionLine = {
  number: string; // "08"
  title: string;
  level: string; // "Easy"
  points: number;
  opensAfter: string | null; // null: open now; else the mission number to finish first, e.g. "07"
};

export function newMissionsMessage(a: {
  codename: string;
  missions: NewMissionLine[];
  points: number;
  rank: string;
  link: string;
  settings: string;
}) {
  const n = a.missions.length;
  const word = n === 1 ? "mission" : "missions";
  return {
    subject: `${n} new ${word} since you last signed in, ${a.codename}`,
    html: layout({
      heading: `New ${word} for you, ${esc(a.codename)}`,
      lines: [`Since you last signed in, the Agency has opened ${n === 1 ? "a new mission" : `${n} new missions`}:`],
      items: a.missions.map(
        (m) =>
          `<b>Mission ${esc(m.number)}: ${esc(m.title)}</b><br>` +
          `<span style="font-size:13px;color:#6b7280">${esc(m.level)} level / ${m.points} pts / ` +
          (m.opensAfter === null
            ? `<b style="color:#15803d">open now</b>`
            : `opens when you finish mission ${esc(m.opensAfter)}`) +
          `</span>`,
      ),
      after: [`You're a <b>${esc(a.rank)}</b> with ${a.points} points. Each mission you finish adds its points to your rank.`],
      button: "Open my missions",
      link: a.link,
      footer:
        "You get this because these missions went live after your last visit. To stop these emails, turn them off on " +
        `your Account page: ${esc(a.settings)}`,
    }),
  };
}

export function resetEmailMessage(codename: string, link: string) {
  return {
    subject: "Reset your PIA Agent Portal password",
    html: layout({
      heading: `Password reset for ${esc(codename)}`,
      lines: ["Someone (hopefully you) asked to reset your password. Choose a new one here:"],
      button: "Choose a new password",
      link,
      footer: "The link works for 1 hour and only once. If you didn't ask for this, ignore this email: your password stays the same.",
    }),
  };
}
