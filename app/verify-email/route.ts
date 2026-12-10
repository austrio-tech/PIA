// GET /verify-email?token=...  (the link in the "confirm your email" message)

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db.ts";
import { getCurrentUser } from "@/lib/auth.ts";
import { takeToken } from "@/lib/accountEmail.ts";

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const owner = await takeToken(token, "verify");
  if (owner) {
    await q("update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1 and email = $2", [
      owner.userId,
      owner.email,
    ]);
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
