import { describe, expect, it } from "vitest";
import type { MatchWithPeople } from "../src/services/match.service";
import { buildWrapUpModal, isEndingEarly } from "../src/slack/blocks/wrapUpModal";
import { IDS } from "../src/slack/ids";

const W = IDS.wrap;
const now = new Date("2027-03-01T15:00:00Z");
const match = (over: Partial<MatchWithPeople> = {}) =>
  ({
    id: "m1",
    status: "ACTIVE",
    endsAt: new Date("2027-04-01T00:00:00Z"),
    cohortId: "c1",
    cohort: { id: "c1", name: "Summer Interns" },
    mentor: { slackUserId: "UMENTOR", displayName: "Priya", isDemo: false },
    mentee: { slackUserId: "UMENTEE", displayName: "Alex", isDemo: false },
    ...over,
  }) as unknown as MatchWithPeople;
const ids = (v: ReturnType<typeof buildWrapUpModal>) => v.blocks.map((b) => ("block_id" in b ? b.block_id : undefined)).filter(Boolean);

describe("wrap-up modal", () => {
  it("asks for an early-exit reason only when ending before endsAt", () => {
    expect(isEndingEarly(match(), now)).toBe(true);
    expect(ids(buildWrapUpModal(match(), "UMENTEE", null, now))).toContain(W.earlyReason);
    const onTime = match({ endsAt: new Date("2027-02-01T00:00:00Z") });
    expect(ids(buildWrapUpModal(onTime, "UMENTEE", null, now))).not.toContain(W.earlyReason);
    const done = match({ status: "COMPLETED" } as Partial<MatchWithPeople>);
    expect(ids(buildWrapUpModal(done, "UMENTEE", null, now))).not.toContain(W.earlyReason);
  });

  it("has rating, shared kudos, private admin feedback and a pause option", () => {
    const view = buildWrapUpModal(match(), "UMENTOR", null, now);
    expect(ids(view)).toEqual(expect.arrayContaining([W.rating, W.kudos, W.privateFeedback, W.pause]));
    const rating = view.blocks.find((b) => "block_id" in b && b.block_id === W.rating) as any;
    expect(rating.element.options.map((o: any) => o.value)).toEqual(["5", "4", "3", "2", "1"]);
    expect(JSON.stringify(view)).toContain("never shown to your partner");
  });

  it("prefills a previous submission and labels the action by match state", () => {
    const existing = { rating: 4, sharedPartnerNote: "Thanks!", privateAdminFeedback: null } as any;
    const view = buildWrapUpModal(match({ status: "COMPLETED" } as Partial<MatchWithPeople>), "UMENTOR", existing, now);
    const rating = view.blocks.find((b) => "block_id" in b && b.block_id === W.rating) as any;
    expect(rating.element.initial_option.value).toBe("4");
    expect((view as any).submit?.text).toBe("Share Feedback");
    expect((buildWrapUpModal(match(), "UMENTOR", null, now) as any).submit?.text).toBe("Wrap Up");
  });
});
