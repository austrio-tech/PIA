// GET /verify-email?token=...  (the link in the "confirm your email" message)

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { q } from "@/lib/db.ts";
import { getCurrentUser } from "@/lib/auth.ts";
import { sendWelcome, takeToken } from "@/lib/accountEmail.ts";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const owner = await takeToken(token, "verify");
  if (owner) {
    // Only the first confirmation sets the date, so the welcome email goes out once.
    const first = await q<{ id: number; email: string; codename: string; agent_id: string }>(
      `update users set email_verified_at = now()
        where id = $1 and email = $2 and email_verified_at is null
        returning id, email, codename, agent_id`,
      [owner.userId, owner.email],
    );
    if (first[0]) {
      const u = first[0];
      after(() => sendWelcome({ id: u.id, email: u.email, codename: u.codename, agentId: u.agent_id }));
    }
    revalidatePath("/", "layout");
  }
  const status = owner ? "confirmed" : "link-expired";
  const signedIn = Boolean(await getCurrentUser());
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${signedIn ? "/dashboard" : "/login"}?email=${status}`,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}
