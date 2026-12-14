import type { Message } from "../api";

/** The messages that get a row of their own: an album shows once, at its first item. */
export function rows(list: Message[]): Message[] {
  return list.filter((m) => !m.album_id || m.album_id === m.id);
}

/** Every item of the album that starts at `first`, in order; just `first` when it is no album. */
export function albumOf(list: Message[], first: Message): Message[] {
  if (!first.album_id) return [first];
  return list.filter((m) => m.album_id === first.album_id);
}

/** Tiles across: 2 for 2 or 4 items, else 3 (as in Nokor IM). */
export function columns(n: number): number {
  return n === 2 || n === 4 ? 2 : 3;
}

/** What a screen reader hears for the grid. */
export function albumLabel(items: Message[]): string {
  const videos = items.filter((m) => m.file?.mime_type.startsWith("video/")).length;
  const photos = items.length - videos;
  const part = (n: number, one: string) => (n === 0 ? "" : `${n} ${one}${n === 1 ? "" : "s"}`);
  return `Album, ${[part(photos, "photo"), part(videos, "video")].filter(Boolean).join(" and ")}`;
}
