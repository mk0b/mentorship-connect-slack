import type { WebClient } from "@slack/web-api";
import { prisma } from "../db/client";
import { programEndsAt } from "../lib/time";
import { parseTopics, sharedTopics } from "../lib/topics";
import { designatedMentees, designatedMentors, designatedRoleIn, getCohort, type Cohort } from "../services/cohort.service";
import { getMembership, upsertMembership } from "../services/membership.service";
import { createMatch, findActivePair } from "../services/match.service";
import { upsertFromSlack } from "../services/profile.service";
import { launchMatch } from "./launchMatch";

export interface ManualMatchInput {
  workspaceId: string;
  cohortId: string;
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

  const cohort = input.cohortId ? await getCohort(input.cohortId) : null;
  if (!cohort || !cohort.isActive || cohort.workspaceId !== input.workspaceId) {
    return { field: "cohort", message: "Pick an active cohort." };
  }
  if (!cohort.isConfigured) {
    return { field: "cohort", message: `${cohort.name} isn't configured yet. Open Configure Cohort first.` };
  }
  if (designatedMentees(cohort).includes(input.mentorSlackId)) {
    return { field: "mentor", message: `This person is a designated Mentee in ${cohort.name}, so they can't mentor here.` };
  }
  if (designatedMentors(cohort).includes(input.menteeSlackId)) {
    return { field: "mentee", message: `This person is a designated Mentor in ${cohort.name}, so they can't be a mentee here.` };
  }

  // Respect each person's chosen role and Active/Paused in *this* cohort. People with no
  // membership here yet are fine: one is created with the role implied by this pairing.
  const [mentorMembership, menteeMembership] = await Promise.all([
    getMembership(cohort.id, input.mentorSlackId),
    getMembership(cohort.id, input.menteeSlackId),
  ]);
  if (mentorMembership?.role === "MENTEE") {
    return { field: "mentor", message: `This person signed up as a Mentee in ${cohort.name}, so they can't mentor here.` };
  }
  if (mentorMembership && !mentorMembership.isActive) {
    return { field: "mentor", message: `This person has paused their participation in ${cohort.name}.` };
  }
  if (menteeMembership?.role === "MENTOR") {
    return { field: "mentee", message: `This person signed up as a Mentor in ${cohort.name}, so they can't be a mentee here.` };
  }
  if (menteeMembership && !menteeMembership.isActive) {
    return { field: "mentee", message: `This person has paused their participation in ${cohort.name}.` };
  }

  const [mentor, mentee] = await Promise.all([
    prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId: input.workspaceId, slackUserId: input.mentorSlackId } } }),
    prisma.userProfile.findUnique({ where: { workspaceId_slackUserId: { workspaceId: input.workspaceId, slackUserId: input.menteeSlackId } } }),
  ]);
  if (mentor && mentee && (await findActivePair(mentor.id, mentee.id))) {
    return { field: "mentee", message: "These two are already in an active mentorship together." };
  }
  // Capacity (1 active match per role per cohort) is NOT enforced here: admins may deliberately
  // over-assign in an emergency. capacityWarnings() reports it so the override is visible.
  return null;
}

/**
 * Over-capacity notes for a manual match: the pairing is allowed (admin override) but the
 * admin is told when someone would exceed 1 active match per role in this cohort.
 */
export async function capacityWarnings(input: ManualMatchInput): Promise<string[]> {
  const cohort = await getCohort(input.cohortId);
  if (!cohort) return [];
  const [mentorLoad, menteeLoad] = await Promise.all([
    prisma.match.findMany({ where: { cohortId: cohort.id, status: "ACTIVE", mentor: { slackUserId: input.mentorSlackId } }, include: { mentee: true } }),
    prisma.match.findMany({ where: { cohortId: cohort.id, status: "ACTIVE", mentee: { slackUserId: input.menteeSlackId } }, include: { mentor: true } }),
  ]);
  const warnings: string[] = [];
  if (mentorLoad.length) {
    warnings.push(`<@${input.mentorSlackId}> is already mentoring ${mentorLoad.map((m) => m.mentee.displayName).join(", ")} in ${cohort.name}.`);
  }
  if (menteeLoad.length) {
    warnings.push(`<@${input.menteeSlackId}> already has a mentor (${menteeLoad.map((m) => m.mentor.displayName).join(", ")}) in ${cohort.name}.`);
  }
  return warnings;
}

/**
 * Create a match chosen by an admin. Profiles are created on the fly for people
 * who haven't set one up. Admins can override capacity and past-pairing rules.
 */
export async function createManualMatch(client: WebClient, input: ManualMatchInput) {
  const cohort = await getCohort(input.cohortId);
  if (!cohort) throw new Error(`Cohort ${input.cohortId} not found`);

  const mentor = await ensureParticipant(client, cohort, input.mentorSlackId, "MENTOR");
  const mentee = await ensureParticipant(client, cohort, input.menteeSlackId, "MENTEE");

  const match = await createMatch({
    workspaceId: input.workspaceId,
    cohortId: cohort.id,
    mentorId: mentor.id,
    menteeId: mentee.id,
    matchedTopics: sharedTopics(parseTopics(mentor.topics), parseTopics(mentee.topics)),
    endsAt: programEndsAt(cohort, new Date()),
    pairingNote: input.pairingNote.trim() || null,
    createdBySlackId: input.createdBySlackId,
  });
  const result = await launchMatch(client, match);
  return { match, ...result };
}

/**
 * Get or create the person's profile, and their membership in this cohort. A new membership
 * gets the cohort's locked role if they're designated, otherwise the role implied by this
 * pairing. Existing memberships are left as they are (validation already checked them).
 */
async function ensureParticipant(client: WebClient, cohort: Cohort, slackUserId: string, impliedRole: "MENTOR" | "MENTEE") {
  const profile = await upsertFromSlack(client, cohort.workspaceId, slackUserId);
  if (!(await getMembership(cohort.id, slackUserId))) {
    const role = designatedRoleIn(cohort, slackUserId) ?? impliedRole;
    await upsertMembership(cohort.workspaceId, cohort.id, slackUserId, { role, isActive: true });
  }
  return profile;
}
