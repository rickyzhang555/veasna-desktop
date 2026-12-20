import { describe, expect, it } from "vitest";
import { plan, type Attachment } from "./sendStaged";

const path = (id: number, video = false, asFile = false): Attachment => ({
  id,
  kind: "path",
  path: `/data/${id}`,
  name: `${id}`,
  asFile,
  video,
});

describe("plan", () => {
  it("keeps the order and batches files picked together", () => {
    const steps = plan([path(1), path(2), path(3, true), path(4)]);
    expect(steps.map((s) => s.kind)).toEqual(["paths", "video", "paths"]);
    expect(steps[0].kind === "paths" && steps[0].items.map((x) => x.id)).toEqual([1, 2]);
  });
  it("sends a video as a file when the person asked for the original", () => {
    expect(plan([path(1, true, true)]).map((s) => s.kind)).toEqual(["paths"]);
  });
  it("sends a pasted file on its own", () => {
    const blob: Attachment = {
      id: 9,
      kind: "blob",
      name: "p.png",
      mimeType: "image/png",
      dataB64: "",
      asFile: false,
    };
    expect(plan([blob, path(1)]).map((s) => s.kind)).toEqual(["blob", "paths"]);
  });
});
