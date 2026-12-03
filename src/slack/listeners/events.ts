import type { App } from "@slack/bolt";
import { log } from "../../lib/log";
import { runTick } from "../../scheduler";
import { deactivateCohort, getCohortByChannel, upsertCohortForChannel } from "../../services/cohort.service";
import { activeMatchesForUserInCohort } from "../../services/match.service";
import { syncCohortMembers } from "../../services/membership.service";
import { getProfile, listAdmins } from "../../services/profile.service";
import { dmUser } from "../../services/delivery.service";
import { memberLeftAdminMessage } from "../blocks/messages";
import { prisma } from "../../db/client";
import { postCohortCard } from "../cohortCard";
import { publishHome } from "../publishHome";
import { teamIdOf } from "./util";

const HELP =
  "Hi! 👋 I'm *Mentorship Connect*.\n" +
  "• Open my *Home* tab to set up your profile and see your matches\n" +
  "• `/mentor-setup`: edit your mentorship profile\n" +
  "• `/mentor-notes`: log a session note · `/mentor-notes view`: see past notes";

export function registerEvents(app: App) {
  app.event("app_home_opened", async ({ event, client, context, body }) => {
    if (event.tab !== "home") return;
    await publishHome(client, teamIdOf(context, body), event.user);
  });

  // The bot was invited to a channel → that channel becomes a cohort.
  app.event("member_joined_channel", async ({ event, client, context, body }) => {
    if (!context.botUserId || event.user !== context.botUserId) return; // ignore other people joining
    const workspaceId = teamIdOf(context, body);
    const cohort = await upsertCohortForChannel(client, workspaceId, event.channel);
    log.info(`Bot joined #${cohort.name} (${event.channel}) → cohort ${cohort.id}`);
    await postCohortCard(client, cohort);
    // Give everyone already in the channel a default profile + membership right away.
    await syncCohortMembers(client, cohort).catch((err) => log.warn(`Couldn't sync members of ${cohort.name}`, (err as Error).message));
  });

  // Someone joined an existing cohort channel → add them to the program straight away.
  app.event("member_joined_channel", async ({ event, client, context, body }) => {
    if (context.botUserId && event.user === context.botUserId) return; // handled above
    const cohort = await getCohortByChannel(event.channel);
    if (!cohort || !cohort.isActive || cohort.workspaceId !== teamIdOf(context, body)) return;
    await syncCohortMembers(client, cohort, { memberIds: [event.user] }).catch((err) =>
      log.warn(`Couldn't add ${event.user} to ${cohort.name}`, (err as Error).message),
    );
  });

  // Offboarding: someone left a cohort channel → pause their membership there, and if they're
  // mid-mentorship in that cohort, alert admins so they can close or reassign the match.
  app.event("member_left_channel", async ({ event, client, context, body }) => {
    const workspaceId = teamIdOf(context, body);
    const cohort = await getCohortByChannel(event.channel);
    if (!cohort || cohort.workspaceId !== workspaceId || !cohort.isActive) return;

    if (context.botUserId && event.user === context.botUserId) {
      await deactivateCohort(cohort.id); // the bot was removed: this channel is no longer a program
      log.info(`Bot left ${cohort.name} (${event.channel}); cohort deactivated`);
      return;
    }

    await prisma.cohortMembership.updateMany({ where: { cohortId: cohort.id, slackUserId: event.user }, data: { isActive: false } });
    const matches = await activeMatchesForUserInCohort(cohort.id, event.user);
    log.info(`${event.user} left ${cohort.name}; membership paused, ${matches.length} active match(es)`);
    if (!matches.length) return;

    const alert = memberLeftAdminMessage(event.user, cohort, matches);
    for (const admin of await listAdmins(workspaceId)) {
      await dmUser(client, admin.slackUserId, alert).catch((err) => log.warn(`Couldn't DM admin ${admin.slackUserId}`, (err as Error).message));
    }
  });

  // Admin-only dev helper: "@Mentorship Connect tick [YYYY-MM-DD[THH:MM]]" runs one scheduler pass.
  // Defaults to 10:00 so it lands inside the daytime delivery window.
  app.event("app_mention", async ({ event, client, context, body, say }) => {
    const text = event.text.replace(/<@[^>]+>/g, "").trim();
    const tickMatch = /^tick(?:\s+(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?)?$/i.exec(text);
    if (tickMatch && event.user) {
      const profile = await getProfile(teamIdOf(context, body), event.user);
      if (!profile?.isAdmin) {
        await say({ text: "Only Mentorship Connect admins can run the scheduler manually.", thread_ts: event.ts });
        return;
      }
      const asOf = tickMatch[1] ? new Date(`${tickMatch[1]}T${tickMatch[2] ?? "10:00"}:00`) : new Date();
      await runTick(client, asOf);
      await say({ text: `✅ Scheduler tick ran as of ${asOf.toString()}.`, thread_ts: event.ts });
      return;
    }
    await say({ text: HELP, thread_ts: event.ts });
  });
}
