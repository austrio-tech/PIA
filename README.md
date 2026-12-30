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
- **Every student gets their own values.** Lesson files are templates. Each lesson also has an **answer
  generator** (`_instructor/generators/NN_<lesson>.js`), uploaded separately on the Admin page ("Answer
  generators"). It is kept on the server, never downloaded and never put in git. At download time it runs
  in a sealed sandbox (QuickJS) with a seed made from the student's agent number. That gives the same values
  on every re-download, stores nothing, and takes a few milliseconds. A lesson can't be downloaded until its
  generator is uploaded.
  To change a lesson's values later, raise `version` in its generator. A changed file under an unchanged
  version is refused, and students who downloaded an older version keep theirs.
- **Download**: the student's own copy as a zip, plus a `conftest.py` stamped with their agent number.
  The right answers are not in it: the tests hold only one-way checks, which can confirm a value but can't
  be turned back into the answer.
- **Debrief code**: when *every* test in `test_main.py` passes, pytest prints an 8-character code made from
  the agent number, the mission and the student's **right answers**. The server rebuilds it from the
  generator, so a code can't be made without solving the mission, and it only works for the agent it was
  issued to. If `test_main.py` or `mission_control.py` was edited, no code is given.
- **Field guides**: each lesson's `guide.md` is shown at `/guide/<lesson>` to signed-in students who have
  unlocked the mission. Every part is folded away behind "I'm stuck: show me". It teaches with different
  example values, so it never gives anyone's answer. It's never put in the download.
- **Levels and points**: every mission has a level: Beginner (10 points), Easy (15), Intermediate (25),
  Hard (40), Veteran (60) or Hacker (100) (`lib/difficulty.ts`). Set it with the dropdown on the Admin page,
  or with a `Difficulty: Easy` line in the briefing at the top of main.py (an upload without one keeps the
  level you chose). The dashboard has a tab per level, and an agent can start at any level.
- **Ranks** go by points: Recruit, Cadet (10), Field Agent (30), Special Agent (60), Senior Agent (300),
  Section Chief (750), Station Chief (1500), Spymaster (2700). The top two also need every published mission of a
  level: Ghost (4500 + all Veteran) and Legend (7500 + all Hacker, and all Veteran). The ladder is sized for 30
  missions per level. A promotion is kept (`rank_ups`), so new missions never demote anyone. Run
  `npm run check:ranks` after changing `RANKS` in `lib/progress.ts`. By default, missions unlock in order **within each level**: the first
  mission of every level is open, and the next opens once the one before it (in that level) is logged.
  You can turn that off on the Admin page.
- **Agents and follows** (`/agents`): there's no list of agents. Search finds one agent by their exact codename
  or agent ID (40 searches an hour). On a profile (`/agents/PIA-XXXXX`) anyone signed in sees the rank,
  points, badges and follower count. Only the agent and the admin see who follows them and whom they follow.
  Followers get an email when the agent is promoted (they can turn that off on the Account page).
- **New missions**: a lesson's `published_at` is set the first time it goes live (re-uploading a fix, or hiding
  and showing it, keeps that date). On the dashboard, a banner lists the missions that went live since the
  agent's last visit, and a NEW tag stays on a mission (and its level tab) until 24 hours after the agent has seen it
  there, or until it's downloaded (`lib/newTags.ts`, a cookie in their browser).
  Once the banner is on screen, the agent counts as having seen those missions. On the Admin page, "Announce new
  missions" emails each agent who hasn't seen them (see Email below).
- **Badges**: `components/AgentBadge.tsx` draws the Agency emblem as an SVG; the Account page shows an agent's
  badges with PNG and SVG downloads. Who earns which badge is still to be decided (`lib/badges.ts`); for now
  the admin has the Director badge.

## English and Arabic

- The button in the top bar switches every student page between English and Arabic (right to left). The choice is kept in
  a cookie (`pia_lang`) for a year on that browser. English is the default.
- All texts are in `lib/i18n/en.ts` and `lib/i18n/ar.ts`, with the same keys. Never type text into a student page: add a
  key to both files. `npm run typecheck` fails when a key is missing, and `npm run check:i18n` finds untranslated text.
