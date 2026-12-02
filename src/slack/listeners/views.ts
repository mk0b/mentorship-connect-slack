import type { App } from "@slack/bolt";
import { isKnownTopic } from "../../config/topics";
import type { Role } from "../../generated/prisma/client";
import { postToMatch } from "../../services/delivery.service";
import { getMatch, isParticipant, moveActiveMatchEnds, setMainGoal } from "../../services/match.service";
import { endOfLocalDay } from "../../lib/time";
import { APPLY_END_VALUE, buildSettingsSavedView, DURATION, parseCohortModalMeta, parseDurationType } from "../blocks/cohortModal";
import { createNote } from "../../services/notes.service";
import { createManualMatch, validateManualMatch } from "../../matching/manualMatch";
import { applyRoleLocks, getCohort, roleLockFor, updateCohort } from "../../services/cohort.service";
import { getProfile, updateProfile } from "../../services/profile.service";
import { endDateChangedMessage, goalUpdatedMessage, noteCardMessage } from "../blocks/messages";
import { refreshCohortCard } from "../cohortCard";
import { parseStringArray } from "../../lib/topics";
import type { NoteModalMeta } from "../blocks/noteModal";
import { IDS } from "../ids";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

const ROLES: Role[] = ["MENTOR", "MENTEE", "BOTH"];

export function registerViews(app: App) {
  app.view(IDS.views.profile, async ({ ack, view, body, client, context }) => {
    const P = IDS.profile;
    const v = view.state.values;
    const workspaceId = teamIdOf(context, body);
    // A cohort pre-assignment overrides whatever role was (or wasn't) submitted.
    const [lock, existing] = await Promise.all([roleLockFor(workspaceId, body.user.id), getProfile(workspaceId, body.user.id)]);
    const role = lock?.role ?? (v[P.role]?.[P.role]?.selected_option?.value as Role | undefined);
    const topics = (v[P.topics]?.[P.topics]?.selected_options ?? []).map((o) => o.value).filter(isKnownTopic);
    const bio = (v[P.bio]?.[P.bio]?.value ?? "").trim();
    const maxMenteesInput = v[P.maxMentees]?.[P.maxMentees]?.value; // hidden for locked mentees
    const maxMentees = maxMenteesInput == null ? (existing?.maxMentees ?? 1) : Number(maxMenteesInput);
    const isActive = v[P.status]?.[P.status]?.selected_option?.value !== "paused";

    const errors: Record<string, string> = {};
    if (!role || !ROLES.includes(role)) errors[P.role] = "Pick a role.";
    if (topics.length === 0) errors[P.topics] = "Pick at least one topic so we can find a good match.";
    if (!Number.isInteger(maxMentees) || maxMentees < 1 || maxMentees > 5) errors[P.maxMentees] = "Enter a number from 1 to 5.";
    if (Object.keys(errors).length) {
      await ack({ response_action: "errors", errors });
      return;
    }
    await ack();

    await updateProfile(workspaceId, body.user.id, { role: role!, topics, bio, maxMentees, isActive });
    await publishHome(client, workspaceId, body.user.id);
  });

  app.view(IDS.views.note, async ({ ack, view, body, client }) => {
    const N = IDS.note;
    const v = view.state.values;
    const meta = JSON.parse(view.private_metadata || "{}") as NoteModalMeta;
    const matchId = meta.matchId ?? v[N.match]?.[N.match]?.selected_option?.value;
    const agendaTopics = (v[N.agenda]?.[N.agenda]?.value ?? "").trim();
    const takeaways = (v[N.takeaways]?.[N.takeaways]?.value ?? "").trim();
    const actionItems = (v[N.actions]?.[N.actions]?.value ?? "").trim();

    if (!agendaTopics && !takeaways && !actionItems) {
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

    const note = await createNote({ matchId: match.id, authorSlackId: body.user.id, agendaTopics, takeaways, actionItems });
    await postToMatch(client, match, noteCardMessage(note, match.id));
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
      isActive,
      designatedMenteeIds: [...menteeIds, ...keepDemo(existing.designatedMenteeIds)],
      designatedMentorIds: [...mentorIds, ...keepDemo(existing.designatedMentorIds)],
    });

    // Optionally move this cohort's active matches to the new end date.
    const moved = endDate && applyToActive ? await moveActiveMatchEnds(workspaceId, cohort.id, endDate) : [];
    await ack({ response_action: "update", view: buildSettingsSavedView(cohort, { movedMatches: moved.length }) });

    for (const match of moved) {
      await postToMatch(client, match, endDateChangedMessage(cohort.name, match.endsAt)).catch(() => undefined);
    }
    await applyRoleLocks(workspaceId, [...menteeIds, ...mentorIds]);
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

    // Close the form with a confirmation while we create the match and open the DM.
    await ack({
      response_action: "update",
      view: {
        type: "modal",
        title: { type: "plain_text", text: "Create Manual Match" },
        close: { type: "plain_text", text: "Done" },
        blocks: [{ type: "section", text: { type: "mrkdwn", text: `✅ Pairing <@${input.mentorSlackId}> with <@${input.menteeSlackId}>. Their intro group DM is on its way!` } }],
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
