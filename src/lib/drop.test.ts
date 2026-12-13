import { describe, expect, it } from "vitest";
import { dropLine, dropState, dropSummary, percent, savedIn } from "./drop";
import type { Drop } from "../api";

const drop = (over: Partial<Drop>): Drop => ({
  id: "a",
  incoming: true,
  own: false,
  root_hex: "r",
  device_name: "Sok's Mac",
  names: ["Trip"],
  files: 1,
  total: 2048,
  state: "done",
  reason: "",
  saved_to: [],
  at_ms: 0,
  ...over,
});

describe("Quick Drop words", () => {
  it("says what went where", () => {
    expect(dropLine(drop({ incoming: false, names: ["a.txt"], files: 1, total: 0 }))).toBe("a.txt · 1 file, 0 bytes → Sok's Mac");
    expect(dropLine(drop({ device_name: "" }))).toContain("← your other device");
  });
  it("sums up a drop", () => {
    expect(dropSummary({ names: ["Trip", "a.txt", "b.txt"], files: 3, total: 2048 })).toBe("Trip and 2 more · 3 files, 2.0 KB");
    expect(dropSummary({ names: ["a.txt"], files: 1, total: 0 })).toContain("1 file,");
  });
  it("says how it went", () => {
    expect(dropState(drop({ state: "waiting", incoming: false }))).toBe("Waiting…");
    expect(dropState(drop({ state: "declined", reason: "Quick Drop only works between your own devices." }))).toBe(
      "Not taken: Quick Drop only works between your own devices.",
    );
    expect(dropState(drop({ state: "done", incoming: false }))).toBe("Sent");
  });
  it("says where a drop was saved", () => {
    expect(savedIn(["/data/Downloads/Q/x.txt", "/data/Downloads/Q/Trip"])).toBe("/data/Downloads/Q");
    expect(savedIn(["C:\\Users\\a\\Q\\x.txt"])).toBe("C:\\Users\\a\\Q");
  });
  it("counts percent", () => {
    expect(percent(0, 0)).toBe(100);
    expect(percent(50, 200)).toBe(25);
    expect(percent(300, 200)).toBe(100);
  });
});
