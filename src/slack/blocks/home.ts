import type { ActionsBlockElement, KnownBlock, View } from "@slack/types";
import { designatedMentees, designatedMentors, hasDesignations, type Cohort } from "../../services/cohort.service";
import { effectiveRole, type ProgramRow } from "../../services/membership.service";
import type { MatchingMode } from "../../generated/prisma/client";
import type { Org } from "../../services/orgConfig.service";
import type { MatchWithPeople } from "../../services/match.service";
import type { Profile } from "../../services/profile.service";
import { DAY_NAMES, slackDate, totalWeeks, weekOfCycle } from "../../lib/time";
import { formatTopics, parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { context, divider, header, plain, programLengthText, section } from "./common";
import { goalButton } from "./messages";
import { CADENCE_PHRASE } from "../../lib/cadence";
import { ROLE_LABEL } from "./profileModal";

export interface AdminData {
  /** Distinct people with at least one active cohort membership. */
  activeMembers: number;
  cohorts: { cohort: Cohort; activeMatches: number; activeMembers: number }[];
}

export interface HomeInput {
  profile: Profile;
  matches: MatchWithPeople[];
  org: Org;
  /** Active cohort channels this person is in, with their per-cohort membership and any role lock. */
  programs: ProgramRow[];
  admin?: AdminData;
  now?: Date;
}

/** "🌱 Mentee 🔒", "🔄 Mentor & Mentee · ⏸️ Paused", or a nudge if they haven't chosen yet. */
function roleText(row: ProgramRow): string {
  const role = effectiveRole(row);
  if (!role) return "⚠️ _Role not chosen yet: open *Edit Profile* to pick one_";
  const paused = !row.lockedRole && row.membership && !row.membership.isActive;
  return `${ROLE_LABEL[role]}${row.lockedRole ? " 🔒" : ""}${paused ? " · ⏸️ Paused" : ""}`;
}

export function buildHomeView({ profile, matches, org, programs, admin, now = new Date() }: HomeInput): View {
  const topics = parseTopics(profile.topics);
  const isSetUp = topics.length > 0;
  const blocks: KnownBlock[] = [header("🤝 Mentorship Connect")];

  if (profile.needsSetup) {
    // Auto-created from a cohort channel: they're already in the program, so invite them to personalize.
    const programNames = programs.map((p) => `*${p.cohort.name}*`).join(", ");
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          `*Welcome, ${profile.displayName}!* 👋\nYou've been added to ${programNames || "a mentorship program"} as a member of its channel. ` +
          "Take a minute to personalize your profile: add your topics and a short bio, and check your role, so we can find you a great match.",
      },
      accessory: { type: "button", action_id: IDS.actions.editProfile, style: "primary", text: plain("✨ Personalize Profile") },
    });
  } else if (!isSetUp) {
    blocks.push(
      section(
        `*Welcome, ${profile.displayName}!* 👋\nMentorship Connect runs mentorship programs inside Slack channels. Set up your profile so we can pair you with a mentor or mentee in your program who shares your interests.`,
      ),
    );
  }

  // ── Profile (shared across programs) ───────────────────────
  blocks.push(
    divider(),
    {
      type: "section",
      text: { type: "mrkdwn", text: "*Your profile*\n_Shared across all your programs. Your role is set per program below._" },
      accessory: {
        type: "button",
        action_id: IDS.actions.editProfile,
        text: plain(isSetUp ? "✏️ Edit Profile" : "🚀 Set Up Profile"),
        ...(isSetUp ? {} : { style: "primary" as const }),
      },
    },
    section(`*Topics*\n${formatTopics(topics)}`),
  );
  if (profile.bio.trim()) blocks.push(section(`*Bio*\n${profile.bio.trim()}`));

  // ── Programs (channel cohorts) with your role in each ──────
  blocks.push(divider(), section("*🎓 Your mentorship programs*"));
  if (programs.length === 0) {
    blocks.push(
      section(
        "You're not in a mentorship program yet. 👋\n" +
          "Every Mentorship Connect program lives in its own Slack channel. To join one:\n" +
          "1. Ask your People team which channel your program uses (e.g. `#mentorship` or `#summer-2026-interns`).\n" +
          "2. Join that channel.\n" +
          "3. Set up your profile here and choose your role in that program.",
      ),
    );
  }
  for (const row of programs) {
    const c = row.cohort;
    blocks.push(
      section(`*${c.name}*  <#${c.channelId}>\nYour role: ${roleText(row)}`),
      context(
        c.matchingMode === "AUTO" ? `⚡ Auto-matched on ${DAY_NAMES[org.matchDayOfWeek]}s` : "✋ Pairings made by the program team",
        `Mentorships run ${programLengthText(c, now)}`,
        `🗓️ Meet ${CADENCE_PHRASE[c.meetingCadence]}`,
      ),
    );
  }

  // ── Matches ────────────────────────────────────────────────
  blocks.push(divider(), section("*Your mentorships*"));
  if (matches.length === 0) {
    // Eligible somewhere = a chosen (or locked) role in a program where they're not paused.
    const activeIn = programs.filter((p) => effectiveRole(p) && (p.lockedRole || p.membership?.isActive));
    const autoCohort = activeIn.some((p) => p.cohort.matchingMode === "AUTO");
    blocks.push(
      context(
        !programs.length
          ? "Once you're in a program channel, your matches will show up here."
          : !(isSetUp && activeIn.length)
            ? "No active match. Set up your profile, choose your role in a program and make sure you're *Active* there to be matched."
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
          { type: "button", action_id: IDS.actions.wrapUp, value: m.id, text: plain("🏁 Complete / Wrap Up Cycle") },
        ],
      },
    );
  }

  // ── Admin ──────────────────────────────────────────────────
  if (profile.isAdmin && admin) blocks.push(...adminBlocks(org, admin));

  return { type: "home", blocks };
}

