import type { WebClient } from "@slack/web-api";
import cron from "node-cron";
import { env } from "../config/env";
import { log } from "../lib/log";
import { isMatchDay, isSameLocalDay } from "../lib/time";
import { runMatching } from "../matching/runMatching";
import { dmUser } from "../services/delivery.service";
import { listOrgs } from "../services/orgConfig.service";
import { listAdmins } from "../services/profile.service";
import { matchSummaryBlocks } from "../slack/blocks/messages";
import { processCheckins } from "./checkins";

/** One scheduler pass: weekly matching on match day, then check-ins for every org. */
export async function runTick(client: WebClient, now = new Date()) {
  log.info(`Scheduler tick @ ${now.toString()}`);
  for (const org of await listOrgs()) {
    try {
      const alreadyRanToday = org.lastMatchRunAt && isSameLocalDay(org.lastMatchRunAt, now);
      if (org.matchingMode === "AUTO" && isMatchDay(org.matchDayOfWeek, now) && !alreadyRanToday) {
        const summary = await runMatching(client, org.workspaceId, now);
        for (const admin of await listAdmins(org.workspaceId)) {
          await dmUser(client, admin.slackUserId, {
            text: "Weekly auto-match results",
            blocks: [{ type: "section", text: { type: "mrkdwn", text: "*🗓️ Weekly auto-match results*" } }, ...matchSummaryBlocks(summary)],
          });
        }
      }
      const { sent, completed } = await processCheckins(client, org, now);
      log.info(`Org ${org.workspaceId}: ${sent} check-in(s) sent, ${completed} match(es) completed`);
    } catch (err) {
      log.error(`Tick failed for org ${org.workspaceId}`, err);
    }
  }
}

export function startScheduler(client: WebClient) {
  const { CRON_SCHEDULE, TZ } = env();
  cron.schedule(CRON_SCHEDULE, () => void runTick(client), { timezone: TZ, name: "mentorship-tick", noOverlap: true });
  log.info(`Scheduler started: "${CRON_SCHEDULE}" (${TZ})`);
}
