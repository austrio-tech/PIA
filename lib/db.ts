// Database access. Production: Neon Postgres over HTTP (DATABASE_URL).
// Local development without DATABASE_URL: an embedded Postgres (PGlite)
// stored in .data/pglite, so `npm run dev` works with no setup at all.
// The schema is created automatically on first use.

import { neon } from "@neondatabase/serverless";

export type Row = Record<string, unknown>;
type Runner = (text: string, params: unknown[]) => Promise<Row[]>;

const SCHEMA_VERSION = 6;

const DDL = [
  `create table if not exists app_settings (
     key text primary key,
     value text not null
   )`,
  `create table if not exists users (
     id serial primary key,
     email text not null unique,
     codename text not null,
     agent_id text not null unique,
     password_hash text not null,
     created_at timestamptz not null default now(),
     last_seen_at timestamptz
   )`,
  `create unique index if not exists users_codename_lower on users (lower(codename))`,
  `create table if not exists sessions (
     token_hash text primary key,
     user_id integer not null references users(id) on delete cascade,
     expires_at timestamptz not null,
     created_at timestamptz not null default now()
   )`,
  `create table if not exists lessons (
     id serial primary key,
     slug text not null unique,
     number integer not null,
     title text not null,
     topic text not null default '',
     teaser text not null default '',
     published boolean not null default false,
     files jsonb not null,
     file_count integer not null default 0,
     total_bytes integer not null default 0,
     created_at timestamptz not null default now(),
     updated_at timestamptz not null default now()
   )`,
  `create table if not exists downloads (
     user_id integer not null references users(id) on delete cascade,
     lesson_id integer not null references lessons(id) on delete cascade,
     first_at timestamptz not null default now(),
     last_at timestamptz not null default now(),
     times integer not null default 1,
     primary key (user_id, lesson_id)
   )`,
  `create table if not exists completions (
     user_id integer not null references users(id) on delete cascade,
     lesson_id integer not null references lessons(id) on delete cascade,
     completed_at timestamptz not null default now(),
     primary key (user_id, lesson_id)
   )`,
  `create table if not exists attempts (
     id serial primary key,
     kind text not null,
     subject text not null,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists attempts_lookup on attempts (kind, subject, created_at)`,
  // v2: the Handler (course chatbot). reply_to links an answer to its question.
  `create table if not exists chat_messages (
     id serial primary key,
     user_id integer not null references users(id) on delete cascade,
     lesson_id integer references lessons(id) on delete set null,
     role text not null,
     content text not null,
     focus text not null default '',
     reply_to integer,
     flagged boolean not null default false,
     archived boolean not null default false,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists chat_messages_user on chat_messages (user_id, created_at)`,
  // v3: email (confirming the address, password reset links). Only a hash of each link's token is stored.
  `alter table users add column if not exists email_verified_at timestamptz`,
  `create table if not exists email_tokens (
     token_hash text primary key,
     user_id integer not null references users(id) on delete cascade,
     kind text not null,
     email text not null,
     expires_at timestamptz not null,
     created_at timestamptz not null default now()
   )`,
  // v4: per-student values. Each lesson's generator (the instructor's answer key) is uploaded on the Admin
  // page and kept here, every version of it, so students on an older version still get their debrief.
  // Students' values are never stored: they're rebuilt from a seed whenever needed.
  `create table if not exists lesson_generators (
     slug text not null,
     version integer not null,
     code text not null,
     sample text not null,
     created_at timestamptz not null default now(),
     primary key (slug, version)
   )`,
  // v4: indexes for many users (sign-outs, throttles, the admin's question list).
  `create index if not exists sessions_user on sessions (user_id)`,
  `create index if not exists attempts_created on attempts (created_at)`,
  `create index if not exists chat_messages_reply on chat_messages (reply_to)`,
  `create index if not exists chat_messages_created on chat_messages (created_at)`,
  `create index if not exists completions_lesson on completions (lesson_id)`,
  `create index if not exists downloads_lesson on downloads (lesson_id)`,
  // v5: difficulty levels (points per level live in lib/difficulty.ts), follows, promotions.
  `alter table lessons add column if not exists difficulty text not null default 'beginner'`,
  `alter table users add column if not exists notify_follows boolean not null default true`,
  `create table if not exists follows (
     follower_id integer not null references users(id) on delete cascade,
     followee_id integer not null references users(id) on delete cascade,
     created_at timestamptz not null default now(),
     primary key (follower_id, followee_id),
     check (follower_id <> followee_id)
   )`,
  `create index if not exists follows_followee on follows (followee_id)`,
  // One row per promotion: shown to followers on /agents, and counts the follow emails sent or skipped.
  `create table if not exists rank_ups (
     id serial primary key,
     user_id integer not null references users(id) on delete cascade,
     rank text not null,
     points integer not null,
     emails_sent integer not null default 0,
     emails_skipped integer not null default 0,
     created_at timestamptz not null default now()
   )`,
  `create index if not exists rank_ups_user on rank_ups (user_id, created_at)`,
  // v6: new missions. published_at = when a lesson first went live (null for lessons live before v6: never "new").
  // missions_seen_at = the agent has seen every mission that went live up to this time (existing agents: the
  // upgrade; new agents: sign-up). missions_emailed_at = the newest mission their last "new missions" email covered.
  `alter table lessons add column if not exists published_at timestamptz`,
  `alter table users add column if not exists missions_seen_at timestamptz not null default now()`,
  `alter table users add column if not exists missions_emailed_at timestamptz`,
  `alter table users add column if not exists notify_missions boolean not null default true`,
];

