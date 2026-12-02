import type { KnownBlock, View } from "@slack/types";
import type { NoteWithMatch } from "../../services/notes.service";
import { slackDate } from "../../lib/time";
import { formatResources } from "../../lib/resources";
import { IDS } from "../ids";
import { clip, context, divider, plain, section } from "./common";

const line = (emoji: string, label: string, body: string) =>
  body.trim() ? `${emoji} *${label}*\n${body.trim()}\n` : "";

export function buildPastNotesModal(notes: NoteWithMatch[], viewerSlackId: string, multipleMatches: boolean): View {
  const blocks: KnownBlock[] = [];
  if (notes.length === 0) {
    blocks.push(section("No session notes yet. Use *📝 Log Note* after your next conversation!"));
  }
  for (const n of notes) {
    const partner = n.match.mentor.slackUserId === viewerSlackId ? n.match.mentee : n.match.mentor;
    const body =
      line("🗣", "Topics Discussed", n.agendaTopics) + line("🌱", "What helped", n.takeaways) + line("✅", "Next actions", n.actionItems) + line("📚", "Resources", formatResources(n.resources));
    blocks.push(
      section(clip(body || "_Empty note_")),
      context(
        `${slackDate(n.createdAt)} · by <@${n.authorSlackId}>${multipleMatches ? ` · with ${partner.displayName}` : ""}`,
      ),
      divider(),
    );
  }
  return {
    type: "modal",
    callback_id: IDS.views.pastNotes,
    title: plain("Past Session Notes"),
    close: plain("Close"),
    blocks: blocks.slice(0, 100),
  };
}
