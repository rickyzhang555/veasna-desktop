//! Videos sent as media (veasna-desktop #44, PROTOCOL §5.4). The window makes a picked video
//! smaller with the computer's own encoders (`src/lib/videoEncode.ts`); this module hands it the
//! picked file's bytes by range, keeps what it writes in a file of its own, and sends that file
//! with its preview. Nothing but the window's own job reaches a file: a job names one file the
//! person picked, and its output lives in the app's own folder until it is sent or dropped.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::State;
use veasna_core::Message;
use veasna_core::media::{FileMeta, Preview};

use crate::{App, Res, now, plain, preview, root_of};

/// Most bytes one `video_read` hands over.
const MAX_READ: u64 = 16 * 1024 * 1024;
/// The output is never bigger than this: a 4-hour video at the profile's rate is far below it.
const MAX_OUT: u64 = 8 * 1024 * 1024 * 1024;

struct Job {
    input: PathBuf,
    size: u64,
    out_path: PathBuf,
    out: File,
}

/// Videos being made smaller now, by job id.
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Job>>);

impl Jobs {
    fn with<T>(&self, job: &str, f: impl FnOnce(&mut Job) -> Res<T>) -> Res<T> {
        let mut all = self.0.lock().unwrap_or_else(|p| p.into_inner());
        let j = all.get_mut(job).ok_or("That video is no longer being prepared.")?;
        f(j)
    }

    fn take(&self, job: &str) -> Option<Job> {
        self.0.lock().unwrap_or_else(|p| p.into_inner()).remove(job)
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // A sent or dropped video's smaller copy is not kept; one that is already gone is fine.
        if let Err(e) = std::fs::remove_file(&self.out_path)
            && e.kind() != std::io::ErrorKind::NotFound
        {
            tracing::warn!("video: could not remove a prepared copy: {e}");
        }
    }
}

#[derive(serde::Serialize)]
pub struct Opened {
    job: String,
    size: u64,
}

/// Starts preparing a video the person picked: returns a job id and the file's size.
#[tauri::command]
pub async fn video_open(state: State<'_, App>, jobs: State<'_, Jobs>, path: String) -> Res<Opened> {
    let input = PathBuf::from(path);
    let meta = std::fs::metadata(&input).map_err(|_| "That video can't be opened.".to_string())?;
    if !meta.is_file() {
        return Err("Pick a video, not a folder.".into());
    }
    let dir = state.data_dir().join("video-out");
    std::fs::create_dir_all(&dir).map_err(|_| "There is no room to prepare the video.".to_string())?;
    if jobs.0.lock().unwrap_or_else(|p| p.into_inner()).is_empty() {
        // Copies left by a run that ended while preparing (a crash, a forced quit) go now.
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let _ = std::fs::remove_file(e.path());
        }
    }
    let job = format!("{}-{}", now(), NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let out_path = dir.join(format!("{job}.mp4"));
    let out = File::create(&out_path).map_err(|_| "There is no room to prepare the video.".to_string())?;
    jobs.0
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .insert(job.clone(), Job { input, size: meta.len(), out_path, out });
    Ok(Opened { job, size: meta.len() })
}

/// Numbers the jobs of this run.
static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

