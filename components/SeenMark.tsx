"use client";

import { useEffect } from "react";
import { markMissionsSeen } from "@/app/actions/missions.ts";

/**
 * Rendered on the dashboard when it lists new missions. Once the page is on screen in a browser (not when it's only
 * rendered or prefetched), it tells the server the agent has seen them, so they get no "new missions" email.
 * It doesn't refresh the page: the banner stays up until the next visit.
 */
export function SeenMark({ upTo }: { upTo: string }) {
  useEffect(() => {
    markMissionsSeen(upTo).catch(() => {
      // Not marked this time: the next visit tries again.
    });
  }, [upTo]);
  return null;
}
