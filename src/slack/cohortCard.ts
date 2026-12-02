import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { setWelcomeMessageTs, type Cohort } from "../services/cohort.service";
import { cohortWelcomeMessage } from "./blocks/messages";

/** Post the cohort card in its channel and remember the message so it can be updated later. */
export async function postCohortCard(client: WebClient, cohort: Cohort) {
  const res = await client.chat.postMessage({ channel: cohort.channelId, ...cohortWelcomeMessage(cohort) });
  if (res.ts) await setWelcomeMessageTs(cohort.id, res.ts);
}

/**
 * Keep the channel card in sync with the cohort's settings (mode, name, cycle, roles).
 * Updates the original card in place. Cohorts created before cards were tracked get a fresh card once.
 */
export async function refreshCohortCard(client: WebClient, cohort: Cohort) {
  if (!cohort.isActive) return;
  try {
    if (cohort.welcomeMessageTs) {
      await client.chat.update({ channel: cohort.channelId, ts: cohort.welcomeMessageTs, ...cohortWelcomeMessage(cohort) });
    } else {
      await postCohortCard(client, cohort);
    }
  } catch (err) {
    // e.g. the card was deleted, or the bot was removed from the channel.
    log.warn(`Couldn't refresh cohort card for ${cohort.name}`, (err as Error).message);
  }
}
