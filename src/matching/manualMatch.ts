import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import { programEndsAt } from "../lib/time";
import { parseTopics, sharedTopics } from "../lib/topics";
import { designatedMentees, designatedMentors, getCohort, roleLockFor } from "../services/cohort.service";
import { createMatch, findActiveMenteeMatchInScope, findActivePair } from "../services/match.service";
import { getOrCreateOrg } from "../services/orgConfig.service";
import { upsertFromSlack } from "../services/profile.service";
import { launchMatch } from "./launchMatch";

export interface ManualMatchInput {
  workspaceId: string;
  cohortId: string | null;
  mentorSlackId: string;
  menteeSlackId: string;
  pairingNote: string;
  createdBySlackId: string;
}

export type ManualMatchError = { field: "mentor" | "mentee" | "cohort"; message: string };

/** Checks that can be shown as inline modal errors. Fast enough to run before ack(). */
export async function validateManualMatch(client: WebClient, input: ManualMatchInput): Promise<ManualMatchError | null> {
  if (input.mentorSlackId === input.menteeSlackId) {
    return { field: "mentee", message: "The mentor and mentee must be different people." };
  }
  const [mentorInfo, menteeInfo] = await Promise.all([
    client.users.info({ user: input.mentorSlackId }),
    client.users.info({ user: input.menteeSlackId }),
  ]);
  if (mentorInfo.user?.is_bot || mentorInfo.user?.deleted) return { field: "mentor", message: "Pick a person, not a bot or deactivated account." };
  if (menteeInfo.user?.is_bot || menteeInfo.user?.deleted) return { field: "mentee", message: "Pick a person, not a bot or deactivated account." };

  if (input.cohortId) {
    const cohort = await getCohort(input.cohortId);
    if (!cohort || !cohort.isActive || cohort.workspaceId !== input.workspaceId) {
      return { field: "cohort", message: "That cohort is no longer active." };
    }
    if (designatedMentees(cohort).includes(input.mentorSlackId)) {
      return { field: "mentor", message: `This person is a designated Mentee in ${cohort.name}, so they can't mentor here.` };
    }
    if (designatedMentors(cohort).includes(input.menteeSlackId)) {
      return { field: "mentee", message: `This person is a designated Mentor in ${cohort.name}, so they can't be a mentee here.` };
    }
  }

  const [mentor, mentee] = await Promise.all([
    prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId: input.workspaceId, slackUserId: input.mentorSlackId } } }),
    prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId: input.workspaceId, slackUserId: input.menteeSlackId } } }),
  ]);
  if (mentor && mentee && (await findActivePair(mentor.id, mentee.id))) {
    return { field: "mentee", message: "These two are already in an active mentorship together." };
  }
  if (mentee) {
    const existing = await findActiveMenteeMatchInScope(mentee.id, input.cohortId);
    if (existing) {
      return {
        field: "mentee",
        message: `${mentee.displayName} already has an active mentor (${existing.mentor.displayName}) in this ${input.cohortId ? "cohort" : "pool"}.`,
      };
    }
  }
  return null;
}

/**
 * Create a match chosen by an admin. Profiles are created on the fly for people
 * who haven't set one up. Admins can override capacity and past-pairing rules.
 */
export async function createManualMatch(client: WebClient, input: ManualMatchInput) {
  const org = await getOrCreateOrg(input.workspaceId);
  const cohort = input.cohortId ? await getCohort(input.cohortId) : null;

  const mentor = await ensureProfile(client, input.workspaceId, input.mentorSlackId, "MENTOR");
  const mentee = await ensureProfile(client, input.workspaceId, input.menteeSlackId, "MENTEE");

  const match = await createMatch({
    workspaceId: input.workspaceId,
    cohortId: cohort?.id ?? null,
    mentorId: mentor.id,
    menteeId: mentee.id,
    matchedTopics: sharedTopics(parseTopics(mentor.topics), parseTopics(mentee.topics)),
    endsAt: programEndsAt(cohort ?? org, new Date()),
    pairingNote: input.pairingNote.trim() || null,
    createdBySlackId: input.createdBySlackId,
  });
  const result = await launchMatch(client, match);
  return { match, ...result };
}

/** Get or create a profile. New profiles get the role implied by the manual pairing. */
async function ensureProfile(client: WebClient, workspaceId: string, slackUserId: string, impliedRole: "MENTOR" | "MENTEE") {
  const existing = await prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId, slackUserId } } });
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  if (existing) return profile;
  // A cohort role lock takes precedence over the role implied by this pairing.
  const lock = await roleLockFor(workspaceId, slackUserId);
  return prisma.userProfile.update({ where: { id: profile.id }, data: { role: lock?.role ?? impliedRole } });
}
