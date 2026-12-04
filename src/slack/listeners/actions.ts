import type { App, BlockAction, ButtonAction, RadioButtonsAction } from "@slack/bolt";
import type { KnownBlock } from "@slack/types";
import type { WebClient } from "@slack/web-api";
import { runMatching } from "../../matching/runMatching";
import { getCohort, listActiveCohorts } from "../../services/cohort.service";
import { postToMatch } from "../../services/delivery.service";
import { completeMatch, countActiveMatchesInCohort, getMatch, isParticipant, renewMatch } from "../../services/match.service";
import { buildGoalModal } from "../blocks/goalModal";
import { listNotes } from "../../services/notes.service";
import { getProfile, listAdmins, upsertFromSlack } from "../../services/profile.service";
import { getFeedback } from "../../services/feedback.service";
import { buildWrapUpModal } from "../blocks/wrapUpModal";
import { buildRunMatchConfirmModal, buildSettingsModal, parseCohortModalMeta, parseDurationType } from "../blocks/cohortModal";
import { log } from "../../lib/log";
import { buildManualMatchModal } from "../blocks/manualMatchModal";
import { completedMessage, matchResultModal, renewedMessage } from "../blocks/messages";
import { buildNoteModal } from "../blocks/noteModal";
import { buildPastNotesModal } from "../blocks/pastNotesModal";
import { IDS } from "../ids";
import { openProfileModal } from "../openProfileModal";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

type ButtonBody = BlockAction<ButtonAction>;

/** Program buttons carry the cohortId (every program is a channel cohort). */
const cohortIdFrom = (action: ButtonAction): string | null => action.value || null;

/** Load the match from a button's value and make sure the clicker belongs to it. */
async function loadOwnMatch(body: ButtonBody, action: ButtonAction) {
  const match = action.value ? await getMatch(action.value) : null;
  if (!match || !isParticipant(match, body.user.id)) return null;
  return match;
}

/** Replace a message's action buttons with a status line so they can't be clicked twice. */
async function retireButtons(client: WebClient, body: ButtonBody, status: string) {
  if (!body.message || !body.channel) return;
  const blocks = ((body.message.blocks ?? []) as KnownBlock[]).filter((b) => b.type !== "actions");
  blocks.push({ type: "context", elements: [{ type: "mrkdwn", text: status }] });
  await client.chat.update({ channel: body.channel.id, ts: body.message.ts, text: body.message.text ?? status, blocks });
}

/** Replace just one actions block (by block_id) with a status line; other buttons stay clickable. */
async function retireBlock(client: WebClient, body: ButtonBody, blockId: string, status: string) {
  if (!body.message || !body.channel) return;
  const blocks = ((body.message.blocks ?? []) as KnownBlock[]).map(
    (b): KnownBlock => ("block_id" in b && b.block_id === blockId ? { type: "context", elements: [{ type: "mrkdwn", text: status }] } : b),
  );
  await client.chat.update({ channel: body.channel.id, ts: body.message.ts, text: body.message.text ?? status, blocks });
}

/** Ephemeral notice when the click came from a channel/DM; Home tab clicks have no channel. */
async function tell(client: WebClient, body: ButtonBody, text: string) {
  if (body.channel) await client.chat.postEphemeral({ channel: body.channel.id, user: body.user.id, text });
}

const notAllowed = (client: WebClient, body: ButtonBody) => tell(client, body, "That mentorship isn't active, or you're not part of it.");

/** Admin check that also picks up Slack workspace admins who haven't opened the app yet. */
async function isAdmin(client: WebClient, workspaceId: string, slackUserId: string) {
  return (await upsertFromSlack(client, workspaceId, slackUserId)).isAdmin;
}

/**
 * "Only admins" note for non-admins who click an admin button. Names up to 3 program admins so
 * people know who to ask, instead of hitting a dead end.
 */
async function adminOnlyNotice(workspaceId: string, what: string): Promise<string> {
  const admins = (await listAdmins(workspaceId)).slice(0, 3).map((a) => `<@${a.slackUserId}>`);
  const who =
    admins.length === 0 ? "your program team" : admins.length === 1 ? admins[0] : `${admins.slice(0, -1).join(", ")} or ${admins.at(-1)}`;
  return `🔒 Only Mentorship Connect admins can ${what}. Nothing was changed. If you need something here, ask ${who}.`;
}

