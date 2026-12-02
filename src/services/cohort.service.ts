import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import type { MatchingMode } from "../generated/prisma/client";
import { parseStringArray } from "../lib/topics";
import { getOrCreateOrg } from "./orgConfig.service";

export type Cohort = NonNullable<Awaited<ReturnType<typeof getCohort>>>;

export function getCohort(id: string) {
  return prisma.cohort.findUnique({ where: { id } });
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
  data: { name: string; cycleWeeks: number; matchingMode: MatchingMode; isActive: boolean },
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
