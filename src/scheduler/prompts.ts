/** Conversation prompts for each stage of a mentorship cycle. */
export const PROMPTS = {
  KICKOFF: {
    title: "🚀 Kickoff: set your goals",
    intro: "Use your first conversation to get to know each other and agree on what success looks like.",
    questions: [
      "What's one thing you'd love to be better at by the end of this cycle?",
      "How do you each like to give and receive feedback?",
      "What cadence works for meeting? (Every 1–2 weeks for 30 min is a great start.)",
    ],
  },
  CHECKIN: {
    title: "👋 Check-in time",
    intro: "A quick nudge to keep the momentum going.",
    questions: [
      "What progress have you made on last session's action items?",
      "What's been the most challenging thing this week or two?",
      "Is there a recent situation you'd like to talk through together?",
    ],
  },
  MIDPOINT: {
    title: "🧭 Halfway there: mid-cycle reflection",
    intro: "You're at the midpoint. A good moment to step back and recalibrate.",
    questions: [
      "Looking at your original goals, what's on track and what needs adjusting?",
      "What's been the most valuable part of these conversations so far?",
      "Is there anything you'd like to do differently in the second half?",
    ],
  },
  WRAPUP: {
    title: "🎓 Final week: wrap-up & reflection",
    intro: "This is the last week of your cycle. Celebrate the progress!",
    questions: [
      "What are you most proud of from this cycle?",
      "What's one piece of advice you'll carry forward?",
      "Would you like to keep going for another cycle, or wrap up here?",
    ],
  },
} as const;

export type PromptKind = keyof typeof PROMPTS;
