import type { WebClient } from "@slack/web-api";
import { log } from "../lib/log";
import { cohortsForUser, countActiveMatchesByCohort, listActiveCohorts, type Cohort } from "../services/cohort.service";
import { activeMatchesForProfile } from "../services/match.service";
import { countActiveMembers, countActiveMembersByCohort, programRowsFor } from "../services/membership.service";
import { getOrCreateOrg } from "../services/orgConfig.service";
import { upsertFromSlack } from "../services/profile.service";
import { buildHomeView, type AdminData } from "./blocks/home";

export async function publishHome(client: WebClient, workspaceId: string, slackUserId: string) {
  const profile = await upsertFromSlack(client, workspaceId, slackUserId);
  const [org, matches, myCohorts] = await Promise.all([
    getOrCreateOrg(workspaceId),
    activeMatchesForProfile(profile.id),
    cohortsForUser(client, workspaceId, slackUserId).catch((err): Cohort[] => {
      log.warn(`Couldn't list cohort channels for ${slackUserId}`, (err as Error).message);
      return [];
    }),
  ]);
  // The person's role and Active/Paused in each of their cohorts.
  const programs = await programRowsFor(workspaceId, slackUserId, myCohorts.slice(0, 10));

  let admin: AdminData | undefined;
  if (profile.isAdmin) {
    const [activeMembers, cohorts, matchCounts, memberCounts] = await Promise.all([
      countActiveMembers(workspaceId),
      listActiveCohorts(workspaceId),
      countActiveMatchesByCohort(workspaceId),
      countActiveMembersByCohort(workspaceId),
    ]);
    const countIn = (counts: { cohortId: string; _count: { _all: number } }[], cohortId: string) =>
      counts.find((c) => c.cohortId === cohortId)?._count._all ?? 0;
    admin = {
      activeMembers,
      // Home tabs cap at 100 blocks; ~3 blocks per cohort leaves room for ~20 cohorts.
      cohorts: cohorts.slice(0, 20).map((cohort) => ({
        cohort,
        activeMatches: countIn(matchCounts, cohort.id),
        activeMembers: countIn(memberCounts, cohort.id),
      })),
    };
  }
  await client.views.publish({ user_id: slackUserId, view: buildHomeView({ profile, matches, org, programs, admin }) });
}
