import { totalWeeks, weekOfCycle } from "../lib/time";

export type StageKind = "CHECKIN" | "MIDPOINT" | "WRAPUP";

export interface StageInput {
  startedAt: Date;
  endsAt: Date;
  checkinFrequencyWeeks: number;
}

/**
 * Which check-in (if any) is due for the match's current week.
 * Kickoff (week 1) is sent at match creation, so it's never returned here.
 *
 * Example, 8-week cycle, every 2 weeks:
 *   wk1 kickoff · wk3 check-in · wk5 midpoint · wk7 check-in · wk8 wrap-up
 */
export function dueStage({ startedAt, endsAt, checkinFrequencyWeeks }: StageInput, now: Date): { week: number; kind: StageKind } | null {
  const total = totalWeeks(startedAt, endsAt);
  const week = Math.min(weekOfCycle(startedAt, now), total);
  if (now.getTime() >= endsAt.getTime()) return null; // completion is handled separately

  if (week === total && total > 1) return { week, kind: "WRAPUP" };

  const freq = Math.max(1, checkinFrequencyWeeks);
  const isSlot = week > 1 && (week - 1) % freq === 0;
  if (!isSlot) return null;

  // The midpoint is the first check-in slot at or past the halfway mark.
  const half = Math.ceil(total / 2);
  const midpointWeek = firstSlotAtOrAfter(half, freq);
  return { week, kind: week === midpointWeek && midpointWeek < total ? "MIDPOINT" : "CHECKIN" };
}

function firstSlotAtOrAfter(target: number, freq: number): number {
  let w = 1 + freq;
  while (w < target) w += freq;
  return w;
}