- **Field guides:** put `guide.ar.md` next to a lesson's `guide.md` and upload the lesson. Arabic pages show it; without
  one they show the English guide with a note. Neither file is ever in a download.
- **Mission descriptions** on the dashboard: the `**الموجز:** ...` paragraph near the top of `guide.ar.md` (one line). Without it, the
  English one from `main.py` shows.
- The Arabic is **Omani Arabic**; technical terms and short button labels stay in the standard form.
- The Handler answers in the chosen language and understands "القفل الثالث", "القفل ثلاثة" or "المهمة 5" (`lib/handler/arabic.ts`).
- Still English: the Admin page, the emails, mission titles and topics, and everything in the download.

## The Handler (chatbot)

Students open **Handler** in the menu (or **Ask the handler** on a mission card), pick a mission and,
optionally, a part, and ask. It follows the same design as the austrio-tech CBT and CB-Auto bots, rewritten
inside this site so it shares the login and the database: OpenRouter's free models, tried in groups of 3,
moving to the next group when one is busy; and a memory of the last 3 questions and answers.

- **Focus.** It works out which mission and which part a question is about ("lock 3 of Operation Python
  Vault", "the third lock", "layer 4", "zone 2", a variable name, or a `test_lock3_...` failure). It then
  sees a **sample** agent's copy of that mission (never the asking student's own values), and for that part:
  the hint messages of `test_main.py` and the field guide's section. It never sees `mission_control.py` or a
  generator. Missions the student hasn't unlocked are off limits.
- **No answers.** Its instructions forbid giving the finished value or line for any blank and keep it to
  Python and the missions. It's told to decline anything else. As a safety net, any line in a reply that fills in one of the
  mission's blanks (`vault_code = ...`) is blanked out before the student sees it, and flagged for you.
- **Limits.** 25 questions per student per day (`HANDLER_DAILY_LIMIT`), and at most 6 a minute. You have
  no daily limit.
- **Admin page.** Switch it off and on, and read the latest questions with the replies. Students are told
  that you can read them and that questions go to an outside AI service.

## The game (Play it)

Missions with a level (`lib/game/levels.ts`; so far missions 01 and 02) get a **Play it** button on the dashboard, next to the
download. It opens `/play/<slug>`: a first-person stealth game. The agent sneaks to each lock, fixes that lock's part of
the real `main.py`, and the door opens. The last console runs `main.py`, plays the ending and logs the mission. No shooting.

- **Mission 01** is a vault building, and training. Lock 1 prints the agent's own card (**I** shows it again). When caught, the agent shows
  the card and gets a warning. The ending replays the break-in on security cameras, then the vault opens and
  the picture the student unsealed (ACCESS GRANTED) comes out of the wall as a framed painting.
- **Mission 02** is a launch base that enemy soldiers have taken, so that the satellite never flies. It is built around a silo (`o` on the map). Each station that says GO adds its part to a 3D rocket with the student's
  own rocket name on it. The ending is the countdown, the flight to orbit (keys 1, 2 and 3 change the camera),
  and a satellite that comes out and unfolds its solar wings (`satellite.ts`), while the rocket backs away from it.
- **Guards** are put to sleep: crouch, get right behind one, **E** (`chance()` in `engine.ts`, `putToSleep()` in `films.ts`). Nobody is hurt, and he sleeps until the end.
- **Cameras** are hacked: look at one from a doorway, **E**, and finish its small Python program on the arm screen (`camera.ts`, `CameraHack.tsx`). Then it plays a tape
  of the empty room. The numbers are new each time; it has nothing to do with `main.py`, the points or the debrief code.
- **No code while somebody is watching:** a terminal or door lock only opens when the guard in that room sleeps and its camera plays a tape. A catch doesn't undo either.
- **Locks** are a terminal on a desk, or (`wrist: true`) the door itself, hacked with the screen on the agent's arm. Both are the same `Terminal.tsx`.
- **HQ's radio:** only the player hears it. HQ explains the mission at the start and what waits in each next room; the agent answers. Subtitles always, **R** repeats.
  The words are in `lib/i18n/radio.en.ts` and `radio.ar.ts` (line n plays when n locks are open).
