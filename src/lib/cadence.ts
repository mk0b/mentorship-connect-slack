import type { MeetingCadence } from "../generated/prisma/client";

/**
 * Per-cohort meeting cadence. It's what the kickoff message recommends, and it paces the
 * automated check-ins (a check-in slot every N weeks).
 */
export const CADENCE_WEEKS: Record<MeetingCadence, number> = { WEEKLY: 1, BIWEEKLY: 2, MONTHLY: 4 };

/** "weekly" / "every other week" / "monthly", for use mid-sentence. */
export const CADENCE_PHRASE: Record<MeetingCadence, string> = {
  WEEKLY: "weekly",
  BIWEEKLY: "every other week",
  MONTHLY: "monthly",
};

/** Labels for the Configure Cohort dropdown. */
export const CADENCE_LABEL: Record<MeetingCadence, string> = {
  WEEKLY: "Weekly",
  BIWEEKLY: "Bi-weekly (every other week)",
  MONTHLY: "Monthly",
};

export const CADENCES = Object.keys(CADENCE_WEEKS) as MeetingCadence[];

export const parseCadence = (value: string | null | undefined): MeetingCadence =>
  CADENCES.includes(value as MeetingCadence) ? (value as MeetingCadence) : "BIWEEKLY";

/** Short labels for compact displays such as the kickoff message fields. */
export const CADENCE_SHORT: Record<MeetingCadence, string> = { WEEKLY: "Weekly", BIWEEKLY: "Bi-weekly", MONTHLY: "Monthly" };
