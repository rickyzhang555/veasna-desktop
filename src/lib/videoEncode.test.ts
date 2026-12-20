import { describe, expect, it } from "vitest";
import { blockReader, targetSize } from "./videoEncode";

describe("targetSize", () => {
  it("brings the short side down to 720 px and keeps the shape", () => {
    expect(targetSize(3840, 2160)).toEqual({ width: 1280, height: 720 });
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: 1280 });
  });
  it("never makes a small video bigger", () => {
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 });
  });
  it("gives even sizes, which H.264 needs", () => {
    const s = targetSize(1001, 1777);
    expect(s.width % 2).toBe(0);
    expect(s.height % 2).toBe(0);
  });
});

describe("blockReader", () => {
  const data = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
  it("answers any range from whole blocks, asking each block once while it is kept", async () => {
    let calls = 0;
    const read = blockReader(
      {
        size: data.length,
        read: async (s, e) => {
          calls += 1;
          return data.slice(s, e);
        },
      },
      100,
    );
    expect(Array.from(await read(5, 10))).toEqual(Array.from(data.slice(5, 10)));
    expect(Array.from(await read(50, 60))).toEqual(Array.from(data.slice(50, 60)));
    expect(calls).toBe(1);
    expect(Array.from(await read(95, 230))).toEqual(Array.from(data.slice(95, 230)));
    expect(calls).toBe(3);
    expect(Array.from(await read(990, 1000))).toEqual(Array.from(data.slice(990, 1000)));
  });
});
