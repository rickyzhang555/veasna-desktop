// One chat: its messages, and the composer. A pending request shows accept / block instead.
import { createEffect, createResource, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { open, save } from "@tauri-apps/plugin-dialog";
import { albumLabel, albumOf, columns, rows } from "../lib/album";
import { api, errorText, type Contact, type Message } from "../api";
import { humanSize, messageTime } from "../lib/format";
import { directNote, onItsWay } from "../lib/files";
import { Avatar } from "../ui/Avatar";
import { Badges } from "../ui/Badges";
import { StatusIcon, tickOf } from "../ui/StatusIcon";
import { Recorder, VoicePlayer } from "../ui/Voice";
import { Forward } from "./Forward";
import { memberLine, senderName } from "../lib/group";
import { statusLine, type ContactStatus } from "../lib/status";
import { Loads, sideFor, whenNear } from "../lib/lazy";

const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏"];

/** Pictures open a few at a time, only near the screen (lib/lazy.ts). */
const loads = new Loads();

/** Called when a picture has appeared: `box` is its message part, `before` its height until then. */
type Loaded = (box: HTMLElement, before: number) => void;

/**
 * A picture of message `id()` (false: none, or not here yet) that opens only when `box()` comes
 * near the screen, at the size `side` CSS pixels at most. A load that scrolled away before its
 * turn doesn't happen.
 */
function lazyPicture(id: () => number | false, box: () => HTMLElement | undefined, side: number, loaded: Loaded) {
  const [src, setSrc] = createSignal<string | null>(null);
  let near = false;
  let before = 0;
  let cancel: (() => void) | null = null;
  const start = () => {
    const mid = id();
    const el = box();
    if (!near || !mid || !el || src() || cancel) return;
    cancel = loads.add(async () => {
      try {
        const url = await api.picture(mid, sideFor(side, side, window.devicePixelRatio));
        if (url) {
          before = el.offsetHeight;
          setSrc(url);
        }
      } finally {
        cancel = null;
      }
    });
  };
  onMount(() => {
    const el = box();
    if (!el) return;
    const stop = whenNear(el, (v) => {
      near = v;
      if (v) start();
      else if (cancel) {
        cancel();
        cancel = null;
      }
    });
    onCleanup(() => {
      stop();
      cancel?.();
    });
  });
  // The file arrived while its message was already on screen.
  createEffect(on(id, start, { defer: true }));
  /** For the picture's `onLoad`: it has its size now. */
  const shown = () => {
    const el = box();
    if (el) loaded(el, before);
  };
  return [src, shown] as const;
}

export function Chat(props: {
  contact: Contact;
  contacts: Contact[];
  tick: number;
  back: () => void;
  changed: () => void;
  openProfile: () => void;
}) {
  const root = () => props.contact.root_hex;
  const group = () => props.contact.group;
  /** Who wrote a message, for the line above it and screen readers. */
  const from = (m: Message) => {
    const g = group();
    return g ? senderName(g, m) : m.outgoing ? "You" : props.contact.name;
  };
  const [messages, { refetch }] = createResource(root, (r) => api.messages(r));
  // PROTOCOL §9.8: online / last seen for a 1:1 chat, asked again every minute while it's open.
  const [status, setStatus] = createSignal<ContactStatus | undefined>();
  createEffect(
    on(root, (r) => {
      setStatus(undefined);
      if (group() || props.contact.state !== "approved") return;
      const ask = () =>
        api.contactStatuses([r]).then(
          (l) => setStatus(l[0]),
          () => {},
        );
      void ask();
      const t = setInterval(ask, 60_000);
      onCleanup(() => clearInterval(t));
    }),
  );
  const [text, setText] = createSignal("");
  const [replyTo, setReplyTo] = createSignal<Message | null>(null);
  const [editing, setEditing] = createSignal<Message | null>(null);
  const [error, setError] = createSignal("");
  const [forwarding, setForwarding] = createSignal<Message | null>(null);
  // The message whose actions (reply, react, edit, delete) are open.
  const [actionsFor, setActionsFor] = createSignal<number | null>(null);
  const [recording, setRecording] = createSignal(false);
  let list: HTMLOListElement | undefined;
  let box: HTMLTextAreaElement | undefined;

  // New events: reload this chat.
  createEffect(on(() => props.tick, () => refetch(), { defer: true }));
  // Keep the newest message in view.
  createEffect(
    on(messages, () => requestAnimationFrame(toBottom)),
  );
  createEffect(
    on(root, () => {
      setText("");
      setReplyTo(null);
      setEditing(null);
      setError("");
      setForwarding(null);
      setRecording(false);
    }),
  );

  // Read marks (PROTOCOL §4.5): only while this chat is on screen and the window is in front.
  const markRead = () => {
    if (props.contact.state !== "approved" || document.visibilityState !== "visible" || !document.hasFocus()) return;
    if (!messages()?.some((m) => !m.outgoing)) return;
    api.markRead(root()).then(
      () => props.changed(),
      () => {},
    );
  };
  createEffect(on(messages, () => markRead(), { defer: true }));
  onMount(() => {
    window.addEventListener("focus", markRead);
    document.addEventListener("visibilitychange", markRead);
    onCleanup(() => {
      window.removeEventListener("focus", markRead);
      document.removeEventListener("visibilitychange", markRead);
    });
  });

  function toBottom() {
    if (list) list.scrollTop = list.scrollHeight;
  }

  // Reading the newest messages: pictures that open keep the bottom in view. Reading older
  // ones: a picture that opens above them doesn't move what is being read.
  let atBottom = true;
  const onScroll = () => {
    if (list) atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  };
  const pictureLoaded: Loaded = (el, before) => {
    if (!list) return;
    if (atBottom) return toBottom();
    const grew = el.offsetHeight - before;
    if (grew !== 0 && el.getBoundingClientRect().bottom <= list.getBoundingClientRect().top + 1) list.scrollTop += grew;
  };

  const run = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
      refetch();
      props.changed();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const send = (e?: Event) => {
    e?.preventDefault();
    const t = text();
    if (!t.trim()) return;
    const ed = editing();
    const r = root();
    const reply = replyTo()?.id ?? null;
    void run(async () => {
      if (ed) await api.editText(r, ed.env_id, t);
      else await api.sendText(r, t, reply);
      setText("");
      setReplyTo(null);
      setEditing(null);
    });
  };

  const attach = async () => {
    const r = root();
    const path = await open({ multiple: false, directory: false, title: "Send a file" });
    if (typeof path === "string") void run(() => api.sendFile(r, path));
  };

  const saveAs = async (m: Message) => {
    const path = await save({ defaultPath: m.file?.file_name, title: "Save the file" });
    if (path) {
      await run(() => api.saveFile(m.id, path));
    }
  };

  const byId = (id: number | null) => (id == null ? undefined : messages()?.find((m) => m.id === id));

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <button class="who" onClick={() => props.openProfile()} title={group() ? "Group name and people" : "View profile"}>
            <Avatar root={root()} sha={props.contact.avatar} name={props.contact.name} group={Boolean(group())} tick={props.tick} />
            <span class="who-text">
              <h2>
                <span class="who-name-text">{props.contact.name || "Unnamed"}</span>
                <Show when={!group()}>
                  <Badges bits={props.contact.badges} />
                </Show>
              </h2>
              <Show when={group()}>{(g) => <span class="muted who-sub">{memberLine(g())}</span>}</Show>
              <Show when={!group() && statusLine(status())}>
                <span class={status()?.state === "online" ? "who-sub online" : "muted who-sub"}>{statusLine(status())}</span>
              </Show>
              <span class="visually-hidden">{group() ? "Group name and people" : "View profile"}</span>
            </span>
          </button>
        </div>
        <button onClick={() => props.openProfile()}>{group() ? "Group" : "Profile"}</button>
      </header>

      <Show when={props.contact.state === "requested_in"}>
        <div class="empty">
          <p>
            <strong>{props.contact.name || "Someone"}</strong> wants to chat with you.
          </p>
          <Show when={props.contact.note}>
            <p class="msg">{props.contact.note}</p>
          </Show>
          <p class="muted">Only accept people you know.</p>
          <div class="row" style={{ "justify-content": "center" }}>
            <button class="primary" onClick={() => run(() => api.acceptContact(root()))}>
              Accept
            </button>
            <button class="danger" onClick={() => run(() => api.blockContact(root()))}>
              Block
            </button>
          </div>
        </div>
      </Show>
      <Show when={props.contact.state === "requested_out"}>
        <div class="empty">
          <p>Your request is on its way. You can write once {props.contact.name || "they"} accept.</p>
          <p class="muted">They get it when their app is open, on this network or through a relay.</p>
        </div>
      </Show>
      <Show when={props.contact.state === "blocked"}>
        <div class="empty">
          <p>You blocked this person. Nothing from them reaches you.</p>
        </div>
      </Show>

      <Show when={props.contact.state === "approved"}>
        <ol class="messages" ref={list} onScroll={onScroll} aria-label={group() ? `Messages in ${props.contact.name}` : `Messages with ${props.contact.name}`} aria-live="polite">
          <Show when={messages()?.length === 0}>
            <li class="empty muted">No messages yet. Say hello.</li>
          </Show>
          <For each={rows(messages() ?? [])}>
            {(m) => (
              <li class="msg" classList={{ out: m.outgoing }}>
                <Show when={group() && !m.outgoing} fallback={<span class="visually-hidden">{from(m)}:</span>}>
                  <div class="sender">{from(m)}</div>
                </Show>
                <Show when={byId(m.reply_to_id)}>
                  {(q) => <div class="quote">{q().deleted ? "Message deleted" : q().voice ? "Voice message" : q().text || q().file?.file_name}</div>}
                </Show>
                <Show
                  when={m.deleted}
                  fallback={
                    <Show
                      when={m.album_id ? albumOf(messages() ?? [], m) : null}
                      fallback={<Body m={m} root={root()} save={saveAs} loaded={pictureLoaded} changed={() => { refetch(); props.changed(); }} />}
                    >
                      {(items) => <Album items={items()} save={saveAs} loaded={pictureLoaded} />}
                    </Show>
                  }
                >
                  <em class="muted">Message deleted</em>
                </Show>
                <Show when={m.reactions.length > 0}>
                  <div class="reactions" aria-label="Reactions">
                    <For each={m.reactions}>{([emoji]) => <span>{emoji}</span>}</For>
                  </div>
                </Show>
                <div class="meta">
                  <Show when={m.edited && !m.deleted}>
                    <span>edited</span>
                  </Show>
                  <time datetime={new Date(m.hlc_ms).toISOString()}>{messageTime(m.hlc_ms)}</time>
                  <Show when={m.outgoing}>
                    <StatusIcon state={tickOf(albumOf(messages() ?? [], m).at(-1) ?? m)} />
                  </Show>
                  <Show when={!m.deleted}>
                    <button
                      class="more"
                      aria-label="More actions for this message"
                      aria-expanded={actionsFor() === m.id}
                      onClick={() => setActionsFor(actionsFor() === m.id ? null : m.id)}
                    >
                      ⋯
                    </button>
                  </Show>
                </div>
                <Show when={!m.deleted && actionsFor() === m.id}>
                  <div class="actions" role="group" aria-label="Message actions">
                    <button onClick={() => { setEditing(null); setReplyTo(m); setActionsFor(null); box?.focus(); }}>
                      Reply
                    </button>
                    <For each={REACTIONS}>
                      {(r) => (
                        <button onClick={() => { setActionsFor(null); void run(() => api.react(root(), m.env_id, r)); }} aria-label={`React with ${r}`}>
                          {r}
                        </button>
                      )}
                    </For>
                    <button onClick={() => { setActionsFor(null); setForwarding(m); }}>Forward</button>
                    <Show when={m.outgoing && !m.file}>
                      <button onClick={() => { setReplyTo(null); setEditing(m); setText(m.text); setActionsFor(null); box?.focus(); }}>Edit</button>
                    </Show>
                    <Show when={m.outgoing}>
                      <button
                        class="danger"
                        onClick={() => {
                          setActionsFor(null);
                          const all = albumOf(messages() ?? [], m);
                          void run(async () => {
                            for (const x of all) await api.deleteMessage(root(), x.env_id);
                          });
                        }}
                      >
                        {m.album_id ? "Delete album" : "Delete"}
                      </button>
                    </Show>
                  </div>
                </Show>
              </li>
            )}
          </For>
        </ol>
        <Show when={forwarding()}>
          {(m) => (
            <Forward
              message={m()}
              contacts={props.contacts}
              close={(sent) => {
                setForwarding(null);
                if (sent) props.changed();
              }}
            />
          )}
        </Show>
        <Show when={replyTo() || editing()}>
          <div class="replying">
            <span>
              {editing() ? "Editing your message" : `Replying to: ${replyTo()?.text || replyTo()?.file?.file_name || ""}`}
            </span>
            <button onClick={() => { setReplyTo(null); setEditing(null); setText(""); }}>Cancel</button>
          </div>
        </Show>
        <Show when={error()}>
          <p class="error status-line" role="alert">
            {error()}
          </p>
        </Show>
        <Show when={recording()}>
          <Recorder
            send={(r) => {
              const to = root();
              setRecording(false);
              void run(() => api.sendVoice(to, r.audioB64, r.mimeType, r.durationMs, r.levels));
            }}
            cancel={() => {
              setRecording(false);
              box?.focus();
            }}
            failed={(why) => {
              setRecording(false);
              setError(why);
            }}
          />
        </Show>
        <Show when={group()?.left}>
          <p class="muted status-line">You left this group, so you can't write here.</p>
        </Show>
        <Show when={!recording() && !group()?.left}>
        <form class="composer" onSubmit={send}>
          <button type="button" class="icon" aria-label="Send a file" title="Send a file" onClick={attach}>
            📎
          </button>
          <label for="composer" class="visually-hidden">
            Message
          </label>
          <textarea
            id="composer"
            ref={box}
            rows={1}
            placeholder="Write a message"
            value={text()}
            onInput={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e);
              if (e.key === "Escape") { setReplyTo(null); setEditing(null); }
            }}
          />
          <Show
            when={text().trim() || editing()}
            fallback={
              <button
                type="button"
                class="icon"
                aria-label="Record a voice message"
                title="Record a voice message"
                onClick={() => {
                  setError("");
                  setReplyTo(null);
                  setRecording(true);
                }}
              >
                🎤
              </button>
            }
          >
            <button type="submit" class="primary" disabled={!text().trim()}>
              {editing() ? "Save" : "Send"}
            </button>
          </Show>
        </form>
        </Show>
      </Show>
    </>
  );
}

