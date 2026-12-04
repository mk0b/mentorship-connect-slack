import type { App } from "@slack/bolt";
import { isKnownTopic } from "../../config/topics";
import type { Role } from "../../generated/prisma/client";
import { postToMatch } from "../../services/delivery.service";
import { completeMatch, getMatch, isParticipant, moveActiveMatchEnds, setMainGoal } from "../../services/match.service";
import { endOfLocalDay } from "../../lib/time";
import { APPLY_END_VALUE, buildSettingsSavedView, DURATION, parseCohortModalMeta, parseDurationType } from "../blocks/cohortModal";
import { createNote } from "../../services/notes.service";
import { capacityWarnings, createManualMatch, validateManualMatch } from "../../matching/manualMatch";
import { designatedRoleIn, getCohort, updateCohort } from "../../services/cohort.service";
import { syncCohortMembers, upsertMembership } from "../../services/membership.service";
import { log } from "../../lib/log";
import { parseCadence } from "../../lib/cadence";
import type { ProfileModalMeta } from "../blocks/profileModal";
import { getProfile, updateProfile } from "../../services/profile.service";
import { completedMessage, endDateChangedMessage, goalUpdatedMessage, kudosMessage, matchResultModal, noteCardMessage } from "../blocks/messages";
import { runMatching } from "../../matching/runMatching";
import { isEndingEarly, PAUSE_VALUE } from "../blocks/wrapUpModal";
import { upsertFeedback } from "../../services/feedback.service";
import { prisma } from "../../db/client";
import { refreshCohortCard } from "../cohortCard";
import { parseStringArray } from "../../lib/topics";
import { ATTACH_DEFAULTS_VALUE, type NoteModalMeta } from "../blocks/noteModal";
import { mergeResources } from "../../lib/resources";
import { IDS, roleBlockId, statusBlockId } from "../ids";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

const ROLES: Role[] = ["MENTOR", "MENTEE", "BOTH"];

export function registerViews(app: App) {
  // Set Up My Profile: shared fields go on UserProfile; role + Active/Paused go on the
  // membership for each cohort shown in the modal (private_metadata lists them).
  app.view(IDS.views.profile, async ({ ack, view, body, client, context }) => {
    const P = IDS.profile;
    const v = view.state.values;
    const workspaceId = teamIdOf(context, body);
    const slackUserId = body.user.id;
    const meta = JSON.parse(view.private_metadata || "{}") as Partial<ProfileModalMeta>;

    const topics = (v[P.topics]?.[P.topics]?.selected_options ?? []).map((o) => o.value).filter(isKnownTopic);
    const bio = (v[P.bio]?.[P.bio]?.value ?? "").trim();
    const defaultResources = mergeResources(v[P.defaultResources]?.[P.defaultResources]?.value) || null; // tidy: one per line, no dupes

    const errors: Record<string, string> = {};
    if (topics.length === 0) errors[P.topics] = "Pick at least one topic so we can find a good match.";

    // Per-cohort choices. Locks are re-checked against the cohort's current designations
    // here, so a stale or tampered form can't pick a role the program team locked.
    const updates: { cohortId: string; role: Role; isActive: boolean }[] = [];
    for (const cohortId of meta.cohortIds ?? []) {
      const cohort = await getCohort(cohortId);
      if (!cohort || !cohort.isActive || cohort.workspaceId !== workspaceId) continue;
      const locked = designatedRoleIn(cohort, slackUserId);
      if (locked) {
        updates.push({ cohortId, role: locked, isActive: true });
        continue;
      }
      const role = v[roleBlockId(cohortId)]?.[P.role]?.selected_option?.value as Role | undefined;
      if (!role || !ROLES.includes(role)) {
        if (v[roleBlockId(cohortId)]) errors[roleBlockId(cohortId)] = `Pick your role in ${cohort.name}.`;
        continue; // the input wasn't in this form (e.g. the cohort was locked when it opened)
      }
      const isActive = v[statusBlockId(cohortId)]?.[P.status]?.selected_option?.value !== "paused";
      updates.push({ cohortId, role, isActive });
    }

    if (Object.keys(errors).length) {
      await ack({ response_action: "errors", errors });
      return;
    }
    await ack();

    await updateProfile(workspaceId, slackUserId, { topics, bio, defaultResources });
    for (const u of updates) await upsertMembership(workspaceId, u.cohortId, slackUserId, { role: u.role, isActive: u.isActive });
    await publishHome(client, workspaceId, slackUserId);
  });

  app.view(IDS.views.note, async ({ ack, view, body, client, context }) => {
    const N = IDS.note;
    const v = view.state.values;
    const meta = JSON.parse(view.private_metadata || "{}") as NoteModalMeta;
    const matchId = meta.matchId ?? v[N.match]?.[N.match]?.selected_option?.value;
    const agendaTopics = (v[N.agenda]?.[N.agenda]?.value ?? "").trim();
    const takeaways = (v[N.takeaways]?.[N.takeaways]?.value ?? "").trim();
    const actionItems = (v[N.actions]?.[N.actions]?.value ?? "").trim();
    // Typed resources, plus the author's saved toolkit if they ticked "Attach my saved resources".
    const attachSaved = (v[N.attachDefaults]?.[N.attachDefaults]?.selected_options ?? []).some((o) => o.value === ATTACH_DEFAULTS_VALUE);
    const saved = attachSaved ? (await getProfile(teamIdOf(context, body), body.user.id))?.defaultResources : null;
    const resources = mergeResources(v[N.resources]?.[N.resources]?.value, saved) || null;

    if (!agendaTopics && !takeaways && !actionItems && !resources) {
      await ack({ response_action: "errors", errors: { [N.agenda]: "Fill in at least one section before saving." } });
      return;
    }
    const match = matchId ? await getMatch(matchId) : null;
    if (!match || !isParticipant(match, body.user.id)) {
      await ack({
        response_action: "errors",
        errors: meta.matchId ? { [N.agenda]: "This mentorship is no longer available." } : { [N.match]: "Pick a mentorship." },
      });
      return;
    }
    await ack();

    const note = await createNote({ matchId: match.id, authorSlackId: body.user.id, agendaTopics, takeaways, actionItems, resources });
    await postToMatch(client, match, noteCardMessage(note, match.id));
  });
}

