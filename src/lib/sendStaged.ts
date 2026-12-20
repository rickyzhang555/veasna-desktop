// Sends what the person attached, in the order attached (veasna-desktop #44). Videos sent as
// media are made smaller first (videoEncode.ts), all before anything goes, so an album's items
// still go out together; a video this computer can't make smaller goes as a file instead.

import { api } from "../api";
import { CannotEncode, encodeVideo, type EncodedVideo } from "./videoEncode";

/** One attachment, as the composer holds it. */
export type Attachment =
  | {
      id: number;
      kind: "path";
      path: string;
      name: string;
      asFile: boolean;
      video: boolean;
    }
  | {
      id: number;
      kind: "blob";
      name: string;
      mimeType: string;
      dataB64: string;
      asFile: boolean;
    };

/** A run of attachments that go out the same way. */
export type Step =
  | { kind: "paths"; items: Extract<Attachment, { kind: "path" }>[] }
  | { kind: "video"; item: Extract<Attachment, { kind: "path" }> }
  | { kind: "blob"; item: Extract<Attachment, { kind: "blob" }> };

/** Splits the attachments into steps, keeping their order: files and photos picked on this computer
 * go together, each video to make smaller and each pasted file on its own. */
export function plan(items: Attachment[]): Step[] {
  const steps: Step[] = [];
  for (const it of items) {
    if (it.kind === "blob") steps.push({ kind: "blob", item: it });
    else if (it.video && !it.asFile) steps.push({ kind: "video", item: it });
    else {
      const last = steps[steps.length - 1];
      if (last?.kind === "paths") last.items.push(it);
      else steps.push({ kind: "paths", items: [it] });
    }
  }
  return steps;
}

/** A video made smaller, ready to send. */
interface Ready {
  job: string;
  made: EncodedVideo;
}

/** What `sendStaged` tells the composer while it works and when it is done. */
export interface SendReport {
  /** "Preparing video 1 of 2… 40 %", or "" when nothing is being prepared. */
  status: (text: string) => void;
}

/** Sends the attachments; returns a note for the person, or "" when everything went as asked. */
export async function sendStaged(
  rootHex: string,
  items: Attachment[],
  caption: string | null,
  replyTo: number | null,
  report: SendReport,
): Promise<string> {
  const steps = plan(items);
  const videos = steps.filter((s) => s.kind === "video");
  const ready = new Map<number, Ready | null>();
  try {
    for (let i = 0; i < videos.length; i += 1) {
      const { item } = videos[i] as Extract<Step, { kind: "video" }>;
      const label = videos.length === 1 ? "Preparing the video" : `Preparing video ${i + 1} of ${videos.length}`;
      report.status(`${label}…`);
      ready.set(item.id, await prepare(item.path, (p) => report.status(`${label}… ${Math.round(p * 100)} %`)));
    }
  } catch (e) {
    for (const r of ready.values()) if (r) void closeJob(r.job);
    throw e;
  } finally {
    report.status("");
  }
  let note = "";
  let first = true;
  const cap = () => (first ? caption : null);
  const rep = () => (first ? replyTo : null);
  for (const s of steps) {
    if (s.kind === "paths") {
      await api.sendFiles(
        rootHex,
        s.items.map((x) => x.path),
        s.items.map((x) => x.asFile),
        cap(),
        rep(),
      );
    } else if (s.kind === "blob") {
      await api.sendFileBytes(rootHex, s.item.dataB64, s.item.name, s.item.mimeType, cap(), rep(), s.item.asFile);
    } else {
      const r = ready.get(s.item.id);
      if (r) {
        await api.videoSend({
          job: r.job,
          rootHex,
          fileName: s.item.name,
          caption: cap(),
          replyTo: rep(),
          width: r.made.width,
          height: r.made.height,
          durationMs: r.made.durationMs,
          frameB64: r.made.frame ? toBase64(r.made.frame) : null,
        });
      } else {
        await api.sendFiles(rootHex, [s.item.path], [true], cap(), rep());
        note = "A video couldn't be made smaller on this computer, so it went as a file.";
      }
    }
    first = false;
  }
  return note;
}

/** Makes one video smaller. Null when this computer can't: it then goes as a file. */
async function prepare(path: string, progress: (p: number) => void): Promise<Ready | null> {
  const { job, size } = await api.videoOpen(path);
  try {
    const made = await encodeVideo(
      {
        size,
        read: (start, end) => api.videoRead(job, start, end),
        write: (position, data) => api.videoWrite(job, position, data),
      },
      progress,
    );
    return { job, made };
  } catch (e) {
    void closeJob(job);
    if (e instanceof CannotEncode) return null;
    // A video the encoder failed on still goes, as a file.
    console.warn("video encode", e);
    return null;
  }
}

async function closeJob(job: string) {
  try {
    await api.videoClose(job);
  } catch (e) {
    // Its copy is dropped when the app closes anyway.
    console.warn("video close", e);
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
