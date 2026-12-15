import type { FileInfo, Message } from "../api";

/** A file this big gets the note that it goes straight between the two devices. */
export const LARGE_FILE = 10 * 1024 * 1024;

/** What an incoming file that isn't here yet says, with its parts when it comes in several. */
export function onItsWay(f: FileInfo): string {
  const total = f.parts_total ?? 1;
  if (total > 1) return `The file is on its way… (${f.parts_here ?? 0} of ${total} parts here)`;
  return "The file is on its way…";
}

/**
 * The small red note on a large file while it is still travelling (owner's ask): files go straight
 * from one device to the other, so a big one takes time and can be cut off by a slow or unstable
 * internet; it then carries on by itself.
 */
export function directNote(m: Message): string | null {
  const f = m.file;
  if (!f || f.size < LARGE_FILE) return null;
  if (m.outgoing && !m.delivered) {
    return "This file goes straight to their device, not through a server. A large file can take a while and may stop if either internet is slow or unstable. It carries on by itself while you're both online.";
  }
  if (!m.outgoing && !f.available) {
    return "This file comes straight from their device. A large file can take a while and may stop if either internet is slow or unstable. It carries on by itself while you're both online.";
  }
  return null;
}
