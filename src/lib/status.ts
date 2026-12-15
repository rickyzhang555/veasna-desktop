import { ago } from "./relayAdmin";

/** How a contact is (PROTOCOL §9.8), as the app reads it. */
export interface ContactStatus {
  rootHex: string;
  state: "online" | "away" | "offline" | "recently";
  lastSeenMs: number;
}

/** The line under a contact's name: "online", "last seen 5 min ago", "last seen recently". */
export function statusLine(s: ContactStatus | undefined, now = Date.now()): string {
  if (!s) return "";
  if (s.state === "online") return "online";
  if ((s.state === "away" || s.state === "offline") && s.lastSeenMs > 0) return `last seen ${ago(s.lastSeenMs, now)}`;
  return "last seen recently";
}
