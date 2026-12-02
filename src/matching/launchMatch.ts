import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { openMatchConversation, postToMatch } from "../services/delivery.service";
import { claimCheckin, setChannel, type MatchWithPeople } from "../services/match.service";
import { welcomeMessage } from "../slack/blocks/messages";

/**
 * Shared by auto- and manual matching: open the group DM, post the welcome +
 * kickoff prompt, and record the KICKOFF check-in so the schedule starts.
 */
export async function launchMatch(client: WebClient, match: MatchWithPeople): Promise<{ delivered: boolean; error?: string }> {
  try {
    const { channelId, demoPartnerName } = await openMatchConversation(client, match);
    if (!channelId) return { delivered: false };
    await setChannel(match.id, channelId);
    await setMatchTopic(client, channelId, match, Boolean(demoPartnerName));
    await claimCheckin(match.id, "KICKOFF", 1);
    const delivered = await postToMatch(client, { id: match.id, channelId }, welcomeMessage(match, { demoPartnerName }));
    return { delivered };
  } catch (err) {
    log.error(`Failed to open/post for match ${match.id}`, err);
    return { delivered: false, error: (err as Error).message };
  }
}

/**
 * Group DMs can't be renamed, so give the conversation a clear topic header instead:
 * "Mentorship: Priya Shah & Alex Kim • Summer Interns 2026". Best effort: a failure
 * (e.g. missing mpim:write.topic scope) never blocks the match.
 */
async function setMatchTopic(client: WebClient, channelId: string, match: MatchWithPeople, isDemo: boolean) {
  const program = match.cohort?.name ?? "General Pool";
  const topic = `Mentorship${isDemo ? " (demo)" : ""}: ${match.mentor.displayName} & ${match.mentee.displayName} • ${program}`;
  try {
    await client.conversations.setTopic({ channel: channelId, topic: topic.slice(0, 250) });
  } catch (err) {
    log.warn(`Couldn't set topic for match ${match.id}`, (err as Error).message);
  }
}
