import { describe, expect, it } from "vitest";
import type { Message } from "../api";
import { albumLabel, albumOf, columns, rows } from "./album";

const m = (id: number, album_id: number, mime = "image/jpeg"): Message =>
  ({ id, album_id, file: { mime_type: mime } }) as unknown as Message;

describe("albums", () => {
  const list = [m(1, 0), m(2, 2), m(3, 2), m(4, 2, "video/mp4"), m(5, 0)];
  it("shows an album once, at its first item", () => {
    expect(rows(list).map((x) => x.id)).toEqual([1, 2, 5]);
    expect(albumOf(list, list[1]).map((x) => x.id)).toEqual([2, 3, 4]);
    expect(albumOf(list, list[0]).map((x) => x.id)).toEqual([1]);
  });
  it("lays out and names the grid", () => {
    expect([2, 3, 4, 5].map(columns)).toEqual([2, 3, 2, 3]);
    expect(albumLabel(albumOf(list, list[1]))).toBe("Album, 2 photos and 1 video");
  });
});
