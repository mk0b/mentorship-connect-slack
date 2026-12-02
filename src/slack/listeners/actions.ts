import type { App, BlockAction, ButtonAction } from "@slack/bolt";
import type { KnownBlock } from "@slack/types";
import type { WebClient } from "@slack/web-api";
import { runMatching } from "../../matching/runMatching";
import { getCohort, listActiveCohorts } from "../../services/cohort.service";
import { postToMatch } from "../../services/delivery.service";
import { completeMatch, countActiveMatchesInScope, getMatch, isParticipant, renewMatch } from "../../services/match.service";
import { buildGoalModal } from "../blocks/goalModal";
import { listNotes } from "../../services/notes.service";
import { getOrCreateOrg } from "../../services/orgConfig.service";
import { upsertFromSlack } from "../../services/profile.service";
import { buildSettingsModal } from "../blocks/cohortModal";
import { buildManualMatchModal } from "../blocks/manualMatchModal";
import { completedMessage, matchResultModal, renewedMessage } from "../blocks/messages";
import { buildNoteModal } from "../blocks/noteModal";
import { buildPastNotesModal } from "../blocks/pastNotesModal";
import { GENERAL_POOL, IDS } from "../ids";
import { openProfileModal } from "../openProfileModal";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

type ButtonBody = BlockAction<ButtonAction>;

/** Scope buttons carry a cohortId, or GENERAL_POOL for the workspace-wide pool. */
const cohortIdFrom = (action: ButtonAction): string | null =>
  action.value && action.value !== GENERAL_POOL ? action.value : null;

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

/** Ephemeral notice when the click came from a channel/DM; Home tab clicks have no channel. */
async function tell(client: WebClient, body: ButtonBody, text: string) {
  if (body.channel) await client.chat.postEphemeral({ channel: body.channel.id, user: body.user.id, text });
}

const notAllowed = (client: WebClient, body: ButtonBody) => tell(client, body, "That mentorship isn't active, or you're not part of it.");

/** Admin check that also picks up Slack workspace admins who haven't opened the app yet. */
async function isAdmin(client: WebClient, workspaceId: string, slackUserId: string) {
  return (await upsertFromSlack(client, workspaceId, slackUserId)).isAdmin;
}

export function registerActions(app: App) {
  app.action<ButtonBody>(IDS.actions.editProfile, async ({ ack, body, client, context }) => {
    await ack();
    await openProfileModal(client, body.trigger_id, teamIdOf(context, body), body.user.id);
  });

  // value: cohortId, or GENERAL_POOL. Clickable from App Home, the cohort's channel card,
  // or the "Saved" view after Configure Cohort.
  app.action<ButtonBody>(IDS.actions.runAutoMatch, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) return tell(client, body, "Only Mentorship Connect admins can run matching.");

    // Show progress right away (trigger_id expires in 3s), then fill in results. When clicked
    // inside a modal (the post-save view), reuse that modal instead of opening another.
    const inModal = body.view?.type === "modal";
    const loading = matchResultModal("loading");
    const viewId = inModal
      ? (await client.views.update({ view_id: body.view!.id, view: loading })).view?.id
      : (await client.views.open({ trigger_id: body.trigger_id, view: loading })).view?.id;
    const summary = await runMatching(client, workspaceId, { cohortId: cohortIdFrom(action) ?? undefined });
    if (viewId) await client.views.update({ view_id: viewId, view: matchResultModal(summary) });
    await publishHome(client, workspaceId, body.user.id);
  });

  // value: cohortId to preselect, or GENERAL_POOL
  app.action<ButtonBody>(IDS.actions.createManualMatch, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) return tell(client, body, "Only Mentorship Connect admins can create matches.");
    const cohorts = await listActiveCohorts(workspaceId);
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

  // value: cohortId, or GENERAL_POOL for general pool settings
  app.action<ButtonBody>(IDS.actions.configureCohort, async ({ ack, body, action, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    if (!(await isAdmin(client, workspaceId, body.user.id))) {
      return tell(client, body, "Only Mentorship Connect admins can configure cohorts. Ask a workspace admin for help.");
    }
    const cohortId = cohortIdFrom(action);
    const activeMatches = await countActiveMatchesInScope(workspaceId, cohortId);
    if (!cohortId) {
      const org = await getOrCreateOrg(workspaceId);
      await client.views.open({ trigger_id: body.trigger_id, view: buildSettingsModal({ kind: "general", org }, activeMatches) });
      return;
    }
    const cohort = await getCohort(cohortId);
    if (!cohort || cohort.workspaceId !== workspaceId) return tell(client, body, "That cohort no longer exists.");
    await client.views.open({ trigger_id: body.trigger_id, view: buildSettingsModal({ kind: "cohort", cohort }, activeMatches) });
  });

  app.action<ButtonBody>(IDS.actions.logNote, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match || match.status !== "ACTIVE") return notAllowed(client, body);
    await client.views.open({ trigger_id: body.trigger_id, view: buildNoteModal([match], body.user.id) });
  });

  app.action<ButtonBody>(IDS.actions.viewNotes, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match) return notAllowed(client, body);
    const notes = await listNotes([match.id]);
    await client.views.open({ trigger_id: body.trigger_id, view: buildPastNotesModal(notes, body.user.id, false) });
  });

  app.action<ButtonBody>(IDS.actions.renew, async ({ ack, body, action, client, context }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match) return notAllowed(client, body);
    const cycleWeeks = match.cohort?.cycleWeeks ?? (await getOrCreateOrg(teamIdOf(context, body))).cycleWeeks;
    const renewed = await renewMatch(match.id, cycleWeeks);
    await retireButtons(client, body, `🔁 Renewed by <@${body.user.id}>`);
    await postToMatch(client, renewed, renewedMessage(renewed, body.user.id));
  });

  app.action<ButtonBody>(IDS.actions.wrapUp, async ({ ack, body, action, client }) => {
    await ack();
    const match = await loadOwnMatch(body, action);
    if (!match || match.status !== "ACTIVE") return notAllowed(client, body);
    await completeMatch(match.id);
    await retireButtons(client, body, `🎓 Wrapped up by <@${body.user.id}>`);
    await postToMatch(client, match, completedMessage(body.user.id));
  });
}
