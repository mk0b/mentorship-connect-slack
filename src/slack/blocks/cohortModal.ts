import type { ActionsBlockElement, KnownBlock, PlainTextOption, View } from "@slack/types";
import { designatedMentees, designatedMentors, type Cohort } from "../../services/cohort.service";
import { toYmd } from "../../lib/time";
import { CADENCE_LABEL, CADENCE_PHRASE, CADENCES } from "../../lib/cadence";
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

export const APPLY_END_VALUE = "apply";
const applyEndOption = (n: number): PlainTextOption => ({
  text: plain(`Also move the end date of ${n} active match${n === 1 ? "" : "es"} to the new end date`),
  value: APPLY_END_VALUE,
});

// ── Cycle duration: weeks OR a specific end date ─────────────

export const DURATION = { WEEKS: "WEEKS", END_DATE: "END_DATE" } as const;
export type DurationType = (typeof DURATION)[keyof typeof DURATION];

const durationOptions: Record<DurationType, PlainTextOption> = {
  WEEKS: { text: plain("Cycle length (weeks)"), value: DURATION.WEEKS },
  END_DATE: { text: plain("Specific end date"), value: DURATION.END_DATE },
};

export const parseDurationType = (value: string | null | undefined): DurationType =>
  value === DURATION.END_DATE ? DURATION.END_DATE : DURATION.WEEKS;

/** END_DATE when the cohort already has an explicit end date, otherwise WEEKS. */
export const defaultDurationType = (cohort: Pick<Cohort, "endDate">): DurationType =>
  cohort.endDate ? DURATION.END_DATE : DURATION.WEEKS;

/**
 * Carried in private_metadata so the modal can be re-rendered when the duration type
 * toggles. Drafts remember what the admin typed into the input that just got hidden,
 * so switching back and forth doesn't lose it.
 */
export interface CohortModalMeta {
  cohortId: string;
  activeMatches: number;
  draftWeeks?: number;
  draftDate?: string; // "YYYY-MM-DD"
}

export function parseCohortModalMeta(raw: string): CohortModalMeta {
  try {
    const meta = JSON.parse(raw) as Partial<CohortModalMeta>;
    if (typeof meta.cohortId === "string") return { activeMatches: 0, ...meta } as CohortModalMeta;
  } catch {
    // Older modals stored the bare cohort id.
  }
  return { cohortId: raw, activeMatches: 0 };
}

export interface SettingsModalOptions {
  /** Which duration input to show. Defaults from the cohort (see defaultDurationType). */
  durationType?: DurationType;
  draftWeeks?: number;
  draftDate?: string;
}

/**
 * Configure Cohort modal. Every mentorship program is a channel cohort.
 * Only the input for the selected duration type is rendered. The "Cycle duration"
 * radio has dispatch_action, and its handler re-renders this modal via views.update.
 * `activeMatches` (in this cohort) controls whether the "move active matches" option is shown.
 */
