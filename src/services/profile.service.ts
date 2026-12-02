import type { WebClient } from "@slack/web-api";
import { env } from "../config/env";
import { prisma } from "../db/client";
import type { Role } from "../generated/prisma/client";
import { roleLockFor } from "./cohort.service";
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
  try {
    const { user } = await client.users.info({ user: slackUserId });
    displayName = user?.profile?.display_name || user?.real_name || user?.name || slackUserId;
    slackAdmin = Boolean(user?.is_admin || user?.is_owner || user?.is_primary_owner);
  } catch {
    // users.info can fail transiently; keep whatever we have.
  }
  const envAdmin = env().ADMIN_SLACK_USER_IDS.includes(slackUserId);

  const existing = await getProfile(workspaceId, slackUserId);
  const isAdmin = Boolean(existing?.isAdmin || slackAdmin || envAdmin);

  // Cohort role pre-assignment always wins over a self-selected role.
  const lock = await roleLockFor(workspaceId, slackUserId);
  const role = lock ? { role: lock.role } : {};

  return prisma.userProfile.upsert({
    where: { workspaceId_slackUserId: { workspaceId, slackUserId } },
    create: { workspaceId, slackUserId, displayName, isAdmin, ...role },
    update: { displayName, isAdmin, ...role },
  });
}

export interface ProfileUpdate {
  role: Role;
  topics: string[];
  bio: string;
  maxMentees: number;
  isActive: boolean;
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

export function countActiveProfiles(workspaceId: string) {
  return prisma.userProfile.count({ where: { workspaceId, isActive: true } });
}
