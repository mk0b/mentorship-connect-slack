import { describe, expect, it } from "vitest";
import type { Cohort } from "../src/services/cohort.service";
import { cohortWelcomeMessage } from "../src/slack/blocks/messages";
import { buildRunMatchConfirmModal } from "../src/slack/blocks/cohortModal";
import { IDS } from "../src/slack/ids";

const cohort = (over: Partial<Cohort> = {}) =>
  ({ id: "c1", channelId: "C1", name: "Find a Mentor", cycleWeeks: 8, endDate: null, matchingMode: "AUTO", meetingCadence: "BIWEEKLY",
    isActive: true, isConfigured: true, designatedMentorIds: [], designatedMenteeIds: [], ...over }) as unknown as Cohort;
const buttons = (blocks: any[]) => blocks.flatMap((b) => (b.type === "actions" ? b.elements : []));

describe("cohort channel card (one shared message everyone sees)", () => {
  it("shows Set Up My Profile, the mode's admin action, and Configure Cohort", () => {
    expect(buttons(cohortWelcomeMessage(cohort()).blocks).map((e: any) => e.action_id)).toEqual([
      IDS.actions.editProfile,
      IDS.actions.runAutoMatch,
      IDS.actions.configureCohort,
    ]);
    expect(buttons(cohortWelcomeMessage(cohort({ matchingMode: "MANUAL" } as Partial<Cohort>)).blocks).map((e: any) => e.action_id)).toEqual([
      IDS.actions.editProfile,
      IDS.actions.createManualMatch,
      IDS.actions.configureCohort,
    ]);
  });

  it("labels every admin button '(Admin)'", () => {
    for (const matchingMode of ["AUTO", "MANUAL"] as const) {
      const admin = buttons(cohortWelcomeMessage(cohort({ matchingMode } as Partial<Cohort>)).blocks).filter(
        (e: any) => e.action_id !== IDS.actions.editProfile,
      );
      for (const b of admin) expect(b.text.text).toMatch(/\(Admin\)$/);
    }
  });

  // Regression guard: Slack shows a button's `confirm` dialog to everyone before the server can
  // check who clicked, so a non-admin could click through "Run it". The admin check (and the
  // admin-only confirmation modal) happens server-side instead.
  it("has no Slack confirm dialogs, in any mode", () => {
    for (const matchingMode of ["AUTO", "MANUAL"] as const) {
      expect(JSON.stringify(cohortWelcomeMessage(cohort({ matchingMode } as Partial<Cohort>)).blocks)).not.toContain('"confirm"');
    }
  });
});

describe("cohort card before an admin has configured the program", () => {
  it("shows only Set Up My Profile + Configure Cohort, and points admins to configure first", () => {
    for (const matchingMode of ["AUTO", "MANUAL"] as const) {
      const msg = cohortWelcomeMessage(cohort({ matchingMode, isConfigured: false } as Partial<Cohort>));
      expect(buttons(msg.blocks).map((e: any) => e.action_id)).toEqual([IDS.actions.editProfile, IDS.actions.configureCohort]);
      const text = JSON.stringify(msg.blocks);
      expect(text).toContain("configure this program first");
      expect(text).not.toContain('"confirm"');
      expect(text).not.toContain("Mentorships run"); // no unconfigured defaults advertised
    }
  });
});

describe("Run Auto-Match confirmation (opened only for admins)", () => {
  it("asks before running, and carries the cohort id", () => {
    const view = buildRunMatchConfirmModal(cohort()) as any;
    expect(view.callback_id).toBe(IDS.views.runMatchConfirm);
    expect(view.private_metadata).toBe("c1");
    expect(view.submit.text).toBe("Run it");
    expect(view.close.text).toBe("Cancel");
    expect(JSON.stringify(view.blocks)).toContain("Run matching now for Find a Mentor?");
  });
});
