-- CreateTable
CREATE TABLE "Cohort" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cycleWeeks" INTEGER NOT NULL DEFAULT 8,
    "matchingMode" TEXT NOT NULL DEFAULT 'AUTO',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "demoMemberIds" JSONB NOT NULL DEFAULT [],
    "lastMatchRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Cohort_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Match" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "cohortId" TEXT,
    "mentorId" TEXT NOT NULL,
    "menteeId" TEXT NOT NULL,
    "channelId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "matchedTopics" JSONB NOT NULL DEFAULT [],
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" DATETIME NOT NULL,
    "currentWeek" INTEGER NOT NULL DEFAULT 1,
    "pairingNote" TEXT,
    "createdBySlackId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Match_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Match_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Match_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "UserProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Match_menteeId_fkey" FOREIGN KEY ("menteeId") REFERENCES "UserProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Match" ("channelId", "createdAt", "currentWeek", "endsAt", "id", "matchedTopics", "menteeId", "mentorId", "startedAt", "status", "updatedAt", "workspaceId") SELECT "channelId", "createdAt", "currentWeek", "endsAt", "id", "matchedTopics", "menteeId", "mentorId", "startedAt", "status", "updatedAt", "workspaceId" FROM "Match";
DROP TABLE "Match";
ALTER TABLE "new_Match" RENAME TO "Match";
CREATE INDEX "Match_workspaceId_status_idx" ON "Match"("workspaceId", "status");
CREATE INDEX "Match_cohortId_status_idx" ON "Match"("cohortId", "status");
CREATE INDEX "Match_mentorId_status_idx" ON "Match"("mentorId", "status");
CREATE INDEX "Match_menteeId_status_idx" ON "Match"("menteeId", "status");
CREATE INDEX "Match_channelId_idx" ON "Match"("channelId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Cohort_channelId_key" ON "Cohort"("channelId");

-- CreateIndex
CREATE INDEX "Cohort_workspaceId_isActive_idx" ON "Cohort"("workspaceId", "isActive");
