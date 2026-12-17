import { describe, expect, it } from "vitest";
import { extractUrls, parseMarkdown } from "./markdown";

describe("markdown parser", () => {
  it("parses bold, italic, strike, spoiler and inline code", () => {
    const blocks = parseMarkdown("Hello **bold** *italic* ~~old~~ ||secret|| `let x = 1;`");
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("paragraph");
    if (blocks[0].kind !== "paragraph") return;
    const kinds = blocks[0].tokens.map((t) => t.kind);
    expect(kinds).toContain("bold");
    expect(kinds).toContain("italic");
    expect(kinds).toContain("strike");
    expect(kinds).toContain("spoiler");
    expect(kinds).toContain("code");
  });

  it("does not italicize snake_case identifiers", () => {
    const blocks = parseMarkdown("use foo_bar_baz in code");
    expect(blocks).toEqual([{ kind: "paragraph", tokens: [{ kind: "text", text: "use foo_bar_baz in code" }] }]);
  });

  it("parses fenced code blocks and skips links inside them", () => {
    const input = "Check https://example.org/docs.\n```rust\nlet url = \"https://ignored.invalid\";\n```\nDone";
    const blocks = parseMarkdown(input);
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "codeblock", "paragraph"]);
    if (blocks[1].kind === "codeblock") {
      expect(blocks[1].lang).toBe("rust");
      expect(blocks[1].code).toContain("let url");
    }
    expect(extractUrls(input)).toEqual(["https://example.org/docs"]);
  });

  it("strips trailing sentence punctuation from URLs", () => {
    expect(extractUrls("Visit https://veasna.im/guide, and https://example.org/a_(b).")).toEqual([
      "https://veasna.im/guide",
      "https://example.org/a_(b)",
    ]);
  });
});
