import { App, LogLevel } from "@slack/bolt";
import { env } from "./config/env";
import { prisma } from "./db/client";
import { runTick, startScheduler } from "./scheduler";
import { registerListeners } from "./slack/listeners";

const config = env();

const app = new App({
  token: config.SLACK_BOT_TOKEN,
  appToken: config.SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: config.LOG_LEVEL as LogLevel,
});

registerListeners(app);

app.error(async (error) => {
  app.logger.error("Unhandled listener error", error);
});

// `npm run tick` or `npm run tick -- --as-of=2027-01-15[T14:00]`: one scheduler pass, then exit.
// A bare date means 10:00 server time, inside the daytime delivery window.
const asOfArg = process.argv.find((a) => a.startsWith("--as-of="));
if (process.argv.includes("--tick-now") || asOfArg) {
  const asOf = asOfArg?.split("=")[1];
  const now = asOf ? new Date(asOf.includes("T") ? asOf : `${asOf}T10:00:00`) : new Date();
  await runTick(app.client, now);
  await prisma.$disconnect();
  process.exit(0);
}

await app.start();
startScheduler(app.client);
app.logger.info("⚡ Mentorship Connect is running (Socket Mode)");

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await app.stop();
    await prisma.$disconnect();
    process.exit(0);
  });
}
