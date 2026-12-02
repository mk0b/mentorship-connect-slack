-- Prisma emits `DEFAULT []` (unquoted) for Json columns on SQLite, which SQLite stores as ''
-- for rows copied during a table rebuild. Normalize any such values to a real JSON empty array.
UPDATE "Cohort" SET "designatedMentorIds" = '[]' WHERE "designatedMentorIds" = '' OR "designatedMentorIds" IS NULL;
UPDATE "Cohort" SET "designatedMenteeIds" = '[]' WHERE "designatedMenteeIds" = '' OR "designatedMenteeIds" IS NULL;
UPDATE "Cohort" SET "demoMemberIds" = '[]' WHERE "demoMemberIds" = '' OR "demoMemberIds" IS NULL;
UPDATE "Match" SET "matchedTopics" = '[]' WHERE "matchedTopics" = '' OR "matchedTopics" IS NULL;
UPDATE "UserProfile" SET "topics" = '[]' WHERE "topics" = '' OR "topics" IS NULL;
