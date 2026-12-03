-- Per-cohort meeting cadence (replaces the workspace-wide OrgConfig.checkinFrequencyWeeks;
-- existing cohorts default to BIWEEKLY, which matches the old default of 2 weeks) and a
-- needsSetup flag for profiles auto-created from cohort channel membership.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Cohort" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cycleWeeks" INTEGER NOT NULL DEFAULT 8,
    "endDate" DATETIME,
    "matchingMode" TEXT NOT NULL DEFAULT 'AUTO',
    "meetingCadence" TEXT NOT NULL DEFAULT 'BIWEEKLY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "demoMemberIds" JSONB NOT NULL DEFAULT [],
    "designatedMentorIds" JSONB NOT NULL DEFAULT [],
    "designatedMenteeIds" JSONB NOT NULL DEFAULT [],
    "welcomeMessageTs" TEXT,
    "lastMatchRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Cohort_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Cohort" ("channelId", "createdAt", "cycleWeeks", "demoMemberIds", "designatedMenteeIds", "designatedMentorIds", "endDate", "id", "isActive", "lastMatchRunAt", "matchingMode", "name", "updatedAt", "welcomeMessageTs", "workspaceId") SELECT "channelId", "createdAt", "cycleWeeks", "demoMemberIds", "designatedMenteeIds", "designatedMentorIds", "endDate", "id", "isActive", "lastMatchRunAt", "matchingMode", "name", "updatedAt", "welcomeMessageTs", "workspaceId" FROM "Cohort";
DROP TABLE "Cohort";
ALTER TABLE "new_Cohort" RENAME TO "Cohort";
CREATE UNIQUE INDEX "Cohort_channelId_key" ON "Cohort"("channelId");
CREATE INDEX "Cohort_workspaceId_isActive_idx" ON "Cohort"("workspaceId", "isActive");
CREATE TABLE "new_OrgConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "matchDayOfWeek" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_OrgConfig" ("createdAt", "id", "matchDayOfWeek", "updatedAt", "workspaceId") SELECT "createdAt", "id", "matchDayOfWeek", "updatedAt", "workspaceId" FROM "OrgConfig";
DROP TABLE "OrgConfig";
ALTER TABLE "new_OrgConfig" RENAME TO "OrgConfig";
CREATE UNIQUE INDEX "OrgConfig_workspaceId_key" ON "OrgConfig"("workspaceId");
CREATE TABLE "new_UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "slackUserId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "topics" JSONB NOT NULL DEFAULT [],
    "bio" TEXT NOT NULL DEFAULT '',
    "maxMentees" INTEGER NOT NULL DEFAULT 1,
    "defaultResources" TEXT,
    "timezone" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "needsSetup" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_UserProfile" ("bio", "createdAt", "defaultResources", "displayName", "id", "isAdmin", "isDemo", "maxMentees", "slackUserId", "timezone", "topics", "updatedAt", "workspaceId") SELECT "bio", "createdAt", "defaultResources", "displayName", "id", "isAdmin", "isDemo", "maxMentees", "slackUserId", "timezone", "topics", "updatedAt", "workspaceId" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";
CREATE UNIQUE INDEX "UserProfile_workspaceId_slackUserId_key" ON "UserProfile"("workspaceId", "slackUserId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

