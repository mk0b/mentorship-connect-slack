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

1. **Home → 🚀 Set Up Profile**. Choose *Mentee* and the topics *System design*, *Career growth*, and *Engineering leadership*. These overlap most with Priya (demo).
2. **Admin → ⚡ Run Auto-Match Now**. You'll get a 🧪 *demo match* DM from the bot.
   - Seeded users aren't real Slack accounts, so demo matches go to a 1:1 DM with you instead of a 3-way group DM.
   - Matches between two demo users are recorded but not posted.
3. Click **📝 Log Session Note** (or run `/mentor-notes` in that DM). A note card gets posted.
4. **📚 View Past Notes** (or `/mentor-notes view`) shows the history.
5. Test check-ins by simulating time passing:
   ```bash
   npm run tick -- --as-of=2027-01-01   # one scheduler pass "as of" that date, then exit
   ```
   You can also @-mention the bot with `tick` or `tick 2027-01-01` while the app runs (admins only).
6. Start over at any time with `npm run seed:reset`. This deletes all matches and notes and re-seeds the demo profiles.

To see a real 3-way group DM, invite a second account to the sandbox and set it up as a mentor.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Run with hot reload (`tsx watch`) |
| `npm start` | Run once, without watching |
| `npm run tick -- [--as-of=YYYY-MM-DD]` | Run one scheduler pass and exit |
| `npm test` | Unit tests (matching engine, cycle and check-in math) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run seed` / `seed:reset` | Seed demo profiles / also wipe matches |
| `npm run db:migrate` / `db:reset` / `db:studio` | Prisma migrate / reset DB / browse data |

## How it works

- **Matching** (`src/matching/engine.ts`) is a pure function.
  - Eligible mentees are active users with role MENTEE or BOTH who don't currently have a mentor.
  - They're paired greedily, highest topic overlap first, with mentors who have open capacity.
  - People who have matched before are never re-paired, and every pair needs at least 1 shared topic.
- **Scheduler** (`src/scheduler`) runs daily at `CRON_SCHEDULE` in `TZ`.
  - On the org's match day, it runs matching and DMs the results to admins.
  - It sends any due check-ins. For an 8-week cycle with check-ins every 2 weeks: wk1 kickoff · wk3 check-in · wk5 midpoint · wk7 check-in · wk8 wrap-up, with *Renew* / *Wrap up* buttons.
  - Matches that pass their end date are marked COMPLETED.
  - The `CheckinLog` table makes this idempotent: restarts and repeated ticks never double-post.
- **Layers:** `slack/listeners` → `services` / `matching` → `db`. Block Kit builders in `slack/blocks` are pure functions.

## Moving to Postgres

1. In `prisma/schema.prisma`, set `provider = "postgresql"`.
2. In `src/db/client.ts`, swap `@prisma/adapter-better-sqlite3` for `@prisma/adapter-pg`.
3. Point `DATABASE_URL` at Postgres and run `npm run db:migrate`.

Enums and `Json` columns need no changes.
