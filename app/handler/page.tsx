import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { handlerConfigured } from "@/lib/handler/llm.ts";
import { conversation, dailyLimit, handlerEnabled, lessonParts, questionsToday } from "@/lib/handler/store.ts";
import { HandlerChat, type ChatLine, type ChatMission } from "@/components/HandlerChat.tsx";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("handler");

export default async function HandlerPage({ searchParams }: { searchParams: Promise<{ mission?: string }> }) {
  const user = await requireUser();
  const { mission: wanted } = await searchParams;
  const t = (await getI18n()).t.handler;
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
    tag: h.role === "user" && h.number !== null ? t.tag(pad2(h.number), h.focus) : undefined,
    flagged: h.flagged,
  }));

  return (
    <div className="wrap">
      <div className="handler-head">
        <div className="eyebrow">{t.eyebrow}</div>
        <h1>{t.title}</h1>
        <p className="muted">
          {t.lead}
        </p>
      </div>

      {!configured && (
        <div className="notice error">
          {user.isAdmin
            ? t.needsKey
            : t.offDuty}
        </div>
      )}
      {configured && !enabled && (
        <div className="notice error">
          {user.isAdmin
            ? t.offForStudents
            : t.offDuty}
        </div>
      )}

      {missions.length === 0 ? (
        <div className="panel empty">
          {t.noMissions} <Link href="/dashboard">{t.backToMissions}</Link>.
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
        {t.privacy}
      </p>
    </div>
  );
}
