"use server";

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db.ts";
import { requireUser } from "@/lib/auth.ts";
import { follow, normalizeAgentId, unfollow } from "@/lib/follows.ts";

async function targetId(fd: FormData): Promise<number | null> {
  const agentId = normalizeAgentId(String(fd.get("agentId") ?? ""));
  if (!agentId) return null;
  const rows = await q<{ id: number }>("select id from users where agent_id = $1", [agentId]);
  return rows[0]?.id ?? null;
}

function refresh(fd: FormData) {
  revalidatePath(`/agents/${normalizeAgentId(String(fd.get("agentId") ?? "")) ?? ""}`);
  revalidatePath("/agents");
  revalidatePath("/dashboard");
}

export async function followAgent(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = await targetId(fd);
  if (id !== null) await follow(user.id, id);
  refresh(fd);
}

export async function unfollowAgent(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = await targetId(fd);
  if (id !== null) await unfollow(user.id, id);
  refresh(fd);
}

/** Account page: "Email me when agents I follow are promoted". */
export async function setNotifyFollows(fd: FormData): Promise<void> {
  const user = await requireUser();
  await q("update users set notify_follows = $1 where id = $2", [fd.get("value") === "true", user.id]);
  revalidatePath("/account");
}
