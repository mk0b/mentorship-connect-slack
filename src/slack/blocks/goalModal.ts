import type { View } from "@slack/types";
import type { MatchWithPeople } from "../../services/match.service";
import { IDS } from "../ids";
import { context, plain } from "./common";
import { partnerLabel } from "./noteModal";

/** Either partner can set or update the pair's shared goal for the cycle. */
export function buildGoalModal(match: MatchWithPeople, viewerSlackId: string): View {
  const G = IDS.goal;
  const setBy = match.mainGoalSetBy ? ` Last set by <@${match.mainGoalSetBy}>.` : "";
  return {
    type: "modal",
    callback_id: IDS.views.goal,
    private_metadata: match.id,
    title: plain("Main Goal"),
    submit: plain(match.mainGoal ? "Update Goal" : "Save Goal"),
    close: plain("Cancel"),
    blocks: [
      context(`Shared with *${partnerLabel(match, viewerSlackId)}*. You both see it on your Home tab and in every check-in.${setBy}`),
      {
        type: "input",
        block_id: G.text,
        label: plain("🎯 What's your shared goal for this mentorship?"),
        hint: plain("Make it specific and achievable this cycle, e.g. \"Lead my first design review by August.\""),
        element: {
          type: "plain_text_input",
          action_id: G.text,
          multiline: true,
          max_length: 300,
          placeholder: plain("By the end of this mentorship, I want to…"),
          ...(match.mainGoal ? { initial_value: match.mainGoal } : {}),
        },
      },
    ],
  };
}
