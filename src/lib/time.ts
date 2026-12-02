export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function addWeeks(date: Date, weeks: number): Date {
  return new Date(date.getTime() + weeks * WEEK_MS);
}

/** 1-based week number of a match relative to its start (week 1 = first 7 days). */
export function weekOfCycle(startedAt: Date, now: Date): number {
  const elapsed = now.getTime() - startedAt.getTime();
  return Math.max(1, Math.floor(elapsed / WEEK_MS) + 1);
}

/** Total length of a match in whole weeks (accounts for renewals that extend endsAt). */
export function totalWeeks(startedAt: Date, endsAt: Date): number {
  return Math.max(1, Math.round((endsAt.getTime() - startedAt.getTime()) / WEEK_MS));
}

/** Uses the process timezone (TZ env var) for the local day-of-week. */
export function isMatchDay(matchDayOfWeek: number, now: Date): boolean {
  return now.getDay() === matchDayOfWeek;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Slack date token that renders in each viewer's own timezone. */
export function slackDate(date: Date, format = "{date_short}"): string {
  const ts = Math.floor(date.getTime() / 1000);
  return `<!date^${ts}^${format}|${date.toDateString()}>`;
}

/** "2027-08-15" → that day at 23:59 local time (TZ). */
export function endOfLocalDay(ymd: string): Date {
  return new Date(`${ymd}T23:59:00`);
}

/** Date → "YYYY-MM-DD" in local time (for Slack datepicker initial_date). */
export function toYmd(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/**
 * When a new match in a program should end: the program's fixed end date if it's set
 * and still ahead, otherwise `cycleWeeks` after the start.
 */
export function programEndsAt(program: { cycleWeeks: number; endDate: Date | null }, startedAt: Date): Date {
  if (program.endDate && program.endDate.getTime() > startedAt.getTime()) return program.endDate;
  return addWeeks(startedAt, program.cycleWeeks);
}
