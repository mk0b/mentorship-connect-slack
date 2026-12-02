-- AlterTable
ALTER TABLE "Cohort" ADD COLUMN "endDate" DATETIME;

-- AlterTable
ALTER TABLE "Match" ADD COLUMN "mainGoal" TEXT;
ALTER TABLE "Match" ADD COLUMN "mainGoalSetAt" DATETIME;
ALTER TABLE "Match" ADD COLUMN "mainGoalSetBy" TEXT;

-- AlterTable
ALTER TABLE "OrgConfig" ADD COLUMN "endDate" DATETIME;
