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

/** One scheduler pass: weekly auto-matching (general pool + AUTO cohorts) on match day, then check-ins. */
export async function runTick(client: WebClient, now = new Date()) {
  log.info(`Scheduler tick @ ${now.toString()}`);
  for (const org of await listOrgs()) {
    try {
      if (isMatchDay(org.matchDayOfWeek, now)) {
        const summaries: MatchRunSummary[] = [];
        if (org.matchingMode === "AUTO" && dueToday(org.lastMatchRunAt, now)) {
          summaries.push(await runMatching(client, org.workspaceId, { now }));
        }
        for (const cohort of await listActiveCohorts(org.workspaceId)) {
          if (cohort.matchingMode === "AUTO" && dueToday(cohort.lastMatchRunAt, now)) {
            summaries.push(await runMatching(client, org.workspaceId, { cohortId: cohort.id, now }));
          }
        }
        if (summaries.length) await sendAdminSummary(client, org.workspaceId, summaries);
      }
      const { sent, completed } = await processCheckins(client, org, now);
      log.info(`Org ${org.workspaceId}: ${sent} check-in(s) sent, ${completed} match(es) completed`);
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
  const { CRON_SCHEDULE, TZ } = env();
  cron.schedule(CRON_SCHEDULE, () => void runTick(client), { timezone: TZ, name: "mentorship-tick", noOverlap: true });
  log.info(`Scheduler started: "${CRON_SCHEDULE}" (${TZ})`);
}
