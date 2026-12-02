import { prisma } from "../db/client";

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

export function markMatchRun(workspaceId: string, at: Date) {
  return prisma.orgConfig.update({ where: { workspaceId }, data: { lastMatchRunAt: at } });
}

export type Org = Awaited<ReturnType<typeof getOrCreateOrg>>;

export function updateOrgSettings(
  workspaceId: string,
  data: { cycleWeeks: number; endDate: Date | null; matchingMode: "AUTO" | "MANUAL" },
) {
  return prisma.orgConfig.update({ where: { workspaceId }, data });
}
