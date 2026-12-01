import type { KnownBlock, View } from "@slack/types";
import type { MatchWithPeople } from "../../services/match.service";
import { IDS } from "../ids";
import { context, plain } from "./common";

export interface NoteModalMeta {
  matchId?: string;
}

export function partnerLabel(match: MatchWithPeople, viewerSlackId: string): string {
  const partner = match.mentor.slackUserId === viewerSlackId ? match.mentee : match.mentor;
  const role = match.mentor.slackUserId === viewerSlackId ? "mentee" : "mentor";
  return `${partner.displayName} (${role})`;
}

const textInput = (blockId: string, label: string, placeholder: string): KnownBlock => ({
  type: "input",
  block_id: blockId,
  optional: true,
  label: plain(label),
  element: {
    type: "plain_text_input",
    action_id: blockId,
    multiline: true,
    max_length: 1000,
    placeholder: plain(placeholder),
  },
});

/** If `matches` has one entry it's fixed; with several, the user picks which one. */
export function buildNoteModal(matches: MatchWithPeople[], viewerSlackId: string): View {
  const N = IDS.note;
  const blocks: KnownBlock[] = [];
  const meta: NoteModalMeta = {};

  if (matches.length === 1) {
    meta.matchId = matches[0]!.id;
    blocks.push(context(`Shared with *${partnerLabel(matches[0]!, viewerSlackId)}*`));
  } else {
    blocks.push({
      type: "input",
      block_id: N.match,
      label: plain("Which mentorship?"),
      element: {
        type: "static_select",
        action_id: N.match,
        options: matches.map((m) => ({ text: plain(partnerLabel(m, viewerSlackId)), value: m.id })),
      },
    });
  }

  blocks.push(
    textInput(N.agenda, "🗣 Topics to discuss", "What did you talk about, or want to cover?"),
    textInput(N.takeaways, "🌱 What helped me learn / grow", "Insights, advice, or moments that clicked"),
    textInput(N.actions, "✅ Next action items", "What each of you will do before next time"),
  );

  return {
    type: "modal",
    callback_id: IDS.views.note,
    private_metadata: JSON.stringify(meta),
    title: plain("Log Session Note"),
    submit: plain("Save & Share"),
    close: plain("Cancel"),
    blocks,
  };
}
