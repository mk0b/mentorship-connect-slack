import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { cohortsForUser, type Cohort } from "../services/cohort.service";
import { programRowsFor } from "../services/membership.service";
import { upsertFromSlack } from "../services/profile.service";
import { buildProfileModal } from "./blocks/profileModal";

/**
 * Shared by /mentor-setup, the Home button and the cohort card button. Opening from a
 * cohort's channel card passes `focusCohortId` so that program is listed first.
 */
export async function openProfileModal(
  client: WebClient,
  triggerId: string,
  workspaceId: string,
  slackUserId: string,
  focusCohortId?: string,
) {
  const [profile, cohorts] = await Promise.all([
    upsertFromSlack(client, workspaceId, slackUserId),
    cohortsForUser(client, workspaceId, slackUserId).catch((err): Cohort[] => {
      log.warn(`Couldn't list cohort channels for ${slackUserId}`, (err as Error).message);
      return [];
    }),
  ]);
  const programs = await programRowsFor(workspaceId, slackUserId, cohorts);
  await client.views.open({ trigger_id: triggerId, view: buildProfileModal(profile, programs, focusCohortId) });
}
