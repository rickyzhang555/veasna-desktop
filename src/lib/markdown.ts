// Safe, zero-dependency Markdown & URL tokenizer for chat messages.
// Produces a typed AST rendered with SolidJS elements (never innerHTML).

export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "bold"; children: InlineToken[] }
  | { kind: "italic"; children: InlineToken[] }
  | { kind: "strike"; children: InlineToken[] }
  | { kind: "spoiler"; children: InlineToken[] }
  | { kind: "code"; text: string }
  | { kind: "link"; url: string; label: string };

export type BlockToken =
  | { kind: "paragraph"; tokens: InlineToken[] }
  | { kind: "codeblock"; lang: string; code: string };

const URL_RE = /https?:\/\/[^\s<>[\]{}"'`]+/g;

function stripTrailingPunct(raw: string): { url: string; trailing: string } {
  let end = raw.length;
  while (end > 0 && ".,!?;:)'\"".includes(raw[end - 1])) {
    // Keep balanced closing parens (e.g. Wikipedia URLs).
    if (raw[end - 1] === ")") {
      const sub = raw.slice(0, end);
      const opens = (sub.match(/\(/g) ?? []).length;
      const closes = (sub.match(/\)/g) ?? []).length;
      if (closes <= opens) break;
    }
    end -= 1;
  }
  return { url: raw.slice(0, end), trailing: raw.slice(end) };
}

/** Extracts unique http(s) URLs from message text (ignoring fenced code blocks). */
export function extractUrls(input: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const block of parseMarkdown(input)) {
    if (block.kind !== "paragraph") continue;
    collectLinks(block.tokens, seen, out);
  }
  return out;
}

function collectLinks(tokens: InlineToken[], seen: Set<string>, out: string[]) {
  for (const t of tokens) {
    if (t.kind === "link") {
      if (!seen.has(t.url)) {
        seen.add(t.url);
        out.push(t.url);
      }
    } else if (t.kind === "bold" || t.kind === "italic" || t.kind === "strike" || t.kind === "spoiler") {
      collectLinks(t.children, seen, out);
    }
  }
}

/** Splits text into fenced code blocks and paragraphs with inline formatting. */
export function parseMarkdown(input: string): BlockToken[] {
  const blocks: BlockToken[] = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(input)) !== null) {
    if (m.index > last) {
      const before = input.slice(last, m.index).replace(/\n$/, "");
      if (before.length > 0) {
        blocks.push({ kind: "paragraph", tokens: parseInline(before, 0) });
      }
    }
    blocks.push({
      kind: "codeblock",
      lang: (m[1] ?? "").trim(),
      code: (m[2] ?? "").replace(/\n$/, ""),
    });
    last = m.index + m[0].length;
    if (input[last] === "\n") last += 1;
  }
  if (last < input.length) {
    blocks.push({ kind: "paragraph", tokens: parseInline(input.slice(last), 0) });
  }
  if (blocks.length === 0) {
    blocks.push({ kind: "paragraph", tokens: [{ kind: "text", text: input }] });
  }
  return blocks;
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[a-zA-Z0-9_]/.test(ch);
}

/** Parses inline Markdown: `code`, **bold**, ~~strike~~, ||spoiler||, *italic*, _italic_, and URLs. */
export function parseInline(text: string, depth: number): InlineToken[] {
  if (depth > 4 || !text) {
    return text ? [{ kind: "text", text }] : [];
  }
  const tokens: InlineToken[] = [];
  let i = 0;
  let buf = "";

  const flush = () => {
    if (buf) {
      tokens.push(...linkifyText(buf));
      buf = "";
    }
  };

  while (i < text.length) {
    // Inline code: `...` (no nesting inside code)
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1 && !text.slice(i + 1, end).includes("\n")) {
        flush();
        tokens.push({ kind: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // Two-character delimiters: **bold**, ~~strike~~, ||spoiler||
    const pair = text.slice(i, i + 2);
    if (pair === "**" || pair === "~~" || pair === "||") {
      const end = text.indexOf(pair, i + 2);
      if (end > i + 2) {
        const inner = text.slice(i + 2, end);
        if (inner.trim().length > 0) {
          flush();
          const kind = pair === "**" ? "bold" : pair === "~~" ? "strike" : "spoiler";
          tokens.push({ kind, children: parseInline(inner, depth + 1) });
          i = end + 2;
          continue;
        }
      }
    }

    // Single-character italic: *...* or _..._ (underscore requires non-word boundaries)
    const ch = text[i];
    if (ch === "*" || ch === "_") {
      const okStart = ch === "*" || !isWordChar(text[i - 1]);
      if (okStart && text[i + 1] !== ch && text[i + 1] !== " " && text[i + 1] !== "\n") {
        let end = i + 1;
        while (end < text.length) {
          const idx = text.indexOf(ch, end);
          if (idx === -1) break;
          const okEnd =
            text[idx - 1] !== " " &&
            text[idx - 1] !== "\n" &&
            text[idx + 1] !== ch &&
            (ch === "*" || !isWordChar(text[idx + 1]));
          if (okEnd && idx > i + 1) {
            flush();
            tokens.push({ kind: "italic", children: parseInline(text.slice(i + 1, idx), depth + 1) });
            i = idx + 1;
            end = -1;
            break;
          }
          end = idx + 1;
        }
        if (end === -1) continue;
      }
    }

    buf += text[i];
    i += 1;
  }

  flush();
  return tokens;
}

function linkifyText(text: string): InlineToken[] {
  const out: InlineToken[] = [];
  URL_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text)) !== null) {
    if (m.index > last) {
      out.push({ kind: "text", text: text.slice(last, m.index) });
    }
    const { url, trailing } = stripTrailingPunct(m[0]);
    if (url.length > "https://".length) {
      out.push({ kind: "link", url, label: url });
      if (trailing) out.push({ kind: "text", text: trailing });
    } else {
      out.push({ kind: "text", text: m[0] });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    out.push({ kind: "text", text: text.slice(last) });
  }
  return out;
}
