//! Files the person saved from a chat (veasna-desktop #44). They came from someone else, so the
//! system is told so, the way a browser marks a download: on macOS the file gets the quarantine
//! tag, so Gatekeeper checks an app or script in it before it runs; on Windows it gets the
//! internet zone mark, so SmartScreen and Office's Protected View do the same. Linux has no such
//! mark. Only a file saved here can be opened from the chat.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The files saved from chats since the app started: the only ones `open_path` opens.
#[derive(Default)]
pub struct Saved(Mutex<HashSet<PathBuf>>);

impl Saved {
    pub fn add(&self, path: &Path) {
        if let Ok(mut set) = self.0.lock() {
            set.insert(path.to_path_buf());
        }
    }

    pub fn has(&self, path: &Path) -> bool {
        self.0.lock().map(|set| set.contains(path)).unwrap_or(false)
    }
}

/// Marks a saved file as one that came from someone else. Best effort: a disk that can't hold
/// the mark (a FAT USB stick, say) still keeps the file.
pub fn mark_downloaded(path: &Path) {
    #[cfg(target_os = "macos")]
    {
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        // flags;time;agent;event: the same shape a browser writes.
        let value = format!("0081;{secs:08x};Veasna Lite;");
        let res = std::process::Command::new("/usr/bin/xattr")
            .args(["-w", "com.apple.quarantine", &value])
            .arg(path)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
        if !matches!(res, Ok(st) if st.success()) {
            tracing::debug!("saved file: no quarantine tag");
        }
    }
    #[cfg(windows)]
    {
        let mut stream = path.as_os_str().to_owned();
        stream.push(":Zone.Identifier");
        if std::fs::write(PathBuf::from(stream), "[ZoneTransfer]\r\nZoneId=3\r\n").is_err() {
            tracing::debug!("saved file: no zone mark");
        }
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    let _ = path;
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn only_a_saved_file_is_known() {
        let saved = Saved::default();
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("report.pdf");
        saved.add(&a);
        assert!(saved.has(&a));
        assert!(!saved.has(&dir.path().join("other.pdf")));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_saved_file_carries_the_quarantine_tag() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("tool.command");
        std::fs::write(&file, b"echo hi\n").unwrap();
        mark_downloaded(&file);
        let out = std::process::Command::new("/usr/bin/xattr")
            .args(["-p", "com.apple.quarantine"])
            .arg(&file)
            .output()
            .unwrap();
        assert!(out.status.success(), "the tag is there");
        let value = String::from_utf8(out.stdout).unwrap();
        assert!(value.starts_with("0081;") && value.contains(";Veasna Lite;"), "{value}");
    }
}
