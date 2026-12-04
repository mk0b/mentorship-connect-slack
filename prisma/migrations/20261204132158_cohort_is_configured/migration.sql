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
    "isConfigured" BOOLEAN NOT NULL DEFAULT false,
    "demoMemberIds" JSONB NOT NULL DEFAULT [],
    "designatedMentorIds" JSONB NOT NULL DEFAULT [],
    "designatedMenteeIds" JSONB NOT NULL DEFAULT [],
    "welcomeMessageTs" TEXT,
    "lastMatchRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Cohort_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Cohort" ("channelId", "createdAt", "cycleWeeks", "demoMemberIds", "designatedMenteeIds", "designatedMentorIds", "endDate", "id", "isActive", "lastMatchRunAt", "matchingMode", "meetingCadence", "name", "updatedAt", "welcomeMessageTs", "workspaceId") SELECT "channelId", "createdAt", "cycleWeeks", "demoMemberIds", "designatedMenteeIds", "designatedMentorIds", "endDate", "id", "isActive", "lastMatchRunAt", "matchingMode", "meetingCadence", "name", "updatedAt", "welcomeMessageTs", "workspaceId" FROM "Cohort";
DROP TABLE "Cohort";
ALTER TABLE "new_Cohort" RENAME TO "Cohort";
CREATE UNIQUE INDEX "Cohort_channelId_key" ON "Cohort"("channelId");
CREATE INDEX "Cohort_workspaceId_isActive_idx" ON "Cohort"("workspaceId", "isActive");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Cohorts that already exist have been set up and matched, so mark them configured.
-- Only cohorts created from now on (bot invited) start as "Setup Needed".
UPDATE "Cohort" SET "isConfigured" = 1;
