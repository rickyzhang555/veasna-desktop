// "Load previews automatically for well-known sites" (veasna-desktop#42). The choice stays on this
// device. The list of sites is in the app itself (src-tauri/src/links.rs), so a contact can't
// change it.
import { createSignal } from "solid-js";

const KEY = "lite.linkPreviews.auto";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

const [auto, setAuto] = createSignal(read());

/** Whether a link to a well-known site shows its preview without waiting for Preview. */
export function autoPreviews(): boolean {
  return auto();
}

export function setAutoPreviews(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "off");
  } catch {
    // Storage is full or blocked: the choice still holds while the app is open.
  }
  setAuto(on);
}
