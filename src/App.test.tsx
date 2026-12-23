import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Status } from "./api";

const api = vi.hoisted(() => ({
  status: vi.fn(),
  openAccount: vi.fn(),
  listProfiles: vi.fn(),
  switchProfile: vi.fn(),
}));
vi.mock("./api", () => ({ api, errorText: (e: unknown) => String(e) }));
vi.mock("./screens/Onboarding", () => ({ Onboarding: () => <p>welcome</p> }));

let mounts = 0;
vi.mock("./screens/Main", () => ({
  Main: (props: { status: Status; refreshStatus: () => void }) => {
    mounts++;
    return <button onClick={() => props.refreshStatus()}>{props.status.name}</button>;
  },
}));

import { App } from "./App";

const open = (name: string, fingerprint: string): Status => ({
  account: true,
  open: true,
  name,
  fingerprint,
  backed_up: true,
  key_home: "keychain",
});

beforeEach(() => {
  mounts = 0;
  vi.clearAllMocks();
});
afterEach(cleanup);

test("a refresh keeps the window; another account starts a new one", async () => {
  api.status.mockResolvedValueOnce(open("Alice", "1"));
  render(() => <App />);
  await screen.findByText("Alice");
  api.status.mockResolvedValueOnce(open("Alice L.", "1"));
  fireEvent.click(screen.getByText("Alice"));
  await screen.findByText("Alice L.");
  expect(mounts).toBe(1);
  api.status.mockResolvedValueOnce(open("Work", "2"));
  fireEvent.click(screen.getByText("Alice L."));
  await screen.findByText("Work");
  expect(mounts).toBe(2);
});

test("an account that can't be opened still lets the person open another", async () => {
  api.status.mockResolvedValueOnce({ ...open("", ""), open: false });
  api.openAccount.mockRejectedValueOnce("its key does not fit");
  api.listProfiles.mockResolvedValue([
    { id: "default", name: "Alice", fingerprint: "1", active: true },
    { id: "p_1", name: "Work", fingerprint: "2", active: false },
  ]);
  api.switchProfile.mockResolvedValue(undefined);
  render(() => <App />);
  api.status.mockResolvedValueOnce(open("Work", "2"));
  fireEvent.click(await screen.findByText("Open Work"));
  await waitFor(() => expect(api.switchProfile).toHaveBeenCalledWith("p_1"));
  await screen.findByText("Work");
  expect(screen.queryByText("Open Alice")).toBeNull();
});
