/**
 * Seeds demo coworker profiles so you can test matching solo.
 *   npm run seed                    → upsert demo profiles (safe to re-run)
 *   npm run seed -- --reset-matches → also delete ALL matches/notes in the workspace (fresh start)
 *   Either way, cohorts seeded before get their demo members' roles restored.
 *   npm run seed -- --cohort=C0123ABCD → also make that channel a cohort with all five demo users as members
 *
 * Each demo user's `role` / `isActive` below is their membership in the seeded cohort
 * (roles are per cohort). Profiles only get the shared fields.
 */
import "dotenv/config";
import { WebClient } from "@slack/web-api";
import { prisma } from "../src/db/client";
import type { Role } from "../src/generated/prisma/client";

const DEMO_USERS: {
  slackUserId: string;
  displayName: string;
  role: Role;
  topics: string[];
  bio: string;
  maxMentees: number;
  isActive: boolean;
}[] = [
  {
    slackUserId: "UDEMO00PRIYA",
    displayName: "Priya Shah (demo)",
    role: "MENTOR",
    topics: ["eng_leadership", "system_design", "career_growth", "people_management"],
    bio: "Staff engineer, 12 yrs. Led the payments platform rewrite. Happy to talk tech-lead growth and design reviews.",
    maxMentees: 2,
    isActive: true,
  },
  {
    slackUserId: "UDEMO01MARCUS",
    displayName: "Marcus Lee (demo)",
    role: "BOTH",
    topics: ["backend", "system_design", "code_quality", "public_speaking"],
    bio: "Senior backend engineer. Can mentor on APIs and code reviews; looking to grow as a conference speaker.",
    maxMentees: 1,
    isActive: true,
  },
  {
    slackUserId: "UDEMO02ELENA",
    displayName: "Elena Rodríguez (demo)",
    role: "MENTEE",
    topics: ["system_design", "career_growth", "communication"],
    bio: "Mid-level engineer, 3 yrs. Aiming for senior in the next year.",
    maxMentees: 1,
    isActive: true,
  },
  {
    slackUserId: "UDEMO03SAM",
    displayName: "Sam Okafor (demo)",
    role: "MENTEE",
    topics: ["frontend", "design_ux", "public_speaking", "feedback"],
    bio: "Frontend dev who joined 4 months ago. Want to get better at presenting my work.",
    maxMentees: 1,
    isActive: true,
  },
  {
    slackUserId: "UDEMO04JORDAN",
    displayName: "Jordan Kim (demo)",
    role: "MENTOR",
    topics: ["data_ml", "product_thinking", "career_growth"],
    bio: "ML lead. Currently on parental leave, so paused for now.",
    maxMentees: 1,
    isActive: false,
  },
];

/**
 * Every demo profile joins the seeded cohort. They can't really be channel members, so
 * they're listed in demoMemberIds. That covers a Mentor with capacity 2, someone who is
 * Both, two Mentees, and a paused Mentor.
 */
const COHORT_DEMO_MEMBERS = DEMO_USERS.map((u) => u.slackUserId);

function botClient(): WebClient | null {
  const token = process.env.SLACK_BOT_TOKEN;
  return token && /^(xoxe\.)?xoxb-/.test(token) && !token.includes("your-bot-token") ? new WebClient(token) : null;
}

async function seedCohort(workspaceId: string, channelId: string) {
  let name = channelId;
  const client = botClient();
  if (client) {
    try {
      const info = await client.conversations.info({ channel: channelId });
      name = info.channel?.name ?? channelId;
      if (info.channel && !info.channel.is_member) {
        console.warn(`⚠️  The bot isn't in #${name} yet. Run /invite @Mentorship Connect in that channel so it can read members.`);
      }
    } catch (err) {
      console.warn(`⚠️  conversations.info failed (${(err as Error).message}). Did you reinstall the app with channels:read / groups:read?`);
    }
  }
  const cohort = await prisma.cohort.upsert({
    where: { channelId },
    create: { workspaceId, channelId, name, demoMemberIds: COHORT_DEMO_MEMBERS },
    update: { demoMemberIds: COHORT_DEMO_MEMBERS, isActive: true }, // keeps admin-edited name/mode
  });
  await applyDemoMemberships(workspaceId, cohort);
}

