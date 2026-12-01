import type { Context } from "@slack/bolt";

/** Workspace (team) id for any incoming payload. */
export function teamIdOf(context: Context, body?: { team_id?: string; team?: { id?: string } | null }): string {
  const id = context.teamId ?? body?.team_id ?? body?.team?.id;
  if (!id) throw new Error("Could not determine workspace (team) id for this request");
  return id;
}
