import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import type { Role } from "../generated/prisma/client";
import { designatedMentees, designatedMentors, designatedRoleIn, type Cohort, type LockedRole } from "./cohort.service";
import { upsertFromSlack } from "./profile.service";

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