function Body(props: { m: Message; root: string; save: (m: Message) => void; loaded: Loaded; changed: () => void }) {
  return (
    <Show when={props.m.voice} fallback={<FileBody m={props.m} save={props.save} loaded={props.loaded} />}>
      {(v) => (
        <VoicePlayer
          duration={v().duration_ms}
          waveform={v().waveform}
          available={!!props.m.file?.available}
          outgoing={props.m.outgoing}
          listened={props.m.listened}
          load={() => api.audio(props.m.id)}
          played={() => {
            api.markPlayed(props.root, props.m.id).then(props.changed, () => {});
          }}
        />
      )}
    </Show>
  );
}

/** Photos and videos sent together, as one grid with the caption under it; each tile saves its file. */
function Album(props: { items: Message[]; save: (m: Message) => void; loaded: Loaded }) {
  return (
    <>
      <ul class="album" aria-label={albumLabel(props.items)} style={{ "grid-template-columns": `repeat(${columns(props.items.length)}, 1fr)` }}>
        <For each={props.items}>
          {(m) => {
            const video = () => !!m.file?.mime_type.startsWith("video/");
            let tile: HTMLButtonElement | undefined;
            const [pic, shown] = lazyPicture(() => (m.file?.available && !video() ? m.id : false), () => tile, 160, props.loaded);
            const name = () => m.file?.file_name ?? "";
            return (
              <li>
                <button
                  ref={tile}
                  class="tile"
                  disabled={!m.file?.available}
                  aria-label={`${video() ? "Video" : "Photo"} ${name()}${m.file?.available ? ", save" : ", on its way"}`}
                  title={name()}
                  onClick={() => props.save(m)}
                >
                  <Show when={pic()} fallback={<span aria-hidden="true">{video() ? "▶" : "🖼"}</span>}>
                    {(src) => <img src={src()} alt="" decoding="async" onLoad={shown} />}
                  </Show>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={props.items[0]?.text}>{(t) => <div style={{ "white-space": "pre-wrap" }}>{t()}</div>}</Show>
    </>
  );
}

function FileBody(props: { m: Message; save: (m: Message) => void; loaded: Loaded }) {
  const f = () => props.m.file;
  let part: HTMLDivElement | undefined;
  // lazyPicture reads `id` inside its own effect, and `loaded` only when a picture has opened.
  // eslint-disable-next-line solid/reactivity
  const [pic, shown] = lazyPicture(() => (f()?.available && f()?.mime_type.startsWith("image/") ? props.m.id : false), () => part, 320, (el, before) => props.loaded(el, before));
  return (
    <Show when={f()} fallback={<div style={{ "white-space": "pre-wrap" }}>{props.m.text}</div>}>
      {(file) => (
        <div ref={part}>
          <Show when={pic()}>{(src) => <img src={src()} alt={`Picture: ${file().file_name}`} decoding="async" onLoad={shown} />}</Show>
          <div class="row">
            <span>📎 {file().file_name}</span>
            <span class="muted">{humanSize(file().size)}</span>
          </div>
          <Show when={file().available} fallback={<p class="muted">{onItsWay(file())}</p>}>
            <button onClick={() => props.save(props.m)}>Save…</button>
          </Show>
          <Show when={directNote(props.m)}>
            {(note) => (
              <p class="file-note">
                <span aria-hidden="true">⚠ </span>
                {note()}
              </p>
            )}
          </Show>
          {/* The caption sent with a photo or file (Nokor IM sends one in `text`). */}
          <Show when={props.m.text.trim()}>
            <div class="caption" style={{ "white-space": "pre-wrap", "margin-top": "0.5rem" }}>{props.m.text}</div>
          </Show>
        </div>
      )}
    </Show>
  );
}
