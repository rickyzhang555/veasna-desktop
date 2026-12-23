//! Multi-account profile registry (`profiles.json` in the app's base data folder).
//!
//! Nothing secret is stored here: only profile ids, display names, and public fingerprints.
//! The `"default"` profile maps directly to `base_data` for 100% backwards compatibility with
//! single-account installations; additional accounts live in `base_data/profiles/<id>/`.

use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DEFAULT_ID: &str = "default";
const FILE: &str = "profiles.json";
const SHARED_RELAYS: &str = "relays.json";

/// Caches the public, officially signed relay list (PROTOCOL §10) in `base` so newly created or
/// restored local accounts on this computer can use pairing codes and relays right away.
pub fn save_shared_relay_list(base: &Path, json: &str) {
    if json.trim().is_empty() {
        return;
    }
    let _ = std::fs::create_dir_all(base);
    let tmp = base.join("relays.json.new");
    if std::fs::write(&tmp, json.as_bytes()).is_ok() {
        let _ = std::fs::rename(&tmp, base.join(SHARED_RELAYS));
    }
}

/// Reads the cached public signed relay list from `base`, if one was saved by an existing profile.
pub fn load_shared_relay_list(base: &Path) -> Option<String> {
    let s = std::fs::read_to_string(base.join(SHARED_RELAYS)).ok()?;
    (!s.trim().is_empty()).then_some(s)
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProfileEntry {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub fingerprint: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ProfileView {
    pub id: String,
    pub name: String,
    pub fingerprint: String,
    pub active: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Registry {
    pub active: String,
    pub profiles: Vec<ProfileEntry>,
}

/// Validates a profile id so it can never escape `profiles/`.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Where a profile's `account.db` and `settings.json` live.
pub fn dir_of(base: &Path, id: &str) -> PathBuf {
    if id == DEFAULT_ID || !valid_id(id) { base.to_path_buf() } else { base.join("profiles").join(id) }
}

/// Picks an id for a newly added account (`"default"` if the base slot is free).
pub fn next_id(base: &Path, now_ms: i64) -> String {
    if !base.join("account.db").exists() {
        return DEFAULT_ID.to_string();
    }
    let mut r = [0u8; 4];
    OsRng.fill_bytes(&mut r);
    format!("p_{now_ms}_{}", hex::encode(r))
}

impl Registry {
    /// Loads `profiles.json` from `base`, bootstrapping `"default"` if a legacy `account.db` exists.
    pub fn load(base: &Path) -> Self {
        let mut reg: Self = std::fs::read(base.join(FILE))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();

        // Keep only entries whose account.db actually exists on disk.
        reg.profiles.retain(|p| valid_id(&p.id) && dir_of(base, &p.id).join("account.db").exists());

        // Ensure an existing legacy account in `base/account.db` is always represented.
        if base.join("account.db").exists() && !reg.profiles.iter().any(|p| p.id == DEFAULT_ID) {
            reg.profiles.insert(
                0,
                ProfileEntry { id: DEFAULT_ID.to_string(), name: String::new(), fingerprint: String::new() },
            );
        }

        if reg.active.is_empty() || !reg.profiles.iter().any(|p| p.id == reg.active) {
            reg.active = reg.profiles.first().map(|p| p.id.clone()).unwrap_or_else(|| DEFAULT_ID.to_string());
        }
        reg
    }

    pub fn save(&self, base: &Path) -> Result<(), String> {
        std::fs::create_dir_all(base).map_err(|e| format!("Could not create app folder: {e}"))?;
        let json = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        let tmp = base.join("profiles.json.new");
        std::fs::write(&tmp, json).map_err(|e| format!("Could not save profiles: {e}"))?;
        std::fs::rename(&tmp, base.join(FILE)).map_err(|e| format!("Could not save profiles: {e}"))
    }

    pub fn upsert(&mut self, id: &str, name: &str, fingerprint: &str) {
        if let Some(p) = self.profiles.iter_mut().find(|p| p.id == id) {
            p.name = name.to_string();
            p.fingerprint = fingerprint.to_string();
        } else {
            self.profiles.push(ProfileEntry {
                id: id.to_string(),
                name: name.to_string(),
                fingerprint: fingerprint.to_string(),
            });
        }
        self.active = id.to_string();
    }

    pub fn remove(&mut self, id: &str) {
        self.profiles.retain(|p| p.id != id);
        if self.active == id {
            self.active =
                self.profiles.first().map(|p| p.id.clone()).unwrap_or_else(|| DEFAULT_ID.to_string());
        }
    }

    pub fn views(&self, active_id: &str) -> Vec<ProfileView> {
        self.profiles
            .iter()
            .map(|p| ProfileView {
                id: p.id.clone(),
                name: p.name.clone(),
                fingerprint: p.fingerprint.clone(),
                active: p.id == active_id,
            })
            .collect()
    }
}

/// Deletes an account's local database, key, settings and cached files (and its folder, for a
/// profile subdirectory). The database goes first: if it can't be removed, its key is still there
/// and the account still opens.
pub fn wipe_dir(base: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("Unknown account.".into());
    }
    let dir = dir_of(base, id);
    let db = dir.join("account.db");
    if db.exists() {
        std::fs::remove_file(&db).map_err(|e| format!("Could not remove local account data: {e}"))?;
    }
    crate::vault::forget(&dir);
    for name in ["account.db-wal", "account.db-shm", "settings.json", "settings.json.new"] {
        let _ = std::fs::remove_file(dir.join(name));
    }
    for name in ["stickers", "video-out"] {
        let _ = std::fs::remove_dir_all(dir.join(name));
    }
    if id != DEFAULT_ID && dir.starts_with(base.join("profiles")) && dir.exists() {
        let _ = std::fs::remove_dir_all(&dir);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bootstraps_legacy_default_account_and_round_trips() {
        let dir = tempfile::tempdir().expect("dir");
        std::fs::write(dir.path().join("account.db"), b"db").expect("db");

        let mut reg = Registry::load(dir.path());
        assert_eq!(reg.active, DEFAULT_ID);
        assert_eq!(reg.profiles.len(), 1);
        assert_eq!(reg.profiles[0].id, DEFAULT_ID);

        reg.upsert(DEFAULT_ID, "Alice", "12345");
        reg.save(dir.path()).expect("save");
        let loaded = Registry::load(dir.path());
        assert_eq!(loaded.profiles[0].name, "Alice");
        assert_eq!(loaded.profiles[0].fingerprint, "12345");
    }

    #[test]
    fn adds_switches_and_removes_second_profile() {
        let dir = tempfile::tempdir().expect("dir");
        std::fs::write(dir.path().join("account.db"), b"db1").expect("db1");
        let id2 = next_id(dir.path(), 1000);
        assert_ne!(id2, DEFAULT_ID);
        let d2 = dir_of(dir.path(), &id2);
        std::fs::create_dir_all(&d2).expect("d2");
        std::fs::write(d2.join("account.db"), b"db2").expect("db2");

        let mut reg = Registry::load(dir.path());
        reg.upsert(DEFAULT_ID, "Alice", "AAA");
        reg.upsert(&id2, "Work", "BBB");
        reg.save(dir.path()).expect("save");

        let loaded = Registry::load(dir.path());
        assert_eq!(loaded.active, id2);
        assert_eq!(loaded.profiles.len(), 2);

        wipe_dir(dir.path(), &id2).expect("wipe");
        assert!(!d2.exists());
        let mut reg2 = Registry::load(dir.path());
        reg2.remove(&id2);
        reg2.save(dir.path()).expect("save2");
        assert_eq!(reg2.active, DEFAULT_ID);
        assert_eq!(reg2.profiles.len(), 1);
    }

    #[test]
    fn a_database_that_cannot_be_removed_keeps_its_key() {
        let dir = tempfile::tempdir().expect("dir");
        // A folder in the database's place: removing it as a file fails on every system.
        std::fs::create_dir(dir.path().join("account.db")).expect("db");
        std::fs::write(dir.path().join("db.key"), [7u8; 32]).expect("key");
        assert!(wipe_dir(dir.path(), DEFAULT_ID).is_err());
        assert!(dir.path().join("db.key").exists(), "the account still opens");
    }

    #[test]
    fn rejects_path_traversal_ids() {
        assert!(valid_id("default"));
        assert!(valid_id("p_123_abcd"));
        assert!(!valid_id("../evil"));
        assert!(!valid_id("a/b"));
        assert!(!valid_id(""));
    }

    #[test]
    fn shared_relay_list_round_trips() {
        let dir = tempfile::tempdir().expect("dir");
        assert!(load_shared_relay_list(dir.path()).is_none());
        save_shared_relay_list(dir.path(), "{\"seq\":1}");
        assert_eq!(load_shared_relay_list(dir.path()).as_deref(), Some("{\"seq\":1}"));
    }
}
