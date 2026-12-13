// Words for Quick Drop: what a drop holds and how it went.
import type { Drop } from "../api";
import { humanSize } from "./format";

/** "Trip and 2 more · 3 files, 1.2 MB". */
export function dropSummary(d: Pick<Drop, "names" | "files" | "total">): string {
  const first = d.names[0] ?? "Files";
  const what = d.names.length > 1 ? `${first} and ${d.names.length - 1} more` : first;
  const files = d.files === 1 ? "1 file" : `${d.files} files`;
  return `${what} · ${files}, ${humanSize(d.total)}`;
}

/** "Trip and 2 more · 3 files, 1.2 MB → Sok's phone": what went where, on one line. */
export function dropLine(d: Drop): string {
  const device = d.device_name || "your other device";
  return d.incoming ? `${dropSummary(d)} ← ${device}` : `${dropSummary(d)} → ${device}`;
}

/** How a drop stands, for the list. */
export function dropState(d: Drop): string {
  switch (d.state) {
    case "waiting":
      return "Waiting…";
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
