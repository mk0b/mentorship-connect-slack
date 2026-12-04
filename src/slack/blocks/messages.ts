import type { ActionsBlockElement, KnownBlock, View } from "@slack/types";
import { hasDesignations, type Cohort } from "../../services/cohort.service";
import type { MatchWithPeople } from "../../services/match.service";
import type { MatchRunSummary } from "../../matching/runMatching";
import { PROMPTS, type PromptKind } from "../../scheduler/prompts";
import { slackDate, totalWeeks } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { clip, context, divider, header, plain, programLengthText, quoted, section } from "./common";
import { formatResources } from "../../lib/resources";
import { CADENCE_PHRASE, CADENCE_SHORT } from "../../lib/cadence";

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
  // Kickoff conventions (see PRODUCT_NOTES.md): warm greeting naming the cohort + channel,
  // scannable Duration/Cadence fields, the pairing note ONLY when an admin wrote one, two
  // concrete first steps, an App Home tip, and Set Shared Goal / Log Session buttons.
  const { cohort } = match;
  const duration = cohort.endDate
    ? `Through ${slackDate(match.endsAt)}`
    : `${totalWeeks(match.startedAt, match.endsAt)} weeks (until ${slackDate(match.endsAt)})`;
  blocks.push(
    header("🎉 You've been matched!"),
    section(
      `👋 ${mention(match.mentor)} and ${mention(match.mentee)}, welcome to your mentorship!\n` +
        `You've been paired in *${cohort.name}* (<#${cohort.channelId}>).`,
    ),
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*🧭 Mentor*\n${mention(match.mentor)}` },
        { type: "mrkdwn", text: `*🌱 Mentee*\n${mention(match.mentee)}` },
        { type: "mrkdwn", text: `*📅 Duration*\n${duration}` },
        { type: "mrkdwn", text: `*🗓️ Cadence*\n${CADENCE_SHORT[cohort.meetingCadence]}` },
      ],
    },
  );
  if (topics.length) blocks.push(section(`*🤝 You both care about:* ${formatTopics(topics)}`));
  const note = match.pairingNote?.trim();
  if (note) {
    const by = match.createdBySlackId ? ` from <@${match.createdBySlackId}>` : "";
    blocks.push(section(`*💬 Pairing note${by}*\n${quoted(note)}`));
  }
  blocks.push(
    divider(),
    section(
      "*✅ First steps*\n" +
        `1. *Schedule your first chat* and agree on a *Shared Goal* for this cycle. Save it below so you both see it on App Home. We recommend meeting *${CADENCE_PHRASE[cohort.meetingCadence]}*.\n` +
        "2. *Log session notes anytime* with `/mentor-notes` or *Log Session*: topics, takeaways and growth wins, action items, and resources you shared.",
    ),
    {
      type: "actions",
      elements: [
        {
          type: "button",
          action_id: IDS.actions.setGoal,
          value: match.id,
          style: "primary",
          text: plain(match.mainGoal ? "🎯 Update Shared Goal" : "🎯 Set Shared Goal"),
        },
        { type: "button", action_id: IDS.actions.logNote, value: match.id, text: plain("📝 Log Session") },
      ],
    },
    context(
      "💡 Open Mentorship Connect's *Home* tab anytime to see your active matches, update your shared goal, manage your profile and resources, or wrap up the cycle.",
    ),
  );
  const where = ` (${match.cohort.name})`;
  return { text: `You've been matched${where}: ${match.mentor.displayName} ↔ ${match.mentee.displayName}`, blocks };
}

