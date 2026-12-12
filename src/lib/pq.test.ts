import { describe, expect, it } from "vitest";
import { pqLine } from "./pq";

describe("pqLine", () => {
  it("says it in words for each status", () => {
    expect(pqLine("safe", "Dara")?.title).toBe("🛡️ Quantum-safe");
    expect(pqLine("partial", "Dara")?.text).toContain("Dara's devices");
    expect(pqLine("none", "")?.text).toContain("this person needs the latest app");
    expect(pqLine("", "Dara")).toBeNull();
  });
});
