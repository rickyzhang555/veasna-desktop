// Quick Drop: move files and folders between your own devices on this network. Files for other
// people go through a chat.
import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, type Drop, type NearbyDevice } from "../api";
import { dropLine, dropState, dropSummary, percent, savedIn } from "../lib/drop";

export function QuickDrop(props: { back: () => void }) {
  const [nearby, { refetch: refetchNearby }] = createResource(() => api.dropNearby().catch(() => [] as NearbyDevice[]));
  const [drops, { refetch: refetchDrops }] = createResource(() => api.drops().catch(() => [] as Drop[]));
  const [folder, { refetch: refetchFolder }] = createResource(() => api.dropFolder().catch(() => ""));
  const [progress, setProgress] = createSignal<Record<string, number>>({});
  const [error, setError] = createSignal("");
  const [announce, setAnnounce] = createSignal("");
  // The device files are being dragged over, if any.
  const [over, setOver] = createSignal<string | null>(null);

  /** The device row under a point of the window (physical pixels), or the only device. */
  const deviceAt = (pos: { x: number; y: number } | undefined): string | null => {
    const r = window.devicePixelRatio || 1;
    const el = pos ? document.elementFromPoint(pos.x / r, pos.y / r)?.closest<HTMLElement>("[data-device]") : null;
    if (el?.dataset.device) return el.dataset.device;
    const all = nearby() ?? [];
    return all.length === 1 ? all[0].device_hex : null;
  };

  const sendPaths = async (device: string, paths: string[]) => {
    setError("");
    try {
      await api.dropSend(device, paths);
      refetchDrops();
    } catch (e) {
      setError(errorText(e));
    }
  };

  onMount(async () => {
    const stop = await api.onDrop((e) => {
      if (e.kind === "devices") refetchNearby();
      if (e.kind === "progress") setProgress((p) => ({ ...p, [e.id]: percent(e.done, e.total) }));
      if (e.kind === "finished") refetchDrops();
      if (e.kind === "finished" && e.drop) setAnnounce(`${dropSummary(e.drop)}: ${dropState(e.drop)}`);
    });
    // Files dragged from the Finder or Explorer onto a device go to it.
    type Drag = { paths?: string[]; position?: { x: number; y: number } };
    const offs = await Promise.all([
      listen<Drag>("tauri://drag-over", (e) => setOver(deviceAt(e.payload.position))),
      listen<Drag>("tauri://drag-leave", () => setOver(null)),
      listen<Drag>("tauri://drag-drop", (e) => {
        const device = deviceAt(e.payload.position);
        setOver(null);
        if (device && e.payload.paths?.length) sendPaths(device, e.payload.paths);
        else if (e.payload.paths?.length) setError("Drop the files onto one of your devices.");
      }),
    ]).catch(() => [] as (() => void)[]);
    // Devices come and go: look again every few seconds while this page is open.
    const every = setInterval(() => refetchNearby(), 5000);
    onCleanup(() => {
      stop();
      offs.forEach((off) => off());
      clearInterval(every);
    });
  });

  const send = async (d: NearbyDevice, folders: boolean) => {
    setError("");
    const picked = await open({ multiple: true, directory: folders, title: folders ? "Send folders" : "Send files" });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length === 0) return;
    await sendPaths(d.device_hex, paths);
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
        <p class="muted">
          Move files and folders between your own devices on this network: pick them, or drag them onto a device. To send files to someone else,
          use a chat.
        </p>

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
                  <li data-device={d.device_hex} classList={{ "drop-over": over() === d.device_hex }}>
                    <span class="text">
                      <strong>{name}</strong>
                      <Show when={over() === d.device_hex}>
                        <span class="muted"> · Let go to send</span>
                      </Show>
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
