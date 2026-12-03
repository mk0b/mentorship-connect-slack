import type { PlainTextOption, View } from "@slack/types";
import type { Cohort } from "../../services/cohort.service";
import { IDS } from "../ids";
import { context, plain } from "./common";

export function buildManualMatchModal(cohorts: Cohort[], selectedCohortId: string | null): View {
  const M = IDS.manual;
  // Every program is a channel cohort; callers only open this when at least one is active.
  const options: PlainTextOption[] = cohorts.map((c) => ({ text: plain(`🎓 ${c.name}`.slice(0, 75)), value: c.id }));
  const initial = options.find((o) => o.value === selectedCohortId);

  return {
    type: "modal",
    callback_id: IDS.views.manualMatch,
    title: plain("Create Manual Match"),
    submit: plain("Create Match"),
    close: plain("Cancel"),
    blocks: [
      {
        type: "input",
        block_id: M.cohort,
        label: plain("Cohort"),
        element: {
          type: "static_select",
          action_id: M.cohort,
          placeholder: plain("Choose the cohort"),
          options,
          ...(initial ? { initial_option: initial } : {}),
        },
      },
      {
        type: "input",
        block_id: M.mentor,
        label: plain("🧭 Mentor"),
        element: { type: "users_select", action_id: M.mentor, placeholder: plain("Choose the mentor") },
      },
      {
        type: "input",
        block_id: M.mentee,
        label: plain("🌱 Mentee"),
        element: { type: "users_select", action_id: M.mentee, placeholder: plain("Choose the mentee") },
      },
      {
        type: "input",
        block_id: M.note,
        optional: true,
        label: plain("Pairing note / reason"),
        hint: plain("Shown to both people in their intro DM."),
        element: {
          type: "plain_text_input",
          action_id: M.note,
          multiline: true,
          max_length: 500,
          placeholder: plain("e.g. Priya led the payments rewrite and Alex is joining that team next month."),
        },
      },
      context(
        "Both people get the same intro group DM, check-ins, and notes as an auto-match. Profiles are created automatically for anyone who hasn't set one up. As an admin override, manual matches can go over the usual limit of 1 active match per role per cohort, and can re-pair people who've been matched before.",
      ),
    ],
  };
}
