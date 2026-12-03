import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import type { Role } from "../generated/prisma/client";
import { env } from "../config/env";
import { log } from "../lib/log";
import { cohortMemberIds, designatedMentees, designatedMentors, designatedRoleIn, type Cohort, type LockedRole } from "./cohort.service";
import { isNonHuman, slackUserFields, upsertFromSlack } from "./profile.service";

/**
 * Per-cohort participation. Role and Active/Paused live here, not on UserProfile, so a person
 * can be a locked Mentee in an internship cohort and freely choose Both in an open one.
 */
export type Membership = NonNullable<Awaited<ReturnType<typeof getMembership>>>;

export function getMembership(cohortId: string, slackUserId: string) {
  return prisma.cohortMembership.findUnique({ where: { cohortId_slackUserId: { cohortId, slackUserId } } });
}

export function membershipsForUser(workspaceId: string, slackUserId: string) {
  return prisma.cohortMembership.findMany({ where: { workspaceId, slackUserId } });
}

export function upsertMembership(
  workspaceId: string,
  cohortId: string,
  slackUserId: string,
  data: { role: Role; isActive: boolean },
) {
  return prisma.cohortMembership.upsert({
    where: { cohortId_slackUserId: { cohortId, slackUserId } },
    create: { workspaceId, cohortId, slackUserId, ...data },
    update: data,
  });
}

/**
 * Make sure everyone on a cohort's designated lists has a membership with the locked role.
 * Creates missing profiles from Slack. Designated people are always active, since the program
 * team controls their participation. People removed from a list keep their last role, now unlocked.
 */
export async function syncDesignatedMemberships(client: WebClient, cohort: Cohort) {
  const designated: [string, LockedRole][] = [
    ...designatedMentees(cohort).map((id) => [id, "MENTEE"] as [string, LockedRole]),
    ...designatedMentors(cohort).map((id) => [id, "MENTOR"] as [string, LockedRole]),
  ];
  for (const [slackUserId, role] of designated) {
    const existing = await prisma.userProfile.findUnique({
      where: { workspaceId_slackUserId: { workspaceId: cohort.workspaceId, slackUserId } },
    });
    if (!existing) {
      if (slackUserId.startsWith("UDEMO")) continue; // seeded demo ids can't be looked up in Slack
      await upsertFromSlack(client, cohort.workspaceId, slackUserId);
    }
    await upsertMembership(cohort.workspaceId, cohort.id, slackUserId, { role, isActive: true });
  }
}

/** One row per cohort a person is in: their membership there (if set up) and any role lock. */
export interface ProgramRow {
  cohort: Cohort;
  membership: Membership | null;
  lockedRole: LockedRole | null;
}

export async function programRowsFor(workspaceId: string, slackUserId: string, cohorts: Cohort[]): Promise<ProgramRow[]> {
  const memberships = await membershipsForUser(workspaceId, slackUserId);
  const byCohort = new Map(memberships.map((m) => [m.cohortId, m]));
  return cohorts.map((cohort) => ({
    cohort,
    membership: byCohort.get(cohort.id) ?? null,
    lockedRole: designatedRoleIn(cohort, slackUserId),
  }));
}

/** Effective role in a cohort: a designation wins over whatever the membership says. */
export const effectiveRole = (row: Pick<ProgramRow, "membership" | "lockedRole">): Role | null =>
  row.lockedRole ?? row.membership?.role ?? null;

/** Active members per cohort, for the admin dashboard. */
export function countActiveMembersByCohort(workspaceId: string) {
  return prisma.cohortMembership.groupBy({ by: ["cohortId"], where: { workspaceId, isActive: true }, _count: { _all: true } });
}

/** Distinct people with at least one active membership. */
export async function countActiveMembers(workspaceId: string) {
  const rows = await prisma.cohortMembership.groupBy({ by: ["slackUserId"], where: { workspaceId, isActive: true } });
  return rows.length;
}

/**
 * Slack users found to be bots/apps/deleted. They never get a profile, so without this every
 * sync would call users.info for them again. Process-lifetime cache; a restart re-checks them.
 */
