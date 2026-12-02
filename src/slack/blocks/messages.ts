import type { ActionsBlockElement, KnownBlock, View } from "@slack/types";
import { hasDesignations, type Cohort } from "../../services/cohort.service";
import type { MatchWithPeople } from "../../services/match.service";
import type { MatchRunSummary } from "../../matching/runMatching";
import { PROMPTS, type PromptKind } from "../../scheduler/prompts";
import { slackDate } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { context, divider, header, plain, programLengthText, quoted, section } from "./common";

type Message = { text: string; blocks: KnownBlock[] };

const mention = (p: { slackUserId: string; displayName: string; isDemo: boolean }) =>
  p.isDemo ? `*${p.displayName}*` : `<@${p.slackUserId}>`;

/** 🎯 Set / Update Main Goal. Used on the kickoff card and the Home match card. */
export const goalButton = (match: { id: string; mainGoal: string | null }, style?: "primary"): ActionsBlockElement => ({
  type: "button",
  action_id: IDS.actions.setGoal,
  value: match.id,
  text: plain(match.mainGoal ? "🎯 Update Main Goal" : "🎯 Set Main Goal"),
  ...(style ? { style } : {}),
});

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
  const program = match.cohort ? ` for the *<#${match.cohort.channelId}>* mentorship cohort` : "";
  blocks.push(
    header("🎉 You've been matched!"),
    section(
      `${mention(match.mentor)} meet ${mention(match.mentee)}! You've been matched${program}.\n` +
        `🧭 *Mentor:* ${mention(match.mentor)}\n🌱 *Mentee:* ${mention(match.mentee)}`,
    ),
  );
  if (match.pairingNote) {
    const by = match.createdBySlackId ? ` from <@${match.createdBySlackId}>` : "";
    blocks.push(section(`💬 *Why you two${by}:*\n${quoted(match.pairingNote)}`));
  }
  if (topics.length) blocks.push(section(`*You both care about:* ${formatTopics(topics)}`));
  blocks.push(
    context(`📅 This mentorship runs until ${slackDate(match.endsAt)}. I'll check in every couple of weeks with prompts.`),
    divider(),
    ...promptBlocks("KICKOFF"),
    section("*🎯 Start here:* agree on one *main goal* for this mentorship and save it. You'll both see it on your Home tab all cycle long."),
    {
      type: "actions",
      elements: [
        goalButton(match, "primary"),
        { type: "button", action_id: IDS.actions.logNote, value: match.id, text: plain("📝 Log Session Note") },
        { type: "button", action_id: IDS.actions.viewNotes, value: match.id, text: plain("📚 View Past Notes") },
      ],
    },
  );
  const where = match.cohort ? ` (#${match.cohort.name})` : "";
  return { text: `You've been matched${where}: ${match.mentor.displayName} ↔ ${match.mentee.displayName}`, blocks };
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
          { type: "mrkdwn", text: `*🗣 Topics Discussed*\n${quoted(note.agendaTopics)}` },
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
  // Keep the shared goal in view at every check-in (and nudge pairs who haven't set one).
  blocks.push(
    match.mainGoal
      ? section(`🎯 *Your main goal:* ${match.mainGoal}`)
      : context("🎯 You haven't set a main goal yet. Agreeing on one makes these check-ins much more useful."),
  );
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

export function goalUpdatedMessage(match: { id: string; mainGoal: string | null }, bySlackId: string, wasUpdate: boolean): Message {
  return {
    text: `🎯 Main goal ${wasUpdate ? "updated" : "set"}: ${match.mainGoal ?? ""}`,
    blocks: [
      section(`🎯 <@${bySlackId}> ${wasUpdate ? "updated" : "set"} your *main goal* for this mentorship:\n${quoted(match.mainGoal ?? "")}`),
      context("You'll both see it on your Mentorship Connect Home tab and in each check-in."),
    ],
  };
}

export function endDateChangedMessage(programName: string, endsAt: Date): Message {
  return {
    text: `📅 Your mentorship's end date changed to ${endsAt.toDateString()}`,
    blocks: [section(`📅 *Heads up:* the program team updated the end date for *${programName}*. Your mentorship now runs until ${slackDate(endsAt)}.`)],
  };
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
  const blocks: KnownBlock[] = summary.scopeName ? [context(`📍 ${summary.scopeName}`)] : [];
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
  if (summary.errors.length) blocks.push(context(summary.errors.map((e) => `❗ ${e}`).join("\n")));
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

/**
 * The cohort's channel card: posted when the bot is invited, and refreshed in place
 * when an admin changes the cohort's settings.
 */
export function cohortWelcomeMessage(cohort: Cohort): Message {
  const manual = cohort.matchingMode === "MANUAL";
  const how = manual
    ? "Program admins pair mentors and mentees by hand"
    : "I'll pair mentees with mentors *in this channel* who share their interests";
  const preassigned = hasDesignations(cohort);
  const buttons: ActionsBlockElement[] = [
    { type: "button", action_id: IDS.actions.editProfile, style: "primary", text: plain("🚀 Set Up My Profile") },
  ];
  if (manual) {
    buttons.push({ type: "button", action_id: IDS.actions.createManualMatch, value: cohort.id, text: plain("🤝 Create Manual Match") });
  } else if (cohort.matchingMode === "AUTO") {
    buttons.push({
      type: "button",
      action_id: IDS.actions.runAutoMatch,
      value: cohort.id,
      text: plain("⚡ Run Auto-Match Now"),
      confirm: {
        title: plain("Run matching now?"),
        text: { type: "mrkdwn", text: "This pairs every eligible mentee in this channel right away and opens their group DMs." },
        confirm: plain("Run it"),
        deny: plain("Cancel"),
      },
    });
  }
  buttons.push({ type: "button", action_id: IDS.actions.configureCohort, value: cohort.id, text: plain("⚙️ Configure Cohort (Admin)") });

  return {
    text: `${cohort.name} is now a Mentorship Connect cohort`,
    blocks: [
      header("🤝 This channel is now a mentorship cohort"),
      section(
        `Hi everyone! <#${cohort.channelId}> is now the *${cohort.name}* mentorship cohort.\n\n` +
          `• ${how}.\n` +
          `• Each pair gets a private group DM with conversation prompts and a shared notes log.\n` +
          `• Mentorships run ${programLengthText(cohort)}.`,
      ),
      section(
        preassigned
          ? "*To take part:* set up your profile. The program team has already assigned roles, so you'll just pick your focus topics and add a short bio."
          : "*To take part:* set up your profile and choose whether you're a mentor, a mentee, or both.",
      ),
      { type: "actions", elements: buttons },
      context(
        manual
          ? "🔒 *Create Manual Match* and *Configure Cohort* are for program admins."
          : "🔒 *Run Auto-Match Now* and *Configure Cohort* are for program admins.",
      ),
    ],
  };
}
