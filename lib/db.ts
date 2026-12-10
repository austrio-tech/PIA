// Database access. Production: Neon Postgres over HTTP (DATABASE_URL).
// Local development without DATABASE_URL: an embedded Postgres (PGlite)
// stored in .data/pglite, so `npm run dev` works with no setup at all.
// The schema is created automatically on first use.

import { neon } from "@neondatabase/serverless";

export type Row = Record<string, unknown>;
type Runner = (text: string, params: unknown[]) => Promise<Row[]>;

const SCHEMA_VERSION = "3";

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
];

async function makeRunner(): Promise<Runner> {
  const url = process.env.DATABASE_URL;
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
    if (rows[0]?.value === SCHEMA_VERSION) return;
  } catch {
    // First run: the table doesn't exist yet.
  }
  for (const stmt of DDL) await run(stmt, []);
  await run(
    `insert into app_settings (key, value) values ('schema_version', $1)
     on conflict (key) do update set value = excluded.value`,
    [SCHEMA_VERSION],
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

export async function getSetting(key: string, fallback: string): Promise<string> {
  const rows = await q<{ value: string }>("select value from app_settings where key = $1", [key]);
  return rows[0]?.value ?? fallback;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await q(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}
