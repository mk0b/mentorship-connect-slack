import type { WebClient } from "@slack/web-api";
import { roleLockFor } from "../services/cohort.service";
import { upsertFromSlack } from "../services/profile.service";
import { buildProfileModal } from "./blocks/profileModal";

/** Shared by /mentor-setup, the Home button and the cohort card button. */
export async function openProfileModal(client: WebClient, triggerId: string, workspaceId: string, slackUserId: string) {
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  const lock = await roleLockFor(workspaceId, slackUserId);
  await client.views.open({ trigger_id: triggerId, view: buildProfileModal(profile, lock) });
}
