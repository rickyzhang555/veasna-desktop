// The link preview under a message: which links load by themselves and what the card shows
// (veasna-desktop#42). The app's fetch is replaced, so nothing leaves this test.
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LinkPreview } from "../api";
import { setAutoPreviews } from "../lib/previews";

const { fetchLinkPreview, openUrl } = vi.hoisted(() => ({ fetchLinkPreview: vi.fn(), openUrl: vi.fn() }));
vi.mock("../api", () => ({
  api: { fetchLinkPreview, openUrl },
  errorText: (e: unknown) => String(e),
}));

import { RichText } from "./RichText";

const YOUTUBE = "https://youtu.be/dQw4w9WgXcQ";
const OTHER = "https://example.org/page-one";

function card(over: Partial<LinkPreview>): LinkPreview {
  return {
    url: YOUTUBE,
    domain: "youtu.be",
    title: "A walk by the river",
    description: "Someone in Phnom Penh",
    site_name: "YouTube",
    image: "data:image/jpeg;base64,AAAA",
    video: true,
    ...over,
  };
}

beforeEach(() => {
  fetchLinkPreview.mockReset();
  openUrl.mockReset();
  setAutoPreviews(true);
});
afterEach(() => {
  cleanup();
  setAutoPreviews(true);
});

it("shows a well-known site's card with its picture and play button, without Preview", async () => {
  fetchLinkPreview.mockResolvedValue(card({}));
  const { container } = render(() => <RichText text={`Look at this: ${YOUTUBE}`} />);

  expect(await screen.findByText("A walk by the river")).toBeTruthy();
  expect(fetchLinkPreview).toHaveBeenCalledWith(YOUTUBE, true);
  expect(screen.getByText("YouTube")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
  expect(container.querySelector(".link-preview-thumb img")?.getAttribute("src")).toBe("data:image/jpeg;base64,AAAA");
  expect(container.querySelector(".link-preview-play")).toBeTruthy();

  // The whole card opens the link in the browser; the play sign is only a picture.
  fireEvent.click(screen.getByRole("button", { name: "Open A walk by the river in browser" }));
  expect(openUrl).toHaveBeenCalledWith(YOUTUBE);
});

it("waits for Preview on every other link, then shows a card without a picture", async () => {
  fetchLinkPreview.mockImplementation(async (_url: string, automatic: boolean) =>
    automatic
      ? null
      : card({ url: OTHER, domain: "example.org", title: "A page", description: "", site_name: "Example", image: null, video: false }),
  );
  const { container } = render(() => <RichText text={`Read ${OTHER}`} />);

  expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
  await waitFor(() => expect(fetchLinkPreview).toHaveBeenCalledWith(OTHER, true));
  expect(container.querySelector(".link-preview")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Preview" }));
  expect(await screen.findByText("A page")).toBeTruthy();
  expect(fetchLinkPreview).toHaveBeenCalledWith(OTHER, false);
  expect(container.querySelector(".link-preview-thumb")).toBeNull();
  expect(container.querySelector(".link-preview-play")).toBeNull();
});

it("keeps the Preview button, without an error, when a well-known site doesn't answer", async () => {
  // Another video: the first test's card is still in the module's cache.
  const silent = "https://youtu.be/aaaaaaaaaaa";
  fetchLinkPreview.mockImplementation(async (_url: string, automatic: boolean) => {
    if (automatic) throw new Error("Could not reach that website.");
    return card({ url: silent });
  });
  const { container } = render(() => <RichText text={`Later: ${silent}`} />);

  await waitFor(() => expect(fetchLinkPreview).toHaveBeenCalledWith(silent, true));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
  expect(screen.queryByText("Could not reach that website.")).toBeNull();
  expect(container.querySelector(".link-preview")).toBeNull();
});

it("asks nothing while the setting is off", async () => {
  setAutoPreviews(false);
  fetchLinkPreview.mockResolvedValue(card({}));
  render(() => <RichText text={YOUTUBE} />);

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fetchLinkPreview).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
});
