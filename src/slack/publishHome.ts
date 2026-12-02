import type { WebClient } from "@slack/web-api";
import { countActiveMatchesByCohort, listActiveCohorts, roleLockFor } from "../services/cohort.service";
import { activeMatchesForProfile } from "../services/match.service";
import { getOrCreateOrg } from "../services/orgConfig.service";
import { countActiveProfiles, upsertFromSlack } from "../services/profile.service";
import { buildHomeView, type AdminData } from "./blocks/home";

export async function publishHome(client: WebClient, workspaceId: string, slackUserId: string) {
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  const [org, matches, roleLock] = await Promise.all([
    getOrCreateOrg(workspaceId),
    activeMatchesForProfile(profile.id),
    roleLockFor(workspaceId, slackUserId),
  ]);

  let admin: AdminData | undefined;
  if (profile.isAdmin) {
    const [activeProfiles, cohorts, counts] = await Promise.all([
      countActiveProfiles(workspaceId),
      listActiveCohorts(workspaceId),
      countActiveMatchesByCohort(workspaceId),
    ]);
    const countFor = (cohortId: string | null) => counts.find((c) => c.cohortId === cohortId)?._count._all ?? 0;
    admin = {
      activeProfiles,
      generalActiveMatches: countFor(null),
      // Home tabs cap at 100 blocks; ~3 blocks per cohort leaves room for ~20 cohorts.
      cohorts: cohorts.slice(0, 20).map((cohort) => ({ cohort, activeMatches: countFor(cohort.id) })),
    };
  }
  await client.views.publish({ user_id: slackUserId, view: buildHomeView({ profile, matches, org, admin, roleLock }) });
}
