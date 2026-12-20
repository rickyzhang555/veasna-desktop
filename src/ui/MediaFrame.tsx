import { Show } from "solid-js";
import type { FileInfo } from "../api";
import { duration, frameSize, thumbUrl } from "../lib/media";

/**
 * A photo or video in a chat. With a preview (PROTOCOL §5.4) the box has the picture's own size
 * at once and shows its tiny picture blurred until the real one is here, so nothing jumps when
 * it opens. A video shows ▶ and its length. Without a preview: just the picture once it is here.
 */
export function MediaFrame(props: {
  file: FileInfo;
  /** The picture to show, once loaded (a data URL), or nothing yet. */
  src: string | false | null | undefined;
  alt: string;
  /** Largest size in CSS pixels. */
  max: number;
  onLoad?: () => void;
}) {
  const video = () => props.file.mime_type.startsWith("video/");
  const size = () => frameSize(props.file.preview, props.max, props.max);
  const thumb = () => thumbUrl(props.file.preview);
  const len = () => (video() ? duration(props.file.preview?.duration_ms) : "");
  const img = (src: string) => <img src={src} alt={props.alt} decoding="async" onLoad={() => props.onLoad?.()} />;
  return (
    <Show when={size() || thumb()} fallback={<Show when={props.src}>{(src) => img(src())}</Show>}>
      <div
        class="media-frame"
        style={size() ? { width: `${size()!.w}px`, "aspect-ratio": `${size()!.w} / ${size()!.h}` } : undefined}
      >
        <Show when={thumb()}>{(t) => <img class="media-thumb" src={t()} alt="" aria-hidden="true" />}</Show>
        <Show when={props.src}>{(src) => img(src())}</Show>
        <Show when={video()}>
          <span class="media-play" aria-hidden="true">
            ▶
          </span>
          <Show when={len()}>
            <span class="media-length">{len()}</span>
          </Show>
        </Show>
      </div>
    </Show>
  );
}
