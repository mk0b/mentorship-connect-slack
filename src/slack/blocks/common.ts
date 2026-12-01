import type { KnownBlock, PlainTextElement } from "@slack/types";

export const plain = (text: string, emoji = true): PlainTextElement => ({ type: "plain_text", text, emoji });

export const header = (text: string): KnownBlock => ({ type: "header", text: plain(text) });
export const divider = (): KnownBlock => ({ type: "divider" });
export const section = (text: string): KnownBlock => ({ type: "section", text: { type: "mrkdwn", text } });
export const context = (...texts: string[]): KnownBlock => ({
  type: "context",
  elements: texts.map((text) => ({ type: "mrkdwn", text })),
});

/** Slack section text caps at 3000 chars. */
export const clip = (s: string, max = 2900) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Render free text as a quoted block, or a placeholder if empty. */
export const quoted = (s: string, empty = "_—_") =>
  s.trim() ? clip(s.trim().split("\n").map((l) => `> ${l}`).join("\n")) : empty;