const MODE_LABEL: Record<MatchingMode, string> = { AUTO: "⚡ Auto-Match", MANUAL: "✋ Manual", BROWSE: "🔍 Browse (V2)" };


/**
 * One cohort's admin row, in one of two states (see "Configure-First Cohort Setup" in PRODUCT_NOTES):
 *  - Setup Needed (!isConfigured): a prompt to configure, Configure Cohort + Update My Profile,
 *    and no matching buttons, so new admins aren't tempted to match on unconfigured defaults.
 *  - Configured: a compact inline summary plus ONLY the matching button for the saved mode.
 * Everything is inline in App Home; no extra "admin menu" modal hop.
 */
function cohortAdminRow({ cohort, activeMatches, activeMembers }: AdminData["cohorts"][number]): KnownBlock[] {
  const configure = (primary: boolean): ActionsBlockElement => ({
    type: "button",
    action_id: IDS.actions.configureCohort,
    value: cohort.id,
    ...(primary ? { style: "primary" as const } : {}),
    text: plain("⚙️ Configure Cohort"),
  });

  if (!cohort.isConfigured) {
    return [
      section(`*${cohort.name}*  <#${cohort.channelId}>  ·  🟡 *Setup Needed*`),
      context(
        `<#${cohort.channelId}> needs to be configured before matching: cycle length or end date, meeting cadence, role locks, and matching mode.`,
      ),
      {
        type: "actions",
        elements: [
          configure(true),
          { type: "button", action_id: IDS.actions.editProfile, value: cohort.id, text: plain("✏️ Update My Profile") },
        ],
      },
    ];
  }

  const roster =
    `*${activeMembers}* active members` +
    (hasDesignations(cohort) ? `\n🔒 ${designatedMentees(cohort).length} mentees · ${designatedMentors(cohort).length} mentors locked` : "");
  const fields = [
    `*Matching*\n${MODE_LABEL[cohort.matchingMode]}`,
    `*Duration*\nRuns ${programLengthText(cohort)}`,
    `*Cadence*\nMeet ${CADENCE_PHRASE[cohort.meetingCadence]}`,
    `*Roster*\n${roster}`,
    `*Active pairs*\n*${activeMatches}*`,
    ...(cohort.matchingMode === "AUTO" ? [`*Last auto-match*\n${cohort.lastMatchRunAt ? slackDate(cohort.lastMatchRunAt, "{date_short} {time}") : "Not run yet"}`] : []),
  ];

  // Only the matching button for the saved mode, next to Configure Cohort.
  const elements: ActionsBlockElement[] = [];
  const extra: KnownBlock[] = [];
  switch (cohort.matchingMode) {
    case "AUTO":
      elements.push({
        type: "button",
        action_id: IDS.actions.runAutoMatch,
        value: cohort.id,
        style: "primary",
        text: plain("⚡ Run Auto Match"),
        // Slack `confirm` is fine here: App Home's admin section is only shown to admins.
        confirm: {
          title: plain("Run matching now?"),
          text: { type: "mrkdwn", text: "This pairs every eligible mentee in this channel right away and opens their group DMs." },
          confirm: plain("Run it"),
          deny: plain("Cancel"),
        },
      });
      break;
    case "MANUAL":
      elements.push({ type: "button", action_id: IDS.actions.createManualMatch, value: cohort.id, style: "primary", text: plain("🤝 Pair Manually") });
      break;
    case "BROWSE":
      extra.push(context("🔍 *Browse & Request* is coming in V2. Switch to Auto-Match or Manual in Configure Cohort to pair people today."));
      break;
    default: {
      const unreachable: never = cohort.matchingMode;
      throw new Error(`Unknown matching mode: ${unreachable}`);
    }
  }
  elements.push(configure(false));

  return [
    section(`*${cohort.name}*  <#${cohort.channelId}>  ·  🟢 Configured`),
    { type: "section", fields: fields.map((text) => ({ type: "mrkdwn" as const, text })) },
    ...extra,
    { type: "actions", elements },
  ];
}

function adminBlocks(org: Org, admin: AdminData): KnownBlock[] {
  const blocks: KnownBlock[] = [
    divider(),
    header("🛠️ Admin"),
    context(
      `👥 *${admin.activeMembers}* active participants`,
      `📅 Weekly auto-match on *${DAY_NAMES[org.matchDayOfWeek]}*`,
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
  for (const row of admin.cohorts) blocks.push(...cohortAdminRow(row));
  blocks.push(context("🔒 *Browse & Request* (mentees pick from a mentor directory): _coming in V2_"));
  return blocks;
}