- **Difficulty:** Easy, Normal, Hard in the start and pause menu (`DIFFICULTY` in `levels.ts`): how fast the guards walk, how far and how soon they see, how far they
  hear running, and on Hard no arrow. The Python, the tests and the points are the same.
- **Lights out:** PIA cuts the building's lights before the agent goes in, so guards need torches and the agent wears green night vision (**N** takes it off).
  When someone is caught, and in the endings, the lights come on. `night.ts` is the picture, `lights()` in `engine.ts` the switch.
- **Short films** play once, in phase "hack": the lights going out at a new mission (`lightsOut()`), and what a solved lock did (`reveal()`: the rocket part or wires, then the door). Progress is
  saved first. They never run after a catch, a pause or a reload. The picture shakes at lift-off, unless the computer asks for less motion.
- **Faces:** a guard's lips follow the sound of the voice clip while it plays (`mouth()` in `sound.ts`, `mimic()` in `people.ts`), in any language. A new clip needs no extra work.
- The endings show no terminal text: dashboards show the student's own values from `main.py`. **Skip** works.
- **Caught** = back to the entrance of the room the agent is in. Code and open doors are kept.
- Same access rules, values and tests as the download, and the same debrief code. Opening it counts as a download.
- Python runs **in the browser** (Pyodide, about 9 MB from the jsdelivr CDN the first time). Endless loops are stopped after 10 seconds.
  That needs two headers, which `next.config.ts` sends for `/play/*` and `/game/*` only. Open the page with a plain `<a>`, not `<Link>`.
- Code, open doors, the room and the card are saved in the browser (`localStorage`), not in the database: another computer starts fresh.
- It needs a keyboard and a bigger screen; phones get a message instead.
- **Graphics:** Low, Medium (default) or High, in the start and pause menu. A slow PC is turned down by itself. Effects, speed, costs and licences: `REALISM_PLAN.md`.
- **Voices:** `public/game/voice/<en|ar>/<clip>.mp3`, recorded offline; the words (`play.voice` and `play.radio` in `lib/i18n`) are always on screen too, so a missing
  clip does no harm. English: Kokoro (Apache-2.0). Arabic: OmniVoice (CC-BY-NC), **to be replaced before the site has ads or fees**.

Files in `lib/game/`:

- `levels.ts` maps, guards, doors; `world.ts` walls, sight, routes; `engine.ts` the 3D building, walking, guards, cameras.
- `films.ts` the scenes that play by themselves: card printer, card checks, both endings. They send **cues** (`print`, `speak`, `shot`,
  `liftoff`, `orbit`...); `PlayMission.tsx` listens and adds the voice, the words and the dashboards (`Dashboards.tsx`).
