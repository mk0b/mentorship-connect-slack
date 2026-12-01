import type { WebClient } from "@slack/web-api";
import { activeMatchesForProfile, countActiveMatches } from "../services/match.service";
import { getOrCreateOrg } from "../services/orgConfig.service";
import { countActiveProfiles, upsertFromSlack } from "../services/profile.service";
import { buildHomeView } from "./blocks/home";

export async function publishHome(client: WebClient, workspaceId: string, slackUserId: string) {
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  const [org, matches] = await Promise.all([getOrCreateOrg(workspaceId), activeMatchesForProfile(profile.id)]);
  const stats = profile.isAdmin
    ? { activeProfiles: await countActiveProfiles(workspaceId), activeMatches: await countActiveMatches(workspaceId) }
    : undefined;
  await client.views.publish({ user_id: slackUserId, view: buildHomeView({ profile, matches, org, stats }) });
}
