import type { ActionsBlockElement, KnownBlock, View } from "@slack/types";
import { designatedMentees, designatedMentors, hasDesignations, type Cohort, type RoleLock } from "../../services/cohort.service";
import type { MatchingMode } from "../../generated/prisma/client";
import type { Org } from "../../services/orgConfig.service";
import type { MatchWithPeople } from "../../services/match.service";
import type { Profile } from "../../services/profile.service";
import { DAY_NAMES, slackDate, totalWeeks, weekOfCycle } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { context, divider, header, plain, programLengthText, section } from "./common";
import { goalButton } from "./messages";

const ROLE_LABEL = { MENTOR: "🧭 Mentor", MENTEE: "🌱 Mentee", BOTH: "🔄 Mentor & Mentee" } as const;

export interface AdminData {
  activeProfiles: number;
  cohorts: { cohort: Cohort; activeMatches: number }[];
}

export interface HomeInput {
  profile: Profile;
  matches: MatchWithPeople[];
  org: Org;
  /** Active cohort channels this person is a member of. */
  myCohorts: Cohort[];
  admin?: AdminData;
  /** Set when a cohort pre-assigns this person's role. */
  roleLock?: RoleLock | null;
  now?: Date;
}

export function buildHomeView({ profile, matches, org, myCohorts, admin, roleLock, now = new Date() }: HomeInput): View {
  const topics = parseTopics(profile.topics);
  const isSetUp = topics.length > 0;
  const blocks: KnownBlock[] = [header("🤝 Mentorship Connect")];

  if (!isSetUp) {
    blocks.push(
      section(
        `*Welcome, ${profile.displayName}!* 👋\nMentorship Connect runs mentorship programs inside Slack channels. Set up your profile so we can pair you with a mentor or mentee in your program who shares your interests.`,
      ),
    );
  }

  // ── Profile ────────────────────────────────────────────────
  const status = profile.isActive ? "🟢 Active — available for matching" : "⏸️ Paused — not being matched";
  const fields = [
    `*Status*\n${status}`,
    `*Role*\n${ROLE_LABEL[profile.role]}${roleLock ? " 🔒" : ""}`,
  ];
  if (profile.role !== "MENTEE") fields.push(`*Max mentees*\n${profile.maxMentees}`);

  blocks.push(
    divider(),
    {
      type: "section",
      text: { type: "mrkdwn", text: "*Your profile*" },
      accessory: {
        type: "button",
        action_id: IDS.actions.editProfile,
        text: plain(isSetUp ? "✏️ Edit Profile" : "🚀 Set Up Profile"),
        ...(isSetUp ? {} : { style: "primary" as const }),
      },
    },
    { type: "section", fields: fields.map((text) => ({ type: "mrkdwn", text })) },
    ...(roleLock ? [context(`🔒 ${roleLock.note}`)] : []),
    section(`*Topics*\n${formatTopics(topics)}`),
  );
  if (profile.bio.trim()) blocks.push(section(`*Bio*\n${profile.bio.trim()}`));

  // ── Programs (channel cohorts) ─────────────────────────────
  blocks.push(divider(), section("*🎓 Your mentorship programs*"));
  if (myCohorts.length === 0) {
    blocks.push(
      section(
        "You're not in a mentorship program yet. 👋\n" +
          "Every Mentorship Connect program lives in its own Slack channel. To join one:\n" +
          "1. Ask your People team which channel your program uses (e.g. `#mentorship` or `#summer-2026-interns`).\n" +
          "2. Join that channel.\n" +
          "3. Set up your profile here so you can be matched.",
      ),
    );
  }
  for (const c of myCohorts) {
    const assigned = designatedMentees(c).includes(profile.slackUserId)
      ? "🌱 Mentee 🔒"
      : designatedMentors(c).includes(profile.slackUserId)
        ? "🧭 Mentor 🔒"
        : ROLE_LABEL[profile.role];
    blocks.push(
      section(`*${c.name}*  <#${c.channelId}>`),
      context(
        `Your role: ${assigned}`,
        c.matchingMode === "AUTO" ? `⚡ Auto-matched on ${DAY_NAMES[org.matchDayOfWeek]}s` : "✋ Pairings made by the program team",
        `Mentorships run ${programLengthText(c, now)}`,
      ),
    );
  }

  // ── Matches ────────────────────────────────────────────────
  blocks.push(divider(), section("*Your mentorships*"));
  if (matches.length === 0) {
    const autoCohort = myCohorts.some((c) => c.matchingMode === "AUTO");
    blocks.push(
      context(
        !myCohorts.length
          ? "Once you're in a program channel, your matches will show up here."
          : !(profile.isActive && isSetUp)
            ? "No active match. Set up your profile and make sure you're *Active* to be matched."
            : autoCohort
              ? `No active match yet. The next matching round runs on *${DAY_NAMES[org.matchDayOfWeek]}*.`
              : "No active match yet. Your program team will pair you soon.",
      ),
    );
  }
  for (const m of matches) {
    const iAmMentor = m.mentorId === profile.id;
    const partner = iAmMentor ? m.mentee : m.mentor;
    const who = partner.isDemo ? `*${partner.displayName}*` : `<@${partner.slackUserId}>`;
    const total = totalWeeks(m.startedAt, m.endsAt);
    const week = Math.min(weekOfCycle(m.startedAt, now), total);
    blocks.push(
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `${iAmMentor ? "🧭 You're mentoring" : "🌱 Your mentor is"} ${who}\n*Shared topics:* ${formatTopics(parseTopics(m.matchedTopics), "_—_")}`,
        },
        accessory: {
          type: "button",
          action_id: IDS.actions.logNote,
          value: m.id,
          text: plain("📝 Log Note"),
        },
      },
      // The shared goal is the most important thing on the card, so it gets its own prominent block.
      m.mainGoal
        ? section(`🎯 *Main goal*\n>${m.mainGoal.replace(/\n/g, "\n>")}`)
        : context("🎯 _No main goal yet. Agree on one with your partner and set it below._"),
      context(
        `📅 Week *${week}* of ${total}`,
        `Ends ${slackDate(m.endsAt)}`,
        `🎓 ${m.cohort.name}`,
        m.channelId ? `<#${m.channelId}>` : "_demo match — no DM_",
      ),
      {
        type: "actions",
        elements: [
          goalButton(m, m.mainGoal ? undefined : "primary"),
          { type: "button", action_id: IDS.actions.viewNotes, value: m.id, text: plain("📚 View Past Notes") },
        ],
      },
    );
  }

  // ── Admin ──────────────────────────────────────────────────
  if (profile.isAdmin && admin) blocks.push(...adminBlocks(org, admin));

  return { type: "home", blocks };
}