export function registerActions(app: App) {
  // value: the cohort id when clicked on a cohort's channel card (listed first), else unset.
  app.action<ButtonBody>(IDS.actions.editProfile, async ({ ack, body, action, client, context }) => {
    await ack();
    await openProfileModal(client, body.trigger_id, teamIdOf(context, body), body.user.id, action.value || undefined);
  });

  // value: cohortId. Clickable from App Home, the cohort's channel card,
  // or the "Saved" view after Configure Cohort.
  app.action<ButtonBody>(IDS.actions.runAutoMatch, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) {
      // Nothing opens for non-admins: just a note that names who to ask.
      log.warn(`Run Auto-Match denied for non-admin ${body.user.id} (cohort ${action.value})`);
      return tell(client, body, await adminOnlyNotice(workspaceId, "run matching"));
    }
    const cohortId = cohortIdFrom(action);
    if (!cohortId) return tell(client, body, "Pick a cohort to match.");

    // From the shared channel card (no Slack `confirm` there, so non-admins never see a popup),
    // admins get an app-built "Run matching now?" confirmation; submitting it runs matching.
    if (body.container?.type === "message") {
      const cohort = await getCohort(cohortId);
      if (!cohort || cohort.workspaceId !== workspaceId) return tell(client, body, "That cohort no longer exists.");
      await client.views.open({ trigger_id: body.trigger_id, view: buildRunMatchConfirmModal(cohort) });
      return;
    }
    log.info(`Run Auto-Match requested by admin ${body.user.id} for cohort ${cohortId}`); // audit trail

    // Show progress right away (trigger_id expires in 3s), then fill in results. When clicked
    // inside a modal (the post-save view), reuse that modal instead of opening another.
    const inModal = body.view?.type === "modal";
    const loading = matchResultModal("loading");
    const viewId = inModal
      ? (await client.views.update({ view_id: body.view!.id, view: loading })).view?.id
      : (await client.views.open({ trigger_id: body.trigger_id, view: loading })).view?.id;
    const summary = await runMatching(client, workspaceId, { cohortId });
    if (viewId) await client.views.update({ view_id: viewId, view: matchResultModal(summary) });
    await publishHome(client, workspaceId, body.user.id);
  });

  // value: cohortId to preselect
  app.action<ButtonBody>(IDS.actions.createManualMatch, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) {
      log.warn(`Create Manual Match denied for non-admin ${body.user.id}`);
      return tell(client, body, await adminOnlyNotice(workspaceId, "create matches"));
    }
    // Only configured cohorts can be paired (new cohorts must go through Configure Cohort first).
    const cohorts = (await listActiveCohorts(workspaceId)).filter((c) => c.isConfigured);
    if (!cohorts.length) {
      return tell(client, body, "There are no configured cohorts yet. Open *⚙️ Configure Cohort* on a program first, then pair people.");
    }
    const view = buildManualMatchModal(cohorts, cohortIdFrom(action));
    // From inside a modal Slack requires views.push; elsewhere open a new modal.
    if (body.view?.type === "modal") await client.views.push({ trigger_id: body.trigger_id, view });
    else await client.views.open({ trigger_id: body.trigger_id, view });
  });

  // Either partner opens the shared Main Goal editor (kickoff card or App Home).
  app.action<ButtonBody>(IDS.actions.setGoal, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match || match.status !== "ACTIVE") return notAllowed(client, body);
    await client.views.open({ trigger_id: body.trigger_id, view: buildGoalModal(match, body.user.id) });
  });

  // value: cohortId
  app.action<ButtonBody>(IDS.actions.configureCohort, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) {
      log.warn(`Configure Cohort denied for non-admin ${body.user.id}`);
      return tell(client, body, await adminOnlyNotice(workspaceId, "configure cohorts"));
    }
    const cohortId = cohortIdFrom(action);
    const cohort = cohortId ? await getCohort(cohortId) : null;
    if (!cohort || cohort.workspaceId !== workspaceId) return tell(client, body, "That cohort no longer exists.");
    const activeMatches = await countActiveMatchesInCohort(workspaceId, cohort.id);
    const view = buildSettingsModal(cohort, activeMatches);
    // From inside a modal Slack requires views.push.
    if (body.view?.type === "modal") await client.views.push({ trigger_id: body.trigger_id, view });
    else await client.views.open({ trigger_id: body.trigger_id, view });
  });

  // Configure Cohort: the "Cycle duration" radio has dispatch_action, so toggling it lands
  // here. Re-render the modal with only the matching input (weeks OR end date).
  app.action<BlockAction<RadioButtonsAction>>(IDS.cohort.durationType, async ({ ack, body, action, client }) => {
    await ack();
    const view = body.view;
    if (!view || view.callback_id !== IDS.views.cohort) return;

    const C = IDS.cohort;
    const meta = parseCohortModalMeta(view.private_metadata);
    const cohort = await getCohort(meta.cohortId);
    if (!cohort) return;

    // Remember whatever was typed into the input that's about to be hidden, so switching
    // back restores it. (Slack keeps the state of inputs whose block_id/action_id stay the same.)
    const v = view.state.values;
    const weeksRaw = v[C.cycleWeeks]?.[C.cycleWeeks]?.value;
    const dateRaw = v[C.endDate]?.[C.endDate]?.selected_date;
    const draftWeeks = weeksRaw && Number.isInteger(Number(weeksRaw)) ? Number(weeksRaw) : meta.draftWeeks;
    const draftDate = dateRaw ?? meta.draftDate;

    try {
      await client.views.update({
        view_id: view.id,
        hash: view.hash, // guards against overwriting a newer version of this modal
        view: buildSettingsModal(cohort, meta.activeMatches, {
          durationType: parseDurationType(action.selected_option?.value),
          draftWeeks,
          draftDate,
        }),
      });
    } catch (err) {
      log.warn("Couldn't re-render Configure Cohort after duration toggle", (err as Error).message);
    }
  });

  app.action<ButtonBody>(IDS.actions.logNote, async ({ ack, body, action, client, context }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match || match.status !== "ACTIVE") return notAllowed(client, body);
    const author = await getProfile(teamIdOf(context, body), body.user.id);
    await client.views.open({ trigger_id: body.trigger_id, view: buildNoteModal([match], body.user.id, author?.defaultResources) });
  });

  app.action<ButtonBody>(IDS.actions.viewNotes, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match) return notAllowed(client, body);
    const notes = await listNotes([match.id]);
    await client.views.open({ trigger_id: body.trigger_id, view: buildPastNotesModal(notes, body.user.id, false) });
  });

  app.action<ButtonBody>(IDS.actions.renew, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match) return notAllowed(client, body);
    const renewed = await renewMatch(match.id, match.cohort.cycleWeeks);
    await retireButtons(client, body, `🔁 Renewed by <@${body.user.id}>`);
    await postToMatch(client, renewed, renewedMessage(renewed, body.user.id));
  });

  // 🏁 Complete / Wrap Up Cycle (App Home), "Wrap up & give feedback" (final-week check-in),
  // and "Share Feedback" (completion message). All open the same wrap-up + feedback modal.
  // The match only closes when the modal is submitted.
  app.action<ButtonBody>(IDS.actions.wrapUp, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match || (match.status !== "ACTIVE" && match.status !== "COMPLETED")) return notAllowed(client, body);
    const existing = await getFeedback(match.id, body.user.id);
    await client.views.open({ trigger_id: body.trigger_id, view: buildWrapUpModal(match, body.user.id, existing) });
  });

  // Admin closes a match after a partner left the cohort channel (from the admin DM).
  app.action<ButtonBody>(IDS.actions.adminCloseMatch, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) return tell(client, body, "Only Mentorship Connect admins can close matches.");
    const match = action.value ? await getMatch(action.value) : null;
    const blockId = `left:${action.value}`;
    if (!match || match.status !== "ACTIVE") {
      await retireBlock(client, body, blockId, "ℹ️ This mentorship had already ended.");
      return;
    }
    await completeMatch(match.id, { endedEarlyReason: "Closed by a program admin after a partner left the cohort channel" });
    await retireBlock(client, body, blockId, `🏁 Closed by <@${body.user.id}>`);
    await postToMatch(client, match, completedMessage({ matchId: match.id, closedByAdmin: true }));
  });
}
