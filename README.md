# 🤝 Mentorship Connect

A Slack-first mentorship app: auto-matches mentees with mentors by shared topics, opens a 3-way group DM per pair, keeps a shared log of session notes, and nudges each pair with stage-appropriate check-ins across a multi-week cycle.

**Stack:** Node 20+ · TypeScript · `@slack/bolt` (Socket Mode) · Prisma 7 + SQLite · `node-cron` · Vitest

## 1. Create the Slack app

1. Go to <https://api.slack.com/apps> → **Create New App** → **From a manifest**.
2. Pick your sandbox workspace → **JSON** tab → paste [`manifest.json`](./manifest.json) → **Next** → **Create**.
3. **Basic Information → App-Level Tokens → Generate Token and Scopes**: name it `socket`, add the `connections:write` scope, **Generate**. Copy the `xapp-…` token.
4. **Install App → Install to Workspace → Allow**. Copy the **Bot User OAuth Token** (`xoxb-…`).

## 2. Run it locally

```bash
cp .env.example .env      # paste SLACK_BOT_TOKEN and SLACK_APP_TOKEN
npm install               # also generates the Prisma client
npm run db:migrate        # creates prisma/dev.db
npm run seed              # 5 demo coworker profiles
npm run dev               # ⚡ Mentorship Connect is running (Socket Mode)
```

Open **Mentorship Connect → Home** in Slack.

Workspace owners and admins automatically see the **Admin** section. To force admin access for specific people, add their member IDs to `ADMIN_SLACK_USER_IDS`.

## 3. Try the full flow solo

Every program is a Slack channel, so start by making a test channel into a demo cohort.

1. **Create the demo cohort.**
   - Create a channel (e.g. `#mentorship-test`), join it, and run `/invite @Mentorship Connect` there. The bot posts a cohort setup card.
   - Copy the channel ID: click the channel name, choose **About**, and look at the bottom of the panel.
   - Run `npm run seed -- --cohort=C0123ABCD`. The five demo users become members of that cohort: Priya (Mentor), Marcus (Both), Elena and Sam (Mentees), and Jordan (Mentor, paused).
2. **Home → 🚀 Set Up Profile.**
   - Pick the topics *System design*, *Career growth* and *Engineering leadership*. These overlap most with Priya.
   - Under **Your role in each program**, choose **Mentee** and **Active** for your test cohort.
3. **Admin → 🎓 Cohort Channels**: new cohorts show **🟡 Setup Needed**. Click **⚙️ Configure Cohort**, choose **Auto-Match** and save. Then click **⚡ Run Auto Match**. You'll get a 🧪 *demo match* DM from the bot.
   - Matching is refused until a cohort has been configured once.
   - Seeded users aren't real Slack accounts, so demo matches go to a 1:1 DM with you instead of a 3-way group DM.
   - Matches between two demo users are recorded but not posted.
4. Click **📝 Log Session Note** (or run `/mentor-notes` in that DM). Add a link under **📚 Resources Shared**, and a note card gets posted.
5. **📚 View Past Notes** (or `/mentor-notes view`) shows the history. **🎯 Set Main Goal** on the kickoff card sets a shared goal.
6. **🏁 Complete / Wrap Up Cycle** on your Home match card ends the match with a rating, kudos for your partner, and private feedback for admins.
7. Test check-ins by simulating time passing:
   ```bash
   npm run tick -- --as-of=2027-01-01        # one scheduler pass "as of" 10:00 that day, then exit
   npm run tick -- --as-of=2027-01-01T14:00  # …or at a specific time
   ```
   You can also @-mention the bot with `tick`, `tick 2027-01-01` or `tick 2027-01-01T14:00` while the app runs (admins only).
   Prompts only go out during each pair's local daytime (10:00–17:00), so pick a daytime hour when testing.
8. Start over at any time with `npm run seed:reset`.
   - It deletes **all** matches, notes and feedback in the workspace, including real ones, and re-seeds the demo profiles.
   - It restores the demo users' roles in any cohort seeded before, so you don't need the channel ID again.

To see a real 3-way group DM, invite a second account to the sandbox, add it to your test cohort's channel, and choose Mentor for that cohort in its profile.

## Channel cohorts & manual matching

**Every program is a channel.** Mentorship Connect only runs mentorship inside Slack channels the bot has been invited to. There's no implicit workspace-wide pool. For an open, company-wide program, create a public channel like `#mentorship` and invite the bot.