/**
 * Wrap-up + two-tier feedback. If the match is still ACTIVE, submitting completes it (with
 * an admin-only early-exit reason when it ends before endsAt). Either way the feedback is
 * upserted. The shared note is posted as kudos in the group DM; the private feedback is
 * stored for admins only; and the author can pause themselves in this cohort for next round.
 */
export function registerWrapUpView(app: App) {
  app.view(IDS.views.wrapUp, async ({ ack, view, body, client, context }) => {
    const W = IDS.wrap;
    const v = view.state.values;
    const slackUserId = body.user.id;
    const rating = Number(v[W.rating]?.[W.rating]?.selected_option?.value);
    const kudos = (v[W.kudos]?.[W.kudos]?.value ?? "").trim() || null;
    const privateFeedback = (v[W.privateFeedback]?.[W.privateFeedback]?.value ?? "").trim() || null;
    const earlyReason = (v[W.earlyReason]?.[W.earlyReason]?.value ?? "").trim() || null;
    const pause = (v[W.pause]?.[W.pause]?.selected_options ?? []).some((o) => o.value === PAUSE_VALUE);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      await ack({ response_action: "errors", errors: { [W.rating]: "Pick a rating from 1 to 5." } });
      return;
    }
    const match = await getMatch(view.private_metadata);
    if (!match || !isParticipant(match, slackUserId) || (match.status !== "ACTIVE" && match.status !== "COMPLETED")) {
      await ack({ response_action: "errors", errors: { [W.rating]: "This mentorship is no longer available." } });
      return;
    }
    await ack();

    const workspaceId = teamIdOf(context, body);
    const wasActive = match.status === "ACTIVE";
    if (wasActive) {
      await completeMatch(match.id, { endedEarlyReason: isEndingEarly(match) ? earlyReason : null });
    }
    const iAmMentor = match.mentor.slackUserId === slackUserId;
    await upsertFeedback({
      matchId: match.id,
      cohortId: match.cohortId,
      authorSlackId: slackUserId,
      authorRole: iAmMentor ? "MENTOR" : "MENTEE",
      rating,
      sharedPartnerNote: kudos,
      privateAdminFeedback: privateFeedback, // admins only. Never posted anywhere.
    });

    if (wasActive) await postToMatch(client, match, completedMessage({ matchId: match.id, bySlackId: slackUserId }));
    if (kudos) await postToMatch(client, match, kudosMessage(slackUserId, iAmMentor ? match.mentee : match.mentor, kudos));
    if (pause) {
      await prisma.cohortMembership.updateMany({ where: { cohortId: match.cohortId, slackUserId }, data: { isActive: false } });
    }
    for (const person of [match.mentor, match.mentee]) {
      if (!person.isDemo) await publishHome(client, workspaceId, person.slackUserId).catch(() => undefined);
    }
  });
}

