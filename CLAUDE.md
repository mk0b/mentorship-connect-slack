# CLAUDE.md

## Read first
**Before proposing any architectural or product change, read [`PRODUCT_NOTES.md`](./PRODUCT_NOTES.md).** It is the living product spec and decision log: core vision, stack choices, decisions already made (channel cohorts, AUTO/MANUAL matching, shared notes, check-ins) and the V2 parking lot. Build on those decisions rather than re-proposing alternatives. When a new product decision is made, add it to `PRODUCT_NOTES.md`.

## Project quick reference
- Slack-native mentorship app: Node + TypeScript + `@slack/bolt` (Socket Mode), Prisma 7 + SQLite (`prisma.config.ts`, better-sqlite3 adapter), `node-cron`. The project uses ES modules and runs TypeScript through `tsx`; there is no build step.
- Layering: `src/slack/listeners` → `src/services` / `src/matching` → `src/db`. Block Kit builders in `src/slack/blocks` are pure functions, and so is the matching engine (`src/matching/engine.ts`).
- Verify changes with `npm run typecheck` and `npm test`.
- Schema changes: edit `prisma/schema.prisma`, then run `npm run db:migrate`. That script also runs `prisma generate`, which `migrate dev` no longer does in Prisma 7.
- Seeded demo users (`UDEMO…`, `isDemo`) aren't real Slack accounts. Code that DMs people must go through `src/services/delivery.service.ts`, which handles that case.
- Never commit `.env`. App-level tokens may start with `xoxe.xapp-`, not just `xapp-`.
