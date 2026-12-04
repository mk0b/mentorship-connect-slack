import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import type { MatchingMode, MeetingCadence } from "../generated/prisma/client";
import { parseStringArray } from "../lib/topics";
import { getOrCreateOrg } from "./orgConfig.service";

export type Cohort = NonNullable<Awaited<ReturnType<typeof getCohort>>>;

export function getCohort(id: string) {
  return prisma.cohort.findUnique({ where: { id } });
}

export function getCohortByChannel(channelId: string) {
  return prisma.cohort.findUnique({ where: { channelId } });
}

/** The bot was removed from the channel: stop treating it as a program. */
export function deactivateCohort(id: string) {
  return prisma.cohort.update({ where: { id }, data: { isActive: false } });
}

export function listActiveCohorts(workspaceId: string) {
  return prisma.cohort.findMany({ where: { workspaceId, isActive: true }, orderBy: { createdAt: "asc" } });
}

/** Create (or reactivate) the cohort for a channel, named after the channel. */
export async function upsertCohortForChannel(client: WebClient, workspaceId: string, channelId: string) {
  await getOrCreateOrg(workspaceId);
  let name = channelId;
  try {
    const info = await client.conversations.info({ channel: channelId });
    if (info.channel?.name) name = info.channel.name;
  } catch {
    // Missing channels:read / groups:read; fall back to the id.
  }
  const existing = await prisma.cohort.findUnique({ where: { channelId } });
  if (existing) {
    return prisma.cohort.update({ where: { channelId }, data: { isActive: true } });
  }
  return prisma.cohort.create({ data: { workspaceId, channelId, name } });
}

export function updateCohort(
  id: string,
  data: {
    name: string;
    cycleWeeks: number;
    endDate: Date | null;
    matchingMode: MatchingMode;
    meetingCadence: MeetingCadence;
    isActive: boolean;
    /** True once an admin has saved Configure Cohort; matching refuses unconfigured cohorts. */
    isConfigured: boolean;
    designatedMentorIds: string[];
    designatedMenteeIds: string[];
  },
) {
  return prisma.cohort.update({ where: { id }, data });
}

export function markCohortMatchRun(id: string, at: Date) {
  return prisma.cohort.update({ where: { id }, data: { lastMatchRunAt: at } });
}

export function countActiveMatchesByCohort(workspaceId: string) {
  return prisma.match.groupBy({
    by: ["cohortId"],
    where: { workspaceId, status: "ACTIVE" },
    _count: { _all: true },
  });
}

/** Current channel members (all pages) plus any seeded demo members. */
export async function cohortMemberIds(client: WebClient, cohort: Cohort): Promise<Set<string>> {
  const ids = new Set(parseStringArray(cohort.demoMemberIds));
  let cursor: string | undefined;
  do {
    const res = await client.conversations.members({ channel: cohort.channelId, limit: 200, cursor });
    for (const id of res.members ?? []) ids.add(id);
    cursor = res.response_metadata?.next_cursor || undefined;
  } while (cursor);
  return ids;
}

export function setWelcomeMessageTs(id: string, ts: string) {
  return prisma.cohort.update({ where: { id }, data: { welcomeMessageTs: ts } });
}

// ── Role pre-assignment ──────────────────────────────────────

export const designatedMentors = (c: Cohort) => parseStringArray(c.designatedMentorIds);
export const designatedMentees = (c: Cohort) => parseStringArray(c.designatedMenteeIds);
export const hasDesignations = (c: Cohort) => designatedMentors(c).length + designatedMentees(c).length > 0;

/** Roles a cohort can force on someone via its pre-assignment lists. */
export type LockedRole = "MENTOR" | "MENTEE";

/**
 * The role this cohort's pre-assignment locks this person to, or null if they choose freely.
 * Locks are per cohort: being a designated Mentee here says nothing about other cohorts.
 */
export function designatedRoleIn(cohort: Cohort, slackUserId: string): LockedRole | null {
  if (designatedMentees(cohort).includes(slackUserId)) return "MENTEE";
  if (designatedMentors(cohort).includes(slackUserId)) return "MENTOR";
  return null;
}

/**
 * Active cohorts this person belongs to (their channel membership), for App Home.
 * One paginated users.conversations call instead of one conversations.members call per cohort.
 * With a bot token this lists public channels plus private channels the bot shares, which
 * covers every cohort, since the bot is a member of all of them.
 */
export async function cohortsForUser(client: WebClient, workspaceId: string, slackUserId: string): Promise<Cohort[]> {
  const cohorts = await listActiveCohorts(workspaceId);
  if (!cohorts.length) return [];
  const mine = new Set<string>();
  let cursor: string | undefined;
  do {
    const res = await client.users.conversations({
      user: slackUserId,
      types: "public_channel,private_channel",
      exclude_archived: true,
      limit: 200,
      cursor,
    });
    for (const ch of res.channels ?? []) if (ch.id) mine.add(ch.id);
    cursor = res.response_metadata?.next_cursor || undefined;
  } while (cursor);
  return cohorts.filter((c) => mine.has(c.channelId) || parseStringArray(c.demoMemberIds).includes(slackUserId));
}
