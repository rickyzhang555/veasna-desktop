import { describe, expect, it } from "vitest";
import type { FileInfo, Message } from "../api";
import { LARGE_FILE, directNote, onItsWay } from "./files";

const file = (size: number, available: boolean, here = 1, total = 1): FileInfo => ({
  file_name: "fonts.zip",
  mime_type: "application/zip",
  size,
  sha256_hex: "00",
  available,
  multi_part: total > 1,
  parts_here: here,
  parts_total: total,
});
const msg = (f: FileInfo, outgoing: boolean, delivered: boolean) =>
  ({ id: 1, outgoing, delivered, read: false, file: f }) as unknown as Message;

describe("large file notes", () => {
  it("warns about a large file while it travels, either way", () => {
    expect(directNote(msg(file(29e6, true), true, false))).toMatch(/straight to their device/);
    expect(directNote(msg(file(29e6, false), false, false))).toMatch(/straight from their device/);
  });
  it("says nothing for a small file, or once it arrived", () => {
    expect(directNote(msg(file(LARGE_FILE - 1, true), true, false))).toBeNull();
    expect(directNote(msg(file(29e6, true), true, true))).toBeNull();
    expect(directNote(msg(file(29e6, true), false, false))).toBeNull();
  });
  it("counts the parts of a big file on its way", () => {
    expect(onItsWay(file(70e6, false, 1, 3))).toBe("The file is on its way… (1 of 3 parts here)");
    expect(onItsWay(file(5e6, false))).toBe("The file is on its way…");
  });
});
