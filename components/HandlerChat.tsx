"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { newConversation } from "@/app/actions/handler.ts";
import { Markdown } from "./Markdown.tsx";

export type ChatMission = { slug: string; number: string; title: string; parts: { key: string; label: string }[] };
export type ChatLine = {
  id: string;
  role: "user" | "assistant";
  content: string;
  tag?: string; // "Mission 01 / Lock 3: Type Detective"
  flagged?: boolean;
};

type Reply = {
  reply?: string;
  error?: string;
  mission?: { slug: string; number: string; title: string };
  focus?: string;
  flagged?: boolean;
  left?: number | null;
};

export function HandlerChat(props: {
  missions: ChatMission[];
  initialSlug: string;
  history: ChatLine[];
  left: number | null;
  available: boolean;
}) {
  const [slug, setSlug] = useState(props.initialSlug);
  const [part, setPart] = useState("");
  const [lines, setLines] = useState<ChatLine[]>(props.history);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState(props.left);
  const [clearing, startClear] = useTransition();
  const logRef = useRef<HTMLDivElement>(null);

  const mission = props.missions.find((m) => m.slug === slug) ?? props.missions[0];
  const partLabel = mission?.parts.find((p) => p.key === part)?.label;

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [lines, pending]);

  async function send(question: string) {
    const message = question.trim();
    if (!message || pending || !mission) return;
    setError("");
    setPending(true);
    const temp: ChatLine = { id: `tmp-${Date.now()}`, role: "user", content: message };
    setLines((l) => [...l, temp]);
    setText("");
    let data: Reply = {};
    try {
      const res = await fetch("/api/handler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: mission.slug, part, message }),
      });
      data = await res.json().catch(() => ({ error: "The handler's line went dead. Try again in a minute." }));
      if (!res.ok && !data.error) data.error = "Something went wrong. Try again.";
    } catch {
      data = { error: "Couldn't reach the handler. Check your connection and try again." };
    }
    setPending(false);
    if (data.error || !data.reply) {
      setLines((l) => l.filter((x) => x !== temp));
      setText(message); // give their words back
      setError(data.error ?? "No reply. Try again.");
      return;
    }
    const tag = data.mission
      ? `Mission ${data.mission.number}${data.focus ? ` / ${data.focus}` : ""}`
      : undefined;
    if (data.mission && data.mission.slug !== mission.slug) {
      setSlug(data.mission.slug); // the question named another mission
      setPart("");
    }
    setLines((l) => [
      ...l.map((x) => (x === temp ? { ...x, tag } : x)),
      { id: `a-${Date.now()}`, role: "assistant", content: data.reply!, flagged: data.flagged },
    ]);
    if (data.left !== undefined) setLeft(data.left);
  }

  function fresh() {
    startClear(async () => {
      await newConversation();
      setLines([]);
      setError("");
    });
  }

  const firstPart = mission?.parts[0]?.label.split(":")[0] || "the first part";
  const starters = [
    `I don't understand what ${partLabel ?? "this mission"} is asking me to do.`,
    `Give me a nudge on ${partLabel ?? firstPart}: I'm stuck.`,
    "I got an error. What does it mean? (paste it below)",
  ];

  return (
    <div className="chat">
      <div className="chat-bar">
        <label className="chat-pick">
          <span>Mission</span>
          <select value={mission?.slug} onChange={(e) => { setSlug(e.target.value); setPart(""); }}>
            {props.missions.map((m) => (
              <option key={m.slug} value={m.slug}>{m.number} {m.title}</option>
            ))}
          </select>
        </label>
        <label className="chat-pick">
          <span>Part</span>
          <select value={part} onChange={(e) => setPart(e.target.value)}>
            <option value="">Any part (I'll say which)</option>
            {mission?.parts.map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
        </label>
        <button className="btn btn-small" type="button" onClick={fresh} disabled={clearing || pending || !lines.length}>
          {clearing ? "Clearing..." : "New conversation"}
        </button>
      </div>

      <div className="chat-log" ref={logRef} aria-live="polite">
        {lines.length === 0 && !pending && (
          <div className="chat-empty">
            <p>
              <b>Handler here.</b> Tell me which lock, station or step you're on and what you've tried.
              I won't hand you answers, but I'll help you find them.
            </p>
            {props.available && (
              <div className="chat-starters">
                {starters.map((s) => (
                  <button key={s} type="button" className="btn btn-small" onClick={() => setText(s)}>{s}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {lines.map((l) => (
          <div key={l.id} className={`msg ${l.role}`}>
            <div className="who">
              {l.role === "user" ? "You" : "Handler"}
              {l.tag && <span className="msg-tag">{l.tag}</span>}
              {l.flagged && <span className="msg-tag warn">answer blanked out</span>}
            </div>
            {l.role === "assistant" ? <Markdown text={l.content} /> : <div className="plain">{l.content}</div>}
          </div>
        ))}
        {pending && (
          <div className="msg assistant">
            <div className="who">Handler</div>
            <div className="typing">Decrypting your question<span>.</span><span>.</span><span>.</span></div>
          </div>
        )}
      </div>

      {error && <p className="notice error" role="alert">{error}</p>}

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(text);
            }
          }}
          placeholder={props.available ? `Ask about ${partLabel ?? "your mission"}... (Shift+Enter for a new line)` : "The handler is off duty."}
          rows={3}
          maxLength={3000}
          disabled={!props.available}
          aria-label="Your question for the handler"
        />
        <button className="btn btn-primary" disabled={!props.available || pending || !text.trim()}>
          {pending ? "Waiting..." : "Send"}
        </button>
      </form>
      {left !== null && <p className="muted small chat-left">{left} {left === 1 ? "question" : "questions"} left today.</p>}
    </div>
  );
}
