import { describe, expect, it } from "vitest";
import { addWeeks, endOfLocalDay, programEndsAt, toYmd, totalWeeks, weekOfCycle } from "../src/lib/time";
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

describe("program end dates", () => {
  it("uses cycleWeeks when there's no fixed end date", () => {
    expect(programEndsAt({ cycleWeeks: 6, endDate: null }, start)).toEqual(addWeeks(start, 6));
  });
  it("uses the fixed end date when it's after the start", () => {
    const end = endOfLocalDay("2026-03-31");
    expect(programEndsAt({ cycleWeeks: 6, endDate: end }, start)).toEqual(end);
  });
  it("falls back to cycleWeeks once the fixed end date has passed", () => {
    const past = endOfLocalDay("2025-12-01");
    expect(programEndsAt({ cycleWeeks: 4, endDate: past }, start)).toEqual(addWeeks(start, 4));
  });
  it("round-trips YYYY-MM-DD for datepickers", () => {
    expect(toYmd(endOfLocalDay("2027-08-15"))).toBe("2027-08-15");
    expect(endOfLocalDay("2027-08-15").getHours()).toBe(23);
  });
});
