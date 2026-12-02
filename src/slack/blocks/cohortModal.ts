import type { KnownBlock, PlainTextOption, View } from "@slack/types";
import { designatedMentees, designatedMentors, type Cohort } from "../../services/cohort.service";
import { toYmd } from "../../lib/time";
import { IDS } from "../ids";
import { context, plain, programLengthText, section } from "./common";

const modeOptions: PlainTextOption[] = [
  { text: plain("⚡ Auto-Match: pair people automatically by shared topics"), value: "AUTO" },
  { text: plain("✋ Manual: admins create every pairing by hand"), value: "MANUAL" },
];
const statusOptions: PlainTextOption[] = [
  { text: plain("🟢 Active"), value: "active" },
  { text: plain("⏸️ Inactive: no matching, hidden from the dashboard"), value: "inactive" },
];

const endModeOptions: PlainTextOption[] = [
  { text: plain("📆 For a number of weeks"), value: "weeks" },
  { text: plain("🏁 Until a fixed end date"), value: "date" },
];
export const APPLY_END_VALUE = "apply";
const applyEndOption = (n: number): PlainTextOption => ({
  text: plain(`Also move the end date of ${n} active match${n === 1 ? "" : "es"} to the new end date`),
  value: APPLY_END_VALUE,
});

/**
 * Configure Cohort modal. Every mentorship program is a channel cohort.
 * `activeMatches` (in this cohort) controls whether the "move active matches" option is shown.
 */
export function buildSettingsModal(cohort: Cohort, activeMatches = 0): View {
  const C = IDS.cohort;
  const current = cohort;
  const blocks: KnownBlock[] = [
    context(`Channel: <#${cohort.channelId}>`),
    {
      type: "input",
      block_id: C.name,
      label: plain("Cohort name"),
      element: { type: "plain_text_input", action_id: C.name, initial_value: cohort.name, max_length: 80 },
    },
  ];

  // Cycle duration: a number of weeks, or a fixed end date. A Slack datepicker can't be
  // cleared once set, so an explicit choice decides which one applies.
  const usesEndDate = Boolean(current.endDate && current.endDate.getTime() > Date.now());
  blocks.push(
    { type: "divider" },
    section("*How long do mentorships run?*"),
    {
      type: "input",
      block_id: C.endMode,
      label: plain("Mentorships run…"),
      element: {
        type: "radio_buttons",
        action_id: C.endMode,
        options: endModeOptions,
        initial_option: endModeOptions[usesEndDate ? 1 : 0],
      },
    },
    {
      type: "input",
      block_id: C.cycleWeeks,
      label: plain("Cycle Length (Weeks)"),
      hint: plain("Used when “for a number of weeks” is selected. Existing matches keep their end date."),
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
      block_id: C.endDate,
      optional: true,
      label: plain("Cycle End Date"),
      hint: plain("Used when “until a fixed end date” is selected. New matches end on this date. You can change it anytime."),
      element: {
        type: "datepicker",
        action_id: C.endDate,
        placeholder: plain("Pick the program's last day"),
        ...(current.endDate ? { initial_date: toYmd(current.endDate) } : {}),
      },
    },
  );
  if (activeMatches > 0) {
    blocks.push({
      type: "input",
      block_id: C.applyEnd,
      optional: true,
      label: plain("Active matches"),
      element: {
        type: "checkboxes",
        action_id: C.applyEnd,
        options: [applyEndOption(activeMatches)],
        initial_options: [applyEndOption(activeMatches)],
      },
    });
  }
  blocks.push(
    { type: "divider" },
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

  // Role pre-assignment + status
  // Seeded demo ids aren't real Slack users and would make Slack reject the modal.
  const real = (ids: string[]) => ids.filter((id) => !id.startsWith("UDEMO"));
  const mentees = real(designatedMentees(cohort));
  const mentors = real(designatedMentors(cohort));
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
      initial_option: statusOptions[cohort.isActive ? 0 : 1],
    },
  });

  return {
    type: "modal",
    callback_id: IDS.views.cohort,
    private_metadata: cohort.id,
    title: plain("Configure Cohort"),
    submit: plain("Save"),
    close: plain("Cancel"),
    blocks,
  };
}

/**
 * Shown in place of the settings form after saving, so admins can act on the program
 * immediately instead of going back to App Home.
 */
export function buildSettingsSavedView(cohort: Cohort, outcome: { movedMatches: number; notes?: string[] }): View {
  const program = cohort;
  const name = cohort.name;
  const scopeValue = cohort.id;
  const isActive = cohort.isActive;
  const blocks: KnownBlock[] = [
    section(`✅ *${name}* saved.`),
    context(
      `${program.matchingMode === "AUTO" ? "⚡ Auto-Match" : "✋ Manual"} · runs ${programLengthText(program)}`,
      ...(outcome.movedMatches ? [`📅 Moved ${outcome.movedMatches} active match${outcome.movedMatches === 1 ? "" : "es"} to the new end date`] : []),
    ),
    ...(outcome.notes ?? []).map((n) => context(n)),
  ];

  if (isActive && program.matchingMode === "AUTO") {
    blocks.push(section("Ready to pair people now? Results appear right here."), {
      type: "actions",
      elements: [
        { type: "button", action_id: IDS.actions.runAutoMatch, value: scopeValue, style: "primary", text: plain("⚡ Run Auto-Match Now") },
      ],
    });
  } else if (isActive && program.matchingMode === "MANUAL") {
    blocks.push({
      type: "actions",
      elements: [
        { type: "button", action_id: IDS.actions.createManualMatch, value: scopeValue, style: "primary", text: plain("🤝 Create Manual Match") },
      ],
    });
  }

  return {
    type: "modal",
    callback_id: IDS.views.cohortSaved,
    title: plain("Configure Cohort"),
    close: plain("Done"),
    blocks,
  };
}
