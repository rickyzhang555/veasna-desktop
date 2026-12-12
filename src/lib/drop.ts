// Words for Quick Drop: who a device is, what a drop holds and how it went.
import type { Drop, NearbyDevice } from "../api";
import { humanSize } from "./format";

/** A nearby device in plain words: its own name, and whose it is. */
export function deviceLabel(d: NearbyDevice, contactName: (root: string) => string | undefined): { name: string; whose: string } {
  const name = d.device_name || "A device";
  if (d.own) return { name, whose: "Your device" };
  const who = contactName(d.root_hex);
  return { name, whose: who ? `${who}'s device` : "A contact's device" };
}

/** "Trip and 2 more · 3 files, 1.2 MB". */
export function dropSummary(d: Pick<Drop, "names" | "files" | "total">): string {
  const first = d.names[0] ?? "Files";
  const what = d.names.length > 1 ? `${first} and ${d.names.length - 1} more` : first;
  const files = d.files === 1 ? "1 file" : `${d.files} files`;
  return `${what} · ${files}, ${humanSize(d.total)}`;
}

/** How a drop stands, for the list. */
export function dropState(d: Drop): string {
  switch (d.state) {
    case "waiting":
      return d.incoming ? "Waiting for your answer" : "Waiting for them to take it";
    case "sending":
      return "Sending…";
    case "receiving":
      return "Receiving…";
    case "done":
      return d.incoming ? "Saved" : "Sent";
    case "declined":
      return d.reason ? `Not taken: ${d.reason}` : "Not taken";
    case "failed":
      return d.reason ? `Stopped: ${d.reason}` : "Stopped";
  }
}

/** Whole percent done, 0–100. An empty drop counts as done. */
export function percent(done: number, total: number): number {
  if (total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((done * 100) / total)));
}

/** The folder the files of a drop were saved in (the common parent of the saved items). */
export function savedIn(paths: string[]): string {
  const parent = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
  const dirs = [...new Set(paths.map(parent))];
  return dirs.length === 1 ? dirs[0] : dirs.join(", ");
}
