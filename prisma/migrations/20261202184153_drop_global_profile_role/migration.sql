-- Roles and Active/Paused are now per cohort (CohortMembership). The previous migration
-- copied each person's global role/status into memberships for every cohort the database
-- knew they belonged to. For live Slack channel members the database didn't know about,
-- a one-off backfill (conversations.members per cohort, INSERT OR IGNORE using the legacy
-- role) ran between that migration and this one. On a fresh database there is nothing to
-- backfill. Anyone missing a membership simply picks their role in Set Up My Profile.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "slackUserId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "topics" JSONB NOT NULL DEFAULT [],
    "bio" TEXT NOT NULL DEFAULT '',
    "maxMentees" INTEGER NOT NULL DEFAULT 1,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_UserProfile" ("bio", "createdAt", "displayName", "id", "isAdmin", "isDemo", "maxMentees", "slackUserId", "topics", "updatedAt", "workspaceId") SELECT "bio", "createdAt", "displayName", "id", "isAdmin", "isDemo", "maxMentees", "slackUserId", "topics", "updatedAt", "workspaceId" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";
CREATE UNIQUE INDEX "UserProfile_workspaceId_slackUserId_key" ON "UserProfile"("workspaceId", "slackUserId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

