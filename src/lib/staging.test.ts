import { describe, expect, it } from "vitest";
import { PHOTO_MAX_INPUT, isPhoto, sendMode } from "./staging";

describe("what goes as a photo", () => {
  it("is a JPEG, PNG or WebP picture up to the limit", () => {
    for (const mime of ["image/jpeg", "image/png", "image/webp"]) expect(isPhoto(mime, 1), mime).toBe(true);
    expect(isPhoto("image/jpeg", PHOTO_MAX_INPUT)).toBe(true);
    expect(isPhoto("image/jpeg", PHOTO_MAX_INPUT + 1), "over the limit").toBe(false);
  });

  it("is never another kind of file, whatever its name says", () => {
    for (const mime of ["image/gif", "image/heic", "image/svg+xml", "video/mp4", "audio/mp4", "application/pdf", ""]) {
      expect(isPhoto(mime, 1), mime).toBe(false);
    }
    expect(isPhoto("image/pngx", 1), "a look-alike type").toBe(false);
    expect(isPhoto("IMAGE/PNG", 1), "the app's own names are lowercase").toBe(false);
  });
});

describe("what is sent", () => {
  it("is a photo unless the person asks for the original file", () => {
    expect(sendMode({ photo: true, as_file: false })).toBe("photo");
    expect(sendMode({ photo: true, as_file: true })).toBe("file");
  });

  it("is always the file itself when the app can't make a photo of it", () => {
    expect(sendMode({ photo: false, as_file: false })).toBe("file");
    expect(sendMode({ photo: false, as_file: true })).toBe("file");
  });
});
