import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { handlerConfigured } from "@/lib/handler/llm.ts";
import { conversation, dailyLimit, handlerEnabled, lessonParts, questionsToday } from "@/lib/handler/store.ts";
import { HandlerChat, type ChatLine, type ChatMission } from "@/components/HandlerChat.tsx";

export const metadata = { title: "Handler | PIA Agent Portal" };

export default async function HandlerPage({ searchParams }: { searchParams: Promise<{ mission?: string }> }) {
  const user = await requireUser();
  const { mission: wanted } = await searchParams;
  const [board, enabled, used, history] = await Promise.all([
    missionBoard(user.id, user.isAdmin),
    handlerEnabled(),
    questionsToday(user.id),
    conversation(user.id),
  ]);
  const open = board.filter((m) => m.status !== "locked");
  const parts = await lessonParts(open.map((m) => m.id));
  const missions: ChatMission[] = open.map((m) => ({
    slug: m.slug,
    number: pad2(m.number),
    title: m.title,
    parts: parts[m.id] ?? [],
  }));
  const current =
    open.find((m) => m.slug === wanted) ??
    open.find((m) => m.status === "active") ??
    open.find((m) => m.status === "ready") ??
    open[open.length - 1];

  const configured = handlerConfigured();
  const available = configured && (enabled || user.isAdmin) && missions.length > 0;
  const limit = dailyLimit();
  const lines: ChatLine[] = history.map((h) => ({
    id: String(h.id),
    role: h.role,
    content: h.content,
    tag: h.role === "user" && h.number !== null ? `Mission ${pad2(h.number)}${h.focus ? ` / ${h.focus}` : ""}` : undefined,
    flagged: h.flagged,
  }));

  return (
    <div className="wrap">
      <div className="handler-head">
        <div className="eyebrow">Secure line</div>
        <h1>Ask your handler</h1>
        <p className="muted">
          Stuck on a lock? Your handler helps you think it through, one hint at a time. It will never hand you
          the answer, and it only talks Python and PIA missions.
        </p>
      </div>

      {!configured && (
        <div className="notice error">
          {user.isAdmin
            ? "The handler needs an OpenRouter key: set OPENROUTER_API_KEY (see the README), then redeploy."
            : "The handler is off duty right now. Check back later, agent."}
        </div>
      )}
      {configured && !enabled && (
        <div className="notice error">
          {user.isAdmin
            ? "The handler is switched off for students (Admin page). You can still use it to test."
            : "The handler is off duty right now. Check back later, agent."}
        </div>
      )}

      {missions.length === 0 ? (
        <div className="panel empty">
          No missions are open yet. <Link href="/dashboard">Back to your missions</Link>.
        </div>
      ) : (
        <HandlerChat
          missions={missions}
          initialSlug={current?.slug ?? missions[0].slug}
          history={lines}
          left={user.isAdmin ? null : Math.max(0, limit - used)}
          available={available}
        />
      )}

      <p className="muted small handler-note">
        Your questions go to an outside AI service to be answered, so don&apos;t share personal details here.
        Your instructor can read these conversations.
      </p>
    </div>
  );
}
