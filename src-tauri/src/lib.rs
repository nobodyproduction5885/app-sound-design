//! Native file boundary only. No DSP, network, microphone or arbitrary command runner.
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};

const JSON_LIMIT: usize = 96 * 1024 * 1024;
const WAV_LIMIT: usize = 32 * 1024 * 1024;
static SERIAL: AtomicU64 = AtomicU64::new(0);
type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }
fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
fn unique() -> String {
    format!("{}-{}-{}", std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos(),
        SERIAL.fetch_add(1, Ordering::Relaxed))
}
fn ordinary_ancestry(path: &Path) -> Result<()> {
    if !path.is_absolute() { return Err("PATH: Absolute local path required".into()); }
    for ancestor in path.ancestors() {
        let meta = match fs::symlink_metadata(ancestor) {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(err(e)),
        };
        if meta.file_type().is_symlink() { return Err("PATH: Linked paths refused".into()); }
        #[cfg(windows)] {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes() & 0x400 != 0 {
                return Err("PATH: Reparse-linked paths refused".into());
            }
        }
    }
    Ok(())
}
fn bounded_read(path: &Path, limit: usize) -> Result<Vec<u8>> {
    ordinary_ancestry(path)?;
    let mut file = File::open(path).map_err(err)?;
    let before = file.metadata().map_err(err)?;
    if !before.is_file() || before.len() > limit as u64 { return Err("LIMIT: Not a bounded ordinary file".into()); }
    let mut bytes = Vec::with_capacity(before.len() as usize);
    (&mut file).take(limit as u64 + 1).read_to_end(&mut bytes).map_err(err)?;
    let after = file.metadata().map_err(err)?;
    ordinary_ancestry(path)?;
    if bytes.len() > limit || bytes.len() as u64 != before.len()
        || before.len() != after.len() || before.modified().ok() != after.modified().ok() {
        return Err("CHANGED: File changed while reading".into());
    }
    Ok(bytes)
}
fn new_file(path: &Path, bytes: &[u8]) -> Result<()> {
    ordinary_ancestry(path)?;
    let mut file = OpenOptions::new().write(true).create_new(true).open(path).map_err(err)?;
    file.write_all(bytes).map_err(err)?;
    file.sync_all().map_err(err)
}
fn atomic_new(path: &Path, bytes: &[u8]) -> Result<()> {
    ordinary_ancestry(path)?;
    let parent = path.parent().ok_or("PATH: Missing parent")?;
    let temp = parent.join(format!(".sound-partial-{}", unique()));
    new_file(&temp, bytes)?;
    // A hard-link publication refuses an existing destination rather than replacing it.
    fs::hard_link(&temp, path).map_err(|e| format!("IO: Export not replaced ({e}); partial bytes retained at {}", temp.display()))?;
    fs::remove_file(&temp).map_err(err)
}
fn authorize(window: &WebviewWindow) -> Result<()> {
    if window.label() != "main" { return Err("PERMISSION: Main window only".into()); }
    let url = window.url().map_err(err)?;
    let local = (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (["http", "https"].contains(&url.scheme()) && url.host_str() == Some("tauri.localhost"));
    let dev = cfg!(debug_assertions) && url.scheme() == "http"
        && url.host_str() == Some("127.0.0.1") && url.port() == Some(3179);
    if !local && !dev { return Err("PERMISSION: Packaged or explicitly local development origin required".into()); }
    Ok(())
}
fn workspace_root(app: &tauri::AppHandle) -> Result<PathBuf> {
    let root = app.path().app_local_data_dir().map_err(err)?;
    ordinary_ancestry(&root)?;
    fs::create_dir_all(&root).map_err(err)?;
    ordinary_ancestry(&root)?;
    Ok(root)
}
#[derive(Serialize)]
struct Stored { json: Option<String>, digest: Option<String> }
#[derive(Serialize)]
struct Imported { name: String, data: String }
#[derive(Serialize)]
struct Saved { saved: bool }
fn read_workspace(root: &Path) -> Result<Stored> {
    let file = root.join("workspace.json");
    match fs::symlink_metadata(&file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Stored { json: None, digest: None }),
        Err(e) => return Err(err(e)),
        Ok(_) => (),
    }
    let bytes = bounded_read(&file, JSON_LIMIT)?;
    let hash = digest(&bytes);
    let text = String::from_utf8(bytes).map_err(err)?;
    Ok(Stored { json: Some(text), digest: Some(hash) })
}
#[tauri::command]
async fn load_workspace(app: tauri::AppHandle, window: WebviewWindow) -> Result<Stored> {
    authorize(&window)?;
    let root = workspace_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || read_workspace(&root)).await.map_err(err)?
}
// Existing authorized IPC uses this private write operation. Its directory
// comes from Tauri at runtime; synthetic unit tests supply disposable roots.
fn validate_workspace_json(json: &str) -> Result<()> {
    if json.len() > JSON_LIMIT { return Err("LIMIT: Workspace exceeds 96 MiB".into()); }
    let header: serde_json::Value = serde_json::from_str(json).map_err(err)?;
    if header.get("schema").and_then(|s| s.as_str()) != Some("nw.sound-workspace/v1") {
        return Err("SCHEMA: Expected Sound Design workspace".into());
    }
    Ok(())
}

