import type { App } from "@slack/bolt";
import type { WebClient } from "@slack/web-api";
import { activeMatchesForProfile, type MatchWithPeople } from "../../services/match.service";
import { listNotes } from "../../services/notes.service";
import { getProfile, upsertFromSlack } from "../../services/profile.service";
import { buildNoteModal } from "../blocks/noteModal";
import { buildPastNotesModal } from "../blocks/pastNotesModal";
import { openProfileModal } from "../openProfileModal";
import { teamIdOf } from "./util";

/** Active matches for a user, narrowed to the current channel if it belongs to one of them. */
export async function matchesForContext(
  client: WebClient,
  workspaceId: string,
  slackUserId: string,
  channelId?: string,
): Promise<MatchWithPeople[]> {
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  const all = await activeMatchesForProfile(profile.id);
  const inChannel = channelId ? all.filter((m) => m.channelId === channelId) : [];
  return inChannel.length ? inChannel : all;
}

export function registerCommands(app: App) {
  app.command("/mentor-setup", async ({ ack, command, client, context }) => {
    await ack();
    await openProfileModal(client, command.trigger_id, teamIdOf(context, command), command.user_id);
  });

  app.command("/mentor-notes", async ({ ack, command, client, context, respond }) => {
    await ack();
    const workspaceId = teamIdOf(context, command);
    const matches = await matchesForContext(client, workspaceId, command.user_id, command.channel_id);

    if (matches.length === 0) {
      await respond({
        response_type: "ephemeral",
        text: "You don't have an active mentorship yet. Open the *Mentorship Connect* Home tab to set up your profile, and you'll be matched in the next round.",
      });
      return;
    }

    if (command.text.trim().toLowerCase() === "view") {
      const notes = await listNotes(matches.map((m) => m.id));
      await client.views.open({
        trigger_id: command.trigger_id,
        view: buildPastNotesModal(notes, command.user_id, matches.length > 1),
      });
      return;
    }

    const author = await getProfile(workspaceId, command.user_id);
    await client.views.open({ trigger_id: command.trigger_id, view: buildNoteModal(matches, command.user_id, author?.defaultResources) });
  });
}
