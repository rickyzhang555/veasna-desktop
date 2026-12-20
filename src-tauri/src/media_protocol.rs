//! `vmedia://localhost/m/<message id>`: a chat's video or sound for the window's player, read by
//! byte range (PROTOCOL §5.5). Each answer opens only the chunks it needs, from the parts on this
//! computer or the part arriving now, so a video plays while it downloads. A range that hasn't
//! arrived yet is waited for a while (the player shows that it is loading), and asked for first.

use std::time::{Duration, Instant};

use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext, UriSchemeResponder};

use crate::App;

/// The scheme's name.
pub const SCHEME: &str = "vmedia";
/// Most bytes in one answer: a player asks again for the rest.
const MAX_ANSWER: usize = 1024 * 1024;
/// How long one request waits for bytes that are still on their way.
const WAIT: Duration = Duration::from_secs(45);
const POLL: Duration = Duration::from_millis(250);

/// The scheme's handler: answers on the async runtime, never on the window's thread.
pub fn handle<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    req: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        responder.respond(serve(&app, &req).await);
    });
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut r = Response::new(Vec::new());
    *r.status_mut() = code;
    r
}

/// The message id in `/m/<id>`.
fn message_id(path: &str) -> Option<i64> {
    path.strip_prefix("/m/")?.parse().ok().filter(|id| *id > 0)
}

/// The first byte asked for by `Range: bytes=<start>-[<end>]`, and the last if given. No header:
/// from the start.
pub fn range(h: Option<&str>) -> Option<(u64, Option<u64>)> {
    let Some(h) = h else { return Some((0, None)) };
    let (start, end) = h.trim().strip_prefix("bytes=")?.split_once('-')?;
    let start: u64 = start.trim().parse().ok()?;
    let end = match end.trim() {
        "" => None,
        e => Some(e.parse::<u64>().ok().filter(|e| *e >= start)?),
    };
    Some((start, end))
}

async fn serve<R: Runtime>(app: &AppHandle<R>, req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let Some(id) = message_id(req.uri().path()) else { return status(StatusCode::NOT_FOUND) };
    let Ok(node) = app.state::<App>().node().await else { return status(StatusCode::SERVICE_UNAVAILABLE) };
    let file = match node.core().message(id) {
        Ok(Some(m)) => m.file,
        _ => None,
    };
    // Only videos and sound play here; every other file opens with the system's app.
    let Some(file) = file.filter(|f| f.mime_type.starts_with("video/") || f.mime_type.starts_with("audio/"))
    else {
        return status(StatusCode::NOT_FOUND);
    };
    let wanted = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    let Some((start, end)) = range(wanted) else { return status(StatusCode::RANGE_NOT_SATISFIABLE) };
    if start >= file.size {
        return status(StatusCode::RANGE_NOT_SATISFIABLE);
    }
    let last = end.unwrap_or(u64::MAX).min(file.size - 1);
    let len = ((last - start + 1) as usize).min(MAX_ANSWER);
    let since = Instant::now();
    let bytes = loop {
        match node.read_range(id, start, len) {
            Ok(Some(b)) if !b.is_empty() => break b,
            Ok(_) if since.elapsed() < WAIT => tokio::time::sleep(POLL).await,
            Ok(_) => return status(StatusCode::SERVICE_UNAVAILABLE),
            Err(e) => {
                tracing::warn!("media {id} at {start}: {e}");
                return status(StatusCode::INTERNAL_SERVER_ERROR);
            }
        }
    };
    tracing::debug!("media {id}: {:?} -> {} bytes in {:?}", wanted, bytes.len(), since.elapsed());
    let end = start + bytes.len() as u64 - 1;
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, file.mime_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{}", file.size))
        .header(header::CONTENT_LENGTH, bytes.len())
        .header(header::CACHE_CONTROL, "no-store")
        .body(bytes.to_vec())
        .unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges_a_player_asks_for() {
        assert_eq!(range(None), Some((0, None)));
        assert_eq!(range(Some("bytes=0-")), Some((0, None)));
        assert_eq!(range(Some("bytes=100-199")), Some((100, Some(199))));
        assert_eq!(range(Some("bytes=5-1")), None);
        assert_eq!(range(Some("bytes=-500")), None, "a suffix range isn't asked by players");
        assert_eq!(range(Some("items=1-2")), None);
    }

    #[test]
    fn only_message_paths() {
        assert_eq!(message_id("/m/42"), Some(42));
        assert_eq!(message_id("/m/-1"), None);
        assert_eq!(message_id("/etc/passwd"), None);
    }
}
