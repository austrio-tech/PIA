"use client";

import { useEffect } from "react";
import { markMissionsSeen } from "@/app/actions/missions.ts";
import { NEW_COOKIE, NEW_TAG_HOURS, seeMissions } from "@/lib/newTags.ts";

/**
 * Rendered on the dashboard when it lists new missions. Once the page is on screen in a browser (not when it's only
 * rendered or prefetched), it tells the server the agent has seen them, so they get no "new missions" email, and starts
 * the 24 hours of their NEW tags. The cookie is written here because a server action that sets one refreshes the page,
 * and the banner should stay up until the next visit.
 */
export function SeenMark({ upTo, agentId, ids }: { upTo: string; agentId: string; ids: string }) {
  useEffect(() => {
    const old = document.cookie.split("; ").find((c) => c.startsWith(`${NEW_COOKIE}=`))?.slice(NEW_COOKIE.length + 1);
    const value = seeMissions(old, agentId, ids.split(",").map(Number));
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${NEW_COOKIE}=${value}; Path=/; Max-Age=${NEW_TAG_HOURS * 3600}; SameSite=Lax${secure}`;
    markMissionsSeen(upTo).catch(() => {
      // Not marked this time: the next visit tries again.
    });
  }, [upTo, agentId, ids]);
  return null;
}