export function buildSettingsModal(cohort: Cohort, activeMatches = 0, opts: SettingsModalOptions = {}): View {
  const C = IDS.cohort;
  const current = cohort;
  const durationType = opts.durationType ?? defaultDurationType(cohort);
  const weeksValue = opts.draftWeeks ?? cohort.cycleWeeks;
  const dateValue = opts.draftDate ?? (cohort.endDate ? toYmd(cohort.endDate) : undefined);
  const meta: CohortModalMeta = {
    cohortId: cohort.id,
    activeMatches,
    ...(opts.draftWeeks != null ? { draftWeeks: opts.draftWeeks } : {}),
    ...(opts.draftDate ? { draftDate: opts.draftDate } : {}),
  };

  const blocks: KnownBlock[] = [
    context(`Channel: <#${cohort.channelId}>`),
    {
      type: "input",
      block_id: C.name,
      label: plain("Cohort name"),
      element: { type: "plain_text_input", action_id: C.name, initial_value: cohort.name, max_length: 80 },
    },
    {
      type: "input",
      block_id: C.durationType,
      dispatch_action: true, // selecting an option sends block_actions → re-render with the matching input
      label: plain("Cycle duration"),
      element: {
        type: "radio_buttons",
        action_id: C.durationType,
        options: [durationOptions.WEEKS, durationOptions.END_DATE],
        initial_option: durationOptions[durationType],
      },
    },
  ];

  if (durationType === DURATION.WEEKS) {
    blocks.push({
      type: "input",
      block_id: C.cycleWeeks,
      label: plain("Cycle length (weeks)"),
      hint: plain("New matches end this many weeks after they start. Existing matches keep their end date."),
      element: {
        type: "number_input",
        action_id: C.cycleWeeks,
        is_decimal_allowed: false,
        min_value: "1",
        max_value: "52",
        initial_value: String(weeksValue),
      },
    });
  } else {
    blocks.push({
      type: "input",
      block_id: C.endDate,
      label: plain("Cycle end date"),
      hint: plain("New matches end on this date. You can change it anytime."),
      element: {
        type: "datepicker",
        action_id: C.endDate,
        placeholder: plain("Pick the program's last day"),
        ...(dateValue ? { initial_date: dateValue } : {}),
      },
    });
    // Moving existing matches only makes sense when there's an end date to move them to.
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
  }

  // Meeting frequency: recommended in the kickoff message and paces automated check-ins.
  const cadenceOptions: PlainTextOption[] = CADENCES.map((c) => ({ text: plain(CADENCE_LABEL[c]), value: c }));
  blocks.push({
    type: "input",
    block_id: C.cadence,
    label: plain("Meeting frequency / cadence"),
    hint: plain("How often pairs should meet. Check-in prompts follow this pace."),
    element: {
      type: "static_select",
      action_id: C.cadence,
      options: cadenceOptions,
      initial_option: cadenceOptions.find((o) => o.value === cohort.meetingCadence) ?? cadenceOptions[1],
    },
  });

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
    private_metadata: JSON.stringify(meta),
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
      `${program.matchingMode === "AUTO" ? "⚡ Auto-Match" : "✋ Manual"} · runs ${programLengthText(program)} · meet ${CADENCE_PHRASE[program.meetingCadence]}`,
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

/**
 * Private admin window opened from the channel card's "🛠️ Admin Tools" button, only after the
 * server has confirmed the clicker is an admin. Its buttons reuse the normal handlers, which
 * re-check admin status and update or push this modal.
 */
export function buildCohortAdminModal(cohort: Cohort): View {
  const elements: ActionsBlockElement[] = [];
  if (cohort.isActive && cohort.matchingMode === "AUTO") {
    elements.push({
      type: "button",
      action_id: IDS.actions.runAutoMatch,
      value: cohort.id,
      style: "primary",
      text: plain("⚡ Run Auto-Match Now"),
      confirm: {
        title: plain("Run matching now?"),
        text: { type: "mrkdwn", text: "This pairs every eligible mentee in this channel right away and opens their group DMs." },
        confirm: plain("Run it"),
        deny: plain("Cancel"),
      },
    });
  }
  if (cohort.isActive) {
    elements.push({
      type: "button",
      action_id: IDS.actions.createManualMatch,
      value: cohort.id,
      ...(cohort.matchingMode === "MANUAL" ? { style: "primary" as const } : {}),
      text: plain("🤝 Create Manual Match"),
    });
  }
  elements.push({ type: "button", action_id: IDS.actions.configureCohort, value: cohort.id, text: plain("⚙️ Configure Cohort") });

  return {
    type: "modal",
    callback_id: IDS.views.cohortAdmin,
    title: plain("Admin Tools"),
    close: plain("Close"),
    blocks: [
      section(`*${cohort.name}*  <#${cohort.channelId}>`),
      context(
        `${cohort.matchingMode === "AUTO" ? "⚡ Auto-Match" : "✋ Manual"} · runs ${programLengthText(cohort)} · meet ${CADENCE_PHRASE[cohort.meetingCadence]}`,
        ...(cohort.isActive ? [] : ["⏸️ Inactive"]),
      ),
      { type: "actions", elements },
    ],
  };
}
