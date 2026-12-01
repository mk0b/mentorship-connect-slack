import type { App } from "@slack/bolt";
import { registerActions } from "./actions";
import { registerCommands } from "./commands";
import { registerEvents } from "./events";
import { registerViews } from "./views";

export function registerListeners(app: App) {
  registerEvents(app);
  registerCommands(app);
  registerActions(app);
  registerViews(app);
}
