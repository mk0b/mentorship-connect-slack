import { describe, expect, it } from "vitest";
import type { Cohort } from "../src/services/cohort.service";
import { cohortWelcomeMessage } from "../src/slack/blocks/messages";
import { buildCohortAdminModal } from "../src/slack/blocks/cohortModal";
import { IDS } from "../src/slack/ids";

const cohort = (over: Partial<Cohort> = {}) =>
  ({ id: "c1", channelId: "C1", name: "Find a Mentor", cycleWeeks: 8, endDate: null, matchingMode: "AUTO", meetingCadence: "BIWEEKLY",
    isActive: true, designatedMentorIds: [], designatedMenteeIds: [], ...over }) as unknown as Cohort;
const actionIds = (blocks: any[]) => blocks.flatMap((b) => (b.type === "actions" ? b.elements.map((e: any) => e.action_id) : []));
const ADMIN_ACTIONS = [IDS.actions.runAutoMatch, IDS.actions.createManualMatch, IDS.actions.configureCohort];

describe("cohort channel card (seen by everyone)", () => {
  it("never exposes admin actions directly, in any mode: only Set Up My Profile + Admin Tools", () => {
    for (const matchingMode of ["AUTO", "MANUAL"] as const) {
      const ids = actionIds(cohortWelcomeMessage(cohort({ matchingMode } as Partial<Cohort>)).blocks);
      expect(ids).toEqual([IDS.actions.editProfile, IDS.actions.adminTools]);
      for (const a of ADMIN_ACTIONS) expect(ids).not.toContain(a);
    }
  });

  it("has no confirm dialogs a non-admin could click through", () => {
    expect(JSON.stringify(cohortWelcomeMessage(cohort()).blocks)).not.toContain('"confirm"');
  });
});

describe("Admin Tools window (shown only after the admin check)", () => {
  it("offers the mode's actions plus Configure Cohort", () => {
    expect(actionIds(buildCohortAdminModal(cohort()).blocks)).toEqual(ADMIN_ACTIONS);
    expect(actionIds(buildCohortAdminModal(cohort({ matchingMode: "MANUAL" } as Partial<Cohort>)).blocks)).toEqual([
      IDS.actions.createManualMatch,
      IDS.actions.configureCohort,
    ]);
  });
});
