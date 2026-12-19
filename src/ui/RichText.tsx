// Renders chat message text with Markdown formatting, spoilers, clickable links and
// privacy-first link previews (never uses innerHTML).
import { createEffect, createMemo, createSignal, For, Match, Show, Switch } from "solid-js";
import { api, errorText, type LinkPreview } from "../api";
import { extractUrls, parseMarkdown, type InlineToken } from "../lib/markdown";
import { autoPreviews } from "../lib/previews";

const previewCache = new Map<string, LinkPreview | "error">;

// Previews that load by themselves go out a few at a time, so a chat full of links doesn't ask
// a site for all of them at once.
const MAX_AT_ONCE = 3;
const waiting: (() => void)[] = [];
let inFlight = 0;

function schedule(job: () => Promise<void>) {
  const run = async () => {
    inFlight += 1;
    try {
      await job();
    } finally {
      inFlight -= 1;
      waiting.shift()?.();
    }
  };
  if (inFlight < MAX_AT_ONCE) void run();
  else waiting.push(run);
}

export function RichText(props: { text: string }) {
  const blocks = createMemo(() => parseMarkdown(props.text));
  const firstUrl = createMemo(() => extractUrls(props.text)[0] ?? null);

  return (
    <div class="rich-text">
      <For each={blocks()}>
        {(b) => (
          <Switch>
            <Match when={b.kind === "codeblock" && b}>
              {(cb) => <CodeBlock lang={cb().lang} code={cb().code} />}
            </Match>
            <Match when={b.kind === "paragraph" && b}>
              {(p) => (
                <div class="rich-para">
                  <InlineList tokens={p().tokens} />
                </div>
              )}
            </Match>
          </Switch>
        )}
      </For>
      <Show when={firstUrl()}>
        {(url) => <LinkPreviewBox url={url()} />}
      </Show>
    </div>
  );
}

function InlineList(props: { tokens: InlineToken[] }) {
  return (
    <For each={props.tokens}>
      {(t) => (
        <Switch>
          <Match when={t.kind === "text" && t}>{(x) => x().text}</Match>
          <Match when={t.kind === "bold" && t}>
            {(x) => (
              <strong>
                <InlineList tokens={x().children} />
              </strong>
            )}
          </Match>
          <Match when={t.kind === "italic" && t}>
            {(x) => (
              <em>
                <InlineList tokens={x().children} />
              </em>
            )}
          </Match>
          <Match when={t.kind === "strike" && t}>
            {(x) => (
              <del>
                <InlineList tokens={x().children} />
              </del>
            )}
          </Match>
          <Match when={t.kind === "code" && t}>{(x) => <code class="inline-code">{x().text}</code>}</Match>
          <Match when={t.kind === "spoiler" && t}>
            {(x) => <Spoiler tokens={x().children} />}
          </Match>
          <Match when={t.kind === "link" && t}>
            {(x) => (
              <a
                href={x().url}
                class="msg-link"
                onClick={(e) => {
                  e.preventDefault();
                  void api.openUrl(x().url);
                }}
              >
                {x().label}
              </a>
            )}
          </Match>
        </Switch>
      )}
    </For>
  );
}

function Spoiler(props: { tokens: InlineToken[] }) {
  const [shown, setShown] = createSignal(false);
  return (
    <button
      type="button"
      class="spoiler"
      classList={{ revealed: shown() }}
      aria-pressed={shown()}
      aria-label={shown() ? "Hide spoiler text" : "Reveal hidden spoiler text"}
      title={shown() ? "Click to hide" : "Click to reveal"}
      onClick={() => setShown((s) => !s)}
    >
      <InlineList tokens={props.tokens} />
    </button>
  );
}

function CodeBlock(props: { lang: string; code: string }) {
  const [copied, setCopied] = createSignal(false);
  const copy = () => {
    void navigator.clipboard?.writeText(props.code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div class="code-block-wrap">
      <div class="code-block-head">
        <span class="code-lang">{props.lang || "code"}</span>
        <button type="button" class="code-copy" onClick={copy}>
          {copied() ? "Copied" : "Copy"}
        </button>
      </div>
      <pre class="code-block">
        <code>{props.code}</code>
      </pre>
    </div>
  );
}

function LinkPreviewBox(props: { url: string }) {
  const [preview, setPreview] = createSignal<LinkPreview | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [err, setErr] = createSignal("");
  const [dismissed, setDismissed] = createSignal(false);
  /** Preview was pressed for this link: what that load returns is the one to show. */
  const [asked, setAsked] = createSignal(false);

  const show = (u: string, p: LinkPreview) => {
    previewCache.set(u, p);
    if (props.url === u && !dismissed()) setPreview(p);
  };

  const load = async (u: string) => {
    setAsked(true);
    const cached = previewCache.get(u);
    if (cached === "error") {
      setErr("No preview available.");
      return;
    }
    if (cached) {
      setPreview(cached);
      return;
    }
    setLoading(true);
    setErr("");
    try {
      const p = await api.fetchLinkPreview(u, false);
      if (!p) throw new Error("No preview available.");
      show(u, p);
    } catch (e) {
      previewCache.set(u, "error");
      if (props.url === u) setErr(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  // A site on the app's built-in list loads by itself, so a contact can't learn that the link
  // was opened. Every other link (and every link, once the setting is off) waits for Preview.
  createEffect(() => {
    const u = props.url;
    setPreview(null);
    setErr("");
    setDismissed(false);
    setAsked(false);
    if (!autoPreviews()) return;
    const cached = previewCache.get(u);
    if (cached && cached !== "error") {
      setPreview(cached);
      return;
    }
    schedule(async () => {
      // `null`: the site isn't on the list, or it didn't answer. The Preview button stays.
      const p = await api.fetchLinkPreview(u, true).catch(() => null);
      if (p && !asked()) show(u, p);
    });
  });

  return (
    <Show when={!dismissed()}>
      <Show
        when={preview()}
        fallback={
          <div class="link-preview-opt">
            <button
              type="button"
              class="link-preview-btn"
              disabled={loading()}
              onClick={() => void load(props.url)}
            >
              {loading() ? "Loading preview…" : "Preview"}
            </button>
            <Show when={err()}>
              <span class="muted link-preview-err">{err()}</span>
            </Show>
          </div>
        }
      >
        {(p) => (
          <div class="link-preview">
            <button
              type="button"
              class="link-preview-body"
              onClick={() => void api.openUrl(p().url)}
              aria-label={`Open ${p().title || p().domain} in browser`}
            >
              <Show when={p().image}>
                {(src) => (
                  <span class="link-preview-thumb">
                    <img src={src()} alt="" width="640" height="360" />
                    <Show when={p().video}>
                      <span class="link-preview-play" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22">
                          <path d="M8 5v14l11-7z" fill="currentColor" />
                        </svg>
                      </span>
                    </Show>
                  </span>
                )}
              </Show>
              <span class="link-preview-site">{p().site_name || p().domain}</span>
              <Show when={p().title}>
                <strong class="link-preview-title">{p().title}</strong>
              </Show>
              <Show when={p().description}>
                <span class="link-preview-desc">{p().description}</span>
              </Show>
            </button>
            <button
              type="button"
              class="link-preview-close"
              aria-label="Hide link preview"
              title="Hide preview"
              onClick={() => setDismissed(true)}
            >
              ×
            </button>
          </div>
        )}
      </Show>
    </Show>
  );
}