- `look.ts` effects and quality; `night.ts` night vision; `haze.ts` hot air; `textures.ts` surfaces (photographs in `public/game/look`, CC0); `people.ts`, `rocket.ts`, `satellite.ts`,
  `sky.ts` (land, sea, clouds, the Earth's curve: one picture from the ground to orbit), `site.ts` (the launch base outside), `dress.ts` (pipes, ducts, cabinets, signs in the rooms), `contact.ts` (soft dark rims where things stand on the floor), `card.ts` (the card and the boards on the big screen), `sound.ts`.
- `wrist.ts` the agent's arm and its small screen, in 3D; the screen with the code on it is HTML (`wrist.css`).
- `python.ts` talks to the worker in `public/game/`, where `kit.py` runs the tests and `main.py`; `mainFile.ts` cuts `main.py` into locks.

To add a level:

1. Add an entry in `levels.ts`, one in `play.levels` of both `lib/i18n` files, and 8 radio dialogues in both `radio` files (then record them).
   A `wrist` lock's x and z are its door, `face` is the side the agent comes from. `training` and `printer` (the card) are optional.
2. Its `main.py` needs `LOCK n` or `STATION n` headers (another word: add it in `mainFile.ts` and `Terminal.tsx`); a `STEP 0` belongs to terminal 1.
3. Give it an ending: a film in `films.ts`, its dashboards, and a branch in `finale()` in `PlayMission.tsx`. Today a level with a `rocket` flies, and
   any other level gets mission 01's break-in, which only fits that map.
4. What only shows up later needs its shaders built early (`warm()` in `engine.ts`), or the game freezes for seconds the first time.
5. Doorways are safe spots. One guard at most in a room, and not in every room. Each camera needs a program in `camera.ts`, with only what the student knows by then.
6. Run `npm run check:game` (rooms reachable, light stays in its room, a door and a terminal for every lock, one guard a room, cameras hackable).

## Email (Google Apps Script)

`lib/email.ts` is a port of the `send_google_email()` helper from your Python app. It POSTs
`{ token, to, subject, body, name, attachments }` to `GOOGLE_SCRIPT_URL`, and the send counts as
successful when the script's reply contains `Success`. Set `GOOGLE_SCRIPT_URL` (the web app's `.../exec`
address) and `EMAIL_TOKEN` (the secret your script checks) in `.env.local`, and in Vercel's Environment
Variables. The emails are sent from the Google account that owns the script, and Google limits how many it
sends a day (about 100 for a personal Gmail account). Reset requests are limited to 3 an hour per email
address and 10 an hour per network address.

What it sends: the confirm-your-email link and password reset links; a welcome email when an agent confirms
their email; a "new agent joined" email to every `ADMIN_EMAILS` address at each sign-up; and "X was promoted"
to the followers of an agent who reaches a new rank (one email per follower, to confirmed addresses only).
And, only when you press "Announce new missions" on the Admin page (`lib/announce.ts`): one email per agent
listing the missions that went live since their last visit, with level, points and when each one opens. It
goes only to agents with a confirmed email who haven't turned it off (Account page), aren't admins, haven't
seen those missions on the dashboard, haven't had an email about them, and have at least one of them open
now. Agents still working through earlier missions in that level get nothing. A press sends at most 60;
pressing again later reaches only the agents still to go. Never BCC: Gmail counts every BCC address against the
daily limit anyway, and one mistake would show every agent's address to the whole class.

**Daily budget** (`EMAIL_DAILY_LIMIT`, default 100, counted over the last 24 hours). Confirm and reset links
always go. Welcome emails and the admin's notices stop when 10% of the budget is left, follow emails at 30%
(and at most 20 per promotion), new-mission announcements at 40%, so the links students need never run out. Agents can sign in without a
confirmed email, so a full day never locks anyone out. The Admin page shows the day's count and what was held
back. Set `EMAIL_DAILY_LIMIT=1500` if the script moves to a Google Workspace account.

**OpenRouter's free limits apply to your whole site, not to each student.** With less than $10 of credit
bought, the account gets about 50 free-model requests a day. That's enough to try it out, but not for a
class. A one-time $10 top-up raises it to about 1,000 a day, and free models still cost nothing. When the
limit is reached, students see "the handler's line is busy". You can change the model list with
`OPENROUTER_MODELS`.

**What this can't stop:** a friend or an AI chatbot writing the code for a student. Different values make
copying answers useless, and the code needs the right answers, but nothing local can tell who typed them.

## Run it locally

```bash
cd website
npm install
copy .env.example .env.local   # then put your email in ADMIN_EMAILS (and an OpenRouter key for the Handler)
npm run dev                    # http://localhost:3000
```

With no `DATABASE_URL`, a built-in local database is stored in `website/.data/`, with no setup. Sign up with
the email in `ADMIN_EMAILS` to get the Admin page. If your `.env` names your real (Neon) database, start the
site with `PIA_LOCAL_DB=1` to use the built-in local database instead, so tests never touch live data
(ignored on Vercel).

Checks:

```bash
npm run build          # type-check + production build
npm run check:py       # the generators' Python rules (repr, //, %, round, str methods...) vs real Python
npm run check:lessons  # for many made-up students: the real download, then real pytest on the blank copy,
                       # the solution (prints the code the server expects), a friend's copy (must fail),
                       # an edited test file (refused); no answer readable in the files
npm run check:i18n     # English and Arabic: same keys, nothing left untranslated
npm run check:game     # the game's levels: every terminal can be reached, in order, and matches a lock
npm run check:handler  # Handler: parts found, questions focused, no student's answer reaches the AI, guard works
```

