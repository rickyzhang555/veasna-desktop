/**
 * Pictures in a chat open only when their message comes near the screen.
 *
 * One observer per message list reports each picture's message as it comes within `margin` of
 * what is visible. A picture asks the app for its file through `Loads`, which opens a few at a
 * time and skips the ones that scrolled away before their turn. Nothing is tried again by itself.
 */

/** How far outside the visible list a picture starts to open. */
export const MARGIN_PX = 800;
/** Pictures opened at the same time. */
export const AT_ONCE = 3;

type Watcher = (near: boolean) => void;

/** Calls `onNear(true)` when `el` comes within `MARGIN_PX` of its list's visible part, and
 * `onNear(false)` when it leaves. Returns a function that stops watching. */
export function whenNear(el: Element, onNear: Watcher): () => void {
  if (typeof IntersectionObserver === "undefined") {
    onNear(true);
    return () => {};
  }
  const root = el.closest("ol.messages");
  const io = new IntersectionObserver((seen) => seen.forEach((s) => onNear(s.isIntersecting)), {
    root,
    rootMargin: `${MARGIN_PX}px 0px`,
  });
  io.observe(el);
  return () => io.disconnect();
}

/** A line of loads that runs `AT_ONCE` at a time; the last one asked for goes first. */
export class Loads {
  private waiting: { run: () => Promise<void>; skip: boolean }[] = [];
  private busy = 0;

  constructor(private readonly atOnce = AT_ONCE) {}

  /** Adds a load; the returned function takes it out if it hasn't started. */
  add(run: () => Promise<void>): () => void {
    const item = { run, skip: false };
    this.waiting.push(item);
    queueMicrotask(() => this.next());
    return () => {
      item.skip = true;
    };
  }

  /** Loads waiting and running, for tests. */
  get size(): { waiting: number; busy: number } {
    return { waiting: this.waiting.filter((w) => !w.skip).length, busy: this.busy };
  }

  private next() {
    while (this.busy < this.atOnce && this.waiting.length > 0) {
      const item = this.waiting.pop();
      if (!item || item.skip) continue;
      this.busy++;
      item
        .run()
        .catch(() => {})
        .finally(() => {
          this.busy--;
          this.next();
        });
    }
  }
}

/** The side, in pixels, to ask for: the shown box's longer side on this screen. */
export function sideFor(cssWidth: number, cssHeight: number, density: number): number {
  return Math.round(Math.max(cssWidth, cssHeight, 1) * Math.min(Math.max(density, 1), 2));
}
