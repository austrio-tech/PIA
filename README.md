# PIA Agent Portal

The course website. The instructor uploads lessons, and students sign up, download missions and log their
progress with **debrief codes**. A chatbot, the **Handler**, helps students when they're stuck, without giving
answers. Everything runs on free tiers: Vercel (Hobby), Neon Postgres and OpenRouter's free AI models.

## How it works

- **Sign-up is open**: email, codename and password. Every agent gets an agent number (like `PIA-NZBW2`).
- **Email** (optional, through your Google Apps Script): new agents get a "confirm your email" link, and
  **Forgot your password?** on the sign-in page emails a reset link (it works for 1 hour, only once).
  Without email set up, the instructor resets passwords on the Admin page (that still works either way).
- **Instructor = admin**: any account whose email is listed in the `ADMIN_EMAILS` environment variable.
  Once email is set up, that account must also **confirm its email** before the Admin page opens, so
  nobody can claim the instructor's address by signing up with it first.
- **Upload** (Admin page): pick one lesson folder, the whole `lessons/` folder, or a `.zip` of either. New
  lessons are added and existing ones are updated. The upload is refused if it contains anything from
  `_instructor/`, a `solutions` folder, a `secret.txt`, or a `main.py` without `...` blanks. Caches and
  stray files are skipped. Each lesson's title, topic and teaser are read from the briefing in `main.py`.
- **Download**: the lesson folder as a zip, plus a `conftest.py` stamped with the student's agent number.
- **Debrief code**: when *every* test in `test_main.py` passes, pytest prints an 8-character code made from
  the agent number and the mission. The student types it on the dashboard to log the mission. Codes only
  work for the agent they were issued to. If `test_main.py` or `mission_control.py` was edited, no code is
  given.
- **Progress**: ranks go Recruit, Cadet (1), Field Agent (3), Special Agent (6), Senior Agent (10),
  Section Chief (15), Spymaster (22). By default, missions unlock in order: a mission opens once the one
  before it is logged. You can turn that off on the Admin page.

## The Handler (chatbot)

Students open **Handler** in the menu (or **Ask the handler** on a mission card), pick a mission and,
optionally, a part, and ask. It follows the same design as the austrio-tech CBT and CB-Auto bots, rewritten
inside this site so it shares the login and the database: OpenRouter's free models, tried in groups of 3,
moving to the next group when one is busy; and a memory of the last 3 questions and answers.

- **Focus.** It works out which mission and which part a question is about ("lock 3 of Operation Python
  Vault", "the third lock", "layer 4", "zone 2", a variable name, or a `test_lock3_...` failure). It then
  sees only that mission's `main.py` (no answers in it) and, for that part, the hint messages of
  `test_main.py` with every stored right answer cut out. It never sees `mission_control.py`. Missions
  the student hasn't unlocked are off limits.
- **No answers.** Its instructions forbid giving the finished value or line for any blank and keep it to
  Python and the missions. It's told to decline anything else. As a safety net, any line in a reply that fills in one of the
  mission's blanks (`vault_code = ...`) is blanked out before the student sees it, and flagged for you.
- **Limits.** 25 questions per student per day (`HANDLER_DAILY_LIMIT`), and at most 6 a minute. You have
  no daily limit.
- **Admin page.** Switch it off and on, and read the latest questions with the replies. Students are told
  that you can read them and that questions go to an outside AI service.

## Email (Google Apps Script)

`lib/email.ts` is a port of the `send_google_email()` helper from your Python app. It POSTs
`{ token, to, subject, body, name, attachments }` to `GOOGLE_SCRIPT_URL`, and the send counts as
successful when the script's reply contains `Success`. Set `GOOGLE_SCRIPT_URL` (the web app's `.../exec`
address) and `EMAIL_TOKEN` (the secret your script checks) in `.env.local`, and in Vercel's Environment
Variables. The emails are sent from the Google account that owns the script, and Google limits how many it
sends a day (about 100 for a personal Gmail account). Reset requests are limited to 3 an hour per email
address and 10 an hour per network address.

**OpenRouter's free limits apply to your whole site, not to each student.** With less than $10 of credit
bought, the account gets about 50 free-model requests a day. That's enough to try it out, but not for a
class. A one-time $10 top-up raises it to about 1,000 a day, and free models still cost nothing. When the
limit is reached, students see "the handler's line is busy". You can change the model list with
`OPENROUTER_MODELS`.

