import type { KnownBlock } from "@slack/types";
import type { WebClient } from "@slack/web-api";
import cron from "node-cron";
import { env } from "../config/env";
import { log } from "../lib/log";
import { isMatchDay, isSameLocalDay } from "../lib/time";
import { runMatching, type MatchRunSummary } from "../matching/runMatching";
import { listActiveCohorts } from "../services/cohort.service";
import { dmUser } from "../services/delivery.service";
import { listOrgs } from "../services/orgConfig.service";
import { listAdmins } from "../services/profile.service";
import { matchSummaryBlocks } from "../slack/blocks/messages";
import { processCheckins } from "./checkins";

const dueToday = (lastRun: Date | null, now: Date) => !lastRun || !isSameLocalDay(lastRun, now);

/** One scheduler pass: weekly auto-matching of active AUTO cohorts on match day, then check-ins. */
export async function runTick(client: WebClient, now = new Date()) {
  log.info(`Scheduler tick @ ${now.toString()}`);
  for (const org of await listOrgs()) {
    try {
      // Ticks are hourly: match once on match day, at the first tick from MATCH_HOUR (server TZ),
      // so intro DMs don't go out at midnight.
      if (isMatchDay(org.matchDayOfWeek, now) && now.getHours() >= env().MATCH_HOUR) {
        // Channel cohorts are the only programs; there is no workspace-wide pool.
        const summaries: MatchRunSummary[] = [];
        for (const cohort of await listActiveCohorts(org.workspaceId)) {
          // Unconfigured cohorts are never auto-matched (admins must save Configure Cohort first).
          if (cohort.isConfigured && cohort.matchingMode === "AUTO" && dueToday(cohort.lastMatchRunAt, now)) {
            summaries.push(await runMatching(client, org.workspaceId, { cohortId: cohort.id, now }));
          }
        }
        if (summaries.length) await sendAdminSummary(client, org.workspaceId, summaries);
      }
      const { sent, completed, deferred } = await processCheckins(client, org, now);
      log.info(`Org ${org.workspaceId}: ${sent} check-in(s) sent, ${completed} match(es) completed, ${deferred} waiting for local daytime`);
    } catch (err) {
      log.error(`Tick failed for org ${org.workspaceId}`, err);
    }
  }
}

async function sendAdminSummary(client: WebClient, workspaceId: string, summaries: MatchRunSummary[]) {
  const blocks: KnownBlock[] = [{ type: "header", text: { type: "plain_text", text: "🗓️ Weekly auto-match results" } }];
  for (const s of summaries) blocks.push(...matchSummaryBlocks(s), { type: "divider" });
  for (const admin of await listAdmins(workspaceId)) {
    await dmUser(client, admin.slackUserId, { text: "Weekly auto-match results", blocks: blocks.slice(0, 50) });
  }
}

export function startScheduler(client: WebClient) {
  const { SCHEDULER_CRON, TZ, MATCH_HOUR } = env();
  cron.schedule(SCHEDULER_CRON, () => void runTick(client), { timezone: TZ, name: "mentorship-tick", noOverlap: true });
  log.info(`Scheduler started: "${SCHEDULER_CRON}" (${TZ}); match day runs from ${MATCH_HOUR}:00`);
}