After adding or changing a lesson, run `npm run check:lessons -- NN` and `npm run check:handler`.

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
5. Open **Admin**, upload the `lessons/` folder, then the `_instructor/generators` folder under **Answer
   generators**. Share the link with your students.

The website repo can be public (this one is, for Vercel's free plan): it holds no answers. Generators and
solutions stay in `_instructor/` and reach the site only through the Admin upload.

Free-tier notes: Vercel's Hobby plan is for personal, non-commercial projects, which fits a free course.
Neon's free plan pauses when idle, so the first visit after a quiet spell takes about a second longer. The
lessons are tiny (about 50 KB each), and students' values are never stored.

## Many users

The code is built to grow: values are computed (not stored), lessons and generators are cached in memory,
the admin's agent list is paged, the hot queries are indexed, and old throttle rows and expired sessions are
cleaned up as it goes. The free services are what run out first. Before a big class, plan to move to:
Vercel Pro, a paid Neon plan (more storage and compute), a transactional email service (Apps Script sends
about 100 emails a day), paid AI models for the Handler, and bot protection on sign-up (Vercel BotID or
Firewall).

## Later

- Optional `main.py` upload with each debrief, so the instructor can review work.

## Layout

```
app/                  pages (landing, signup, login, dashboard, account, admin) + server actions
app/api/lessons/[slug]/download/route.ts   personalised zip download
app/api/handler/route.ts   the Handler: asks the AI, checks the reply, saves the conversation
app/handler/page.tsx  the chat page (components/HandlerChat.tsx, components/Markdown.tsx)
app/admin/page.tsx    lessons, answer generators, settings, the Handler log, agents (paged, searchable)
lib/db.ts             Neon (production) or embedded PGlite (local); schema auto-created
lib/auth.ts           scrypt passwords, database sessions, login throttle
lib/email.ts          Google Apps Script mailer (port of send_google_email) + the email templates
lib/accountEmail.ts   every email the site sends, within the daily budget; confirm and reset links (single-use,
                      only a hash is stored); welcome, new-agent notice, follow notifications
lib/announce.ts       "Announce new missions": who is waiting and hasn't seen the new missions, one email each
lib/difficulty.ts     the six levels and their points
lib/follows.ts        exact agent search, follows, profiles (who may see the lists)
lib/badges.ts         who has which badge (components/AgentBadge.tsx draws it, BadgeDownload.tsx saves it)
app/agents/           agent search, your followers and following, profiles
app/forgot, app/reset, app/verify-email   the "forgot password" and "confirm email" pages
lib/lessons.ts        upload parsing and safety checks
lib/variants/         per-student values: prelude.ts (Python rules + seeded random, shared by the server
                      and the sandbox), py.ts (repr), sandbox.ts (QuickJS), build.ts (fill the templates,
                      one-way checks, sealed pictures), store.ts (lessons + generators, cached; upload checks)
lib/debrief.ts        debrief codes + the conftest.py template (Python and TypeScript must agree)
lib/package.ts        builds the download zip
lib/progress.ts       mission board, unlocking within levels, points, ranks
app/guide/[slug]      the field guide page
app/play/[slug]       the game's page (components/game/: the screen, the terminal, the code editor)
lib/game/             the game: see "The game" above
public/game/          the Python side: the worker and kit.py (runs the tests and main.py)
lib/handler/          the Handler: mission.ts (what it may see, focus), prompt.ts (its rules),
                      llm.ts (OpenRouter), guard.ts (blanks out answers), store.ts (database, sample copy)
scripts/check-py.mjs        the prelude vs real Python
scripts/check-lessons.mjs   the lessons' quality bar (real downloads, real pytest, many students)
scripts/check-game.mjs      the game's levels
scripts/check-handler.mjs   Handler check against the real lessons (no AI calls)
```
