// How an attached file is sent (veasna-desktop #44). A picture goes as a photo: the app draws it
// again, smaller and without its tags. A person can ask for the original file instead.

/** The most a picture may be to go as a photo; a bigger one goes as it is. The same as the app's. */
export const PHOTO_MAX_INPUT = 64 * 1024 * 1024;

/** Whether the app can send this one as a photo. */
export function isPhoto(mime: string, size: number): boolean {
  return /^image\/(jpeg|png|webp)$/.test(mime) && size <= PHOTO_MAX_INPUT;
}

/** What goes out for an attachment: "photo", a smaller copy, or "file", the original. */
export function sendMode(item: { photo: boolean; as_file: boolean }): "photo" | "file" {
  return item.photo && !item.as_file ? "photo" : "file";
}
