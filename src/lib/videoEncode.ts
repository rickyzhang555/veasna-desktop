// Videos sent as media are made smaller first, to the profile every app shares (PROTOCOL §5.4,
// veasna-desktop #44): MP4 with its index first, H.264 with the short side at most 720 px, at most
// 30 frames a second, about 2 Mbit/s, a keyframe every 2 s, AAC sound at 96 kbit/s. The encoders
// are the computer's own, reached through the window's WebCodecs, so the work goes to the graphics
// chip where there is one. Mediabunny (MPL-2.0) reads and writes the MP4 and loads only when a
// video is sent.

/** The numbers of the shared profile (PROTOCOL §5.4). */
export const PROFILE = {
  shortSide: 720,
  fps: 30,
  bitrate: 2_000_000,
  audioBitrate: 96_000,
  keyframeSecs: 2,
} as const;

/** The size a video is sent at: its own shape, the short side at most 720 px, even numbers. */
export function targetSize(width: number, height: number): { width: number; height: number } {
  const short = Math.min(width, height);
  const scale = short > PROFILE.shortSide ? PROFILE.shortSide / short : 1;
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** How the encoder reads the picked file and writes the smaller one, through the app. */
export interface VideoIO {
  /** The picked file's size in bytes. */
  size: number;
  read: (start: number, end: number) => Promise<Uint8Array>;
  write: (position: number, data: Uint8Array) => Promise<void>;
}

/** What the chat shows before the video arrives (PROTOCOL §5.4). */
export interface EncodedVideo {
  width: number;
  height: number;
  durationMs: number;
  /** A small JPEG of the first frame, or null. The app makes the thumbnail from it. */
  frame: Uint8Array | null;
}

/** Bytes read from the picked file at a time. */
export const READ_BLOCK = 2 * 1024 * 1024;
/** Blocks kept: a video's index and its samples can be read from places far apart. */
const KEEP_BLOCKS = 4;

/** Reads through whole blocks, kept for a while: the decoder asks for many small pieces, and each
 * call into the app waits behind the encoder's work in the window. */
export function blockReader(io: Pick<VideoIO, "size" | "read">, block = READ_BLOCK) {
  const kept = new Map<number, Promise<Uint8Array>>();
  const get = (n: number) => {
    let p = kept.get(n);
    if (p) {
      kept.delete(n);
    } else {
      p = io.read(n * block, Math.min(io.size, (n + 1) * block));
      p.catch(() => kept.delete(n));
    }
    kept.set(n, p);
    while (kept.size > KEEP_BLOCKS) kept.delete(kept.keys().next().value as number);
    return p;
  };
  return async (start: number, end: number): Promise<Uint8Array> => {
    const first = Math.floor(start / block);
    const last = Math.floor((end - 1) / block);
    if (first === last) {
      const b = await get(first);
      return b.subarray(start - first * block, end - first * block);
    }
    const out = new Uint8Array(end - start);
    for (let n = first; n <= last; n += 1) {
      const b = await get(n);
      const from = Math.max(start, n * block);
      const to = Math.min(end, (n + 1) * block);
      out.set(b.subarray(from - n * block, to - n * block), from - start);
    }
    return out;
  };
}

/** Thrown when this computer can't make the video smaller: it then goes as a file. */
export class CannotEncode extends Error {}

/** Bytes the output is written in. */
const WRITE_CHUNK = 4 * 1024 * 1024;

/** Makes a video smaller to the profile. `progress` gets 0..1. */
export async function encodeVideo(io: VideoIO, progress: (p: number) => void): Promise<EncodedVideo> {
  const mb = await import("mediabunny");
  const input = new mb.Input({
    formats: mb.ALL_FORMATS,
    source: new mb.CustomSource({
      getSize: () => io.size,
      read: blockReader(io),
      prefetchProfile: "fileSystem",
    }),
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new CannotEncode("no picture in this video");
    const size = targetSize(await track.getDisplayWidth(), await track.getDisplayHeight());
    const ok = await mb.canEncodeVideo("avc", { ...size, bitrate: PROFILE.bitrate });
    if (!ok) throw new CannotEncode("no H.264 encoder");
    const hasSound = !!(await input.getPrimaryAudioTrack());
    if (hasSound && !(await mb.canEncodeAudio("aac", { bitrate: PROFILE.audioBitrate }))) {
      throw new CannotEncode("no AAC encoder");
    }
    const durationMs = Math.round((await input.computeDuration()) * 1000);
    const frame = await firstFrame(mb, track, size);
    const writable = new WritableStream<{ data: Uint8Array; position: number }>({
      write: (chunk) => io.write(chunk.position, chunk.data),
    });
    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "reserve" }),
      // A few large writes, not one per sample: each is a call into the app.
      target: new mb.StreamTarget(writable, { chunked: true, chunkSize: WRITE_CHUNK }),
    });
    const canvas = new OffscreenCanvas(size.width, size.height);
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        // The picture is made smaller here, after frames over 30 a second are dropped, with one
        // plain draw: Mediabunny's own resize runs before the drop and draws a finer chain of
        // halvings, which made a 1080p video take several times its length in the window.
        process: (sample) => {
          canvas.getContext("2d", { alpha: false })?.drawImage(sample.toCanvasImageSource(), 0, 0, size.width, size.height);
          return canvas;
        },
        processedWidth: size.width,
        processedHeight: size.height,
        codec: "avc",
        bitrate: PROFILE.bitrate,
        frameRate: PROFILE.fps,
        keyFrameInterval: PROFILE.keyframeSecs,
        forceTranscode: true,
      },
      audio: { codec: "aac", bitrate: PROFILE.audioBitrate, numberOfChannels: 2 },
      // No tags: they can say where and when it was filmed.
      tags: {},
      showWarnings: false,
    });
    if (!conversion.isValid) throw new CannotEncode("this video can't be read");
    conversion.onProgress = (p) => progress(p);
    await conversion.execute();
    return { ...size, durationMs, frame };
  } finally {
    input.dispose();
  }
}

/** The first frame, drawn small, as JPEG bytes. Null when it can't be drawn. */
async function firstFrame(
  mb: typeof import("mediabunny"),
  track: import("mediabunny").InputVideoTrack,
  size: { width: number; height: number },
) {
  try {
    const scale = 96 / Math.max(size.width, size.height);
    const box = { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
    const sink = new mb.CanvasSink(track, { ...box, fit: "fill" });
    const first = await sink.getCanvas(await track.getFirstTimestamp());
    if (!first) return null;
    const c = first.canvas;
    const blob =
      "convertToBlob" in c
        ? await c.convertToBlob({ type: "image/jpeg", quality: 0.7 })
        : await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.7));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch (e) {
    // The video still goes; only its blurred preview is missing.
    console.warn("video preview frame", e);
    return null;
  }
}