**Cohorts.** Invite the bot to a channel (`/invite @Mentorship Connect`) and that channel becomes a cohort.
- Everyone in the channel is added automatically, with a default profile and a **Both** role (or their designated role). They get a Home banner inviting them to personalize it. This also happens when someone joins later, when Configure Cohort is saved, and before every auto-match.
- Each cohort has a **meeting cadence** (weekly, bi-weekly or monthly). It's shown in the kickoff message and paces the check-ins.
- The bot posts a welcome card with **Set Up My Profile** and **Configure Cohort (Admin)** buttons.
- Admins can set the cohort's name, duration (weeks or a fixed end date), matching mode, role pre-assignment and active status.
- Cohort matching only pairs people who are **currently in the channel**. Someone who isn't in any cohort channel is never matched.
- Profiles (topics, bio, go-to resources) are shared across the workspace, but your **role and Active/Paused are per cohort**. You can be a locked Mentee in an internship cohort and choose Mentor, Mentee or Both in an open one.
- A mentee can have one active mentor per cohort.
- **Capacity is 1 active match per role per cohort.** A Mentor mentors one person and a Mentee has one mentor at a time. Someone who is *Both* can do one of each. There's no capacity setting.
- People who've been matched once are never auto-matched again, in any cohort.
- App Home shows everyone the program channels they belong to, or how to join one.

**Matching modes**, set per cohort:
- `AUTO`: weekly on match day, or on demand with **⚡ Run Auto Match** (App Home) / **Run Auto-Match Now (Admin)** (channel card).
- New cohorts must be configured once (**⚙️ Configure Cohort**) before any matching. Until then they show **Setup Needed**.
- `MANUAL`: admins pair people with **🤝 Create Manual Match**.
- `BROWSE`: coming in V2.

**Manual matches.** The **🤝 Create Manual Match** button appears on every program in the Admin section. Pick the program, a mentor, a mentee and an optional reason; the reason is shown in their intro DM.
- Anyone without a profile gets a basic one automatically.
- The pair gets the same group DM, notes and check-ins as an auto-match.
- As an admin override, manual matches can exceed the 1-per-role limit (the confirmation warns you) and can re-pair people who've been matched before.

**Testing cohorts solo:**
1. Invite the bot to a channel and join it yourself.
2. Copy the channel ID: click the channel name, choose **About**, and look at the bottom of the panel.
3. Run `npm run seed -- --cohort=C0123ABCD`. Priya, Elena and Sam become demo members of that cohort, since seeded users can't really join channels.
4. Click **⚡ Run Auto Match** from Home. If the cohort shows **Setup Needed**, configure it first.

> Newer features need extra scopes and events: cohorts need `channels:read`, `groups:read` and the `member_joined_channel` / `member_left_channel` events, and group DM topic headers need `mpim:write.topic` and `im:write.topic`. If you created the app from an older `manifest.json`, paste the new one into **App Manifest** in your app settings and click **Reinstall to Workspace**.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run with hot reload (`tsx watch`) |
| `npm start` | Run once, without watching |
| `npm run tick -- [--as-of=YYYY-MM-DD[THH:MM]]` | Run one scheduler pass and exit (bare date = 10:00) |
| `npm test` | Unit tests (matching engine, cycle and check-in math) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run seed` / `seed:reset` | Seed demo profiles and restore demo roles in seeded cohorts / also wipe **all** matches |
| `npm run seed -- --cohort=C0123ABCD` | Also make that channel a demo cohort |
| `npm run db:migrate` / `db:reset` / `db:studio` | Prisma migrate / reset DB / browse data |

## How it works

- **Matching** (`src/matching/engine.ts`) is a pure function.
  - Eligible mentees are active users with role MENTEE or BOTH who don't currently have a mentor.
  - They're paired greedily, highest topic overlap first, with mentors who aren't already mentoring someone in that cohort.
  - People who have matched before are never re-paired. Every pair needs at least 1 shared topic, unless one of them hasn't picked topics yet: those pairs are a lower-ranked fallback.
  - At equal overlap, Mentee-only people are matched before people who are Both.
- **Scheduler** (`src/scheduler`) ticks hourly (`SCHEDULER_CRON`) in `TZ`.
  - On the org's match day, from `MATCH_HOUR`, it runs matching and DMs the results to admins.
  - It only messages a pair during their local daytime (10:00–17:00 for both, or the mentee's if they're 7+ hours apart), using timezones cached from Slack.
  - It sends any due check-ins. For an 8-week cycle with check-ins every 2 weeks: wk1 kickoff · wk3 check-in · wk5 midpoint · wk7 check-in · wk8 wrap-up, with *Renew* / *Wrap up* buttons.
  - Matches that pass their end date are marked COMPLETED, and both partners are invited to wrap up with a rating, kudos and private feedback.
  - The `CheckinLog` table makes this idempotent: restarts and repeated ticks never double-post.
- **Layers:** `slack/listeners` → `services` / `matching` → `db`. Block Kit builders in `slack/blocks` are pure functions.

## Moving to Postgres

1. In `prisma/schema.prisma`, set `provider = "postgresql"`.
2. In `src/db/client.ts`, swap `@prisma/adapter-better-sqlite3` for `@prisma/adapter-pg`.
3. Point `DATABASE_URL` at Postgres and run `npm run db:migrate`.

Enums and `Json` columns need no changes.
