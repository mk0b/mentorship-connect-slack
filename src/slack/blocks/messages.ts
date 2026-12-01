import type { KnownBlock, View } from "@slack/types";
import type { MatchWithPeople } from "../../services/match.service";
import type { MatchRunSummary } from "../../matching/runMatching";
import { PROMPTS, type PromptKind } from "../../scheduler/prompts";
import { slackDate } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { context, divider, header, plain, quoted, section } from "./common";

type Message = { text: string; blocks: KnownBlock[] };

const mention = (p: { slackUserId: string; displayName: string; isDemo: boolean }) =>
  p.isDemo ? `*${p.displayName}*` : `<@${p.slackUserId}>`;

const noteButtons = (matchId: string): KnownBlock => ({
  type: "actions",
  elements: [
    { type: "button", action_id: IDS.actions.logNote, value: matchId, style: "primary", text: plain("📝 Log Session Note") },
    { type: "button", action_id: IDS.actions.viewNotes, value: matchId, text: plain("📚 View Past Notes") },
  ],
});

const promptBlocks = (kind: PromptKind): KnownBlock[] => {
  const p = PROMPTS[kind];
  return [section(`*${p.title}*\n${p.intro}`), section(p.questions.map((q) => `• ${q}`).join("\n"))];
};

export function welcomeMessage(match: MatchWithPeople, opts: { demoPartnerName?: string } = {}): Message {
  const topics = parseTopics(match.matchedTopics);
  const blocks: KnownBlock[] = [];
  if (opts.demoPartnerName) {
    blocks.push(
      context(`🧪 *Demo match* with *${opts.demoPartnerName}*, a seeded profile. In a real workspace this would be a 3-way group DM.`),
    );
  }
  blocks.push(
    header("🎉 You've been matched!"),
    section(
      `${mention(match.mentor)} meet ${mention(match.mentee)}!\n` +
        `🧭 *Mentor:* ${mention(match.mentor)}\n🌱 *Mentee:* ${mention(match.mentee)}`,
    ),
    section(`*You both care about:* ${formatTopics(topics, "_—_")}`),
    context(`📅 This mentorship runs until ${slackDate(match.endsAt)}. I'll check in every couple of weeks with prompts.`),
    divider(),
    ...promptBlocks("KICKOFF"),
    noteButtons(match.id),
  );
  return { text: `You've been matched: ${match.mentor.displayName} ↔ ${match.mentee.displayName}`, blocks };
}

export function noteCardMessage(
  note: { authorSlackId: string; agendaTopics: string; takeaways: string; actionItems: string; createdAt: Date },
  matchId: string,
): Message {
  return {
    text: `New session note from <@${note.authorSlackId}>`,
    blocks: [
      section(`📝 *Session note* from <@${note.authorSlackId}>`),
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: `*🗣 Topics discussed*\n${quoted(note.agendaTopics)}` },
          { type: "mrkdwn", text: `*🌱 What helped*\n${quoted(note.takeaways)}` },
        ],
      },
      section(`*✅ Next action items*\n${quoted(note.actionItems)}`),
      context(`Logged ${slackDate(note.createdAt, "{date_short} at {time}")}`),
      noteButtons(matchId),
    ],
  };
}

export function checkinMessage(match: MatchWithPeople, kind: Exclude<PromptKind, "KICKOFF">, week: number, total: number): Message {
  const blocks: KnownBlock[] = [
    context(`📅 Week *${week}* of ${total} · ${mention(match.mentor)} & ${mention(match.mentee)}`),
    ...promptBlocks(kind),
  ];
  if (kind === "WRAPUP") {
    blocks.push(
      section("*What's next?* Either of you can choose:"),
      {
        type: "actions",
        elements: [
          { type: "button", action_id: IDS.actions.renew, value: match.id, style: "primary", text: plain("🔁 Renew for another cycle") },
          { type: "button", action_id: IDS.actions.wrapUp, value: match.id, text: plain("🎓 Wrap up") },
          { type: "button", action_id: IDS.actions.logNote, value: match.id, text: plain("📝 Log Session Note") },
        ],
      },
    );
  } else {
    blocks.push(noteButtons(match.id));
  }
  return { text: PROMPTS[kind].title, blocks };
}

export function renewedMessage(match: MatchWithPeople, bySlackId: string): Message {
  return {
    text: "Mentorship renewed",
    blocks: [section(`🔁 <@${bySlackId}> renewed this mentorship! The new cycle runs until ${slackDate(match.endsAt)}.`)],
  };
}

export function completedMessage(bySlackId?: string): Message {
  const who = bySlackId ? `<@${bySlackId}> wrapped up this mentorship.` : "This mentorship cycle has ended.";
  return {
    text: "Mentorship complete",
    blocks: [
      section(`🎓 ${who} Thank you both for investing in each other's growth! 💛`),
      context("Your notes stay available, and you'll both be eligible for new matches in the next round."),
    ],
  };
}

export function matchSummaryBlocks(summary: MatchRunSummary): KnownBlock[] {
  const blocks: KnownBlock[] = [];
  if (summary.created.length === 0) {
    blocks.push(section("No new matches this round."));
  } else {
    blocks.push(
      section(
        `*${summary.created.length} new match${summary.created.length === 1 ? "" : "es"}:*\n` +
          summary.created
            .map(
              (c) =>
                `• 🧭 ${c.mentorName} → 🌱 ${c.menteeName} (${c.topics.length} shared)${c.delivered ? "" : " _(demo only, no DM)_"}`,
            )
            .join("\n"),
      ),
    );
  }
  if (summary.unmatchedMentees.length) {
    blocks.push(
      context(
        `⚠️ Still waiting for a mentor: ${summary.unmatchedMentees.join(", ")}. Usually this means no available mentor shares a topic, or they've already been paired before.`,
      ),
    );
  }
  if (summary.errors.length) blocks.push(context(`❗ ${summary.errors.length} error(s): check the server logs.`));
  return blocks;
}

export function matchResultModal(summary: MatchRunSummary | "loading"): View {
  return {
    type: "modal",
    callback_id: IDS.views.matchResult,
    title: plain("Auto-Match"),
    close: plain("Done"),
    blocks: summary === "loading" ? [section("⏳ Running auto-match…")] : [header("⚡ Matching complete"), ...matchSummaryBlocks(summary)],
  };
}