/** (Re)set the demo users' per-cohort roles in a cohort, e.g. after a wrap-up paused one of them. */
async function applyDemoMemberships(workspaceId: string, cohort: { id: string; name: string; channelId: string; matchingMode: string }) {
  for (const u of DEMO_USERS) {
    const membership = { role: u.role, isActive: u.isActive };
    await prisma.cohortMembership.upsert({
      where: { cohortId_slackUserId: { cohortId: cohort.id, slackUserId: u.slackUserId } },
      create: { workspaceId, cohortId: cohort.id, slackUserId: u.slackUserId, ...membership },
      update: membership,
    });
  }
  console.log(`\n🎓 Cohort "${cohort.name}" (${cohort.channelId}, ${cohort.matchingMode}) has demo members:`);
  for (const u of DEMO_USERS) console.log(`  ✓ ${u.displayName.padEnd(24)} ${u.role.padEnd(6)} ${u.isActive ? "active" : "paused"}`);
}

async function resolveWorkspaceId(): Promise<string> {
  const client = botClient();
  if (client) {
    try {
      const res = await client.auth.test();
      if (res.team_id) return res.team_id;
    } catch (err) {
      console.warn("auth.test failed, falling back to SLACK_TEAM_ID:", (err as Error).message);
    }
  }
  if (process.env.SLACK_TEAM_ID) return process.env.SLACK_TEAM_ID;
  throw new Error("Set SLACK_BOT_TOKEN (preferred) or SLACK_TEAM_ID in .env so the seed knows which workspace to use.");
}

async function main() {
  const workspaceId = await resolveWorkspaceId();
  await prisma.orgConfig.upsert({ where: { workspaceId }, create: { workspaceId }, update: {} });

  if (process.argv.includes("--reset-matches")) {
    const { count } = await prisma.match.deleteMany({ where: { workspaceId } });
    console.log(`🧹 Deleted ${count} match(es) (and their notes/check-ins).`);
  }

  for (const u of DEMO_USERS) {
    // Shared profile fields only; role/isActive become the demo cohort membership (seedCohort).
    const data = { displayName: u.displayName, topics: u.topics, bio: u.bio, maxMentees: u.maxMentees, isDemo: true };
    await prisma.userProfile.upsert({
      where: { workspaceId_slackUserId: { workspaceId, slackUserId: u.slackUserId } },
      create: { workspaceId, slackUserId: u.slackUserId, ...data },
      update: data,
    });
    console.log(`  ✓ ${u.displayName}`);
  }
  console.log(`\n🌱 Seeded ${DEMO_USERS.length} demo profiles into workspace ${workspaceId}.`);
  console.log(`Tip: demo users only take part through a cohort. In the demo cohort, choose Mentee in your profile with "System design", "Career growth" and "Engineering leadership" to get matched with Priya.`);

  const cohortArg = process.argv.find((a) => a.startsWith("--cohort="))?.split("=")[1];
  // Cohorts seeded before (they list demo members) get their demo roles restored, so
  // `npm run seed:reset` leaves a working demo without needing the channel ID again.
  const seededBefore = (await prisma.cohort.findMany({ where: { workspaceId, isActive: true } })).filter(
    (c) => Array.isArray(c.demoMemberIds) && c.demoMemberIds.length > 0 && c.channelId !== cohortArg,
  );
  for (const c of seededBefore) await applyDemoMemberships(workspaceId, c);

  if (cohortArg) {
    await seedCohort(workspaceId, cohortArg);
  } else if (!seededBefore.length) {
    console.log(
      "\nTo test cohorts: invite the bot to a channel, copy the channel ID (channel name → About → bottom of the panel), then run\n  npm run seed -- --cohort=C0123ABCD",
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
