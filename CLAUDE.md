# CLAUDE.md

## Read first
**Before proposing any architectural or product change, read [`PRODUCT_NOTES.md`](./PRODUCT_NOTES.md).** It is the living product spec and decision log: core vision, stack choices, decisions already made (channel cohorts, AUTO/MANUAL matching, shared notes, check-ins) and the V2 parking lot. Build on those decisions rather than re-proposing alternatives. When a new product decision is made, add it to `PRODUCT_NOTES.md`.

## Project quick reference
- Slack-native mentorship app: Node + TypeScript + `@slack/bolt` (Socket Mode), Prisma 7 + SQLite (`prisma.config.ts`, better-sqlite3 adapter), `node-cron`. The project uses ES modules and runs TypeScript through `tsx`; there is no build step.
- Every program is a channel `Cohort`: `Match.cohortId` is required and there is no workspace-wide pool. Role and Active/Paused are **per cohort** (`CohortMembership`); `UserProfile` holds only shared fields. `syncCohortMembers` (membership.service) auto-provisions a profile + membership (BOTH, or the designated role) for every human channel member. Check-in pace comes from `Cohort.meetingCadence`. Capacity is fixed at 1 active match per role per cohort (no `maxMentees`); manual matches may override it with a warning. See PRODUCT_NOTES.md.
- Layering: `src/slack/listeners` → `src/services` / `src/matching` → `src/db`. Block Kit builders in `src/slack/blocks` are pure functions, and so is the matching engine (`src/matching/engine.ts`).
- Verify changes with `npm run typecheck` and `npm test`.
- The scheduler ticks hourly and only messages a pair during their local daytime (10:00–17:00; see `canDeliverToPair` in `src/lib/time.ts`). When testing with `npm run tick -- --as-of=…`, use a daytime hour. A bare date defaults to 10:00.
- Private wrap-up feedback (`CycleFeedback.privateAdminFeedback`) and `Match.endedEarlyReason` are admin-only: never post them to Slack.
- Schema changes: edit `prisma/schema.prisma`, then run `npm run db:migrate`. That script also runs `prisma generate`, which `migrate dev` no longer does in Prisma 7.
- Prisma emits `DEFAULT []` (unquoted) for `Json @default("[]")` columns on SQLite. When a migration rebuilds a table, existing rows get `''` instead of `[]`. After any migration that adds a Json column to a table with data, add a follow-up `UPDATE … SET col = '[]' WHERE col = ''` migration (see `*_fix_empty_json_defaults`).
- `prisma migrate dev` refuses data-loss changes when run non-interactively, as it is from Claude Code. Instead:
  1. Generate the SQL with `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`.
  2. Put it in `prisma/migrations/<UTC timestamp>_<name>/migration.sql` and add any data cleanup first. Prisma disables foreign-key cascades during table rebuilds, so delete child rows explicitly.
  3. Apply it with `prisma migrate deploy`.

  Use **UTC** (`date -u +%Y%m%d%H%M%S`) for the folder name so it sorts after earlier migrations.
- Cohorts start `isConfigured: false`. Only the Configure Cohort submit sets it to `true`, and auto, scheduled and manual matching all refuse unconfigured cohorts. App Home rows and the channel card hide matching buttons until then.
- Admin buttons on shared messages, such as channel cards, must **never use Slack `confirm`**: Slack shows it to everyone before the server can check. Check admin status server-side first. Non-admins get `adminOnlyNotice`, which names the admins; admins get an app-built confirmation modal (see `buildRunMatchConfirmModal`). Always re-check admin status in the handler, and in any confirmation's submit, too.
- Slack rejects buttons with an empty `value`, and the error fails the whole Home tab or message. Always give a button a non-empty value.
- Seeded demo users (`UDEMO…`, `isDemo`) aren't real Slack accounts. Code that DMs people must go through `src/services/delivery.service.ts`, which handles that case.
- Never commit `.env`. App-level tokens may start with `xoxe.xapp-`, not just `xapp-`.
