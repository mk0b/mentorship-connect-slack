import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { canDeliverToPair, totalWeeks, weekOfCycle } from "../lib/time";
import { CADENCE_WEEKS } from "../lib/cadence";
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

/**
 * Send any due check-in prompts for one org and close out finished matches. Idempotent.
 * Runs every hourly tick, but only talks to a pair during their local daytime (see
 * canDeliverToPair), so prompts land around 10:00 for them rather than at server time.
 */
export async function processCheckins(client: WebClient, org: Org, now: Date) {
  const matches = await activeMatchesForWorkspace(org.workspaceId);
  let sent = 0;
  let completed = 0;
  let deferred = 0;

  for (const match of matches) {
    try {
      const total = totalWeeks(match.startedAt, match.endsAt);
      const week = Math.min(weekOfCycle(match.startedAt, now), total);
      if (week !== match.currentWeek) await setCurrentWeek(match.id, week);

      // Unknown timezones (e.g. demo users) fall back to the server's TZ inside localHour.
      if (!canDeliverToPair(now, match.mentor.timezone, match.mentee.timezone)) {
        deferred++;
        continue;
      }

      if (now.getTime() >= match.endsAt.getTime()) {
        // The cycle is over: close it and invite both partners to wrap up with feedback.
        await completeMatch(match.id);
        await postToMatch(client, match, completedMessage({ matchId: match.id }));
        completed++;
        continue;
      }

      // Check-ins follow the cohort's meeting cadence (weekly / every other week / monthly).
      const due = dueStage({ ...match, checkinFrequencyWeeks: CADENCE_WEEKS[match.cohort.meetingCadence] }, now);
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
  return { sent, completed, deferred };
}
