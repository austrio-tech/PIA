"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireUser } from "@/lib/auth.ts";
import { setSetting } from "@/lib/db.ts";
import { archiveConversation } from "@/lib/handler/store.ts";

/** Start a fresh conversation (the old one stays on record for the instructor). */
export async function newConversation(): Promise<void> {
  const user = await requireUser();
  await archiveConversation(user.id);
  revalidatePath("/handler");
}

export async function setHandlerEnabled(fd: FormData): Promise<void> {
  await requireAdmin();
  await setSetting("handler_enabled", fd.get("value") === "true" ? "true" : "false");
  revalidatePath("/admin");
  revalidatePath("/handler");
}
