import { beforeEach, expect, it } from "vitest";
import { autoPreviews, setAutoPreviews } from "./previews";

beforeEach(() => localStorage.clear());

it("loads previews automatically until the person turns it off", () => {
  expect(autoPreviews()).toBe(true);
  setAutoPreviews(false);
  expect(autoPreviews()).toBe(false);
  expect(localStorage.getItem("lite.linkPreviews.auto")).toBe("off");
  setAutoPreviews(true);
  expect(autoPreviews()).toBe(true);
  expect(localStorage.getItem("lite.linkPreviews.auto")).toBeNull();
});