const MODE_LABEL: Record<MatchingMode, string> = { AUTO: "⚡ Auto-Match", MANUAL: "✋ Manual", BROWSE: "🔍 Browse (V2)" };

const lastRun = (at: Date | null) => (at ? `last auto-match ${slackDate(at, "{date_short} {time}")}` : "auto-match hasn't run yet");

/** Buttons for one cohort: auto-match (AUTO cohorts), manual match, and settings. */
function cohortActions(cohort: Cohort): KnownBlock {
  const elements: ActionsBlockElement[] = [];
  if (cohort.matchingMode === "AUTO") {
    elements.push({
      type: "button",
      action_id: IDS.actions.runAutoMatch,
      value: cohort.id,
      style: "primary",
      text: plain("⚡ Match Cohort Now"),
      confirm: {
        title: plain("Run matching now?"),
        text: { type: "mrkdwn", text: "This pairs every eligible mentee in this channel right away and opens their group DMs." },
        confirm: plain("Run it"),
        deny: plain("Cancel"),
      },
    });
  }
  elements.push(
    {
      type: "button",
      action_id: IDS.actions.createManualMatch,
      value: cohort.id,
      ...(cohort.matchingMode === "MANUAL" ? { style: "primary" as const } : {}),
      text: plain("🤝 Create Manual Match"),
    },
    { type: "button", action_id: IDS.actions.configureCohort, value: cohort.id, text: plain("✏️ Edit Cohort") },
  );
  return { type: "actions", elements };
}

function adminBlocks(org: Org, admin: AdminData): KnownBlock[] {
  const blocks: KnownBlock[] = [
    divider(),
    header("🛠️ Admin"),
    context(
      `👥 *${admin.activeProfiles}* active profiles`,
      `📅 Weekly auto-match on *${DAY_NAMES[org.matchDayOfWeek]}*`,
      `💬 Check-ins every *${org.checkinFrequencyWeeks}* weeks`,
    ),
    section("*🎓 Cohort Channels*"),
    context("Every program is a Slack channel. For an open, company-wide program, create a public channel like `#mentorship` and invite the bot."),
  ];

  if (admin.cohorts.length === 0) {
    blocks.push(
      section(
        "*No programs yet.* To start one, create a channel for it, add the mentors and mentees, and run `/invite @Mentorship Connect` there. The bot posts a setup card in the channel.",
      ),
    );
  }
  for (const { cohort, activeMatches } of admin.cohorts) {
    blocks.push(
      section(
        `*${cohort.name}*  <#${cohort.channelId}>\n${MODE_LABEL[cohort.matchingMode]} · runs ${programLengthText(cohort)} · *${activeMatches}* active matches`,
      ),
      context(
        cohort.matchingMode === "AUTO"
          ? lastRun(cohort.lastMatchRunAt)
          : "✋ *Manual cohort:* use *🤝 Create Manual Match* to pair a mentor and mentee from this program",
        ...(hasDesignations(cohort)
          ? [`🔒 Roles pre-assigned: ${designatedMentees(cohort).length} mentees · ${designatedMentors(cohort).length} mentors`]
          : []),
      ),
      cohortActions(cohort),
    );
  }
  blocks.push(context("🔒 *Browse & Request* (mentees pick from a mentor directory): _coming in V2_"));
  return blocks;
}
