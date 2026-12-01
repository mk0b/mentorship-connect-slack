-- CreateTable
CREATE TABLE "OrgConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "matchingMode" TEXT NOT NULL DEFAULT 'AUTO',
    "cycleWeeks" INTEGER NOT NULL DEFAULT 8,
    "matchDayOfWeek" INTEGER NOT NULL DEFAULT 1,
    "checkinFrequencyWeeks" INTEGER NOT NULL DEFAULT 2,
    "lastMatchRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "slackUserId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MENTEE',
    "topics" JSONB NOT NULL DEFAULT [],
    "bio" TEXT NOT NULL DEFAULT '',
    "maxMentees" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Match" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "mentorId" TEXT NOT NULL,
    "menteeId" TEXT NOT NULL,
    "channelId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "matchedTopics" JSONB NOT NULL DEFAULT [],
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" DATETIME NOT NULL,
    "currentWeek" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Match_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "OrgConfig" ("workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Match_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "UserProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Match_menteeId_fkey" FOREIGN KEY ("menteeId") REFERENCES "UserProfile" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SessionNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "authorSlackId" TEXT NOT NULL,
    "agendaTopics" TEXT NOT NULL,
    "takeaways" TEXT NOT NULL,
    "actionItems" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SessionNote_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CheckinLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "matchId" TEXT NOT NULL,
    "week" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CheckinLog_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgConfig_workspaceId_key" ON "OrgConfig"("workspaceId");

-- CreateIndex
CREATE INDEX "UserProfile_workspaceId_isActive_idx" ON "UserProfile"("workspaceId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfile_workspaceId_slackUserId_key" ON "UserProfile"("workspaceId", "slackUserId");

-- CreateIndex
CREATE INDEX "Match_workspaceId_status_idx" ON "Match"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "Match_mentorId_status_idx" ON "Match"("mentorId", "status");

-- CreateIndex
CREATE INDEX "Match_menteeId_status_idx" ON "Match"("menteeId", "status");

-- CreateIndex
CREATE INDEX "Match_channelId_idx" ON "Match"("channelId");

-- CreateIndex
CREATE INDEX "SessionNote_matchId_createdAt_idx" ON "SessionNote"("matchId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckinLog_matchId_kind_week_key" ON "CheckinLog"("matchId", "kind", "week");
