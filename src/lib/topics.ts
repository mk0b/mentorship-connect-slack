import { topicLabel } from "../config/topics";

/** Normalize a Prisma Json value into a deduplicated string[]. */
export function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))];
}

export const parseTopics = parseStringArray;

export function sharedTopics(a: readonly string[], b: readonly string[]): string[] {
  const set = new Set(b);
  return a.filter((t) => set.has(t));
}

export function formatTopics(values: readonly string[], empty = "_None selected_"): string {
  return values.length ? values.map((v) => `\`${topicLabel(v)}\``).join("  ") : empty;
}
