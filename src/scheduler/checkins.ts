import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { totalWeeks, weekOfCycle } from "../lib/time";
import { postToMatch } from "../services/delivery.service";
import {
  activeMatchesForWorkspace,
  claimCheckin,
  completeMatch,
  releaseCheckin,
  setCurrentWeek,
} from "../services/match.service";
import type { Org } from "../services/orgConfig.service";
import { checkinMessage, completedMessage } from "../slack/blocks/messages";
import { dueStage } from "./stages";

/** Send any due check-in prompts for one org and close out finished matches. Idempotent. */
export async function processCheckins(client: WebClient, org: Org, now: Date) {
  const matches = await activeMatchesForWorkspace(org.workspaceId);
  let sent = 0;
  let completed = 0;

  for (const match of matches) {
    try {
      const total = totalWeeks(match.startedAt, match.endsAt);
      const week = Math.min(weekOfCycle(match.startedAt, now), total);
      if (week !== match.currentWeek) await setCurrentWeek(match.id, week);

      if (now.getTime() >= match.endsAt.getTime()) {
        await completeMatch(match.id);
        await postToMatch(client, match, completedMessage());
        completed++;
        continue;
      }

      const due = dueStage({ ...match, checkinFrequencyWeeks: org.checkinFrequencyWeeks }, now);
      if (!due) continue;
      if (!(await claimCheckin(match.id, due.kind, due.week))) continue; // already sent

      try {
        if (await postToMatch(client, match, checkinMessage(match, due.kind, due.week, total))) sent++;
      } catch (err) {
        await releaseCheckin(match.id, due.kind, due.week); // let the next tick retry
        throw err;
      }
    } catch (err) {
      log.error(`Check-in failed for match ${match.id}`, err);
    }
  }
  return { sent, completed };
}
