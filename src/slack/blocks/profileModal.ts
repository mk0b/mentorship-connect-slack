import type { KnownBlock, PlainTextOption as Option, View } from "@slack/types";
import { TOPICS } from "../../config/topics";
import type { ProgramRow } from "../../services/membership.service";
import type { Profile } from "../../services/profile.service";
import { parseTopics } from "../../lib/topics";
import { IDS, roleBlockId, statusBlockId } from "../ids";
import { context, plain, section } from "./common";

const roleOptions: Option[] = [
  { text: plain("🌱 Mentee — I want guidance"), value: "MENTEE" },
  { text: plain("🧭 Mentor — I want to give guidance"), value: "MENTOR" },
  { text: plain("🔄 Both"), value: "BOTH" },
];
const statusOptions: Option[] = [
  { text: plain("🟢 Active — include me in matching"), value: "active" },
  { text: plain("⏸️ Paused — skip me for now"), value: "paused" },
];
const topicOptions: Option[] = TOPICS.map((t) => ({ text: plain(t.label), value: t.value }));

export const ROLE_LABEL = { MENTOR: "🧭 Mentor", MENTEE: "🌱 Mentee", BOTH: "🔄 Mentor & Mentee" } as const;

/** Slack modals cap at 100 blocks; each cohort uses up to 3. */
export const MAX_PROFILE_COHORTS = 20;

/** Which cohorts' role inputs are in the modal, so the submit handler knows what to read. */
export interface ProfileModalMeta {
  cohortIds: string[];
}

/**
 * Set Up My Profile. Topics, bio and max mentees are shared across all programs. Then
 * there's one role section per cohort the person is in: locked (read-only) if the cohort
 * pre-assigns them, otherwise a free Mentor / Mentee / Both choice plus Active/Paused.
 * `focusCohortId` (e.g. opened from that cohort's channel card) is listed first.
 */
export function buildProfileModal(profile: Profile, programs: ProgramRow[], focusCohortId?: string): View {
  const P = IDS.profile;
  const selectedTopics = new Set(parseTopics(profile.topics));
  const initialTopics = topicOptions.filter((o) => selectedTopics.has(o.value!));
  const rows = [...programs]
    .sort((a, b) => Number(b.cohort.id === focusCohortId) - Number(a.cohort.id === focusCohortId))
    .slice(0, MAX_PROFILE_COHORTS);
  // Max mentees is pointless if every program locks this person as a Mentee.
  const canMentor = rows.length === 0 || rows.some((r) => r.lockedRole !== "MENTEE");

  const blocks: KnownBlock[] = [
    context("📝 *Shared across all your programs:* your topics, bio, go-to resources and how many people you can mentor."),
    {
      type: "input",
      block_id: P.topics,
      label: plain("Topics"),
      hint: plain("What you want to learn about (as a mentee) or can help with (as a mentor)."),
      element: {
        type: "multi_static_select",
        action_id: P.topics,
        placeholder: plain("Pick a few topics"),
        options: topicOptions,
        ...(initialTopics.length ? { initial_options: initialTopics } : {}),
      },
    },
    {
      type: "input",
      block_id: P.bio,
      optional: true,
      label: plain("Short bio"),
      element: {
        type: "plain_text_input",
        action_id: P.bio,
        multiline: true,
        max_length: 500,
        placeholder: plain("Your role, experience, and what you're hoping to get out of mentorship"),
        ...(profile.bio ? { initial_value: profile.bio } : {}),
      },
    },
  ];

  blocks.push({
    type: "input",
    block_id: P.defaultResources,
    optional: true,
    label: plain("🧰 Your go-to resources (optional)"),
    hint: plain("Links, videos or books you often recommend, one per line. Attach them to any session note in one click."),
    element: {
      type: "plain_text_input",
      action_id: P.defaultResources,
      multiline: true,
      max_length: 2000,
      placeholder: plain("e.g. a favorite talk, a course link, or “Staff Engineer” by Will Larson"),
      ...(profile.defaultResources ? { initial_value: profile.defaultResources } : {}),
    },
  });

  if (canMentor) {
    blocks.push({
      type: "input",
      block_id: P.maxMentees,
      label: plain("Max mentees"),
      hint: plain("Only used where you're a mentor. This is your total across all programs."),
      element: {
        type: "number_input",
        action_id: P.maxMentees,
        is_decimal_allowed: false,
        min_value: "1",
        max_value: "5",
        initial_value: String(profile.maxMentees),
      },
    });
  }

  blocks.push({ type: "divider" }, section("*🎓 Your role in each program*"));
  if (rows.length === 0) {
    blocks.push(
      context(
        "You're not in any mentorship program channel yet. Join your program's channel (ask your People team which one), then come back here to choose your role in it.",
      ),
    );
  }

  for (const { cohort, membership, lockedRole } of rows) {
    blocks.push(section(`*${cohort.name}*  <#${cohort.channelId}>`));
    if (lockedRole) {
      blocks.push(
        context(`🔒 Your role is set to *${lockedRole === "MENTEE" ? "Mentee" : "Mentor"}* for ${cohort.name} by the program team.`),
      );
      continue;
    }
    const initialRole = roleOptions.find((o) => o.value === membership?.role);
    blocks.push(
      {
        type: "input",
        block_id: roleBlockId(cohort.id),
        label: plain(`Your role in ${cohort.name}`.slice(0, 150)),
        element: {
          type: "radio_buttons",
          action_id: P.role,
          options: roleOptions,
          ...(initialRole ? { initial_option: initialRole } : {}),
        },
      },
      {
        type: "input",
        block_id: statusBlockId(cohort.id),
        label: plain(`Status in ${cohort.name}`.slice(0, 150)),
        element: {
          type: "radio_buttons",
          action_id: P.status,
          options: statusOptions,
          initial_option: statusOptions[membership && !membership.isActive ? 1 : 0],
        },
      },
    );
  }

  const meta: ProfileModalMeta = { cohortIds: rows.map((r) => r.cohort.id) };
  return {
    type: "modal",
    callback_id: IDS.views.profile,
    private_metadata: JSON.stringify(meta),
    title: plain("Mentorship Profile"),
    submit: plain("Save"),
    close: plain("Cancel"),
    blocks,
  };
}
