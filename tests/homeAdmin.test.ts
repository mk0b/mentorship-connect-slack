import { describe, expect, it } from "vitest";
import type { Cohort } from "../src/services/cohort.service";
import type { Profile } from "../src/services/profile.service";
import { buildHomeView } from "../src/slack/blocks/home";
import { IDS } from "../src/slack/ids";

const cohort = (id: string, over: Partial<Cohort> = {}) =>
  ({ id, workspaceId: "T1", channelId: `C_${id}`, name: id, cycleWeeks: 8, endDate: null, matchingMode: "AUTO", meetingCadence: "BIWEEKLY",
    isActive: true, isConfigured: true, designatedMentorIds: [], designatedMenteeIds: [], lastMatchRunAt: null, ...over }) as unknown as Cohort;
const admin = { id: "p1", workspaceId: "T1", slackUserId: "UADMIN", displayName: "Megan", topics: ["x"], bio: "", isAdmin: true, needsSetup: false } as unknown as Profile;
const org = { id: "o1", workspaceId: "T1", matchDayOfWeek: 1 } as any;

/** The admin row for one cohort: its blocks start at the "*{name}*" section and end at its actions block. */
function row(c: Cohort, extra: Partial<{ activeMatches: number; activeMembers: number }> = {}) {
  const view = buildHomeView({ profile: admin, matches: [], org, programs: [], admin: { activeMembers: 3, cohorts: [{ cohort: c, activeMatches: 2, activeMembers: 5, ...extra }] } });
  const blocks = view.blocks as any[];
  const start = blocks.findIndex((b) => b.type === "section" && b.text?.text?.startsWith(`*${c.name}*`));
  const end = blocks.findIndex((b, i) => i > start && b.type === "actions");
  const slice = blocks.slice(start, end + 1);
  return { json: JSON.stringify(slice), actions: slice.at(-1).elements.map((e: any) => e.action_id) };
}

describe("App Home admin rows", () => {
  it("Setup Needed: only Configure Cohort + Update My Profile, no matching buttons", () => {
    const r = row(cohort("new-interns", { isConfigured: false }));
    expect(r.json).toContain("Setup Needed");
    expect(r.json).toContain("needs to be configured before matching");
    expect(r.actions).toEqual([IDS.actions.configureCohort, IDS.actions.editProfile]);
  });

  it("Configured AUTO: Run Auto Match (primary) + Configure Cohort, with an inline summary", () => {
    const r = row(cohort("open", { designatedMenteeIds: ["U1"], designatedMentorIds: ["U2", "U3"] } as Partial<Cohort>));
    expect(r.actions).toEqual([IDS.actions.runAutoMatch, IDS.actions.configureCohort]);
    for (const label of ["Matching", "Duration", "Cadence", "Roster", "Active pairs", "Last auto-match"]) expect(r.json).toContain(`*${label}*`);
    expect(r.json).toContain("1 mentees · 2 mentors locked");
    expect(r.json).toContain("Configured");
  });

  it("Configured MANUAL: Pair Manually (primary) + Configure Cohort, and no auto-match button", () => {
    const r = row(cohort("interns", { matchingMode: "MANUAL" } as Partial<Cohort>));
    expect(r.actions).toEqual([IDS.actions.createManualMatch, IDS.actions.configureCohort]);
    expect(r.json).not.toContain("Last auto-match");
  });

  it("Configured BROWSE (V2 stub): Configure Cohort only, with an explanation", () => {
    const r = row(cohort("browse", { matchingMode: "BROWSE" } as Partial<Cohort>));
    expect(r.actions).toEqual([IDS.actions.configureCohort]);
    expect(r.json).toContain("coming in V2");
  });
});
