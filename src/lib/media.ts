import type { FilePreview } from "../api";

/**
 * The size a photo or video is drawn at in a chat, from its preview (PROTOCOL §5.4): its own
 * shape, at most `maxW` wide and `maxH` tall, never bigger than it is. Null without a size.
 */
export function frameSize(p: FilePreview | null | undefined, maxW: number, maxH: number): { w: number; h: number } | null {
  const w = p?.width ?? 0;
  const h = p?.height ?? 0;
  if (!(w > 0 && h > 0)) return null;
  const scale = Math.min(1, maxW / w, maxH / h);
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

/** The tiny picture as a URL for an `<img>`, or null. */
export function thumbUrl(p: FilePreview | null | undefined): string | null {
  return p?.thumb_b64 ? `data:image/jpeg;base64,${p.thumb_b64}` : null;
}

/** A video's length as "0:07" or "1:02:03". */
export function duration(ms: number | null | undefined): string {
  if (!ms || ms < 0) return "";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
