import { describe, expect, it } from "vitest";
import { Loads, sideFor } from "./lazy";

describe("lazy pictures", () => {
  it("asks for the shown size on this screen, at most twice its pixels", () => {
    expect(sideFor(320, 200, 1)).toBe(320);
    expect(sideFor(320, 200, 2)).toBe(640);
    expect(sideFor(320, 200, 3)).toBe(640);
  });

  it("opens a few at a time, newest first, and skips what scrolled away", async () => {
    const loads = new Loads(2);
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const slow = (name: string) => async () => {
      order.push(name);
      await gate;
    };
    loads.add(slow("old"));
    const skipOld2 = loads.add(slow("old2"));
    loads.add(slow("new1"));
    loads.add(slow("new2"));
    await Promise.resolve();
    expect(order).toEqual(["new2", "new1"]);
    skipOld2();
    release();
    await new Promise((ok) => setTimeout(ok, 0));
    expect(order).toEqual(["new2", "new1", "old"]);
    expect(loads.size).toEqual({ waiting: 0, busy: 0 });
  });
});