fn write_workspace(root: &Path, json: &str, expected_digest: Option<&str>) -> Result<Saved> {
    let lock_path = root.join(".workspace-lock");
    let mut lock = OpenOptions::new().write(true).create_new(true).open(&lock_path)
        .map_err(|e| format!("BUSY: Workspace lock unavailable ({e}). Do not delete a lock without verifying its owner."))?;
    let token = unique();
    lock.write_all(token.as_bytes()).map_err(err)?;
    lock.sync_all().map_err(err)?;
    let result = (|| {
        let prior = read_workspace(root)?;
        if prior.digest.as_deref() != expected_digest {
            return Err("STALE: Workspace changed. Export your copy before reloading.".into());
        }
        if let (Some(old), Some(hash)) = (prior.json, prior.digest) {
            let revisions = root.join("revisions");
            ordinary_ancestry(&revisions)?;
            fs::create_dir_all(&revisions).map_err(err)?;
            let archive = revisions.join(format!("{hash}.json"));
            if archive.exists() {
                if digest(&bounded_read(&archive, JSON_LIMIT)?) != hash {
                    return Err("INTEGRITY: Retained revision changed".into());
                }
            } else { atomic_new(&archive, old.as_bytes())?; }
        }
        let temp = root.join(format!(".workspace-next-{}", unique()));
        new_file(&temp, json.as_bytes())?;
        fs::rename(&temp, root.join("workspace.json")).map_err(err)?;
        Ok(Saved { saved: true })
    })();
    drop(lock);
    if bounded_read(&lock_path, 4096)? == token.as_bytes() {
        fs::remove_file(lock_path).map_err(err)?;
    }
    result
}
#[tauri::command]
async fn save_workspace(app: tauri::AppHandle, window: WebviewWindow, json: String, expected_digest: Option<String>) -> Result<Saved> {
    authorize(&window)?;
    validate_workspace_json(&json)?;
    let root = workspace_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        write_workspace(&root, &json, expected_digest.as_deref())
    }).await.map_err(err)?
}

