import { describe, expect, it } from "vitest";
import { legible, luminance, surface, tones } from "./palette";
import stylesheet from "../styles.css?raw";

it("keeps accent text readable on both modes",()=>{
  for(const value of [...tones,"#ffffff","#000000","#fffc00","#aaaaaa"]){
    expect((luminance(legible(value,true))+.05)/(luminance("#23345f")+.05)).toBeGreaterThanOrEqual(4.5);
    expect((luminance("#dfe8ff")+.05)/(luminance(legible(value,false))+.05)).toBeGreaterThanOrEqual(4.5);
  }
});
it("only paints known choices, with dimming below messages",()=>{
  expect(surface("none",40)).toBe("none");
  expect(surface("url(https://example.invalid)",20)).toBe("none");
  expect(surface("ocean",25)).toContain("25%");
  expect(surface("jpeg:zz",0)).toBe("none");
});

function channels(hex: string): number[] {
  return hex.match(/[a-f0-9]{2}/gi)!.map((part) => parseInt(part, 16));
}

/** WCAG contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `color-mix(in srgb, accent 14%, base)`: how `installAppearance` paints an own bubble. */
function ownBubble(accent: string, base: string): string {
  const mix = channels(accent).map((c, i) => Math.round(c * 0.14 + channels(base)[i] * 0.86));
  return "#" + mix.map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** `color-mix(in srgb, front 85%, transparent)` laid over a wallpaper colour. */
function overBackdrop(front: string, wallpaper: string): string {
  const mix = channels(front).map((c, i) => Math.round(c * 0.85 + channels(wallpaper)[i] * 0.15));
  return "#" + mix.map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** The colours of one theme, read from the stylesheet so this test can't drift from it. */
function theme(dark: boolean): Record<string, string> {
  const block = (dark ? /:root\[data-theme="dark"\]\s*\{([^}]*)\}/u : /:root\s*\{([^}]*)\}/u).exec(stylesheet);
  if (!block) throw new Error(`the ${dark ? "dark" : "light"} colours are missing from styles.css`);
  const out: Record<string, string> = {};
  for (const [, name, value] of block[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/giu)) out[name] = value;
  for (const name of ["text", "text-2", "bg", "surface", "surface-2", "bubble-in", "bubble-out", "brand", "brand-strong", "on-brand", "danger", "ok", "focus"]) {
    expect(out[name], `${name} is a colour in styles.css`).toMatch(/^#[0-9a-f]{6}$/);
  }
  return out;
}

type Pair = [what: string, ink: string, paper: string];

function check(pairs: Pair[], where: string, least = 4.5) {
  for (const [what, ink, paper] of pairs) {
    const ratio = contrast(ink, paper);
    expect(ratio, `${what}, ${where}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(least);
  }
}

/** Every accent a person can pick, with the lightest and the hardest ones. */
const chosenAccents = [...tones, "#ffffff", "#000000", "#808080", "#fffc00", "#aaaaaa"];

describe("what the app paints with an accent", () => {
  for (const dark of [false, true]) {
    it(`keeps text readable for every accent (${dark ? "dark" : "light"})`, () => {
      const t = theme(dark);
      for (const chosen of chosenAccents) {
        const accent = legible(chosen, dark);
        const own = ownBubble(accent, t["bubble-in"]);
        check(
          [
            ["message text on own bubbles", t.text, own],
            ["time and ticks on own bubbles", t["text-2"], own],
            ["message text on others' bubbles", t.text, t["bubble-in"]],
            ["time and ticks on others' bubbles", t["text-2"], t["bubble-in"]],
            ["links and site names on own bubbles", accent, own],
            ["links and site names on others' bubbles", accent, t["bubble-in"]],
            ["accent text on the page", accent, t.bg],
            ["accent text on panels", accent, t.surface],
            ["accent text on raised panels", accent, t["surface-2"]],
            ["text on filled buttons", t["on-brand"], accent],
          ],
          `accent ${chosen}, ${dark ? "dark" : "light"}`,
        );
      }
    });
  }
});

describe("what the app paints before anyone picks an accent", () => {
  for (const dark of [false, true]) {
    it(`keeps the stylesheet's own colours readable (${dark ? "dark" : "light"})`, () => {
      const t = theme(dark);
      check(
        [
          ["message text on the page", t.text, t.bg],
          ["message text on panels", t.text, t.surface],
          ["message text on raised panels", t.text, t["surface-2"]],
          ["time and ticks on the page", t["text-2"], t.bg],
          ["time and ticks on panels", t["text-2"], t.surface],
          ["time and ticks on raised panels", t["text-2"], t["surface-2"]],
          ["message text on others' bubbles", t.text, t["bubble-in"]],
          ["time and ticks on others' bubbles", t["text-2"], t["bubble-in"]],
          ["message text on own bubbles", t.text, t["bubble-out"]],
          ["time and ticks on own bubbles", t["text-2"], t["bubble-out"]],
          ["the accent as text on the page", t.brand, t.bg],
          ["the accent as text on raised panels", t.brand, t["surface-2"]],
          ["a sender's name in a group", t.brand, t["bubble-in"]],
          ["the strong accent as text on the page", t["brand-strong"], t.bg],
          ["the strong accent as text on panels", t["brand-strong"], t.surface],
          ["the strong accent as text on raised panels", t["brand-strong"], t["surface-2"]],
          ["text on filled buttons", t["on-brand"], t["brand-strong"]],
          ["errors on the page", t.danger, t.bg],
          ["errors on panels", t.danger, t.surface],
          ["success on the page", t.ok, t.bg],
          ["success on panels", t.ok, t.surface],
        ],
        dark ? "dark" : "light",
      );
      // The note of an empty chat sits on its own backdrop over the wallpaper (styles.css,
      // `.messages > .empty`). The hardest wallpaper is the one furthest from the page colour.
      const hardest = dark ? "#ffffff" : "#000000";
      check([["the empty chat's note over a photo", t["text-2"], overBackdrop(t.bg, hardest)]], dark ? "dark" : "light");
      // A focus ring is a shape, not text: 3:1 is the WCAG 2.2 minimum.
      check([["the focus ring on the page", t.focus, t.bg], ["the focus ring on panels", t.focus, t.surface]], dark ? "dark" : "light", 3);
    });
  }
});
