import { describe, expect, it } from "vitest";
import { designatedRoleIn, type Cohort } from "../src/services/cohort.service";
import { effectiveRole, type Membership, type ProgramRow } from "../src/services/membership.service";
import type { Profile } from "../src/services/profile.service";
import { buildProfileModal, type ProfileModalMeta } from "../src/slack/blocks/profileModal";
import { IDS, roleBlockId, statusBlockId } from "../src/slack/ids";

const cohort = (id: string, over: Partial<Cohort> = {}): Cohort =>
  ({
    id,
    workspaceId: "T1",
    channelId: `C_${id}`,
    name: id === "interns" ? "Summer Interns" : "Find a Mentor",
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

const membership = (cohortId: string, role: Membership["role"], isActive = true): Membership =>
  ({ id: `m_${cohortId}`, workspaceId: "T1", cohortId, slackUserId: "U1", role, isActive, createdAt: new Date(), updatedAt: new Date() }) as Membership;

const profile = { id: "p1", workspaceId: "T1", slackUserId: "U1", displayName: "Alex", topics: ["frontend"], bio: "", maxMentees: 2, isAdmin: false, isDemo: false } as unknown as Profile;

// Alex is a designated intern (Mentee) in one cohort and free to choose in the open one.
const interns = cohort("interns", { designatedMenteeIds: ["U1"] });
const open = cohort("open");
const row = (c: Cohort, m: Membership | null): ProgramRow => ({ cohort: c, membership: m, lockedRole: designatedRoleIn(c, "U1") });

const ids = (view: ReturnType<typeof buildProfileModal>) =>
  view.blocks.map((b) => ("block_id" in b ? b.block_id : undefined)).filter(Boolean) as string[];
const find = (view: ReturnType<typeof buildProfileModal>, id: string) => view.blocks.find((b) => "block_id" in b && b.block_id === id) as any;

describe("per-cohort roles", () => {
  it("locks are per cohort", () => {
    expect(designatedRoleIn(interns, "U1")).toBe("MENTEE");
    expect(designatedRoleIn(open, "U1")).toBeNull();
    expect(designatedRoleIn(cohort("x", { designatedMentorIds: ["U1"] }), "U1")).toBe("MENTOR");
  });

  it("a designation wins over the stored membership role", () => {
    expect(effectiveRole(row(interns, membership("interns", "BOTH")))).toBe("MENTEE");
    expect(effectiveRole(row(open, membership("open", "BOTH")))).toBe("BOTH");
    expect(effectiveRole(row(open, null))).toBeNull(); // not chosen yet
  });
});

describe("profile modal", () => {
  const view = buildProfileModal(profile, [row(interns, membership("interns", "MENTEE")), row(open, membership("open", "BOTH", false))]);

  it("shows the locked cohort read-only and a free choice + status for the open one", () => {
    const blockIds = ids(view);
    expect(blockIds).not.toContain(roleBlockId("interns"));
    expect(blockIds).not.toContain(statusBlockId("interns"));
    expect(JSON.stringify(view)).toContain("Your role is set to *Mentee* for Summer Interns");
    expect(blockIds).toContain(roleBlockId("open"));
    expect(blockIds).toContain(statusBlockId("open"));
    expect(find(view, roleBlockId("open")).element.initial_option.value).toBe("BOTH");
    expect(find(view, statusBlockId("open")).element.initial_option.value).toBe("paused");
  });

  it("keeps topics, bio and max mentees shared, and lists the cohorts in private_metadata", () => {
    expect(ids(view)).toEqual(expect.arrayContaining([IDS.profile.topics, IDS.profile.bio, IDS.profile.maxMentees]));
    const meta = JSON.parse(view.private_metadata!) as ProfileModalMeta;
    expect(meta.cohortIds).toEqual(["interns", "open"]);
  });

  it("leaves the role unselected for a cohort without a membership yet", () => {
    const fresh = buildProfileModal(profile, [row(open, null)]);
    expect(find(fresh, roleBlockId("open")).element.initial_option).toBeUndefined();
  });

  it("hides max mentees when every program locks them as a Mentee", () => {
    expect(ids(buildProfileModal(profile, [row(interns, null)]))).not.toContain(IDS.profile.maxMentees);
  });

  it("lists the focus cohort first (opened from its channel card)", () => {
    const focused = buildProfileModal(profile, [row(interns, null), row(open, null)], "open");
    expect((JSON.parse(focused.private_metadata!) as ProfileModalMeta).cohortIds).toEqual(["open", "interns"]);
  });

  it("explains how to join a program when there are none", () => {
    expect(JSON.stringify(buildProfileModal(profile, []))).toContain("not in any mentorship program channel yet");
  });
});
