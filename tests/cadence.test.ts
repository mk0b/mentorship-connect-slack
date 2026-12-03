import { describe, expect, it } from "vitest";
import { CADENCE_PHRASE, CADENCE_WEEKS, parseCadence } from "../src/lib/cadence";
import { addWeeks } from "../src/lib/time";
import { dueStage } from "../src/scheduler/stages";
import type { Cohort } from "../src/services/cohort.service";
import { buildSettingsModal } from "../src/slack/blocks/cohortModal";
import { IDS } from "../src/slack/ids";

const start = new Date("2027-01-04T15:00:00Z");
const schedule = (cadence: keyof typeof CADENCE_WEEKS) => {
  const match = { startedAt: start, endsAt: addWeeks(start, 8), checkinFrequencyWeeks: CADENCE_WEEKS[cadence] };
  return Array.from({ length: 8 }, (_, i) => dueStage(match, addWeeks(start, i + 0.1))?.kind ?? null);
};

describe("meeting cadence", () => {
  it("paces check-ins per cohort (8-week cycle)", () => {
    expect(schedule("WEEKLY")).toEqual([null, "CHECKIN", "CHECKIN", "MIDPOINT", "CHECKIN", "CHECKIN", "CHECKIN", "WRAPUP"]);
    expect(schedule("BIWEEKLY")).toEqual([null, null, "CHECKIN", null, "MIDPOINT", null, "CHECKIN", "WRAPUP"]);
    expect(schedule("MONTHLY")).toEqual([null, null, null, null, "MIDPOINT", null, null, "WRAPUP"]);
  });

  it("has readable phrases and a safe parser", () => {
    expect(CADENCE_PHRASE.BIWEEKLY).toBe("every other week");
    expect(parseCadence("MONTHLY")).toBe("MONTHLY");
    expect(parseCadence("nonsense")).toBe("BIWEEKLY");
  });

  it("is a dropdown in Configure Cohort, preselecting the cohort's cadence", () => {
    const cohort = { id: "c1", channelId: "C1", name: "Interns", cycleWeeks: 8, endDate: null, matchingMode: "AUTO", meetingCadence: "WEEKLY",
      isActive: true, designatedMentorIds: [], designatedMenteeIds: [] } as unknown as Cohort;
    const block = buildSettingsModal(cohort, 0).blocks.find((b) => "block_id" in b && b.block_id === IDS.cohort.cadence) as any;
    expect(block.element.type).toBe("static_select");
    expect(block.element.options.map((o: any) => o.value)).toEqual(["WEEKLY", "BIWEEKLY", "MONTHLY"]);
    expect(block.element.initial_option.value).toBe("WEEKLY");
  });
});