const knownNonHumans = new Set<string>();

export interface SyncResult {
  channelMembers: number;
  profilesCreated: number;
  membershipsCreated: number;
  skippedNonHumans: number;
}

/**
 * Make every human in a cohort's channel a participant without anyone having to click
 * "Set Up My Profile" first:
 *  - Missing UserProfile → created from Slack (name, timezone, admin flag) with no topics and
 *    `needsSetup: true`, so App Home invites them to personalize it.
 *  - Missing CohortMembership → created: the designated role if they're on a designation list,
 *    otherwise BOTH, active.
 *  - Designated people's existing memberships are brought in line with their lock.
 * Existing memberships are never changed otherwise (people keep the role and pause state they chose).
 *
 * Only people without a profile cost a users.info call (to skip bots/deleted users and fetch
 * name + tz); existing profiles already refresh those whenever the person opens App Home.
 * `memberIds` lets callers that already listed the channel skip a second conversations.members.
 */
export async function syncCohortMembers(
  client: WebClient,
  cohort: Cohort,
  opts: { memberIds?: Iterable<string> } = {},
): Promise<SyncResult> {
  const workspaceId = cohort.workspaceId;
  const memberIds = [...(opts.memberIds ?? (await cohortMemberIds(client, cohort)))];
  const result: SyncResult = { channelMembers: memberIds.length, profilesCreated: 0, membershipsCreated: 0, skippedNonHumans: 0 };

  const [profiles, memberships] = await Promise.all([
    prisma.userProfile.findMany({ where: { workspaceId, slackUserId: { in: memberIds } }, select: { slackUserId: true } }),
    prisma.cohortMembership.findMany({ where: { cohortId: cohort.id, slackUserId: { in: memberIds } }, select: { slackUserId: true } }),
  ]);
  const hasProfile = new Set(profiles.map((p) => p.slackUserId));
  const hasMembership = new Set(memberships.map((m) => m.slackUserId));
  const envAdmins = new Set(env().ADMIN_SLACK_USER_IDS);

  for (const slackUserId of memberIds) {
    if (!hasProfile.has(slackUserId)) {
      if (slackUserId.startsWith("UDEMO")) continue; // seeded demo ids aren't real Slack users
      if (knownNonHumans.has(slackUserId)) {
        result.skippedNonHumans++;
        continue;
      }
      let user;
      try {
        user = (await client.users.info({ user: slackUserId })).user;
      } catch (err) {
        log.warn(`syncCohortMembers: users.info failed for ${slackUserId}`, (err as Error).message);
        continue;
      }
      if (!user || isNonHuman(user)) {
        if (user) knownNonHumans.add(slackUserId);
        result.skippedNonHumans++;
        continue;
      }
      const { displayName, slackAdmin, timezone } = slackUserFields(user);
      await prisma.userProfile.upsert({
        where: { workspaceId_slackUserId: { workspaceId, slackUserId } },
        create: { workspaceId, slackUserId, displayName, timezone, isAdmin: slackAdmin || envAdmins.has(slackUserId), needsSetup: true },
        update: {}, // created concurrently (e.g. they opened App Home just now): keep theirs
      });
      hasProfile.add(slackUserId);
      result.profilesCreated++;
    }
    if (!hasMembership.has(slackUserId)) {
      const role = designatedRoleIn(cohort, slackUserId) ?? "BOTH";
      await upsertMembership(workspaceId, cohort.id, slackUserId, { role, isActive: true });
      hasMembership.add(slackUserId);
      result.membershipsCreated++;
    }
  }

  // Role locks also apply to people who already had a membership (or aren't in the channel yet).
  await syncDesignatedMemberships(client, cohort);
  log.info(
    `Synced ${cohort.name}: ${result.channelMembers} channel members, ${result.profilesCreated} profile(s) and ${result.membershipsCreated} membership(s) created, ${result.skippedNonHumans} bot/deleted skipped`,
  );
  return result;
}
