import { describe, expect, it } from "vitest";
import type { Cohort } from "../src/services/cohort.service";
import { buildSettingsModal, DURATION, parseCohortModalMeta } from "../src/slack/blocks/cohortModal";
import { IDS } from "../src/slack/ids";
import { endOfLocalDay } from "../src/lib/time";

const C = IDS.cohort;

const cohort = (over: Partial<Cohort> = {}): Cohort =>
  ({
    id: "coh_1",
    workspaceId: "T1",
    channelId: "C1",
    name: "Summer Interns",
    cycleWeeks: 8,
    endDate: null,
    matchingMode: "AUTO",
    isActive: true,
    demoMemberIds: [],
    designatedMentorIds: [],
    designatedMenteeIds: [],
    welcomeMessageTs: null,
    lastMatchRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  }) as Cohort;

const blockIds = (view: ReturnType<typeof buildSettingsModal>) =>
  view.blocks.map((b) => ("block_id" in b ? b.block_id : undefined)).filter(Boolean);
const block = (view: ReturnType<typeof buildSettingsModal>, id: string) =>
  view.blocks.find((b) => "block_id" in b && b.block_id === id) as any;

describe("Configure Cohort duration toggle", () => {
  it("defaults to WEEKS and shows only the weeks input when there's no end date", () => {
    const view = buildSettingsModal(cohort(), 3);
    const ids = blockIds(view);
    expect(ids).toContain(C.cycleWeeks);
    expect(ids).not.toContain(C.endDate);
    expect(ids).not.toContain(C.applyEnd); // moving matches only applies to end dates
    expect(block(view, C.durationType).element.initial_option.value).toBe(DURATION.WEEKS);
    expect(block(view, C.cycleWeeks).element.initial_value).toBe("8");
  });

  it("defaults to END_DATE and shows only the datepicker when an end date is set", () => {
    const view = buildSettingsModal(cohort({ endDate: endOfLocalDay("2027-08-15") }), 3);
    const ids = blockIds(view);
    expect(ids).toContain(C.endDate);
    expect(ids).not.toContain(C.cycleWeeks);
    expect(block(view, C.durationType).element.initial_option.value).toBe(DURATION.END_DATE);
    expect(block(view, C.endDate).element.initial_date).toBe("2027-08-15");
    expect(block(view, C.endDate).optional).toBeFalsy(); // required when selected
  });

  it("offers to move active matches only in END_DATE mode with active matches", () => {
    const withDate = cohort({ endDate: endOfLocalDay("2027-08-15") });
    expect(blockIds(buildSettingsModal(withDate, 2))).toContain(C.applyEnd);
    expect(blockIds(buildSettingsModal(withDate, 0))).not.toContain(C.applyEnd);
  });

  it("puts a dispatching 'Cycle duration' radio right below the cohort name", () => {
    const view = buildSettingsModal(cohort(), 0);
    const ids = blockIds(view);
    expect(ids.indexOf(C.durationType)).toBe(ids.indexOf(C.name) + 1);
    const radio = block(view, C.durationType);
    expect(radio.dispatch_action).toBe(true);
    expect(radio.label.text).toBe("Cycle duration");
    expect(radio.element.options.map((o: any) => o.text.text)).toEqual(["Cycle length (weeks)", "Specific end date"]);
  });

  it("re-renders the requested type with drafts, and carries state in private_metadata", () => {
    const toDate = buildSettingsModal(cohort(), 4, { durationType: DURATION.END_DATE, draftWeeks: 12, draftDate: "2027-09-01" });
    expect(block(toDate, C.endDate).element.initial_date).toBe("2027-09-01");
    expect(parseCohortModalMeta(toDate.private_metadata!)).toEqual({ cohortId: "coh_1", activeMatches: 4, draftWeeks: 12, draftDate: "2027-09-01" });

    const backToWeeks = buildSettingsModal(cohort(), 4, { durationType: DURATION.WEEKS, draftWeeks: 12 });
    expect(block(backToWeeks, C.cycleWeeks).element.initial_value).toBe("12"); // typed value survives the round trip
  });

  it("reads legacy metadata that stored a bare cohort id", () => {
    expect(parseCohortModalMeta("coh_legacy")).toEqual({ cohortId: "coh_legacy", activeMatches: 0 });
  });
});