#[tauri::command]
async fn import_file(window: WebviewWindow, kind: String) -> Result<Option<Imported>> {
    authorize(&window)?;
    if !["workspace", "wav"].contains(&kind.as_str()) { return Err("ARGUMENT: Unsupported file purpose".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let ext = if kind == "wav" { "wav" } else { "json" };
        let chosen = rfd::FileDialog::new().set_title("Choose a Sound Design source")
            .add_filter("Supported file", &[ext]).pick_file();
        let Some(file) = chosen else { return Ok(None); };
        let bytes = bounded_read(&file, if kind == "wav" { WAV_LIMIT } else { JSON_LIMIT })?;
        let name = file.file_name().and_then(|s| s.to_str()).ok_or("PATH: Invalid UTF-8 filename")?.to_string();
        Ok(Some(Imported { name, data: STANDARD.encode(bytes) }))
    }).await.map_err(err)?
}
#[tauri::command]
async fn export_file(window: WebviewWindow, name: String, data: String) -> Result<Saved> {
    authorize(&window)?;
    if name.len() > 150 || name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        || ![".wav", ".json", ".zip"].iter().any(|x| name.ends_with(x)) || data.len() > JSON_LIMIT.div_ceil(3) * 4 {
        return Err("ARGUMENT: Invalid filename or oversized export".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = STANDARD.decode(data).map_err(err)?;
        if bytes.len() > JSON_LIMIT { return Err("LIMIT: Export exceeds size budget".into()); }
        let chosen = rfd::FileDialog::new().set_title("Export to a new file (existing files are not replaced)").set_file_name(&name).save_file();
        let Some(file) = chosen else { return Ok(Saved { saved: false }); };
        atomic_new(&file, &bytes)?;
        Ok(Saved { saved: true })
    }).await.map_err(err)?
}
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_workspace, save_workspace, import_file, export_file])
        .run(tauri::generate_context!())
        .expect("Sound Design native application failed");
}

#[cfg(test)]
mod native_boundary_tests {
    use super::*;

