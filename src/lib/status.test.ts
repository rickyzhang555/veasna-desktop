import { describe, expect, it } from "vitest";
import { statusLine } from "./status";

describe("statusLine", () => {
  const now = 1_000_000_000;
  const s = (state: "online" | "away" | "offline" | "recently", lastSeenMs = 0) => ({ rootHex: "", state, lastSeenMs });
  it("says online, last seen, or recently", () => {
    expect(statusLine(undefined, now)).toBe("");
    expect(statusLine(s("online"), now)).toBe("online");
    expect(statusLine(s("offline", now - 5 * 60_000), now)).toBe("last seen 5 min ago");
    expect(statusLine(s("away", now - 10_000), now)).toBe("last seen just now");
    expect(statusLine(s("offline"), now)).toBe("last seen recently");
    expect(statusLine(s("recently"), now)).toBe("last seen recently");
  });
});
