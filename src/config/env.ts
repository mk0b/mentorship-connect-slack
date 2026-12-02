import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  SLACK_BOT_TOKEN: z
    .string()
    .regex(/^(xoxe\.)?xoxb-/, "SLACK_BOT_TOKEN must be a bot token (xoxb-… or xoxe.xoxb-…)"),
  SLACK_APP_TOKEN: z
    .string()
    .regex(/^(xoxe\.)?xapp-/, "SLACK_APP_TOKEN must be an app-level token (xapp-… or xoxe.xapp-…)"),
  DATABASE_URL: z.string().default("file:./prisma/dev.db"),
  TZ: z.string().default("America/New_York"),
  CRON_SCHEDULE: z.string().default("0 9 * * *"),
  ADMIN_SLACK_USER_IDS: z
    .string()
    .default("")
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),
  SLACK_TEAM_ID: z.string().optional(),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated environment. Throws a readable error on first access if misconfigured. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration (see .env.example):\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}
