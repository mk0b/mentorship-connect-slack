import type { ActionsBlockElement, KnownBlock, View } from "@slack/types";
import { designatedMentees, designatedMentors, hasDesignations, type Cohort, type RoleLock } from "../../services/cohort.service";
import type { MatchingMode } from "../../generated/prisma/client";
import type { Org } from "../../services/orgConfig.service";
import type { MatchWithPeople } from "../../services/match.service";
import type { Profile } from "../../services/profile.service";
import { DAY_NAMES, slackDate, totalWeeks, weekOfCycle } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { GENERAL_POOL, IDS } from "../ids";
import { context, divider, header, plain, programLengthText, section } from "./common";
import { goalButton } from "./messages";

const ROLE_LABEL = { MENTOR: "🧭 Mentor", MENTEE: "🌱 Mentee", BOTH: "🔄 Mentor & Mentee" } as const;

export interface AdminData {
  activeProfiles: number;
  generalActiveMatches: number;
  cohorts: { cohort: Cohort; activeMatches: number }[];
}

export interface HomeInput {
  profile: Profile;
  matches: MatchWithPeople[];
  org: Org;
  admin?: AdminData;
  /** Set when a cohort pre-assigns this person's role. */
  roleLock?: RoleLock | null;
  now?: Date;
}

export function buildHomeView({ profile, matches, org, admin, roleLock, now = new Date() }: HomeInput): View {
  const topics = parseTopics(profile.topics);
  const isSetUp = topics.length > 0;
  const blocks: KnownBlock[] = [header("🤝 Mentorship Connect")];

  if (!isSetUp) {
    blocks.push(
      section(
        `*Welcome, ${profile.displayName}!* 👋\nSet up your profile so we can pair you with a mentor or mentee who shares your interests. Matches run in *${org.cycleWeeks}-week cycles* with check-ins every ${org.checkinFrequencyWeeks} weeks.`,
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

  // ── Matches ────────────────────────────────────────────────
  blocks.push(divider(), section("*Your mentorships*"));
  if (matches.length === 0) {
    blocks.push(
      context(
        profile.isActive && isSetUp
          ? `No active match yet. The next matching round runs on *${DAY_NAMES[org.matchDayOfWeek]}*.`
          : "No active match. Set up your profile and make sure you're *Active* to be matched.",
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
        m.cohort ? `🎓 ${m.cohort.name}` : "🌐 General pool",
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

/** Buttons for one matching scope: auto-match (AUTO scopes), manual match, and settings. */
function scopeActions(mode: MatchingMode, scopeValue: string, settingsLabel: string, isCohort: boolean): KnownBlock {
  const elements: ActionsBlockElement[] = [];
  if (mode === "AUTO") {
    elements.push({
      type: "button",
      action_id: IDS.actions.runAutoMatch,
      value: scopeValue,
      style: "primary",
      text: plain(isCohort ? "⚡ Match Cohort Now" : "⚡ Run Auto-Match Now"),
      confirm: {
        title: plain("Run matching now?"),
        text: {
          type: "mrkdwn",
          text: isCohort
            ? "This pairs every eligible mentee in this channel right away and opens their group DMs."
            : "This pairs every eligible mentee in the workspace right away and opens their group DMs.",
        },
        confirm: plain("Run it"),
        deny: plain("Cancel"),
      },
    });
  }
  elements.push(
    {
      type: "button",
      action_id: IDS.actions.createManualMatch,
      value: scopeValue,
      ...(mode === "MANUAL" ? { style: "primary" as const } : {}),
      text: plain("🤝 Create Manual Match"),
    },
    { type: "button", action_id: IDS.actions.configureCohort, value: scopeValue, text: plain(settingsLabel) },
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
    // General pool
    section(
      `*🌐 General Workspace Pool*\n${MODE_LABEL[org.matchingMode]} · runs ${programLengthText(org)} · *${admin.generalActiveMatches}* active matches`,
    ),
    context(`Everyone with an active profile · ${lastRun(org.lastMatchRunAt)}`),
    scopeActions(org.matchingMode, GENERAL_POOL, "⚙️ Pool Settings", false), // Slack rejects empty button values
    divider(),
    section("*🎓 Channel Cohorts*"),
  ];

  if (admin.cohorts.length === 0) {
    blocks.push(context("No cohorts yet. Invite *@Mentorship Connect* to a channel (e.g. `/invite @Mentorship Connect`) to turn it into a cohort."));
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
      scopeActions(cohort.matchingMode, cohort.id, "✏️ Edit Cohort", true),
    );
  }
  blocks.push(context("🔒 *Browse & Request* (mentees pick from a mentor directory): _coming in V2_"));
  return blocks;
}
