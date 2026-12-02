import type { KnownBlock, PlainTextOption, View } from "@slack/types";
import { designatedMentees, designatedMentors, type Cohort } from "../../services/cohort.service";
import type { Org } from "../../services/orgConfig.service";
import { GENERAL_POOL, IDS } from "../ids";
import { context, plain } from "./common";

const modeOptions: PlainTextOption[] = [
  { text: plain("⚡ Auto-Match: pair people automatically by shared topics"), value: "AUTO" },
  { text: plain("✋ Manual: admins create every pairing by hand"), value: "MANUAL" },
];
const statusOptions: PlainTextOption[] = [
  { text: plain("🟢 Active"), value: "active" },
  { text: plain("⏸️ Inactive: no matching, hidden from the dashboard"), value: "inactive" },
];

export type SettingsTarget = { kind: "cohort"; cohort: Cohort } | { kind: "general"; org: Org };

/** Settings modal for a cohort, or for the general workspace pool (mode + cycle length only). */
export function buildSettingsModal(target: SettingsTarget): View {
  const C = IDS.cohort;
  const current = target.kind === "cohort" ? target.cohort : target.org;
  const blocks: KnownBlock[] = [];

  if (target.kind === "cohort") {
    blocks.push(context(`Channel: <#${target.cohort.channelId}>`), {
      type: "input",
      block_id: C.name,
      label: plain("Cohort name"),
      element: { type: "plain_text_input", action_id: C.name, initial_value: target.cohort.name, max_length: 80 },
    });
  } else {
    blocks.push(context("Applies to matching across the whole workspace (outside channel cohorts)."));
  }

  blocks.push(
    {
      type: "input",
      block_id: C.cycleWeeks,
      label: plain("Cycle length (weeks)"),
      hint: plain("Applies to new matches. Existing matches keep their end date."),
      element: {
        type: "number_input",
        action_id: C.cycleWeeks,
        is_decimal_allowed: false,
        min_value: "1",
        max_value: "52",
        initial_value: String(current.cycleWeeks),
      },
    },
    {
      type: "input",
      block_id: C.mode,
      label: plain("Matching mode"),
      element: {
        type: "radio_buttons",
        action_id: C.mode,
        options: modeOptions,
        initial_option: modeOptions.find((o) => o.value === current.matchingMode) ?? modeOptions[0],
      },
    },
    context("🔒 *Browse & Request* (mentees pick from a mentor directory): _coming in V2_"),
  );

  if (target.kind === "cohort") {
    // Seeded demo ids aren't real Slack users and would make Slack reject the modal.
    const real = (ids: string[]) => ids.filter((id) => !id.startsWith("UDEMO"));
    const mentees = real(designatedMentees(target.cohort));
    const mentors = real(designatedMentors(target.cohort));
    blocks.push(
      { type: "divider" },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: "*Role pre-assignment (optional)*\nPeople listed here get their role locked when they set up their profile. For example, interns can't sign up as mentors. Leave both empty to let everyone choose.",
        },
      },
      {
        type: "input",
        block_id: C.mentees,
        optional: true,
        label: plain("🌱 Designated Mentees (Optional)"),
        element: {
          type: "multi_users_select",
          action_id: C.mentees,
          placeholder: plain("e.g. this summer's interns"),
          ...(mentees.length ? { initial_users: mentees } : {}),
        },
      },
      {
        type: "input",
        block_id: C.mentors,
        optional: true,
        label: plain("🧭 Designated Mentors (Optional)"),
        element: {
          type: "multi_users_select",
          action_id: C.mentors,
          placeholder: plain("e.g. employee volunteers"),
          ...(mentors.length ? { initial_users: mentors } : {}),
        },
      },
      { type: "divider" },
    );
    blocks.push({
      type: "input",
      block_id: C.status,
      label: plain("Status"),
      element: {
        type: "radio_buttons",
        action_id: C.status,
        options: statusOptions,
        initial_option: statusOptions[target.cohort.isActive ? 0 : 1],
      },
    });
  }

  return {
    type: "modal",
    callback_id: IDS.views.cohort,
    private_metadata: target.kind === "cohort" ? target.cohort.id : GENERAL_POOL,
    title: plain(target.kind === "cohort" ? "Configure Cohort" : "General Pool Settings"),
    submit: plain("Save"),
    close: plain("Cancel"),
    blocks,
  };
}
