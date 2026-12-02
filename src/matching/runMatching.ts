import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import { log } from "../lib/log";
import { programEndsAt } from "../lib/time";
import { parseTopics } from "../lib/topics";
import { cohortMemberIds, designatedMentees, designatedMentors, getCohort, markCohortMatchRun } from "../services/cohort.service";
import { createMatch, pairHistory } from "../services/match.service";
import { getOrCreateOrg, markMatchRun } from "../services/orgConfig.service";
import { pairKey, runEngine, type EngineCandidate } from "./engine";
import { launchMatch } from "./launchMatch";

export interface MatchRunSummary {
  scopeName: string;
  created: { matchId: string; mentorName: string; menteeName: string; topics: string[]; delivered: boolean }[];
  unmatchedMentees: string[];
  errors: string[];
}

export interface RunMatchingOptions {
  /** Match only members of this cohort's channel. Omit for the general workspace pool. */
  cohortId?: string;
  now?: Date;
}

// One run per workspace at a time: mentor capacity is shared across all scopes,
// so concurrent runs (button click + cron, or two cohorts) could overbook a mentor.
const running = new Set<string>();

export async function runMatching(client: WebClient, workspaceId: string, opts: RunMatchingOptions = {}): Promise<MatchRunSummary> {
  if (running.has(workspaceId)) {
    return { scopeName: "", created: [], unmatchedMentees: [], errors: ["Another matching run is in progress. Try again in a moment."] };
  }
  running.add(workspaceId);
  try {
    return await doRun(client, workspaceId, opts.cohortId ?? null, opts.now ?? new Date());
  } finally {
    running.delete(workspaceId);
  }
}

async function doRun(client: WebClient, workspaceId: string, cohortId: string | null, now: Date): Promise<MatchRunSummary> {
  const org = await getOrCreateOrg(workspaceId);
  const cohort = cohortId ? await getCohort(cohortId) : null;
  const scopeName = cohort ? `#${cohort.name}` : "General workspace pool";
  const summary: MatchRunSummary = { scopeName, created: [], unmatchedMentees: [], errors: [] };

  if (cohortId && (!cohort || cohort.workspaceId !== workspaceId)) {
    summary.errors.push("Cohort not found.");
    return summary;
  }
  if (cohort && !cohort.isActive) {
    summary.errors.push(`${scopeName} is inactive.`);
    return summary;
  }
  const mode = cohort?.matchingMode ?? org.matchingMode;
  if (mode !== "AUTO") {
    summary.errors.push(`${scopeName} uses ${mode} matching. Use "Create Manual Match" instead.`);
    return summary;
  }

  // Cohort scope: only people currently in the channel (plus seeded demo members).
  let members: Set<string> | null = null;
  if (cohort) {
    try {
      members = await cohortMemberIds(client, cohort);
    } catch (err) {
      summary.errors.push(`Couldn't read members of ${scopeName}: ${(err as Error).message}`);
      return summary;
    }
  }

  const profiles = await prisma.userProfile.findMany({
    where: { workspaceId, ...(members ? { slackUserId: { in: [...members] } } : {}) },
    include: {
      // Mentor capacity is global across all programs…
      mentorMatches: { where: { status: "ACTIVE" }, select: { id: true } },
      // …but a mentee may have one active mentor per scope.
      menteeMatches: { where: { status: "ACTIVE", cohortId }, select: { id: true } },
    },
  });
  const byId = new Map(profiles.map((p) => [p.id, p]));

  // Pre-assigned cohort roles win over the profile role inside this cohort.
  const forcedMentees = new Set(cohort ? designatedMentees(cohort) : []);
  const forcedMentors = new Set(cohort ? designatedMentors(cohort) : []);
  const roleInScope = (p: (typeof profiles)[number]) =>
    forcedMentees.has(p.slackUserId) ? "MENTEE" : forcedMentors.has(p.slackUserId) ? "MENTOR" : p.role;

  const candidates: EngineCandidate[] = profiles.map((p) => ({
    id: p.id,
    role: roleInScope(p),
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
      endsAt: programEndsAt(cohort ?? org, now),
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

  if (cohort) await markCohortMatchRun(cohort.id, now);
  else await markMatchRun(workspaceId, now);
  log.info(`Matching ${scopeName} (${workspaceId}): ${summary.created.length} created, ${summary.unmatchedMentees.length} unmatched`);
  return summary;
}
