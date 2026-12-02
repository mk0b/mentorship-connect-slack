import type { WebClient } from "@slack/web-api";
import { env } from "../config/env";
import { prisma } from "../db/client";
import { getOrCreateOrg } from "./orgConfig.service";

export type Profile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

export function getProfile(workspaceId: string, slackUserId: string) {
  return prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId, slackUserId } } });
}

/**
 * Ensure the org + profile exist and refresh name/admin status from Slack.
 * Admin = existing DB flag OR Slack workspace admin/owner OR listed in ADMIN_SLACK_USER_IDS.
 */
export async function upsertFromSlack(client: WebClient, workspaceId: string, slackUserId: string) {
  await getOrCreateOrg(workspaceId);

  let displayName = slackUserId;
  let slackAdmin = false;
  let timezone: string | undefined;
  try {
    const { user } = await client.users.info({ user: slackUserId });
    displayName = user?.profile?.display_name || user?.real_name || user?.name || slackUserId;
    slackAdmin = Boolean(user?.is_admin || user?.is_owner || user?.is_primary_owner);
    timezone = user?.tz || undefined; // cached for daytime delivery of automated prompts
  } catch {
    // users.info can fail transiently; keep whatever we have.
  }
  const envAdmin = env().ADMIN_SLACK_USER_IDS.includes(slackUserId);

  const existing = await getProfile(workspaceId, slackUserId);
  const isAdmin = Boolean(existing?.isAdmin || slackAdmin || envAdmin);

  return prisma.userProfile.upsert({
    where: { workspaceId_slackUserId: { workspaceId, slackUserId } },
    create: { workspaceId, slackUserId, displayName, isAdmin, timezone },
    update: { displayName, isAdmin, ...(timezone ? { timezone } : {}) }, // keep the last known tz if Slack didn't return one
  });
}

/** Shared profile fields. Role and Active/Paused are per cohort (membership.service). */
export interface ProfileUpdate {
  topics: string[];
  bio: string;
  maxMentees: number;
  /** Mentor toolkit: go-to resources, one per line (null clears it). */
  defaultResources: string | null;
}

export function updateProfile(workspaceId: string, slackUserId: string, data: ProfileUpdate) {
  return prisma.userProfile.update({
    where: { workspaceId_slackUserId: { workspaceId, slackUserId } },
    data,
  });
}

export function listAdmins(workspaceId: string) {
  return prisma.userProfile.findMany({ where: { workspaceId, isAdmin: true, isDemo: false } });
}
