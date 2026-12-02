import type { KnownBlock, View } from "@slack/types";
import type { MatchWithPeople } from "../../services/match.service";
import { resourceLines } from "../../lib/resources";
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

export const ATTACH_DEFAULTS_VALUE = "attach";

/**
 * If `matches` has one entry it's fixed; with several, the user picks which one.
 * `savedResources` is the author's mentor toolkit (UserProfile.defaultResources). When set,
 * the modal offers a one-click checkbox to attach it to this note.
 */
export function buildNoteModal(matches: MatchWithPeople[], viewerSlackId: string, savedResources?: string | null): View {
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
    textInput(N.agenda, "🗣 Topics Discussed", "What did you talk about?"),
    textInput(N.takeaways, "🌱 What helped me learn / grow", "Insights, advice, or moments that clicked"),
    textInput(N.actions, "✅ Next action items", "What each of you will do before next time"),
    {
      type: "input",
      block_id: N.resources,
      optional: true,
      label: plain("📚 Resources Shared (Links, Videos, Books)"),
      hint: plain("One per line. Links stay clickable in your shared notes."),
      element: {
        type: "plain_text_input",
        action_id: N.resources,
        multiline: true,
        max_length: 2000,
        placeholder: plain("e.g. a link, a YouTube talk, or “The Manager's Path” by Camille Fournier"),
      },
    },
  );

  const saved = resourceLines(savedResources);
  if (saved.length) {
    const option = {
      text: plain(`📎 Attach my saved resources (${saved.length})`),
      description: plain(saved.slice(0, 3).join(" · ").slice(0, 75)),
      value: ATTACH_DEFAULTS_VALUE,
    };
    blocks.push({
      type: "input",
      block_id: N.attachDefaults,
      optional: true,
      label: plain("Your mentor toolkit"),
      element: { type: "checkboxes", action_id: N.attachDefaults, options: [option] },
    });
  }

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
