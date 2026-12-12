import { describe, expect, it } from "vitest";
import { barCount, bars, clock, nextSpeed, pickType } from "./voice";

describe("voice helpers", () => {
  it("prefers AAC, then Opus", () => {
    expect(pickType(() => true)).toBe("audio/mp4;codecs=mp4a.40.2");
    expect(pickType((t) => t === "audio/mp4" || t.startsWith("audio/webm"))).toBe("audio/webm;codecs=opus");
    expect(pickType((t) => t.startsWith("audio/webm"))).toBe(
      "audio/webm;codecs=opus",
    );
    expect(pickType(() => false)).toBe("");
  });
  it("formats times", () => {
    expect(clock(4_250)).toBe("0:04");
    expect(clock(65_000)).toBe("1:05");
    expect(clock(-5)).toBe("0:00");
  });
  it("draws more bars for longer notes, within 24..56", () => {
    expect(barCount(1_000)).toBe(24);
    expect(barCount(10_000)).toBe(36);
    expect(barCount(600_000)).toBe(56);
  });
  it("keeps the loudest sample of each bar", () => {
    const w = Array.from({ length: 100 }, (_, i) => (i === 50 ? 31 : 1));
    const b = bars(w, 25);
    expect(b.length).toBe(25);
    expect(Math.max(...b)).toBe(31);
    expect(bars([], 3)).toEqual([0, 0, 0]);
  });
  it("cycles speeds", () => {
    expect(nextSpeed(1)).toBe(1.5);
    expect(nextSpeed(2)).toBe(1);
  });
});