/// Bytes `start..end` of the picked video, for the encoder.
#[tauri::command]
pub async fn video_read(
    jobs: State<'_, Jobs>,
    job: String,
    start: u64,
    end: u64,
) -> Res<tauri::ipc::Response> {
    let (input, size) = jobs.with(&job, |j| Ok((j.input.clone(), j.size)))?;
    if start > end || end > size || end - start > MAX_READ {
        return Err("That part of the video can't be read.".into());
    }
    let bytes = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
        let mut f = File::open(input)?;
        f.seek(SeekFrom::Start(start))?;
        let mut buf = vec![0u8; (end - start) as usize];
        f.read_exact(&mut buf)?;
        Ok(buf)
    })
    .await
    .map_err(|_| "That video can't be read.".to_string())?
    .map_err(|_| "That video can't be read.".to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Writes bytes of the smaller video at a position. The body is the raw bytes; the headers
/// `x-job` and `x-pos` say where.
#[tauri::command]
pub async fn video_write(jobs: State<'_, Jobs>, request: tauri::ipc::Request<'_>) -> Res<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("The prepared video could not be written.".into());
    };
    let header = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let job = header("x-job").ok_or("The prepared video could not be written.")?;
    let pos: u64 =
        header("x-pos").and_then(|p| p.parse().ok()).ok_or("The prepared video could not be written.")?;
    if pos.saturating_add(data.len() as u64) > MAX_OUT {
        return Err("This video is too long to send as a video. Send it as a file instead.".into());
    }
    jobs.with(&job, |j| {
        j.out.seek(SeekFrom::Start(pos)).and_then(|_| j.out.write_all(data)).map_err(|e| {
            tracing::warn!("video: write failed: {e}");
            "There is no room to prepare the video.".to_string()
        })
    })
}

/// Drops a job whose video was not sent (it failed, or the person cancelled).
#[tauri::command]
pub async fn video_close(jobs: State<'_, Jobs>, job: String) -> Res<()> {
    drop(jobs.take(&job));
    Ok(())
}

/// A prepared video to send: its job, where it goes, and what the window measured of it.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoSend {
    job: String,
    root_hex: String,
    /// The picked file's name; the video goes as `<name>.mp4`.
    file_name: String,
    caption: Option<String>,
    reply_to: Option<i64>,
    width: u32,
    height: u32,
    duration_ms: u64,
    /// The first frame, small, as JPEG or PNG, base64.
    frame_b64: Option<String>,
}

/// Sends the smaller video of a job, with its preview, and drops the job.
#[tauri::command]
pub async fn video_send(state: State<'_, App>, jobs: State<'_, Jobs>, video: VideoSend) -> Res<Message> {
    let made = video;
    let to = root_of(&made.root_hex)?;
    let mut j = jobs.take(&made.job).ok_or("That video is no longer being prepared.")?;
    j.out.flush().map_err(|_| "There is no room to prepare the video.".to_string())?;
    let len = j.out.metadata().map_err(|_| "The prepared video can't be read.".to_string())?.len();
    let node = state.node().await?;
    let (n2, path) = (node.clone(), j.out_path.clone());
    let sealed = tauri::async_runtime::spawn_blocking(move || {
        let mut f = File::open(&path).map_err(|_| "The prepared video can't be read.".to_string())?;
        veasna_core::files::seal_file(
            &mut f,
            len,
            |sha, data| n2.core().store_own_blob(sha, data, now()),
            |_, _| {},
        )
        .map_err(plain)
    })
    .await
    .map_err(|_| "The prepared video can't be read.".to_string())??;
    drop(j);
    let thumb = made.frame_b64.as_deref().and_then(|b| {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.decode(b).ok()
    });
    let preview = Preview {
        width: Some(made.width),
        height: Some(made.height),
        duration_ms: Some(made.duration_ms),
        thumb: thumb.as_deref().and_then(preview::thumb_of_bytes),
    };
    let name = name_for(&made.file_name);
    let meta = FileMeta {
        caption: made.caption.as_deref(),
        reply_to: made.reply_to,
        preview,
        ..FileMeta::named(&name, "video/mp4")
    };
    let m = node.core().send_sealed_media(&to, sealed, meta, now()).map_err(plain)?;
    node.kick();
    Ok(m)
}

/// The name a video is sent under: the picked file's own name, as `.mp4`.
fn name_for(file_name: &str) -> String {
    let stem = std::path::Path::new(file_name).file_stem().map(|s| s.to_string_lossy().into_owned());
    match stem {
        Some(stem) if !stem.trim().is_empty() => format!("{stem}.mp4"),
        _ => "video.mp4".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_video_keeps_its_name_as_mp4() {
        assert_eq!(name_for("Holiday 2026.MOV"), "Holiday 2026.mp4");
        assert_eq!(name_for(""), "video.mp4");
    }
}
