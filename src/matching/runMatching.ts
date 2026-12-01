import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import { log } from "../lib/log";
import { parseTopics } from "../lib/topics";
import { openMatchConversation, postToMatch } from "../services/delivery.service";
import { claimCheckin, createMatch, pairHistory, setChannel } from "../services/match.service";
import { getOrCreateOrg, markMatchRun } from "../services/orgConfig.service";
import { welcomeMessage } from "../slack/blocks/messages";
import { pairKey, runEngine, type EngineCandidate } from "./engine";

export interface MatchRunSummary {
  created: { matchId: string; mentorName: string; menteeName: string; topics: string[]; delivered: boolean }[];
  unmatchedMentees: string[];
  errors: string[];
}

// Simple in-process lock so a button click and the cron tick can't overlap.
const running = new Set<string>();

export async function runMatching(client: WebClient, workspaceId: string, now = new Date()): Promise<MatchRunSummary> {
  if (running.has(workspaceId)) {
    return { created: [], unmatchedMentees: [], errors: ["A matching run is already in progress."] };
  }
  running.add(workspaceId);
  try {
    return await doRun(client, workspaceId, now);
  } finally {
    running.delete(workspaceId);
  }
}

async function doRun(client: WebClient, workspaceId: string, now: Date): Promise<MatchRunSummary> {
  const org = await getOrCreateOrg(workspaceId);
  const summary: MatchRunSummary = { created: [], unmatchedMentees: [], errors: [] };

  if (org.matchingMode !== "AUTO") {
    summary.errors.push("Matching mode is not AUTO; skipping.");
    return summary;
  }

  const profiles = await prisma.userProfile.findMany({
    where: { workspaceId },
    include: {
      mentorMatches: { where: { status: "ACTIVE" }, select: { id: true } },
      menteeMatches: { where: { status: "ACTIVE" }, select: { id: true } },
    },
  });
  const byId = new Map(profiles.map((p) => [p.id, p]));

  const candidates: EngineCandidate[] = profiles.map((p) => ({
    id: p.id,
    role: p.role,
    topics: parseTopics(p.topics),
    maxMentees: p.maxMentees,
    isActive: p.isActive,
    activeMenteeCount: p.mentorMatches.length,
    hasActiveMentor: p.menteeMatches.length > 0,
  }));
  const history = new Set((await pairHistory(workspaceId)).map((h) => pairKey(h.mentorId, h.menteeId)));

  const result = runEngine(candidates, history);
  summary.unmatchedMentees = result.unmatchedMenteeIds.map((id) => byId.get(id)?.displayName ?? id);

  for (const pair of result.pairs) {
    const match = await createMatch({
      workspaceId,
      mentorId: pair.mentorId,
      menteeId: pair.menteeId,
      matchedTopics: pair.sharedTopics,
      cycleWeeks: org.cycleWeeks,
      startedAt: now,
    });
    let delivered = false;
    try {
      const { channelId, demoPartnerName } = await openMatchConversation(client, match);
      if (channelId) {
        await setChannel(match.id, channelId);
        await claimCheckin(match.id, "KICKOFF", 1);
        delivered = await postToMatch(client, { id: match.id, channelId }, welcomeMessage(match, { demoPartnerName }));
      }
    } catch (err) {
      log.error(`Failed to open/post for match ${match.id}`, err);
      summary.errors.push(`${match.mentor.displayName} ↔ ${match.mentee.displayName}: ${(err as Error).message}`);
    }
    summary.created.push({
      matchId: match.id,
      mentorName: match.mentor.displayName,
      menteeName: match.mentee.displayName,
      topics: pair.sharedTopics,
      delivered,
    });
  }

  await markMatchRun(workspaceId, now);
  log.info(`Matching for ${workspaceId}: ${summary.created.length} created, ${summary.unmatchedMentees.length} unmatched`);
  return summary;
}
