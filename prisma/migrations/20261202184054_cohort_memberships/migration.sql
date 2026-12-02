-- CreateTable
CREATE TABLE "CohortMembership" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspaceId" TEXT NOT NULL,
    "cohortId" TEXT NOT NULL,
    "slackUserId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MENTEE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CohortMembership_cohortId_fkey" FOREIGN KEY ("cohortId") REFERENCES "Cohort" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CohortMembership_workspaceId_slackUserId_fkey" FOREIGN KEY ("workspaceId", "slackUserId") REFERENCES "UserProfile" ("workspaceId", "slackUserId") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "CohortMembership_workspaceId_slackUserId_idx" ON "CohortMembership"("workspaceId", "slackUserId");

-- CreateIndex
CREATE INDEX "CohortMembership_cohortId_isActive_idx" ON "CohortMembership"("cohortId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "CohortMembership_cohortId_slackUserId_key" ON "CohortMembership"("cohortId", "slackUserId");


-- Backfill: turn each person's old global UserProfile.role / isActive into per-cohort
-- memberships, for every cohort the database can tell they belong to. Order matters:
-- INSERT OR IGNORE keeps the first row per (cohort, person), so designations win.
-- (Live channel membership only exists in Slack; see the one-off backfill noted in the
-- follow-up migration. UserProfile.role/isActive are dropped there, after that backfill.)

-- 1. Designated mentees/mentors: role is fixed by the cohort, always active.
INSERT OR IGNORE INTO "CohortMembership" ("id", "workspaceId", "cohortId", "slackUserId", "role", "isActive", "createdAt", "updatedAt")
SELECT 'mig_' || lower(hex(randomblob(12))), c."workspaceId", c."id", j.value, 'MENTEE', 1,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM "Cohort" c, json_each(c."designatedMenteeIds") j
JOIN "UserProfile" p ON p."workspaceId" = c."workspaceId" AND p."slackUserId" = j.value;

INSERT OR IGNORE INTO "CohortMembership" ("id", "workspaceId", "cohortId", "slackUserId", "role", "isActive", "createdAt", "updatedAt")
SELECT 'mig_' || lower(hex(randomblob(12))), c."workspaceId", c."id", j.value, 'MENTOR', 1,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM "Cohort" c, json_each(c."designatedMentorIds") j
JOIN "UserProfile" p ON p."workspaceId" = c."workspaceId" AND p."slackUserId" = j.value;

-- 2. Anyone who has been matched in a cohort: carry over their global role and status.
INSERT OR IGNORE INTO "CohortMembership" ("id", "workspaceId", "cohortId", "slackUserId", "role", "isActive", "createdAt", "updatedAt")
SELECT 'mig_' || lower(hex(randomblob(12))), p."workspaceId", m."cohortId", p."slackUserId", p."role", p."isActive",
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM "Match" m JOIN "UserProfile" p ON p."id" IN (m."mentorId", m."menteeId");

-- 3. Seeded demo cohort members.
INSERT OR IGNORE INTO "CohortMembership" ("id", "workspaceId", "cohortId", "slackUserId", "role", "isActive", "createdAt", "updatedAt")
SELECT 'mig_' || lower(hex(randomblob(12))), c."workspaceId", c."id", j.value, p."role", p."isActive",
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM "Cohort" c, json_each(c."demoMemberIds") j
JOIN "UserProfile" p ON p."workspaceId" = c."workspaceId" AND p."slackUserId" = j.value;
