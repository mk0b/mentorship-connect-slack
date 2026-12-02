import { prisma } from "../db/client";

/** Workspace-wide schedule (match day, check-in cadence). Programs themselves are Cohorts. */
export function getOrCreateOrg(workspaceId: string) {
  return prisma.orgConfig.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });
}

export function listOrgs() {
  return prisma.orgConfig.findMany();
}

export type Org = Awaited<ReturnType<typeof getOrCreateOrg>>;
