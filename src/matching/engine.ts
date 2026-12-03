/**
 * Pure auto-matching engine: no DB, no Slack. Easy to unit test.
 *
 * Runs for one cohort. Capacity is **1 active match per role per cohort**:
 *  - Mentees: active, role MENTEE|BOTH, not already in an ACTIVE match as mentee in this cohort.
 *  - Mentors: active, role MENTOR|BOTH, not already in an ACTIVE match as mentor in this cohort.
 *  - A BOTH member has one slot on each side, filled independently: they can mentor one person
 *    and be mentored by another, but never themselves.
 *  - Never pair someone with themselves, or a pair that has matched before (either direction).
 *  - Must share at least `minOverlap` topics, unless either person hasn't picked topics yet
 *    (e.g. a profile auto-created from channel membership): they're open to anyone, but rank
 *    after every topical pair (score 0). Highest overlap wins. At equal overlap, Mentee-only
 *    people are served before "Both" people (who can also mentor), so default-BOTH members
 *    don't starve real mentees; then a stable id ordering.
 */
export type EngineRole = "MENTOR" | "MENTEE" | "BOTH";

export interface EngineCandidate {
  id: string;
  role: EngineRole;
  topics: string[];
  isActive: boolean;
  /** Already mentoring someone (an ACTIVE match as mentor) in this cohort: mentor slot taken. */
  hasActiveMentee: boolean;
  /** Already being mentored (an ACTIVE match as mentee) in this cohort: mentee slot taken. */
  hasActiveMentor: boolean;
}

export interface ProposedPair {
  mentorId: string;
  menteeId: string;
  sharedTopics: string[];
}

export interface EngineResult {
  pairs: ProposedPair[];
  unmatchedMenteeIds: string[];
}

export interface EngineOptions {
  minOverlap?: number;
}

export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function runEngine(
  people: EngineCandidate[],
  history: ReadonlySet<string>,
  { minOverlap = 1 }: EngineOptions = {},
): EngineResult {
  const mentees = people.filter((p) => p.isActive && (p.role === "MENTEE" || p.role === "BOTH") && !p.hasActiveMentor);
  const mentors = people.filter((p) => p.isActive && (p.role === "MENTOR" || p.role === "BOTH") && !p.hasActiveMentee);

  type Scored = ProposedPair & { score: number; menteeOnly: boolean };
  const candidates: Scored[] = [];
  for (const mentee of mentees) {
    const menteeTopics = new Set(mentee.topics);
    for (const mentor of mentors) {
      if (mentor.id === mentee.id) continue;
      if (history.has(pairKey(mentor.id, mentee.id))) continue;
      const shared = mentor.topics.filter((t) => menteeTopics.has(t));
      const openToAnyone = mentee.topics.length === 0 || mentor.topics.length === 0;
      if (shared.length < minOverlap && !openToAnyone) continue;
      candidates.push({
        menteeOnly: mentee.role === "MENTEE",
        mentorId: mentor.id,
        menteeId: mentee.id,
        sharedTopics: shared,
        score: shared.length,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      // At equal overlap, serve Mentee-only people first: "Both" people can also help as
      // mentors, so letting them take mentor capacity first can leave real mentees unmatched.
      Number(b.menteeOnly) - Number(a.menteeOnly) ||
      a.menteeId.localeCompare(b.menteeId) ||
      a.mentorId.localeCompare(b.mentorId),
  );

  // Each person has one mentor slot and one mentee slot per cohort; fill each at most once.
  const matchedMentees = new Set<string>();
  const busyMentors = new Set<string>();
  const usedPairs = new Set(history);
  const pairs: ProposedPair[] = [];

  for (const c of candidates) {
    if (matchedMentees.has(c.menteeId) || busyMentors.has(c.mentorId)) continue;
    const key = pairKey(c.mentorId, c.menteeId);
    if (usedPairs.has(key)) continue; // e.g. A→B already chosen this round; don't also do B→A

    pairs.push({ mentorId: c.mentorId, menteeId: c.menteeId, sharedTopics: c.sharedTopics });
    matchedMentees.add(c.menteeId);
    busyMentors.add(c.mentorId);
    usedPairs.add(key);
  }

  return {
    pairs,
    unmatchedMenteeIds: mentees.filter((m) => !matchedMentees.has(m.id)).map((m) => m.id),
  };
}
