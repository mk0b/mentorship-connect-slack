import type { KnownBlock, PlainTextOption as Option, View } from "@slack/types";
import { TOPICS } from "../../config/topics";
import type { RoleLock } from "../../services/cohort.service";
import type { Profile } from "../../services/profile.service";
import { parseTopics } from "../../lib/topics";
import { IDS } from "../ids";
import { plain, section } from "./common";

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

const LOCKED_ROLE_LABEL = { MENTEE: "🌱 Mentee", MENTOR: "🧭 Mentor", BOTH: "🔄 Mentor & Mentee" } as const;

/** With a `lock`, the role is shown read-only (set by a cohort's pre-assignment). */
export function buildProfileModal(profile: Profile, lock: RoleLock | null = null): View {
  const P = IDS.profile;
  const selectedTopics = new Set(parseTopics(profile.topics));
  const initialTopics = topicOptions.filter((o) => selectedTopics.has(o.value!));
  const role = lock?.role ?? profile.role;
  const blocks: KnownBlock[] = [];

  if (lock) {
    blocks.push(section(`*Role:* ${LOCKED_ROLE_LABEL[lock.role]} 🔒\n${lock.note}`), {
      type: "context",
      elements: [{ type: "mrkdwn", text: "Your program team set this role. Just pick your focus topics and add a short bio." }],
    });
  } else {
    blocks.push({
      type: "input",
      block_id: P.role,
      label: plain("Role"),
      element: {
        type: "radio_buttons",
        action_id: P.role,
        options: roleOptions,
        initial_option: roleOptions.find((o) => o.value === role),
      },
    });
  }

  blocks.push(
    {
      type: "input",
      block_id: P.topics,
      label: plain("Topics"),
      hint: plain(
        lock?.role === "MENTEE"
          ? "What you'd like to learn about or get guidance on."
          : lock?.role === "MENTOR"
            ? "What you can help with or share experience on."
            : "What you want to learn about (mentees) or can help with (mentors).",
      ),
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
  );

  // Max mentees is meaningless for someone locked to Mentee.
  if (lock?.role !== "MENTEE") {
    blocks.push({
      type: "input",
      block_id: P.maxMentees,
      label: plain("Max mentees"),
      hint: plain(lock ? "How many mentees can you take on at once?" : "Only used if you're a mentor. How many mentees can you take on at once?"),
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

  blocks.push({
    type: "input",
    block_id: P.status,
    label: plain("Status"),
    element: {
      type: "radio_buttons",
      action_id: P.status,
      options: statusOptions,
      initial_option: statusOptions[profile.isActive ? 0 : 1],
    },
  });

  return {
    type: "modal",
    callback_id: IDS.views.profile,
    title: plain("Mentorship Profile"),
    submit: plain("Save"),
    close: plain("Cancel"),
    blocks,
  };
}
