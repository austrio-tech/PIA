// Talking to the model. Same approach as the austrio-tech CBT / CB-Auto bots:
// OpenRouter's free models, tried in groups of 3 (OpenRouter falls back inside
// a group), moving to the next group when one is rate-limited or down.

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export class HandlerError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

const DEFAULT_MODELS = [
  "deepseek/deepseek-v4-flash:free",
  "qwen/qwen3-next-80b-a3b-instruct:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-4-31b-it:free",
  "nousresearch/hermes-3-llama-3.1-405b:free",
  "openai/gpt-oss-120b:free",
  "openai/gpt-oss-20b:free",
  "minimax/minimax-m2.5:free",
];

export function handlerConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

function models(): string[] {
  const list = (process.env.OPENROUTER_MODELS ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_MODELS;
}

function groups<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Remove a model's visible "thinking" if it leaked into the answer. */
function tidy(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*?<\/think>/i, "").trim();
}

export async function askModel(messages: ChatMessage[]): Promise<{ text: string; model: string }> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new HandlerError("The handler is off duty: no AI key is set up yet.");
  const url = process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1/chat/completions";
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const headers = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "HTTP-Referer": site ? `https://${site}` : "http://localhost:3000",
    "X-Title": "PIA Handler",
  };
  const deadline = Date.now() + 100_000;

  for (const group of groups(models(), 3)) {
    const left = deadline - Date.now();
    if (left < 5_000) break;
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ models: group, route: "fallback", messages, temperature: 0.3, max_tokens: 1200 }),
        signal: AbortSignal.timeout(Math.min(35_000, left)),
      });
    } catch (e) {
      console.warn(`[handler] ${group.join(", ")}: ${e instanceof Error ? e.message : e}`);
      continue; // timeout or network trouble: try the next group
    }
    let body: {
      model?: string;
      error?: { message?: string } | string;
      choices?: { message?: { content?: string | null } }[];
    } = {};
    try {
      body = await res.json();
    } catch {
      // not JSON: treated as a failure below
    }
    const detail = typeof body.error === "string" ? body.error : body.error?.message;
    if (res.status === 401 || res.status === 403) {
      console.error(`[handler] OpenRouter refused the key (${res.status}): ${detail ?? ""}`);
      throw new HandlerError("The handler can't reach HQ right now (the AI key was refused). Tell your instructor.");
    }
    if (!res.ok || body.error) {
      console.warn(`[handler] ${group.join(", ")}: HTTP ${res.status} ${detail ?? ""}`);
      continue; // rate-limited, model gone, provider down: next group
    }
    const text = tidy(body.choices?.[0]?.message?.content ?? "");
    if (text) return { text, model: body.model ?? group[0] };
    console.warn(`[handler] ${group.join(", ")}: empty reply`);
  }
  throw new HandlerError(
    "The handler's line is busy (the free AI service is at its limit). Try again in a few minutes.",
    429,
  );
}
