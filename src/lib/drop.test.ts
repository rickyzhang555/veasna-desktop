import { describe, expect, it } from "vitest";
import { deviceLabel, dropState, dropSummary, percent, savedIn } from "./drop";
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
  it("names devices and whose they are", () => {
    const names = (r: string) => (r === "b" ? "Bopha" : undefined);
    expect(deviceLabel({ device_hex: "", root_hex: "x", device_name: "", own: true }, names)).toEqual({ name: "A device", whose: "Your device" });
    expect(deviceLabel({ device_hex: "", root_hex: "b", device_name: "Bopha's phone", own: false }, names).whose).toBe("Bopha's device");
    expect(deviceLabel({ device_hex: "", root_hex: "c", device_name: "PC", own: false }, names).whose).toBe("A contact's device");
  });
  it("sums up a drop", () => {
    expect(dropSummary({ names: ["Trip", "a.txt", "b.txt"], files: 3, total: 2048 })).toBe("Trip and 2 more · 3 files, 2.0 KB");
    expect(dropSummary({ names: ["a.txt"], files: 1, total: 0 })).toContain("1 file,");
  });
  it("says how it went", () => {
    expect(dropState(drop({ state: "waiting", incoming: false }))).toBe("Waiting for them to take it");
    expect(dropState(drop({ state: "declined", reason: "They said no." }))).toBe("Not taken: They said no.");
    expect(dropState(drop({ state: "done", incoming: false }))).toBe("Sent");
  });
  it("says where a drop was saved", () => {
    expect(savedIn(["/Users/a/Downloads/Q/x.txt", "/Users/a/Downloads/Q/Trip"])).toBe("/Users/a/Downloads/Q");
    expect(savedIn(["C:\\Users\\a\\Q\\x.txt"])).toBe("C:\\Users\\a\\Q");
  });
  it("counts percent", () => {
    expect(percent(0, 0)).toBe(100);
    expect(percent(50, 200)).toBe(25);
    expect(percent(300, 200)).toBe(100);
  });
});
