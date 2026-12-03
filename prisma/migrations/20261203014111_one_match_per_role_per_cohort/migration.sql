-- Capacity is now fixed at 1 active match per role per cohort, so the per-person
-- UserProfile.maxMentees setting is removed.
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
    "defaultResources" TEXT,
    "timezone" TEXT,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "needsSetup" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_UserProfile" ("bio", "createdAt", "defaultResources", "displayName", "id", "isAdmin", "isDemo", "needsSetup", "slackUserId", "timezone", "topics", "updatedAt", "workspaceId") SELECT "bio", "createdAt", "defaultResources", "displayName", "id", "isAdmin", "isDemo", "needsSetup", "slackUserId", "timezone", "topics", "updatedAt", "workspaceId" FROM "UserProfile";
DROP TABLE "UserProfile";
ALTER TABLE "new_UserProfile" RENAME TO "UserProfile";
CREATE UNIQUE INDEX "UserProfile_workspaceId_slackUserId_key" ON "UserProfile"("workspaceId", "slackUserId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

