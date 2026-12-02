/**
 * Session resources are free text, one link / video / book per line. Mentors can save a
 * reusable "toolkit" on their profile (UserProfile.defaultResources) and attach it to notes.
 */

/** Split into trimmed, non-empty, de-duplicated lines (bullet prefixes stripped). */
export function resourceLines(text: string | null | undefined): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of (text ?? "").split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim();
    const key = line.toLowerCase();
    if (line && !seen.has(key)) {
      seen.add(key);
      lines.push(line);
    }
  }
  return lines;
}

/** Combine typed resources with (optionally) the saved toolkit, keeping order and dropping duplicates. */
export function mergeResources(typed: string | null | undefined, saved?: string | null): string {
  return resourceLines([typed ?? "", saved ?? ""].join("\n")).join("\n");
}

/** Slack mrkdwn bullet list. Bare URLs auto-link in Slack, so they stay clickable. */
export function formatResources(text: string | null | undefined): string {
  return resourceLines(text)
    .map((l) => `• ${l}`)
    .join("\n");
}