    // Disposable, exact-owned test data. Retain it on failure for diagnosis.
    fn in_temp_dir(f: impl FnOnce(&Path)) {
        let root = std::env::temp_dir().join(format!("nw-sound-native-test-{}", unique()));
        fs::create_dir(&root).expect("create new owned native-test directory");
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| f(&root)));
        if outcome.is_ok() {
            fs::remove_dir_all(&root).expect("clean completed owned native-test directory");
        } else {
            eprintln!("Failed native-test fixture retained: {}", root.display());
        }
        if let Err(payload) = outcome {
            std::panic::resume_unwind(payload);
        }
    }

    #[test]
    fn relative_paths_are_refused_without_filesystem_access() {
        assert!(ordinary_ancestry(Path::new("relative/path")).is_err());
    }

    #[test]
    fn bounded_read_preserves_bytes_and_rejects_overlimit_inputs() {
        in_temp_dir(|root| {
            let source = root.join("source.wav");
            fs::write(&source, b"sample").expect("write synthetic file");
            assert_eq!(bounded_read(&source, 6).unwrap(), b"sample");
            assert!(bounded_read(&source, 5).is_err());
            assert_eq!(fs::read(&source).unwrap(), b"sample");
        });
    }

    #[test]
    fn atomic_new_refuses_existing_destination_without_overwriting_it() {
        in_temp_dir(|root| {
            let target = root.join("export.wav");
            atomic_new(&target, b"original").expect("publish first synthetic export");
            assert_eq!(fs::read(&target).unwrap(), b"original");
            assert!(atomic_new(&target, b"replacement").is_err());
            assert_eq!(fs::read(&target).unwrap(), b"original");
        });
    }

    #[test]
    fn workspace_read_returns_none_then_original_bytes_and_sha256() {
        in_temp_dir(|root| {
            let empty = read_workspace(root).expect("read missing workspace");
            assert!(empty.json.is_none() && empty.digest.is_none());
            let bytes = b"{\"schema\":\"test-only\"}";
            fs::write(root.join("workspace.json"), bytes).unwrap();
            let saved = read_workspace(root).expect("read ordinary workspace bytes");
            assert_eq!(saved.json.as_deref(), Some("{\"schema\":\"test-only\"}"));
            let expected_digest = digest(bytes);
            assert_eq!(saved.digest.as_deref(), Some(expected_digest.as_str()));
        });
    }

    #[test]
    fn workspace_json_header_rejects_invalid_schema_without_file_io() {
        assert!(validate_workspace_json(r#"{"schema":"nw.sound-workspace/v1"}"#).is_ok());
        let error = validate_workspace_json(r#"{"schema":"other"}"#).err().expect("invalid schema");
        assert!(error.starts_with("SCHEMA:"), "{error}");
        assert!(validate_workspace_json("not-json").is_err());
    }

    #[test]
    fn initial_workspace_commit_writes_exact_bytes_and_releases_lock() {
        in_temp_dir(|root| {
            let first = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":0}}"#;
            assert!(write_workspace(root, first, None).unwrap().saved);
            let stored = read_workspace(root).unwrap();
            assert_eq!(stored.json.as_deref(), Some(first));
            let hash = digest(first.as_bytes());
            assert_eq!(stored.digest.as_deref(), Some(hash.as_str()));
            assert!(!root.join(".workspace-lock").exists());
        });
    }

    #[test]
    fn second_workspace_commit_archives_exact_original_revision() {
        in_temp_dir(|root| {
            let first = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":0}}"#;
            let second = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":1}}"#;
            write_workspace(root, first, None).unwrap();
            let old_hash = digest(first.as_bytes());
            assert!(write_workspace(root, second, Some(&old_hash)).unwrap().saved);
            assert_eq!(read_workspace(root).unwrap().json.as_deref(), Some(second));
            let archive = root.join("revisions").join(format!("{old_hash}.json"));
            assert_eq!(fs::read(archive).unwrap().as_slice(), first.as_bytes());
            assert!(!root.join(".workspace-lock").exists());
        });
    }

    #[test]
    fn stale_writer_refused_without_overwriting_winning_workspace() {
        in_temp_dir(|root| {
            let first = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":0}}"#;
            let winner = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":1}}"#;
            let rejected = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":2}}"#;
            write_workspace(root, first, None).unwrap();
            let stale = digest(first.as_bytes());
            write_workspace(root, winner, Some(&stale)).unwrap();
            let error = write_workspace(root, rejected, Some(&stale)).err().expect("stale save refusal");
            assert!(error.starts_with("STALE:"), "{error}");
            assert_eq!(fs::read(root.join("workspace.json")).unwrap().as_slice(), winner.as_bytes());
            assert!(!root.join(".workspace-lock").exists());
        });
    }

    #[test]
    fn another_owners_lock_is_preserved_without_any_write() {
        in_temp_dir(|root| {
            let first = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":0}}"#;
            let second = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":1}}"#;
            write_workspace(root, first, None).unwrap();
            let lock_path = root.join(".workspace-lock");
            let unknown_owner = b"synthetic-other-owner";
            fs::write(&lock_path, unknown_owner).unwrap();
            let hash = digest(first.as_bytes());
            let error = write_workspace(root, second, Some(&hash)).err().expect("lock refusal");
            assert!(error.starts_with("BUSY:"), "{error}");
            assert_eq!(fs::read(&lock_path).unwrap().as_slice(), &unknown_owner[..]);
            assert_eq!(fs::read(root.join("workspace.json")).unwrap().as_slice(), first.as_bytes());
        });
    }

    #[test]
    fn tampered_revision_archive_blocks_save_without_replacing_files() {
        in_temp_dir(|root| {
            let first = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":0}}"#;
            let second = r#"{"schema":"nw.sound-workspace/v1","project":{"revision":1}}"#;
            write_workspace(root, first, None).unwrap();
            let hash = digest(first.as_bytes());
            let revisions = root.join("revisions");
            fs::create_dir_all(&revisions).unwrap();
            let archive = revisions.join(format!("{hash}.json"));
            fs::write(&archive, b"tampered-synthetic-archive").unwrap();
            let error = write_workspace(root, second, Some(&hash)).err().expect("archive refusal");
            assert!(error.starts_with("INTEGRITY:"), "{error}");
            assert_eq!(fs::read(root.join("workspace.json")).unwrap().as_slice(), first.as_bytes());
            assert_eq!(fs::read(archive).unwrap().as_slice(), &b"tampered-synthetic-archive"[..]);
            assert!(!root.join(".workspace-lock").exists());
        });
    }

}
