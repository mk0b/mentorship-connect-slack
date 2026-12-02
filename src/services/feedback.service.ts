import { prisma } from "../db/client";
import type { MatchSide } from "../generated/prisma/client";

/**
 * Two-tier end-of-cycle feedback. One record per person per match (re-submitting updates it).
 * `sharedPartnerNote` is posted to the pair's DM as kudos; `privateAdminFeedback` is stored
 * for program admins only and is never shown to the partner.
 */
export function getFeedback(matchId: string, authorSlackId: string) {
  return prisma.cycleFeedback.findUnique({ where: { matchId_authorSlackId: { matchId, authorSlackId } } });
}

export function upsertFeedback(input: {
  matchId: string;
  cohortId: string;
  authorSlackId: string;
  authorRole: MatchSide;
  rating: number;
  sharedPartnerNote: string | null;
  privateAdminFeedback: string | null;
}) {
  const { matchId, authorSlackId, ...data } = input;
  return prisma.cycleFeedback.upsert({
    where: { matchId_authorSlackId: { matchId, authorSlackId } },
    create: { matchId, authorSlackId, ...data },
    update: data,
  });
}

export type Feedback = NonNullable<Awaited<ReturnType<typeof getFeedback>>>;
