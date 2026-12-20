import { createSignal, onMount, Show } from "solid-js";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Message } from "../api";

/** Where the window reads a chat's video or sound by range (src-tauri/src/media_protocol.rs):
 * `vmedia://localhost/m/<id>`, or `http://vmedia.localhost/m/<id>` where the system webview
 * takes custom schemes that way (Windows). */
export function mediaUrl(messageId: number): string {
  const http = convertFileSrc("x", "vmedia").startsWith("http");
  return `${http ? "http://vmedia.localhost" : "vmedia://localhost"}/m/${messageId}`;
}

/** Plays a video from a chat in the window, while it is still downloading (PROTOCOL §5.5):
 * a click on a place it hasn't reached yet asks for that part first. Esc or Close shuts it. */
export function Player(props: { m: Message; close: () => void }) {
  let dialog: HTMLDialogElement | undefined;
  const [problem, setProblem] = createSignal("");
  const [waiting, setWaiting] = createSignal(true);
  onMount(() => dialog?.showModal());
  const name = () => props.m.file?.file_name ?? "Video";
  return (
    <dialog
      ref={dialog}
      class="player"
      aria-label={`Video: ${name()}`}
      onCancel={() => props.close()}
      onClose={() => props.close()}
    >
      <div class="player-head">
        <span class="player-name" title={name()}>
          {name()}
        </span>
        <button type="button" onClick={() => dialog?.close()}>
          Close
        </button>
      </div>
      <video
        class="player-video"
        src={mediaUrl(props.m.id)}
        controls
        autoplay
        playsinline
        preload="auto"
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => {
          setWaiting(false);
          setProblem("");
        }}
        onError={() =>
          setProblem(
            props.m.file?.available
              ? "This video can't play here. Save it and open it with another app."
              : "This video hasn't arrived yet. It plays once its first part is here.",
          )
        }
      />
      <Show
        when={problem()}
        fallback={
          <Show when={waiting()}>
            <p class="muted" role="status">
              Loading…
            </p>
          </Show>
        }
      >
        <p class="error" role="alert">
          {problem()}
        </p>
      </Show>
    </dialog>
  );
}
