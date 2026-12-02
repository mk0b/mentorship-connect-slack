import { prisma } from "../db/client";
import { addWeeks } from "../lib/time";

const withPeople = { mentor: true, mentee: true, cohort: true } as const;

export type MatchWithPeople = NonNullable<Awaited<ReturnType<typeof getMatch>>>;

export function getMatch(id: string) {
  return prisma.match.findUnique({ where: { id }, include: withPeople });
}

/** ACTIVE matches where the given profile is mentor or mentee. */
export function activeMatchesForProfile(profileId: string) {
  return prisma.match.findMany({
    where: { status: "ACTIVE", OR: [{ mentorId: profileId }, { menteeId: profileId }] },
    include: withPeople,
    orderBy: { startedAt: "desc" },
  });
}

export function activeMatchesForWorkspace(workspaceId: string) {
  return prisma.match.findMany({ where: { workspaceId, status: "ACTIVE" }, include: withPeople });
}

export function countActiveMatches(workspaceId: string) {
  return prisma.match.count({ where: { workspaceId, status: "ACTIVE" } });
}

/** All (mentorId, menteeId) pairs that have ever been matched in this workspace. */
export async function pairHistory(workspaceId: string) {
  return prisma.match.findMany({ where: { workspaceId }, select: { mentorId: true, menteeId: true } });
}

export function createMatch(input: {
  workspaceId: string;
  mentorId: string;
  menteeId: string;
  matchedTopics: string[];
  /** Usually programEndsAt(program, startedAt). */
  endsAt: Date;
  cohortId: string;
  pairingNote?: string | null;
  createdBySlackId?: string | null;
  startedAt?: Date;
}) {
  const startedAt = input.startedAt ?? new Date();
  return prisma.match.create({
    data: {
      workspaceId: input.workspaceId,
      cohortId: input.cohortId,
      mentorId: input.mentorId,
      menteeId: input.menteeId,
      matchedTopics: input.matchedTopics,
      pairingNote: input.pairingNote ?? null,
      createdBySlackId: input.createdBySlackId ?? null,
      startedAt,
      endsAt: input.endsAt,
    },
    include: withPeople,
  });
}

export function setChannel(matchId: string, channelId: string | null) {
  return prisma.match.update({ where: { id: matchId }, data: { channelId } });
}

export function setCurrentWeek(matchId: string, currentWeek: number) {
  return prisma.match.update({ where: { id: matchId }, data: { currentWeek } });
}

/** Close a match. `endedEarlyReason` (admins only) is recorded when it ends before endsAt. */
export function completeMatch(matchId: string, opts: { endedEarlyReason?: string | null } = {}) {
  return prisma.match.update({
    where: { id: matchId },
    data: { status: "COMPLETED", ...(opts.endedEarlyReason ? { endedEarlyReason: opts.endedEarlyReason } : {}) },
  });
}

/** ACTIVE matches in a cohort where this person is mentor or mentee. */
export function activeMatchesForUserInCohort(cohortId: string, slackUserId: string) {
  return prisma.match.findMany({
    where: { cohortId, status: "ACTIVE", OR: [{ mentor: { slackUserId } }, { mentee: { slackUserId } }] },
    include: withPeople,
  });
}

/** Extend the same match by another cycle. */
export async function renewMatch(matchId: string, cycleWeeks: number) {
  const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
  const base = match.endsAt.getTime() > Date.now() ? match.endsAt : new Date();
  return prisma.match.update({
    where: { id: matchId },
    data: { endsAt: addWeeks(base, cycleWeeks), status: "ACTIVE" },
    include: withPeople,
  });
}

export function isParticipant(match: MatchWithPeople, slackUserId: string): boolean {
  return match.mentor.slackUserId === slackUserId || match.mentee.slackUserId === slackUserId;
}

/** Try to claim a check-in slot. Returns false if it was already sent. */
export async function claimCheckin(matchId: string, kind: "KICKOFF" | "CHECKIN" | "MIDPOINT" | "WRAPUP", week: number) {
  const existing = await prisma.checkinLog.findUnique({ where: { matchId_kind_week: { matchId, kind, week } } });
  if (existing) return false;
  await prisma.checkinLog.create({ data: { matchId, kind, week } });
  return true;
}

export function releaseCheckin(matchId: string, kind: "KICKOFF" | "CHECKIN" | "MIDPOINT" | "WRAPUP", week: number) {
  return prisma.checkinLog.deleteMany({ where: { matchId, kind, week } });
}

/** ACTIVE match for this exact mentor/mentee pair, if any. */
export function findActivePair(mentorId: string, menteeId: string) {
  return prisma.match.findFirst({ where: { mentorId, menteeId, status: "ACTIVE" } });
}

/** ACTIVE match where this person is the mentee within the given cohort. */
export function findActiveMenteeMatchInCohort(menteeId: string, cohortId: string) {
  return prisma.match.findFirst({ where: { menteeId, cohortId, status: "ACTIVE" }, include: withPeople });
}

export function setMainGoal(matchId: string, goal: string, bySlackId: string) {
  return prisma.match.update({
    where: { id: matchId },
    data: { mainGoal: goal, mainGoalSetBy: bySlackId, mainGoalSetAt: new Date() },
    include: withPeople,
  });
}

export function countActiveMatchesInCohort(workspaceId: string, cohortId: string) {
  return prisma.match.count({ where: { workspaceId, cohortId, status: "ACTIVE" } });
}

/** Move every ACTIVE match in a cohort to a new end date. Returns the matches that actually changed. */
export async function moveActiveMatchEnds(workspaceId: string, cohortId: string, endsAt: Date) {
  const matches = await prisma.match.findMany({
    where: { workspaceId, cohortId, status: "ACTIVE", NOT: { endsAt } },
    include: withPeople,
  });
  if (matches.length) {
    await prisma.match.updateMany({ where: { id: { in: matches.map((m) => m.id) } }, data: { endsAt } });
  }
  return matches.map((m) => ({ ...m, endsAt }));
}
