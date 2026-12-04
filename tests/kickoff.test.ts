import { describe, expect, it } from "vitest";
import type { MatchWithPeople } from "../src/services/match.service";
import { welcomeMessage } from "../src/slack/blocks/messages";
import { IDS } from "../src/slack/ids";
import { addWeeks } from "../src/lib/time";

const start = new Date("2027-01-04T15:00:00Z");
const match = (over: Record<string, unknown> = {}, cohortOver: Record<string, unknown> = {}) =>
  ({
    id: "m1", startedAt: start, endsAt: addWeeks(start, 6), matchedTopics: ["frontend"], pairingNote: null, createdBySlackId: null, mainGoal: null,
    mentor: { slackUserId: "UMENTOR", displayName: "Priya", isDemo: false },
    mentee: { slackUserId: "UMENTEE", displayName: "Alex", isDemo: false },
    cohort: { id: "c1", name: "Engineering Interns", channelId: "CENG", endDate: null, meetingCadence: "WEEKLY", ...cohortOver },
    ...over,
  }) as unknown as MatchWithPeople;
const text = (m: MatchWithPeople) => JSON.stringify(welcomeMessage(m).blocks);

describe("kickoff message", () => {
  it("greets both people and names the cohort and its channel", () => {
    const t = text(match());
    expect(t).toContain("<@UMENTOR> and <@UMENTEE>, welcome to your mentorship!");
    expect(t).toContain("*Engineering Interns* (<#CENG>)");
  });

  it("shows duration in weeks, or 'Through <date>' for fixed end dates, and the cadence", () => {
    expect(text(match())).toContain("6 weeks");
    expect(text(match({}, { endDate: addWeeks(start, 6) }))).toContain("Through <!date^");
    expect(text(match())).toContain("*🗓️ Cadence*\\nWeekly");
    expect(text(match({}, { meetingCadence: "BIWEEKLY" }))).toContain("Bi-weekly");
  });

  it("includes the pairing note only when one was written", () => {
    expect(text(match())).not.toContain("Pairing note");
    expect(text(match({ pairingNote: "   " }))).not.toContain("Pairing note");
    const t = text(match({ pairingNote: "Both joining the payments team.", createdBySlackId: "UADMIN" }));
    expect(t).toContain("Pairing note from <@UADMIN>");
    expect(t).toContain("Both joining the payments team.");
  });

  it("gives two first steps, an App Home tip, and Set Shared Goal / Log Session buttons", () => {
    const blocks = welcomeMessage(match()).blocks as any[];
    const t = JSON.stringify(blocks);
    expect(t).toContain("First steps");
    expect(t).toContain("Schedule your first chat");
    expect(t).toContain("/mentor-notes");
    expect(t).toContain("*Home* tab");
    const actions = blocks.find((b) => b.type === "actions").elements;
    expect(actions.map((e: any) => e.action_id)).toEqual([IDS.actions.setGoal, IDS.actions.logNote]);
    expect(actions.map((e: any) => e.text.text)).toEqual(["🎯 Set Shared Goal", "📝 Log Session"]);
  });
});
