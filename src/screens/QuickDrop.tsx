// Quick Drop: send files and folders to your own devices and contacts on this network, and the
// drops sent and taken. A contact's drop is asked about in DropOffer.
import { createResource, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { open } from "@tauri-apps/plugin-dialog";
import { api, errorText, type Contact, type Drop, type NearbyDevice } from "../api";
import { deviceLabel, dropState, dropSummary, percent, savedIn } from "../lib/drop";
import { messageTime } from "../lib/format";

export function QuickDrop(props: { contacts: Contact[]; back: () => void }) {
  const [nearby, { refetch: refetchNearby }] = createResource(() => api.dropNearby().catch(() => [] as NearbyDevice[]));
  const [drops, { refetch: refetchDrops }] = createResource(() => api.drops().catch(() => [] as Drop[]));
  const [folder, { refetch: refetchFolder }] = createResource(() => api.dropFolder().catch(() => ""));
  const [progress, setProgress] = createSignal<Record<string, number>>({});
  const [error, setError] = createSignal("");
  const [announce, setAnnounce] = createSignal("");

  const contactName = (root: string) => props.contacts.find((c) => c.root_hex === root)?.name;

  onMount(async () => {
    const stop = await api.onDrop((e) => {
      if (e.kind === "devices") refetchNearby();
      if (e.kind === "progress") setProgress((p) => ({ ...p, [e.id]: percent(e.done, e.total) }));
      if (e.kind === "offer" || e.kind === "finished") refetchDrops();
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
        <p class="muted">
          Send files and folders straight to your own devices and your contacts on this network. Nothing goes through the
          internet, and there is no size limit.
        </p>

        <section class="section" aria-labelledby="qd-near">
          <h3 id="qd-near">Nearby</h3>
          <ul class="device-list">
            <For
              each={nearby() ?? []}
              fallback={
                <li class="muted">
                  No devices nearby yet. Open Veasna Lite or Nokor IM on your other device, or ask your contact to, on this
                  same network.
                </li>
              }
            >
              {(d) => {
                const l = deviceLabel(d, contactName);
                return (
                  <li>
                    <span class="text">
                      <strong>{l.name}</strong>
                      <span class="muted"> {l.whose}</span>
                    </span>
                    <span class="row">
                      <button onClick={() => send(d, false)} aria-label={`Send files to ${l.name}`}>
                        Send files
                      </button>
                      <button onClick={() => send(d, true)} aria-label={`Send a folder to ${l.name}`}>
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

        <section class="section" aria-labelledby="qd-list">
          <h3 id="qd-list">Drops</h3>
          <ul class="device-list">
            <For each={drops() ?? []} fallback={<li class="muted">Nothing sent or taken yet.</li>}>
              {(d) => (
                <li>
                  <span class="text">
                    <strong>
                      {d.incoming ? "From" : "To"} {d.device_name || "a device"}
                    </strong>
                    <span class="muted"> · {messageTime(d.at_ms)}</span>
                    <br />
                    <span>{dropSummary(d)}</span>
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

        <section class="section" aria-labelledby="qd-folder">
          <h3 id="qd-folder">Where drops are saved</h3>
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
          <p class="muted">Your own devices' drops are saved at once. A contact's drop waits for your yes.</p>
        </section>
      </div>
      <div class="visually-hidden" aria-live="polite">
        {announce()}
      </div>
    </>
  );
}

/** Asks whether to take a contact's drop. Declines by itself after 60 seconds, as the sender
 * stops waiting then. */
export function DropOffer(props: { drop: Drop; who: string | undefined; close: () => void }) {
  let dialog: HTMLDialogElement | undefined;
  const [left, setLeft] = createSignal(60);
  const answer = async (yes: boolean) => {
    await api.dropAnswer(props.drop.id, yes).catch(() => false);
    dialog?.close();
    props.close();
  };
  onMount(() => {
    dialog?.showModal();
    const t = setInterval(() => {
      setLeft((n) => n - 1);
      if (left() <= 0) answer(false);
    }, 1000);
    onCleanup(() => clearInterval(t));
  });
  return (
    <dialog ref={dialog} class="forward" aria-labelledby="offer-title" aria-describedby="offer-what" onCancel={() => answer(false)}>
      <h2 id="offer-title">Take these files?</h2>
      <p id="offer-what">
        <strong>{props.who ?? "A contact"}</strong> wants to send you {dropSummary(props.drop)} from {props.drop.device_name}.
      </p>
      <p class="muted">If you don't answer, it is declined in {left()} seconds.</p>
      <div class="form-actions">
        <button onClick={() => answer(false)}>Decline</button>
        <button class="primary" onClick={() => answer(true)}>
          Save them
        </button>
      </div>
    </dialog>
  );
}
