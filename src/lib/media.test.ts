import { describe, expect, it } from "vitest";
import { duration, frameSize, thumbUrl } from "./media";

describe("frameSize", () => {
  it("keeps the shape and fits the box", () => {
    expect(frameSize({ width: 1280, height: 720 }, 320, 320)).toEqual({ w: 320, h: 180 });
    expect(frameSize({ width: 720, height: 1280 }, 320, 320)).toEqual({ w: 180, h: 320 });
  });
  it("never makes a small picture bigger", () => {
    expect(frameSize({ width: 100, height: 50 }, 320, 320)).toEqual({ w: 100, h: 50 });
  });
  it("needs both sides", () => {
    expect(frameSize({ width: 100 }, 320, 320)).toBeNull();
    expect(frameSize(null, 320, 320)).toBeNull();
    expect(frameSize({ width: 0, height: 10 }, 320, 320)).toBeNull();
  });
});

describe("thumbUrl and duration", () => {
  it("makes a data URL only from a thumbnail", () => {
    expect(thumbUrl({ thumb_b64: "/9j/" })).toBe("data:image/jpeg;base64,/9j/");
    expect(thumbUrl({})).toBeNull();
  });
  it("writes a length like a player does", () => {
    expect(duration(7_400)).toBe("0:07");
    expect(duration(62_000)).toBe("1:02");
    expect(duration(3_723_000)).toBe("1:02:03");
    expect(duration(undefined)).toBe("");
  });
});
