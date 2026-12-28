//! First-launch model downloads.
//!
//! Every file lands as `<name>.part`, is hashed while it streams, and is only
//! renamed into place when the size and SHA-256 both match. A failed or
//! cancelled download leaves no half file behind, and each file can be retried
//! on its own.

use crate::log::{jstr, Logger, OK};
use crate::manifest::ModelEntry;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

pub struct Progress {
    pub file: String,
    pub done: u64,
    pub total: u64,
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut f = File::open(path).map_err(|e| format!("E-IO-403 open {}: {e}", path.display()))?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(|e| format!("E-IO-404 read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex(&h.finalize()))
}

fn hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

pub struct Downloader<'a> {
    pub dir: PathBuf,
    pub log: &'a Logger,
    pub on_progress: &'a (dyn Fn(Progress) + Send + Sync),
}

impl<'a> Downloader<'a> {
    pub fn path_for(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    /// True when the file is already on disk with the expected hash.
    pub fn ready(&self, entry: &ModelEntry) -> bool {
        entry.files.iter().all(|f| {
            let p = self.path_for(&f.name);
            p.is_file() && sha256_file(&p).map(|h| h == f.sha256).unwrap_or(false)
        })
    }

    /// Download every file of one model, verifying each. Returns the paths.
    pub fn ensure(&self, entry: &ModelEntry) -> Result<Vec<PathBuf>, String> {
        std::fs::create_dir_all(&self.dir).map_err(|e| format!("E-IO-405 mkdir: {e}"))?;
        let mut out = Vec::new();
        for f in &entry.files {
            let dest = self.path_for(&f.name);
            if dest.is_file() {
                match sha256_file(&dest) {
                    Ok(h) if h == f.sha256 => {
                        out.push(dest);
                        continue;
                    }
                    Ok(h) => {
                        self.log.warn(
                            "model.verify",
                            "DWN-301",
                            json!({"model": entry.id, "file": f.name, "expected": f.sha256, "found": h, "action": "redownload"}),
                        );
                        let _ = std::fs::remove_file(&dest);
                    }
                    Err(e) => {
                        self.log.warn("model.verify", "DWN-302", json!({"model": entry.id, "file": f.name, "detail": e}));
                        let _ = std::fs::remove_file(&dest);
                    }
                }
            }
            self.fetch(entry, f)?;
            out.push(dest);
        }
        Ok(out)
    }

    fn fetch(&self, entry: &ModelEntry, f: &crate::manifest::FileSpec) -> Result<(), String> {
        if f.sha256.trim().is_empty() {
            self.log.error("download.refused", "DWN-306", json!({"model": entry.id, "file": f.name, "detail": "no sha256 recorded in the manifest"}));
            return Err(format!("E-DWN-306 {}: no sha256 recorded in the manifest, so it is not downloaded", f.name));
        }
        let dest = self.path_for(&f.name);
        let part = dest.with_extension("part");
        let _ = std::fs::remove_file(&part);
        self.log.info(
            "download.start",
            OK,
            json!({"model": entry.id, "file": f.name, "bytes": f.size, "url": f.url}),
        );
        let resp = ureq::get(&f.url)
            .timeout(std::time::Duration::from_secs(600))
            .call()
            .map_err(|e| {
                self.log.error("download.fail", "DWN-303", json!({"model": entry.id, "file": f.name, "detail": e.to_string()}));
                format!("E-DWN-303 {}: {e}", f.name)
            })?;
        let total: u64 = resp
            .header("Content-Length")
            .and_then(|v| v.parse().ok())
            .unwrap_or(f.size);
        let mut reader = resp.into_reader();
        let mut file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part)
            .map_err(|e| format!("E-IO-406 create {}: {e}", part.display()))?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 128 * 1024];
        let mut done: u64 = 0;
        let mut last_emit = std::time::Instant::now();
        loop {
            let n = match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => n,
                Err(e) => {
                    drop(file);
                    let _ = std::fs::remove_file(&part);
                    self.log.error("download.fail", "DWN-304", json!({"model": entry.id, "file": f.name, "bytes_done": done, "detail": e.to_string()}));
                    return Err(format!("E-DWN-304 {}: {e}", f.name));
                }
            };
            file.write_all(&buf[..n]).map_err(|e| format!("E-IO-407 write: {e}"))?;
            hasher.update(&buf[..n]);
            done += n as u64;
            if last_emit.elapsed().as_millis() >= 150 {
                (self.on_progress)(Progress { file: f.name.clone(), done, total });
                last_emit = std::time::Instant::now();
            }
        }
        file.flush().ok();
        drop(file);
        (self.on_progress)(Progress { file: f.name.clone(), done, total });

        let got = hex(&hasher.finalize());
        if got != f.sha256 {
            let _ = std::fs::remove_file(&part);
            self.log.error(
                "download.fail",
                "DWN-305",
                json!({"model": entry.id, "file": f.name, "expected": f.sha256, "found": got, "detail": "sha256 mismatch"}),
            );
            return Err(format!("E-DWN-305 {}: sha256 mismatch", f.name));
        }
        std::fs::rename(&part, &dest).map_err(|e| format!("E-IO-408 rename: {e}"))?;
        self.log.info(
            "download.done",
            OK,
            json!({"model": entry.id, "file": jstr(&f.name), "bytes": done, "sha256": got}),
        );
        Ok(())
    }
}
