-- AlterTable
ALTER TABLE "Match" ADD COLUMN "endedEarlyReason" TEXT;

-- AlterTable
ALTER TABLE "SessionNote" ADD COLUMN "resources" TEXT;

-- AlterTable
ALTER TABLE "UserProfile" ADD COLUMN "defaultResources" TEXT;
ALTER TABLE "UserProfile" ADD COLUMN "timezone" TEXT;

-- CreateTable
CREATE TABLE "CycleFeedback" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "authorSlackId" TEXT NOT NULL,
    "authorRole" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "sharedPartnerNote" TEXT,
    "privateAdminFeedback" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CycleFeedback_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CycleFeedback_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CycleFeedback_cohortId_createdAt_idx" ON "CycleFeedback"("cohortId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CycleFeedback_matchId_authorSlackId_key" ON "CycleFeedback"("matchId", "authorSlackId");
