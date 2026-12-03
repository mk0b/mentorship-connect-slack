import type { WebClient } from "@slack/web-api";
import { env } from "../config/env";
import { prisma } from "../db/client";
import { getOrCreateOrg } from "./orgConfig.service";

export type Profile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

export interface SlackUserFields {
  displayName: string;
  slackAdmin: boolean;
  /** IANA tz, cached for daytime delivery of automated prompts. */
  timezone?: string;
}

/** The bits of a Slack users.info user we cache on a profile. */
export function slackUserFields(user: {
  id?: string;
  name?: string;
  real_name?: string;
  tz?: string;
  is_admin?: boolean;
  is_owner?: boolean;
  is_primary_owner?: boolean;
  profile?: { display_name?: string };
}): SlackUserFields {
  return {
    displayName: user.profile?.display_name || user.real_name || user.name || user.id || "Unknown",
    slackAdmin: Boolean(user.is_admin || user.is_owner || user.is_primary_owner),
    timezone: user.tz || undefined,
  };
}

/** True for anyone who isn't a real, current person: bots, apps, Slackbot, deactivated accounts. */
export const isNonHuman = (user: { id?: string; is_bot?: boolean; is_app_user?: boolean; deleted?: boolean }) =>
  Boolean(user.is_bot || user.is_app_user || user.deleted || user.id === "USLACKBOT");

export function getProfile(workspaceId: string, slackUserId: string) {
  return prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId, slackUserId } } });
}

/**
 * Ensure the org + profile exist and refresh name/admin status from Slack.
 * Admin = existing DB flag OR Slack workspace admin/owner OR listed in ADMIN_SLACK_USER_IDS.
 */
export async function upsertFromSlack(client: WebClient, workspaceId: string, slackUserId: string) {
  await getOrCreateOrg(workspaceId);

  let fields: SlackUserFields = { displayName: slackUserId, slackAdmin: false };
  try {
    const { user } = await client.users.info({ user: slackUserId });
    if (user) fields = slackUserFields(user);
  } catch {
    // users.info can fail transiently; keep whatever we have.
  }
  const { displayName, slackAdmin, timezone } = fields;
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

/** Saving the profile form counts as personalizing it, so the "needs setup" banner goes away. */
export function updateProfile(workspaceId: string, slackUserId: string, data: ProfileUpdate) {
  return prisma.userProfile.update({
    where: { workspaceId_slackUserId: { workspaceId, slackUserId } },
    data: { ...data, needsSetup: false },
  });
}

export function listAdmins(workspaceId: string) {
  return prisma.userProfile.findMany({ where: { workspaceId, isAdmin: true, isDemo: false } });
}