**Limitation:** the code is computed on the student's own computer, so a student who reads `conftest.py`
can forge it. Treat codes as a strong nudge, not proof. Answer-based codes are planned (see HANDOVER.md).

## Run it locally

```bash
cd website
npm install
copy .env.example .env.local   # then put your email in ADMIN_EMAILS (and an OpenRouter key for the Handler)
npm run dev                    # http://localhost:3000
```

With no `DATABASE_URL`, a built-in local database is stored in `website/.data/`, with no setup. Sign up with
the email in `ADMIN_EMAILS` to get the Admin page.

Checks:

```bash
npm run build          # type-check + production build
npm run check:debrief  # real pytest on every lesson + solution: codes match, stubs locked, edits refused
npm run check:handler  # Handler: parts found, questions focused, no stored answer reaches the AI, guard works
```

After adding or changing a lesson, run `npm run check:handler`. It checks that the Handler can split the
new `main.py` into parts (the `# ---` / `# LOCK 3: TITLE` / `# ---` header blocks) and that none of its
stored answers would reach the AI.

## Deploy (free): Vercel + Neon

> **Keep the solutions private.** Don't push the whole course folder to a *public* GitHub repo: it
> contains `_instructor/` (the solutions). Use a private repo, or deploy only `website/` with the CLI
> (option B).

1. **Create the Vercel project**
   - Option A (GitHub): push the course to a **private** repo, then *Add New Project* in Vercel, import it,
     and set **Root Directory** to `website`.
   - Option B (CLI, uploads only this folder): `cd website`, then `npx vercel` and follow the prompts.
2. **Add the database**: in the Vercel project, open **Storage**, then **Create Database**, then **Neon**
   (free plan), and connect it to the project. This adds `DATABASE_URL` for you. The tables are created
   automatically on the first request.
3. **Set the admin**: in **Settings**, then **Environment Variables**, add `ADMIN_EMAILS` = your email.
   For the Handler, also add `OPENROUTER_API_KEY` (create one at openrouter.ai/keys). Without it, the site
   works and the Handler shows "off duty". For email, add `GOOGLE_SCRIPT_URL` and `EMAIL_TOKEN`.
4. **Deploy again** (so the new variables are used), open the site, and **sign up with that email**. With
   email set up, click the link in the confirmation email to open the Admin page. Without email, there's
   no confirmation, so sign up before you share the link.
5. Open **Admin** and upload the `lessons/` folder. Share the link with your students.

Free-tier notes: Vercel's Hobby plan is for personal, non-commercial projects, which fits a free course.
Neon's free plan gives 1 GB per project and pauses when idle, so the first visit after a quiet spell takes
about a second longer. The lessons are tiny (about 50 KB each), so storage won't be a concern.

## Later

- Answer-based debrief codes (the lessons store one-way answer fingerprints; the server holds an answer key).
- Optional `main.py` upload with each debrief, so the instructor can review work.

## Layout

```
app/                  pages (landing, signup, login, dashboard, account, admin) + server actions
app/api/lessons/[slug]/download/route.ts   personalised zip download
app/api/handler/route.ts   the Handler: asks the AI, checks the reply, saves the conversation
app/handler/page.tsx  the chat page (components/HandlerChat.tsx, components/Markdown.tsx)
lib/db.ts             Neon (production) or embedded PGlite (local); schema auto-created
lib/auth.ts           scrypt passwords, database sessions, login throttle
lib/email.ts          Google Apps Script mailer (port of send_google_email) + the email templates
lib/accountEmail.ts   confirm-email and password-reset links (single-use, only a hash is stored)
app/forgot, app/reset, app/verify-email   the "forgot password" and "confirm email" pages
lib/lessons.ts        upload parsing and safety checks
lib/debrief.ts        debrief codes + the conftest.py template (Python and TypeScript must agree)
lib/package.ts        builds the download zip
lib/progress.ts       mission board, unlocking, ranks
lib/handler/          the Handler: mission.ts (what it may see, focus), prompt.ts (its rules),
                      llm.ts (OpenRouter), guard.ts (blanks out answers), store.ts (database)
scripts/check-debrief.mjs   end-to-end check against the real lessons and solutions
scripts/check-handler.mjs   Handler check against the real lessons (no AI calls)
```
