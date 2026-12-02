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
    await claimCheckin(match.id, "KICKOFF", 1);
    const delivered = await postToMatch(client, { id: match.id, channelId }, welcomeMessage(match, { demoPartnerName }));
    return { delivered };
  } catch (err) {
    log.error(`Failed to open/post for match ${match.id}`, err);
    return { delivered: false, error: (err as Error).message };
  }
}
