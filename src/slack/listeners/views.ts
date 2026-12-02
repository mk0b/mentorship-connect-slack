import type { App } from "@slack/bolt";
import { isKnownTopic } from "../../config/topics";
import type { Role } from "../../generated/prisma/client";
import { postToMatch } from "../../services/delivery.service";
import { getMatch, isParticipant, moveActiveMatchEnds, setMainGoal } from "../../services/match.service";
import { endOfLocalDay } from "../../lib/time";
import { APPLY_END_VALUE, buildSettingsSavedView, type SettingsTarget } from "../blocks/cohortModal";
import { createNote } from "../../services/notes.service";
import { createManualMatch, validateManualMatch } from "../../matching/manualMatch";
import { applyRoleLocks, getCohort, roleLockFor, updateCohort } from "../../services/cohort.service";
import { updateOrgSettings } from "../../services/orgConfig.service";
import { getProfile, updateProfile } from "../../services/profile.service";
import { endDateChangedMessage, goalUpdatedMessage, noteCardMessage } from "../blocks/messages";
import { refreshCohortCard } from "../cohortCard";
import { parseStringArray } from "../../lib/topics";
import type { NoteModalMeta } from "../blocks/noteModal";
import { GENERAL_POOL, IDS } from "../ids";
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
  // Cohort settings, or general pool settings when private_metadata === GENERAL_POOL.
  app.view(IDS.views.cohort, async ({ ack, view, body, client, context }) => {
    const C = IDS.cohort;
    const v = view.state.values;
    const workspaceId = teamIdOf(context, body);
    const cycleWeeks = Number(v[C.cycleWeeks]?.[C.cycleWeeks]?.value ?? 0);
    const mode = v[C.mode]?.[C.mode]?.selected_option?.value;
    const matchingMode = mode === "MANUAL" ? "MANUAL" : "AUTO";
    const isGeneral = view.private_metadata === GENERAL_POOL;
    const name = (v[C.name]?.[C.name]?.value ?? "").trim().replace(/^#/, "");
    const menteeIds = v[C.mentees]?.[C.mentees]?.selected_users ?? [];
    const mentorIds = v[C.mentors]?.[C.mentors]?.selected_users ?? [];
    const useEndDate = v[C.endMode]?.[C.endMode]?.selected_option?.value === "date";
    const pickedDate = v[C.endDate]?.[C.endDate]?.selected_date ?? null; // "YYYY-MM-DD"
    const applyToActive = (v[C.applyEnd]?.[C.applyEnd]?.selected_options ?? []).some((o) => o.value === APPLY_END_VALUE);
    const endDate = useEndDate && pickedDate ? endOfLocalDay(pickedDate) : null;

    const errors: Record<string, string> = {};
    if (!Number.isInteger(cycleWeeks) || cycleWeeks < 1 || cycleWeeks > 52) errors[C.cycleWeeks] = "Enter a number of weeks from 1 to 52.";
    if (useEndDate && !pickedDate) errors[C.endDate] = "Pick an end date, or switch to “for a number of weeks”.";
    else if (endDate && endDate.getTime() <= Date.now()) errors[C.endDate] = "The end date must be in the future.";
    if (!isGeneral && !name) errors[C.name] = "Give the cohort a name.";
    const inBoth = menteeIds.filter((id) => mentorIds.includes(id));
    if (inBoth.length) errors[C.mentors] = `${inBoth.map((id) => `<@${id}>`).join(", ")} can't be both a designated mentee and mentor.`;
    if (Object.keys(errors).length) {
      await ack({ response_action: "errors", errors });
      return;
    }

    const profile = await getProfile(workspaceId, body.user.id);
    if (!profile?.isAdmin) {
      await ack({ response_action: "errors", errors: { [C.cycleWeeks]: "Only Mentorship Connect admins can change these settings." } });
      return;
    }

    // Save first (fast DB writes), then swap the form for a "Saved" view with next actions,
    // then do the slower Slack work (notices, card refresh, Home refresh) after acking.
    let target: SettingsTarget;
    let cohortId: string | null = null;
    if (isGeneral) {
      target = { kind: "general", org: await updateOrgSettings(workspaceId, { cycleWeeks, endDate, matchingMode }) };
    } else {
      const cohort = await getCohort(view.private_metadata);
      if (!cohort || cohort.workspaceId !== workspaceId) {
        await ack({ response_action: "errors", errors: { [C.name]: "This cohort no longer exists." } });
        return;
      }
      const isActive = v[C.status]?.[C.status]?.selected_option?.value !== "inactive";
      // Keep seeded demo designations (they can't be shown in the user pickers).
      const keepDemo = (ids: unknown) => parseStringArray(ids).filter((id) => id.startsWith("UDEMO"));
      cohortId = cohort.id;
      target = {
        kind: "cohort",
        cohort: await updateCohort(cohort.id, {
          name,
          cycleWeeks,
          endDate,
          matchingMode,
          isActive,
          designatedMenteeIds: [...menteeIds, ...keepDemo(cohort.designatedMenteeIds)],
          designatedMentorIds: [...mentorIds, ...keepDemo(cohort.designatedMentorIds)],
        }),
      };
    }

    // Optionally move active matches in this program to the new end date.
    const moved = endDate && applyToActive ? await moveActiveMatchEnds(workspaceId, cohortId, endDate) : [];
    await ack({ response_action: "update", view: buildSettingsSavedView(target, { movedMatches: moved.length }) });

    const programName = target.kind === "cohort" ? target.cohort.name : "General Pool";
    for (const match of moved) {
      await postToMatch(client, match, endDateChangedMessage(programName, match.endsAt)).catch(() => undefined);
    }
    if (target.kind === "cohort") {
      await applyRoleLocks(workspaceId, [...menteeIds, ...mentorIds]);
      await refreshCohortCard(client, target.cohort);
    }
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
    const cohortValue = v[M.cohort]?.[M.cohort]?.selected_option?.value ?? GENERAL_POOL;
    const input = {
      workspaceId,
      cohortId: cohortValue === GENERAL_POOL ? null : cohortValue,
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
