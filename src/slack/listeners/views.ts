import type { App } from "@slack/bolt";
import { isKnownTopic } from "../../config/topics";
import type { Role } from "../../generated/prisma/client";
import { postToMatch } from "../../services/delivery.service";
import { getMatch, isParticipant } from "../../services/match.service";
import { createNote } from "../../services/notes.service";
import { updateProfile } from "../../services/profile.service";
import { noteCardMessage } from "../blocks/messages";
import type { NoteModalMeta } from "../blocks/noteModal";
import { IDS } from "../ids";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

const ROLES: Role[] = ["MENTOR", "MENTEE", "BOTH"];

export function registerViews(app: App) {
  app.view(IDS.views.profile, async ({ ack, view, body, client, context }) => {
    const P = IDS.profile;
    const v = view.state.values;
    const role = v[P.role]?.[P.role]?.selected_option?.value as Role | undefined;
    const topics = (v[P.topics]?.[P.topics]?.selected_options ?? []).map((o) => o.value).filter(isKnownTopic);
    const bio = (v[P.bio]?.[P.bio]?.value ?? "").trim();
    const maxMentees = Number(v[P.maxMentees]?.[P.maxMentees]?.value ?? 1);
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

    const workspaceId = teamIdOf(context, body);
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
