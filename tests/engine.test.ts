import { describe, expect, it } from "vitest";
import { pairKey, runEngine, type EngineCandidate } from "../src/matching/engine";

const person = (id: string, over: Partial<EngineCandidate> = {}): EngineCandidate => ({
  id,
  role: "MENTEE",
  topics: [],
  maxMentees: 1,
  isActive: true,
  activeMenteeCount: 0,
  hasActiveMentor: false,
  ...over,
});
const mentor = (id: string, topics: string[], over: Partial<EngineCandidate> = {}) =>
  person(id, { role: "MENTOR", topics, ...over });
const mentee = (id: string, topics: string[], over: Partial<EngineCandidate> = {}) => person(id, { topics, ...over });

describe("runEngine", () => {
  it("prefers the mentor with the highest topic overlap", () => {
    const { pairs } = runEngine(
      [mentor("m1", ["a"]), mentor("m2", ["a", "b", "c"]), mentee("e1", ["a", "b", "c"])],
      new Set(),
    );
    expect(pairs).toEqual([{ mentorId: "m2", menteeId: "e1", sharedTopics: ["a", "b", "c"] }]);
  });

  it("respects mentor capacity, including existing active matches", () => {
    const { pairs, unmatchedMenteeIds } = runEngine(
      [mentor("m1", ["a"], { maxMentees: 2, activeMenteeCount: 1 }), mentee("e1", ["a"]), mentee("e2", ["a"])],
      new Set(),
    );
    expect(pairs).toHaveLength(1);
    expect(unmatchedMenteeIds).toHaveLength(1);
  });

  it("lets a mentor with capacity take several mentees", () => {
    const { pairs } = runEngine([mentor("m1", ["a"], { maxMentees: 2 }), mentee("e1", ["a"]), mentee("e2", ["a"])], new Set());
    expect(pairs.map((p) => p.menteeId).sort()).toEqual(["e1", "e2"]);
  });

  it("never re-pairs people who matched before, in either direction", () => {
    const people = [mentor("m1", ["a"]), mentee("e1", ["a"])];
    expect(runEngine(people, new Set([pairKey("m1", "e1")])).pairs).toEqual([]);
    expect(runEngine(people, new Set([pairKey("e1", "m1")])).pairs).toEqual([]);
  });

  it("excludes paused users and mentees who already have a mentor", () => {
    const { pairs } = runEngine(
      [
        mentor("m1", ["a"], { isActive: false }),
        mentor("m2", ["a"]),
        mentee("e1", ["a"], { hasActiveMentor: true }),
        mentee("e2", ["a"], { isActive: false }),
      ],
      new Set(),
    );
    expect(pairs).toEqual([]);
  });

  it("requires at least one shared topic", () => {
    const { pairs, unmatchedMenteeIds } = runEngine([mentor("m1", ["a"]), mentee("e1", ["b"])], new Set());
    expect(pairs).toEqual([]);
    expect(unmatchedMenteeIds).toEqual(["e1"]);
  });

  it("handles BOTH: never self-matches, and doesn't create A→B and B→A in one round", () => {
    const a = person("a", { role: "BOTH", topics: ["x"] });
    const b = person("b", { role: "BOTH", topics: ["x"] });
    const { pairs } = runEngine([a, b], new Set());
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.mentorId).not.toBe(pairs[0]!.menteeId);
  });

  it("a BOTH user can be a mentee and a mentor in the same round", () => {
    const { pairs } = runEngine(
      [mentor("senior", ["x"]), person("mid", { role: "BOTH", topics: ["x"] }), mentee("junior", ["x"])],
      new Set([pairKey("senior", "junior")]),
    );
    expect(pairs).toContainEqual({ mentorId: "senior", menteeId: "mid", sharedTopics: ["x"] });
    expect(pairs).toContainEqual({ mentorId: "mid", menteeId: "junior", sharedTopics: ["x"] });
  });

  it("matches the seeded demo data as expected", () => {
    const { pairs } = runEngine(
      [
        mentor("priya", ["eng_leadership", "system_design", "career_growth", "people_management"], { maxMentees: 2 }),
        person("marcus", { role: "BOTH", topics: ["backend", "system_design", "code_quality", "public_speaking"] }),
        mentee("elena", ["system_design", "career_growth", "communication"]),
        mentee("sam", ["frontend", "design_ux", "public_speaking", "feedback"]),
        mentor("jordan", ["data_ml", "product_thinking", "career_growth"], { isActive: false }),
        mentee("me", ["eng_leadership", "system_design", "career_growth"]),
      ],
      new Set(),
    );
    expect(pairs).toContainEqual(expect.objectContaining({ mentorId: "priya", menteeId: "me" }));
    expect(pairs).toContainEqual(expect.objectContaining({ mentorId: "priya", menteeId: "elena" }));
    expect(pairs).toContainEqual(expect.objectContaining({ mentorId: "marcus", menteeId: "sam" }));
  });
});

describe("people who haven't picked topics yet", () => {
  it("can be paired with anyone, but only after topical pairs", () => {
    const { pairs } = runEngine(
      [mentor("m1", ["a"], { maxMentees: 2 }), mentee("topical", ["a"]), mentee("fresh", [])],
      new Set(),
    );
    expect(pairs.map((p) => p.menteeId)).toEqual(["topical", "fresh"]);
    expect(pairs[1]!.sharedTopics).toEqual([]);
  });

  it("lets a topic-less mentor take a mentee", () => {
    expect(runEngine([mentor("m1", []), mentee("e1", ["a"])], new Set()).pairs).toHaveLength(1);
  });

  it("still never pairs two people who both chose topics but share none", () => {
    expect(runEngine([mentor("m1", ["a"]), mentee("e1", ["b"])], new Set()).pairs).toEqual([]);
  });
});

describe("default 'Both' members", () => {
  it("don't use up mentor capacity ahead of Mentee-only people at equal overlap", () => {
    const both = (id: string) => person(id, { role: "BOTH", topics: [] });
    const { pairs, unmatchedMenteeIds } = runEngine([both("ana"), both("ben"), mentee("ivy", [])], new Set());
    expect(pairs.map((p) => p.menteeId)).toContain("ivy");
    expect(unmatchedMenteeIds).not.toContain("ivy");
  });
});
