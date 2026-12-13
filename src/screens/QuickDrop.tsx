// Quick Drop: move files and folders between your own devices on this network. Files for other
// people go through a chat.
import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText, type Drop, type NearbyDevice } from "../api";
import { dropLine, dropState, dropSummary, percent, savedIn } from "../lib/drop";

export function QuickDrop(props: { back: () => void }) {
  const [nearby, { refetch: refetchNearby }] = createResource(() => api.dropNearby().catch(() => [] as NearbyDevice[]));
  const [drops, { refetch: refetchDrops }] = createResource(() => api.drops().catch(() => [] as Drop[]));
  const [folder, { refetch: refetchFolder }] = createResource(() => api.dropFolder().catch(() => ""));
  const [progress, setProgress] = createSignal<Record<string, number>>({});
  const [error, setError] = createSignal("");
  const [announce, setAnnounce] = createSignal("");

  onMount(async () => {
    const stop = await api.onDrop((e) => {
      if (e.kind === "devices") refetchNearby();
      if (e.kind === "progress") setProgress((p) => ({ ...p, [e.id]: percent(e.done, e.total) }));
      if (e.kind === "finished") refetchDrops();
      if (e.kind === "finished" && e.drop) setAnnounce(`${dropSummary(e.drop)}: ${dropState(e.drop)}`);
    });
    // Devices come and go: look again every few seconds while this page is open.
    const every = setInterval(() => refetchNearby(), 5000);
    onCleanup(() => {
      stop();
      clearInterval(every);
    });
  });

  const send = async (d: NearbyDevice, folders: boolean) => {
    setError("");
    const picked = await open({ multiple: true, directory: folders, title: folders ? "Send folders" : "Send files" });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length === 0) return;
    try {
      await api.dropSend(d.device_hex, paths);
      refetchDrops();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const pickFolder = async () => {
    const picked = await open({ multiple: false, directory: true, title: "Save Quick Drops in" });
    if (typeof picked !== "string") return;
    try {
      await api.setDropFolder(picked);
      refetchFolder();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <header>
        <div class="row">
          <button class="icon" aria-label="Back to chats" onClick={() => props.back()}>
            ←
          </button>
          <h2 id="qd-title">Quick Drop</h2>
        </div>
      </header>
      <div class="page">
        <p class="muted">Move files and folders between your own devices on this network. To send files to someone else, use a chat.</p>

        <section class="section" aria-labelledby="qd-near">
          <h3 id="qd-near">Your devices nearby</h3>
          <ul class="device-list">
            <For
              each={nearby() ?? []}
              fallback={<li class="muted">None yet. Open Veasna Lite or Nokor IM on your other device, on this same network.</li>}
            >
              {(d) => {
                const name = d.device_name || "Your other device";
                return (
                  <li>
                    <span class="text">
                      <strong>{name}</strong>
                    </span>
                    <span class="row">
                      <button onClick={() => send(d, false)} aria-label={`Send files to ${name}`}>
                        Send files
                      </button>
                      <button onClick={() => send(d, true)} aria-label={`Send a folder to ${name}`}>
                        Send a folder
                      </button>
                    </span>
                  </li>
                );
              }}
            </For>
          </ul>
          <Show when={error()}>
            <p class="error" role="alert">
              {error()}
            </p>
          </Show>
        </section>

        <Show when={(drops() ?? []).length > 0}>
          <section class="section" aria-labelledby="qd-list">
            <h3 id="qd-list">Recent</h3>
            <ul class="device-list">
              <For each={drops() ?? []}>
                {(d) => (
                  <li>
                    <span class="text">
                      <span>{dropLine(d)}</span>
                      <br />
                      <span class="muted">
                        {dropState(d)}
                        <Show when={d.state === "done" && d.incoming && d.saved_to.length > 0}> in {savedIn(d.saved_to)}</Show>
                      </span>
                      <Show when={(d.state === "sending" || d.state === "receiving") && progress()[d.id] !== undefined}>
                        <progress class="drop-progress" max="100" value={progress()[d.id]} aria-label={`${dropSummary(d)}: ${progress()[d.id]}%`} />
                      </Show>
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>

        <section class="section" aria-labelledby="qd-folder">
          <h3 id="qd-folder">Files you get are saved in</h3>
          <p class="mono">{folder()}</p>
          <div class="row">
            <button onClick={pickFolder}>Choose another folder</button>
            <button
              class="link"
              onClick={async () => {
                await api.setDropFolder("");
                refetchFolder();
              }}
            >
              Use Downloads
            </button>
          </div>
        </section>
      </div>
      <div class="visually-hidden" aria-live="polite">
        {announce()}
      </div>
    </>
  );
}
