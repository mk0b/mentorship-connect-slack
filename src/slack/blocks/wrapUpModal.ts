import type { KnownBlock, PlainTextOption, View } from "@slack/types";
import type { Feedback } from "../../services/feedback.service";
import type { MatchWithPeople } from "../../services/match.service";
import { slackDate } from "../../lib/time";
import { IDS } from "../ids";
import { context, plain } from "./common";

export const PAUSE_VALUE = "pause";

const ratingOptions: PlainTextOption[] = [
  { text: plain("⭐⭐⭐⭐⭐  5 — Excellent"), value: "5" },
  { text: plain("⭐⭐⭐⭐  4 — Good"), value: "4" },
  { text: plain("⭐⭐⭐  3 — Okay"), value: "3" },
  { text: plain("⭐⭐  2 — Not great"), value: "2" },
  { text: plain("⭐  1 — Poor"), value: "1" },
];

/** True when wrapping up now ends the mentorship before its scheduled end. */
export const isEndingEarly = (match: Pick<MatchWithPeople, "status" | "endsAt">, now = new Date()) =>
  match.status === "ACTIVE" && now.getTime() < match.endsAt.getTime();

/**
 * 🏁 Complete / Wrap Up Cycle. Works for ACTIVE matches (submitting completes it) and for
 * matches that already ended (the other partner, or after the automatic end). Prefills a
 * previous submission, since submitting again updates it.
 */
export function buildWrapUpModal(match: MatchWithPeople, viewerSlackId: string, existing: Feedback | null, now = new Date()): View {
  const W = IDS.wrap;
  const partner = match.mentor.slackUserId === viewerSlackId ? match.mentee : match.mentor;
  const partnerName = partner.isDemo ? partner.displayName : `<@${partner.slackUserId}>`;
  const early = isEndingEarly(match, now);
  const active = match.status === "ACTIVE";

  const intro = active
    ? early
      ? `You're wrapping up your mentorship with ${partnerName} in *${match.cohort.name}* early. It was scheduled to run until ${slackDate(match.endsAt)}.`
      : `You're completing your mentorship with ${partnerName} in *${match.cohort.name}*. 🎉`
    : `Your mentorship with ${partnerName} in *${match.cohort.name}* has ended. Share how it went.`;

  const blocks: KnownBlock[] = [
    context(intro + (existing ? "  _You've shared feedback before. Submitting again updates it._" : "")),
    {
      type: "input",
      block_id: W.rating,
      label: plain("Experience rating"),
      element: {
        type: "static_select",
        action_id: W.rating,
        placeholder: plain("How was this mentorship?"),
        options: ratingOptions,
        ...(existing ? { initial_option: ratingOptions.find((o) => o.value === String(existing.rating)) } : {}),
      },
    },
    {
      type: "input",
      block_id: W.kudos,
      optional: true,
      label: plain("💛 Shared kudos / note for your partner (optional)"),
      hint: plain(`Posted in your shared group DM, so your partner sees it.`),
      element: {
        type: "plain_text_input",
        action_id: W.kudos,
        multiline: true,
        max_length: 1000,
        placeholder: plain("What did you appreciate about working together?"),
        ...(existing?.sharedPartnerNote ? { initial_value: existing.sharedPartnerNote } : {}),
      },
    },
    {
      type: "input",
      block_id: W.privateFeedback,
      optional: true,
      label: plain("🔒 Private feedback for program admins (optional)"),
      hint: plain("Only program admins can see this. It's never shown to your partner."),
      element: {
        type: "plain_text_input",
        action_id: W.privateFeedback,
        multiline: true,
        max_length: 2000,
        placeholder: plain("What worked, what didn't, and anything the program team should know"),
        ...(existing?.privateAdminFeedback ? { initial_value: existing.privateAdminFeedback } : {}),
      },
    },
  ];

  if (early) {
    blocks.push({
      type: "input",
      block_id: W.earlyReason,
      optional: true,
      label: plain("Why are you ending early? (optional)"),
      hint: plain("Only program admins see this."),
      element: {
        type: "plain_text_input",
        action_id: W.earlyReason,
        multiline: true,
        max_length: 500,
        placeholder: plain("e.g. schedule change, goals reached, not the right fit"),
      },
    });
  }

  const pauseOption: PlainTextOption = {
    text: plain(`⏸️ Pause me in ${match.cohort.name} for the next round`.slice(0, 75)),
    value: PAUSE_VALUE,
  };
  blocks.push({
    type: "input",
    block_id: W.pause,
    optional: true,
    label: plain("Next round"),
    hint: plain("Leave unticked to stay active and be matched again. You can change this anytime in your profile."),
    element: { type: "checkboxes", action_id: W.pause, options: [pauseOption] },
  });

  return {
    type: "modal",
    callback_id: IDS.views.wrapUp,
    private_metadata: match.id,
    title: plain("Wrap Up Cycle"),
    submit: plain(active ? "Wrap Up" : "Share Feedback"),
    close: plain("Cancel"),
    blocks,
  };
}
