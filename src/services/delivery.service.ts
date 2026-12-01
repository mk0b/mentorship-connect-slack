import type { KnownBlock } from "@slack/types";
import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import type { MatchWithPeople } from "./match.service";

/**
 * Opens the conversation a match lives in.
 *  - Both real users → 3-way group DM (mentor + mentee + bot).
 *  - One demo user   → 1:1 DM with the real user (demo IDs can't be DM'd).
 *  - Both demo       → nothing (null); the match only shows up in admin summaries.
 */
export async function openMatchConversation(
  client: WebClient,
  match: MatchWithPeople,
): Promise<{ channelId: string | null; demoPartnerName?: string }> {
  const real = [match.mentor, match.mentee].filter((p) => !p.isDemo);
  if (real.length === 0) return { channelId: null };

  const res = await client.conversations.open({ users: real.map((p) => p.slackUserId).join(",") });
  const channelId = res.channel?.id ?? null;
  const demo = [match.mentor, match.mentee].find((p) => p.isDemo);
  return { channelId, demoPartnerName: demo?.displayName };
}

export async function postToMatch(
  client: WebClient,
  match: { id: string; channelId: string | null },
  message: { text: string; blocks: KnownBlock[] },
): Promise<boolean> {
  if (!match.channelId) {
    log.info(`Skipping post for match ${match.id}: no deliverable channel (demo-only match)`);
    return false;
  }
  await client.chat.postMessage({ channel: match.channelId, ...message });
  return true;
}

/** DM a single user via the app's Messages tab. */
export async function dmUser(client: WebClient, slackUserId: string, message: { text: string; blocks?: KnownBlock[] }) {
  await client.chat.postMessage({ channel: slackUserId, ...message });
}