export function noteCardMessage(
  note: { authorSlackId: string; agendaTopics: string; takeaways: string; actionItems: string; resources?: string | null; createdAt: Date },
  matchId: string,
): Message {
  const resources = formatResources(note.resources);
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
      // Resources get their own easy-to-scan bullet list, so links and books are easy to find later.
      ...(resources ? [section(clip(`*📚 Resources shared*\n${resources}`))] : []),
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
          { type: "button", action_id: IDS.actions.wrapUp, value: match.id, text: plain("🏁 Wrap up & give feedback") },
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

/**
 * Posted when a match ends: by a partner wrapping up, automatically at endsAt, or by an admin.
 * Always invites both partners to share feedback (the button works on completed matches).
 */
export function completedMessage(opts: { matchId: string; bySlackId?: string; closedByAdmin?: boolean }): Message {
  const who = opts.closedByAdmin
    ? "The program team closed this mentorship."
    : opts.bySlackId
      ? `<@${opts.bySlackId}> wrapped up this mentorship.`
      : "This mentorship cycle has ended.";
  return {
    text: "Mentorship complete",
    blocks: [
      section(`🎓 ${who} Thank you both for investing in each other's growth! 💛`),
      section(
        "*🏁 Take a minute to wrap up:* rate the experience, leave your partner some kudos, and share private feedback with the program team.",
      ),
      {
        type: "actions",
        elements: [
          { type: "button", action_id: IDS.actions.wrapUp, value: opts.matchId, style: "primary", text: plain("🏁 Share Feedback") },
          { type: "button", action_id: IDS.actions.viewNotes, value: opts.matchId, text: plain("📚 View Past Notes") },
        ],
      },
      context("Your notes stay available. You'll be eligible for new matches next round unless you pause."),
    ],
  };
}

/** The optional "shared" tier of wrap-up feedback: a warm appreciation card in the group DM. */
export function kudosMessage(fromSlackId: string, to: { slackUserId: string; displayName: string; isDemo: boolean }, note: string): Message {
  return {
    text: `💛 Kudos from <@${fromSlackId}>`,
    blocks: [
      section(`💛 *Kudos from <@${fromSlackId}> to ${mention(to)}*`),
      section(quoted(note)),
      context("Shared as part of wrapping up this mentorship cycle."),
    ],
  };
}

/**
 * DM to admins when someone leaves a cohort channel while in an active match there.
 * Each match gets its own actions block (block_id `left:<matchId>`) so closing one
 * leaves the others clickable.
 */
export function memberLeftAdminMessage(
  leaverSlackId: string,
  cohort: { id: string; name: string; channelId: string },
  matches: MatchWithPeople[],
): Message {
  const blocks: KnownBlock[] = [
    section(
      `👋 <@${leaverSlackId}> left <#${cohort.channelId}> (*${cohort.name}*) and still has ${matches.length} active mentorship${matches.length === 1 ? "" : "s"} there. ` +
        "Their participation in this cohort has been paused.",
    ),
  ];
  for (const m of matches) {
    blocks.push(section(`🧭 ${mention(m.mentor)} → 🌱 ${mention(m.mentee)} · ends ${slackDate(m.endsAt)}`), {
      type: "actions",
      block_id: `left:${m.id}`,
      elements: [
        {
          type: "button",
          action_id: IDS.actions.adminCloseMatch,
          value: m.id,
          text: plain("🏁 Close match"),
          confirm: {
            title: plain("Close this mentorship?"),
            text: { type: "mrkdwn", text: "Both partners are told in their group DM and invited to share feedback." },
            confirm: plain("Close it"),
            deny: plain("Cancel"),
          },
        },
        { type: "button", action_id: IDS.actions.createManualMatch, value: cohort.id, text: plain("🤝 Reassign (Create Manual Match)") },
      ],
    });
  }
  return { text: `${leaverSlackId} left ${cohort.name} with active mentorships`, blocks };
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
  // Until an admin saves Configure Cohort, the card guides admins to set it up first and shows
  // no matching button (matching on unconfigured defaults is refused anyway).
  const configured = cohort.isConfigured;
  const how = !configured
    ? "Program admins are setting this program up. Matching starts once it's configured"
    : manual
      ? "Program admins pair mentors and mentees by hand"
      : "I'll pair mentees with mentors *in this channel* who share their interests";
  const preassigned = hasDesignations(cohort);
  // This card is one shared channel message, so everyone sees the admin buttons. None of them may
  // use a Slack `confirm`: Slack would show it to non-admins before the server can check. Instead
  // the handlers check admin status first: non-admins get an "only admins" note naming the admins,
  // and Run Auto-Match opens an app-built confirmation for admins only.
  const buttons: ActionsBlockElement[] = [
    { type: "button", action_id: IDS.actions.editProfile, value: cohort.id, style: "primary", text: plain("🚀 Set Up My Profile") },
  ];
  if (configured && manual) {
    buttons.push({ type: "button", action_id: IDS.actions.createManualMatch, value: cohort.id, text: plain("🤝 Create Manual Match (Admin)") });
  } else if (configured && cohort.matchingMode === "AUTO") {
    buttons.push({ type: "button", action_id: IDS.actions.runAutoMatch, value: cohort.id, text: plain("⚡ Run Auto-Match Now (Admin)") });
  }
  buttons.push({ type: "button", action_id: IDS.actions.configureCohort, value: cohort.id, text: plain("⚙️ Configure Cohort (Admin)") });

  return {
    text: `${cohort.name} is now a Mentorship Connect cohort`,
    blocks: [
      header("🤝 This channel is now a mentorship cohort"),
      section(
        `Hi everyone! <#${cohort.channelId}> is now the *${cohort.name}* mentorship cohort.\n\n` +
          `• ${how}.\n` +
          `• Each pair gets a private group DM with conversation prompts and a shared notes log.` +
          (configured
            ? `\n• Mentorships run ${programLengthText(cohort)}, and pairs meet *${CADENCE_PHRASE[cohort.meetingCadence]}*.`
            : ""),
      ),
      section(
        preassigned
          ? "*To take part:* set up your profile. The program team has already assigned roles, so you'll just pick your focus topics and add a short bio."
          : "*To take part:* set up your profile and choose whether you're a mentor, a mentee, or both.",
      ),
      { type: "actions", elements: buttons },
      context(
        !configured
          ? "👋 *Admins:* configure this program first (duration, cadence, role locks and matching mode) with *⚙️ Configure Cohort (Admin)* above or on Mentorship Connect's Home tab."
          : manual
            ? "🔒 *Create Manual Match* and *Configure Cohort* are for program admins."
            : "🔒 *Run Auto-Match Now* and *Configure Cohort* are for program admins.",
      ),
    ],
  };
}