async function makeRunner(): Promise<Runner> {
  // PIA_LOCAL_DB=1 forces the embedded local database even when .env names a real one, so local tests
  // never touch live data. Ignored on Vercel.
  const forceLocal = process.env.PIA_LOCAL_DB === "1" && !process.env.VERCEL;
  const url = forceLocal ? "" : process.env.DATABASE_URL;
  if (url) {
    const sql = neon(url);
    return async (text, params) => (await sql.query(text, params)) as Row[];
  }
  if (process.env.VERCEL) {
    throw new Error(
      "DATABASE_URL is not set. In Vercel, open the project's Storage tab and connect a Neon database.",
    );
  }
  // Local only. The import is hidden from the bundler so PGlite never ships to Vercel.
  const mod = await import(/* webpackIgnore: true */ "@electric-sql/pglite");
  const dir = process.env.LOCAL_DB_DIR || ".data/pglite";
  (await import("node:fs")).mkdirSync(dir, { recursive: true }); // PGlite won't create parent folders
  const db = new mod.PGlite(dir);
  return async (text, params) => (await db.query(text, params)).rows as Row[];
}

async function ensureSchema(run: Runner) {
  try {
    const rows = await run("select value from app_settings where key = 'schema_version'", []);
    // Newer or equal: nothing to do. Every change is additive, so code that is older than the database
    // (a preview and the live site can share one database) works as it is, and never rolls the version back.
    if (Number(rows[0]?.value) >= SCHEMA_VERSION) return;
  } catch {
    // First run: the table doesn't exist yet.
  }
  for (const stmt of DDL) await run(stmt, []);
  await run(
    `insert into app_settings (key, value) values ('schema_version', $1)
     on conflict (key) do update set value = greatest(app_settings.value::int, excluded.value::int)::text`,
    [String(SCHEMA_VERSION)],
  );
}

const globalForDb = globalThis as unknown as { __piaDb?: Promise<Runner> };

function runner(): Promise<Runner> {
  if (!globalForDb.__piaDb) {
    globalForDb.__piaDb = (async () => {
      const run = await makeRunner();
      await ensureSchema(run);
      return run;
    })();
    globalForDb.__piaDb.catch(() => {
      globalForDb.__piaDb = undefined; // retry on the next request
    });
  }
  return globalForDb.__piaDb;
}

/** Run one parameterised SQL statement and return its rows. */
export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const run = await runner();
  return (await run(text, params)) as T[];
}

// Settings change rarely and are read on most pages: keep them for 30 seconds per server instance.
const SETTINGS_TTL_MS = 30_000;
const settingsCache = new Map<string, { value: string | null; at: number }>();

export async function getSetting(key: string, fallback: string): Promise<string> {
  const hit = settingsCache.get(key);
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.value ?? fallback;
  const rows = await q<{ value: string }>("select value from app_settings where key = $1", [key]);
  const value = rows[0]?.value ?? null;
  settingsCache.set(key, { value, at: Date.now() });
  return value ?? fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await q(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
  settingsCache.set(key, { value, at: Date.now() });
}