export function registerAdminViews(app: App) {
  // Configure Cohort (private_metadata = CohortModalMeta JSON). Every program is a channel cohort.
  app.view(IDS.views.cohort, async ({ ack, view, body, client, context }) => {
    const C = IDS.cohort;
    const v = view.state.values;
    const workspaceId = teamIdOf(context, body);
    const meta = parseCohortModalMeta(view.private_metadata);
    const mode = v[C.mode]?.[C.mode]?.selected_option?.value;
    const matchingMode = mode === "MANUAL" ? "MANUAL" : "AUTO";
    const meetingCadence = parseCadence(v[C.cadence]?.[C.cadence]?.selected_option?.value);
    const name = (v[C.name]?.[C.name]?.value ?? "").trim().replace(/^#/, "");
    const menteeIds = v[C.mentees]?.[C.mentees]?.selected_users ?? [];
    const mentorIds = v[C.mentors]?.[C.mentors]?.selected_users ?? [];

    // Only the input for the selected duration type is in the view, so only read that one.
    const durationType = parseDurationType(v[C.durationType]?.[C.durationType]?.selected_option?.value);
    const usesWeeks = durationType === DURATION.WEEKS;
    const weeksInput = usesWeeks ? Number(v[C.cycleWeeks]?.[C.cycleWeeks]?.value ?? 0) : null;
    const pickedDate = usesWeeks ? null : (v[C.endDate]?.[C.endDate]?.selected_date ?? null); // "YYYY-MM-DD"
    const endDate = pickedDate ? endOfLocalDay(pickedDate) : null;
    const applyToActive =
      !usesWeeks && (v[C.applyEnd]?.[C.applyEnd]?.selected_options ?? []).some((o) => o.value === APPLY_END_VALUE);

    // Error keys must be blocks that are actually in the view.
    const errors: Record<string, string> = {};
    if (usesWeeks && (!Number.isInteger(weeksInput) || weeksInput! < 1 || weeksInput! > 52)) {
      errors[C.cycleWeeks] = "Enter a number of weeks from 1 to 52.";
    }
    if (!usesWeeks && !pickedDate) errors[C.endDate] = "Pick an end date, or switch to “Cycle length (weeks)”.";
    else if (endDate && endDate.getTime() <= Date.now()) errors[C.endDate] = "The end date must be in the future.";
    if (!name) errors[C.name] = "Give the cohort a name.";
    const inBoth = menteeIds.filter((id) => mentorIds.includes(id));
    if (inBoth.length) errors[C.mentors] = `${inBoth.map((id) => `<@${id}>`).join(", ")} can't be both a designated mentee and mentor.`;
    if (Object.keys(errors).length) {
      await ack({ response_action: "errors", errors });
      return;
    }

    const profile = await getProfile(workspaceId, body.user.id);
    if (!profile?.isAdmin) {
      await ack({ response_action: "errors", errors: { [C.name]: "Only Mentorship Connect admins can change these settings." } });
      return;
    }

    // Save first (fast DB writes), then swap the form for a "Saved" view with next actions,
    // then do the slower Slack work (notices, card refresh, Home refresh) after acking.
    const existing = await getCohort(meta.cohortId);
    if (!existing || existing.workspaceId !== workspaceId) {
      await ack({ response_action: "errors", errors: { [C.name]: "This cohort no longer exists." } });
      return;
    }
    const isActive = v[C.status]?.[C.status]?.selected_option?.value !== "inactive";
    // Keep seeded demo designations (they can't be shown in the user pickers).
    const keepDemo = (ids: unknown) => parseStringArray(ids).filter((id) => id.startsWith("UDEMO"));
    const cohort = await updateCohort(existing.id, {
      name,
      // WEEKS: save the weeks and clear any end date. END_DATE: save the date and keep the
      // stored week count (still used for renewals and if the date later passes).
      cycleWeeks: weeksInput ?? existing.cycleWeeks,
      endDate,
      matchingMode,
      meetingCadence,
      isActive,
      isConfigured: true, // saving Configure Cohort is what makes a cohort ready for matching
      designatedMenteeIds: [...menteeIds, ...keepDemo(existing.designatedMenteeIds)],
      designatedMentorIds: [...mentorIds, ...keepDemo(existing.designatedMentorIds)],
    });

    // Optionally move this cohort's active matches to the new end date.
    const moved = endDate && applyToActive ? await moveActiveMatchEnds(workspaceId, cohort.id, endDate) : [];
    await ack({ response_action: "update", view: buildSettingsSavedView(cohort, { movedMatches: moved.length }) });

    for (const match of moved) {
      await postToMatch(client, match, endDateChangedMessage(cohort.name, match.endsAt)).catch(() => undefined);
    }
    // Provision default profiles/memberships for channel members and apply any role locks.
    await syncCohortMembers(client, cohort).catch((err) => log.warn(`Couldn't sync members of ${cohort.name}`, (err as Error).message));
    await refreshCohortCard(client, cohort);
    await publishHome(client, workspaceId, body.user.id);
  });

  // Either partner sets or updates the pair's shared goal.
  app.view(IDS.views.goal, async ({ ack, view, body, client, context }) => {
    const G = IDS.goal;
    const goal = (view.state.values[G.text]?.[G.text]?.value ?? "").trim();
    if (!goal) {
      await ack({ response_action: "errors", errors: { [G.text]: "Write a goal before saving." } });
      return;
    }
    const match = await getMatch(view.private_metadata);
    if (!match || !isParticipant(match, body.user.id) || match.status !== "ACTIVE") {
      await ack({ response_action: "errors", errors: { [G.text]: "This mentorship is no longer active." } });
      return;
    }
    await ack();

    const wasUpdate = Boolean(match.mainGoal);
    if (wasUpdate && match.mainGoal === goal) return; // nothing changed
    const updated = await setMainGoal(match.id, goal, body.user.id);
    await postToMatch(client, updated, goalUpdatedMessage(updated, body.user.id, wasUpdate));
    // Refresh both partners' Home tabs so the goal shows up everywhere.
    const workspaceId = teamIdOf(context, body);
    for (const person of [updated.mentor, updated.mentee]) {
      if (!person.isDemo) await publishHome(client, workspaceId, person.slackUserId).catch(() => undefined);
    }
  });

  // Admin clicked "Run it" in the app-built "Run matching now?" confirmation (opened from the
  // cohort card only after an admin check). Re-check, show progress in place, then the results.
  app.view(IDS.views.runMatchConfirm, async ({ ack, view, body, client, context }) => {
    const workspaceId = teamIdOf(context, body);
    const profile = await getProfile(workspaceId, body.user.id);
    if (!profile?.isAdmin) {
      log.warn(`Run Auto-Match confirmation denied for non-admin ${body.user.id}`);
      await ack({
        response_action: "update",
        view: { ...matchResultModal("loading"), blocks: [{ type: "section", text: { type: "mrkdwn", text: "🔒 Only Mentorship Connect admins can run matching. Nothing was changed." } }] },
      });
      return;
    }
    const cohortId = view.private_metadata;
    log.info(`Run Auto-Match requested by admin ${body.user.id} for cohort ${cohortId}`); // audit trail
    await ack({ response_action: "update", view: matchResultModal("loading") });
    const summary = await runMatching(client, workspaceId, { cohortId });
    await client.views.update({ view_id: view.id, view: matchResultModal(summary) });
    await publishHome(client, workspaceId, body.user.id);
  });

  app.view(IDS.views.manualMatch, async ({ ack, view, body, client, context }) => {
    const M = IDS.manual;
    const v = view.state.values;
    const workspaceId = teamIdOf(context, body);
    const input = {
      workspaceId,
      cohortId: v[M.cohort]?.[M.cohort]?.selected_option?.value ?? "",
      mentorSlackId: v[M.mentor]?.[M.mentor]?.selected_user ?? "",
      menteeSlackId: v[M.mentee]?.[M.mentee]?.selected_user ?? "",
      pairingNote: v[M.note]?.[M.note]?.value ?? "",
      createdBySlackId: body.user.id,
    };

    const profile = await getProfile(workspaceId, body.user.id);
    if (!profile?.isAdmin) {
      await ack({ response_action: "errors", errors: { [M.mentor]: "Only Mentorship Connect admins can create matches." } });
      return;
    }
    const problem = await validateManualMatch(client, input);
    if (problem) {
      const block = { mentor: M.mentor, mentee: M.mentee, cohort: M.cohort }[problem.field];
      await ack({ response_action: "errors", errors: { [block]: problem.message } });
      return;
    }

    // Capacity is an admin override here: allowed, but called out in the confirmation.
    const warnings = await capacityWarnings(input);

    // Close the form with a confirmation while we create the match and open the DM.
    await ack({
      response_action: "update",
      view: {
        type: "modal",
        title: { type: "plain_text", text: "Create Manual Match" },
        close: { type: "plain_text", text: "Done" },
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: `✅ Pairing <@${input.mentorSlackId}> with <@${input.menteeSlackId}>. Their intro group DM is on its way!` } },
          ...(warnings.length
            ? [
                {
                  type: "context" as const,
                  elements: [
                    {
                      type: "mrkdwn" as const,
                      text: `⚠️ *Over capacity (admin override):* ${warnings.join(" ")} The usual limit is 1 active match per role per cohort.`,
                    },
                  ],
                },
              ]
            : []),
        ],
      },
    });

    const { match, error } = await createManualMatch(client, input);
    if (error) {
      await client.chat.postMessage({
        channel: body.user.id,
        text: `⚠️ The match ${match.mentor.displayName} ↔ ${match.mentee.displayName} was created, but the intro DM couldn't be sent: ${error}`,
      });
    }
    await publishHome(client, workspaceId, body.user.id);
  });
}
