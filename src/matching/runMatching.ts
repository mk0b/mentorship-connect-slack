import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import { log } from "../lib/log";
import { programEndsAt } from "../lib/time";
import { parseTopics } from "../lib/topics";
import { cohortMemberIds, designatedMentees, designatedMentors, getCohort, markCohortMatchRun } from "../services/cohort.service";
import { createMatch, pairHistory } from "../services/match.service";
import { pairKey, runEngine, type EngineCandidate } from "./engine";
import { launchMatch } from "./launchMatch";

export interface MatchRunSummary {
  scopeName: string;
  created: { matchId: string; mentorName: string; menteeName: string; topics: string[]; delivered: boolean }[];
  unmatchedMentees: string[];
  errors: string[];
}

export interface RunMatchingOptions {
  /** The channel cohort to match. Every program is a cohort; there is no workspace-wide pool. */
  cohortId: string;
  now?: Date;
}

// One run per workspace at a time: mentor capacity is shared across cohorts,
// so concurrent runs (button click + cron, or two cohorts) could overbook a mentor.
const running = new Set<string>();

export async function runMatching(client: WebClient, workspaceId: string, opts: RunMatchingOptions): Promise<MatchRunSummary> {
  if (running.has(workspaceId)) {
    return { scopeName: "", created: [], unmatchedMentees: [], errors: ["Another matching run is in progress. Try again in a moment."] };
  }
  running.add(workspaceId);
  try {
    return await doRun(client, workspaceId, opts.cohortId, opts.now ?? new Date());
  } finally {
    running.delete(workspaceId);
  }
}

async function doRun(client: WebClient, workspaceId: string, cohortId: string, now: Date): Promise<MatchRunSummary> {
  const cohort = await getCohort(cohortId);
  const summary: MatchRunSummary = { scopeName: cohort?.name ?? "Unknown cohort", created: [], unmatchedMentees: [], errors: [] };

  if (!cohort || cohort.workspaceId !== workspaceId) {
    summary.errors.push("Cohort not found.");
    return summary;
  }
  if (!cohort.isActive) {
    summary.errors.push(`${cohort.name} is inactive.`);
    return summary;
  }
  if (cohort.matchingMode !== "AUTO") {
    summary.errors.push(`${cohort.name} uses ${cohort.matchingMode} matching. Use "Create Manual Match" instead.`);
    return summary;
  }

  // Only people currently in the cohort's channel (plus seeded demo members).
  let members: Set<string>;
  try {
    members = await cohortMemberIds(client, cohort);
  } catch (err) {
    summary.errors.push(`Couldn't read members of ${cohort.name}: ${(err as Error).message}`);
    return summary;
  }

  const profiles = await prisma.userProfile.findMany({
    where: { workspaceId, slackUserId: { in: [...members] } },
    include: {
      // Mentor capacity is shared across all cohorts…
      mentorMatches: { where: { status: "ACTIVE" }, select: { id: true } },
      // …but a mentee may have one active mentor per cohort.
      menteeMatches: { where: { status: "ACTIVE", cohortId }, select: { id: true } },
    },
  });
  const byId = new Map(profiles.map((p) => [p.id, p]));

  // Pre-assigned cohort roles win over the profile role inside this cohort.
  const forcedMentees = new Set(designatedMentees(cohort));
  const forcedMentors = new Set(designatedMentors(cohort));
  const roleInCohort = (p: (typeof profiles)[number]) =>
    forcedMentees.has(p.slackUserId) ? "MENTEE" : forcedMentors.has(p.slackUserId) ? "MENTOR" : p.role;

  const candidates: EngineCandidate[] = profiles.map((p) => ({
    id: p.id,
    role: roleInCohort(p),
    topics: parseTopics(p.topics),
    maxMentees: p.maxMentees,
    isActive: p.isActive,
    activeMenteeCount: p.mentorMatches.length,
    hasActiveMentor: p.menteeMatches.length > 0,
  }));
  // No repeat pairs anywhere in the workspace.
  const history = new Set((await pairHistory(workspaceId)).map((h) => pairKey(h.mentorId, h.menteeId)));

  const result = runEngine(candidates, history);
  summary.unmatchedMentees = result.unmatchedMenteeIds.map((id) => byId.get(id)?.displayName ?? id);

  for (const pair of result.pairs) {
    const match = await createMatch({
      workspaceId,
      cohortId,
      mentorId: pair.mentorId,
      menteeId: pair.menteeId,
      matchedTopics: pair.sharedTopics,
      endsAt: programEndsAt(cohort, now),
      startedAt: now,
    });
    const { delivered, error } = await launchMatch(client, match);
    if (error) summary.errors.push(`${match.mentor.displayName} ↔ ${match.mentee.displayName}: ${error}`);
    summary.created.push({
      matchId: match.id,
      mentorName: match.mentor.displayName,
      menteeName: match.mentee.displayName,
      topics: pair.sharedTopics,
      delivered,
    });
  }

  await markCohortMatchRun(cohort.id, now);
  log.info(`Matching ${cohort.name} (${workspaceId}): ${summary.created.length} created, ${summary.unmatchedMentees.length} unmatched`);
  return summary;
}
