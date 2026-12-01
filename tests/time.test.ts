import { describe, expect, it } from "vitest";
import { addWeeks, totalWeeks, weekOfCycle } from "../src/lib/time";
import { dueStage } from "../src/scheduler/stages";

const start = new Date("2026-01-05T09:00:00Z");
const at = (weeks: number, days = 0) => new Date(start.getTime() + (weeks * 7 + days) * 86_400_000);

describe("weekOfCycle / totalWeeks", () => {
  it("counts weeks from 1", () => {
    expect(weekOfCycle(start, start)).toBe(1);
    expect(weekOfCycle(start, at(0, 6))).toBe(1);
    expect(weekOfCycle(start, at(1))).toBe(2);
    expect(weekOfCycle(start, at(7, 3))).toBe(8);
  });
  it("never returns less than 1", () => {
    expect(weekOfCycle(start, at(-1))).toBe(1);
  });
  it("computes cycle length", () => {
    expect(totalWeeks(start, addWeeks(start, 8))).toBe(8);
  });
});

describe("dueStage (8-week cycle, every 2 weeks)", () => {
  const match = { startedAt: start, endsAt: addWeeks(start, 8), checkinFrequencyWeeks: 2 };
  const stageInWeek = (w: number) => dueStage(match, at(w - 1, 1));

  it("follows kickoff → check-in → midpoint → check-in → wrap-up", () => {
    const schedule = Array.from({ length: 8 }, (_, i) => stageInWeek(i + 1)?.kind ?? null);
    expect(schedule).toEqual([null, null, "CHECKIN", null, "MIDPOINT", null, "CHECKIN", "WRAPUP"]);
  });

  it("returns nothing once the cycle has ended", () => {
    expect(dueStage(match, at(8, 1))).toBeNull();
  });

  it("supports weekly check-ins", () => {
    const weekly = { ...match, checkinFrequencyWeeks: 1 };
    const schedule = Array.from({ length: 8 }, (_, i) => dueStage(weekly, at(i, 1))?.kind ?? null);
    expect(schedule).toEqual([null, "CHECKIN", "CHECKIN", "MIDPOINT", "CHECKIN", "CHECKIN", "CHECKIN", "WRAPUP"]);
  });
});
