import type { App, BlockAction, ButtonAction } from "@slack/bolt";
import type { KnownBlock } from "@slack/types";
import type { WebClient } from "@slack/web-api";
import { runMatching } from "../../matching/runMatching";
import { postToMatch } from "../../services/delivery.service";
import { completeMatch, getMatch, isParticipant, renewMatch } from "../../services/match.service";
import { listNotes } from "../../services/notes.service";
import { getOrCreateOrg } from "../../services/orgConfig.service";
import { getProfile, upsertFromSlack } from "../../services/profile.service";
import { completedMessage, matchResultModal, renewedMessage } from "../blocks/messages";
import { buildNoteModal } from "../blocks/noteModal";
import { buildPastNotesModal } from "../blocks/pastNotesModal";
import { buildProfileModal } from "../blocks/profileModal";
import { IDS } from "../ids";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

type ButtonBody = BlockAction<ButtonAction>;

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

async function notAllowed(client: WebClient, body: ButtonBody) {
  if (body.channel) {
    await client.chat.postEphemeral({
      channel: body.channel.id,
      user: body.user.id,
      text: "That mentorship isn't active, or you're not part of it.",
    });
  }
}

export function registerActions(app: App) {
  app.action<ButtonBody>(IDS.actions.editProfile, async ({ ack, body, client, context }) => {
    await ack();
    const profile = await upsertFromSlack(client, teamIdOf(context, body), body.user.id);
    await client.views.open({ trigger_id: body.trigger_id, view: buildProfileModal(profile) });
  });

  app.action<ButtonBody>(IDS.actions.runAutoMatch, async ({ ack, body, client, context }) => {
    await ack();
    const workspaceId = teamIdOf(context, body);
    const profile = await getProfile(workspaceId, body.user.id);
    if (!profile?.isAdmin) return;

    // Open a modal right away (trigger_id expires in 3s), then fill in results.
    const opened = await client.views.open({ trigger_id: body.trigger_id, view: matchResultModal("loading") });
    const summary = await runMatching(client, workspaceId);
    if (opened.view?.id) await client.views.update({ view_id: opened.view.id, view: matchResultModal(summary) });
    await publishHome(client, workspaceId, body.user.id);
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
    const org = await getOrCreateOrg(teamIdOf(context, body));
    const renewed = await renewMatch(match.id, org.cycleWeeks);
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
