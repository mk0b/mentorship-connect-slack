import type { App } from "@slack/bolt";
import { log } from "../../lib/log";
import { runTick } from "../../scheduler";
import { upsertCohortForChannel } from "../../services/cohort.service";
import { cohortWelcomeMessage } from "../blocks/messages";
import { getProfile } from "../../services/profile.service";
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
    await client.chat.postMessage({ channel: event.channel, ...cohortWelcomeMessage(cohort) });
  });

  // Admin-only dev helper: "@Mentorship Connect tick [YYYY-MM-DD]" runs one scheduler pass.
  app.event("app_mention", async ({ event, client, context, body, say }) => {
    const text = event.text.replace(/<@[^>]+>/g, "").trim();
    const tickMatch = /^tick(?:\s+(\d{4}-\d{2}-\d{2}))?$/i.exec(text);
    if (tickMatch && event.user) {
      const profile = await getProfile(teamIdOf(context, body), event.user);
      if (!profile?.isAdmin) {
        await say({ text: "Only Mentorship Connect admins can run the scheduler manually.", thread_ts: event.ts });
        return;
      }
      const asOf = tickMatch[1] ? new Date(`${tickMatch[1]}T09:00:00`) : new Date();
      await runTick(client, asOf);
      await say({ text: `✅ Scheduler tick ran as of ${asOf.toDateString()}.`, thread_ts: event.ts });
      return;
    }
    await say({ text: HELP, thread_ts: event.ts });
  });
}
