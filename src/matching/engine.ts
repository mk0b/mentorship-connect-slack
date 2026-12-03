/**
 * Pure auto-matching engine: no DB, no Slack. Easy to unit test.
 *
 * Rules:
 *  - Mentees: active, role MENTEE|BOTH, not currently in an ACTIVE match as mentee.
 *  - Mentors: active, role MENTOR|BOTH, with open capacity (maxMentees - active mentees > 0).
 *  - Never pair someone with themselves, or a pair that has matched before (either direction).
 *  - Must share at least `minOverlap` topics, unless either person hasn't picked topics yet
 *    (e.g. a profile auto-created from channel membership): they're open to anyone, but rank
 *    after every topical pair (score 0). Highest overlap wins; ties go to the mentor with more
 *    open capacity, then a stable id ordering. At equal overlap, Mentee-only people are served
 *    before "Both" people (who can also mentor), so default-BOTH members don't starve real mentees.
 */
export type EngineRole = "MENTOR" | "MENTEE" | "BOTH";

export interface EngineCandidate {
  id: string;
  role: EngineRole;
  topics: string[];
  maxMentees: number;
  isActive: boolean;
  /** Number of ACTIVE matches where this person is the mentor. */
  activeMenteeCount: number;
  /** True if this person is currently in an ACTIVE match as the mentee. */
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
  const capacity = new Map<string, number>();
  for (const p of people) {
    if (!p.isActive || p.role === "MENTEE") continue;
    const open = p.maxMentees - p.activeMenteeCount;
    if (open > 0) capacity.set(p.id, open);
  }
  const mentors = people.filter((p) => capacity.has(p.id));

  type Scored = ProposedPair & { score: number; mentorCapacity: number; menteeOnly: boolean };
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
        mentorCapacity: capacity.get(mentor.id) ?? 0,
      });
    }
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      // At equal overlap, serve Mentee-only people first: "Both" people can also help as
      // mentors, so letting them take mentor capacity first can leave real mentees unmatched.
      Number(b.menteeOnly) - Number(a.menteeOnly) ||
      b.mentorCapacity - a.mentorCapacity ||
      a.menteeId.localeCompare(b.menteeId) ||
      a.mentorId.localeCompare(b.mentorId),
  );

  const matchedMentees = new Set<string>();
  const usedPairs = new Set(history);
  const pairs: ProposedPair[] = [];

  for (const c of candidates) {
    if (matchedMentees.has(c.menteeId)) continue;
    const open = capacity.get(c.mentorId) ?? 0;
    if (open <= 0) continue;
    const key = pairKey(c.mentorId, c.menteeId);
    if (usedPairs.has(key)) continue; // e.g. A→B already chosen this round; don't also do B→A

    pairs.push({ mentorId: c.mentorId, menteeId: c.menteeId, sharedTopics: c.sharedTopics });
    matchedMentees.add(c.menteeId);
    capacity.set(c.mentorId, open - 1);
    usedPairs.add(key);
  }

  return {
    pairs,
    unmatchedMenteeIds: mentees.filter((m) => !matchedMentees.has(m.id)).map((m) => m.id),
  };
}
