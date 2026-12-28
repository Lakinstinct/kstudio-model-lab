//! Monarch-style structured event log.
//!
//! One event per line, one JSON object per line, always timestamped, always
//! carrying an error code. The same line goes to the log file and to the UI
//! panel, so the panel and the file can never disagree.

use chrono::{Local, SecondsFormat};
use serde_json::{json, Map, Value};
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// Error codes are stable and searchable: PREFIX-SEVERITYNNN.
/// DWN download, MDL model load, RUN inference, POST postprocess, IO file work.
pub const OK: &str = "OK-000";

#[derive(Clone)]
pub struct Logger {
    inner: Arc<Inner>,
}

struct Inner {
    file: Mutex<Option<File>>,
    path: Mutex<Option<PathBuf>>,
    sink: Mutex<Option<Arc<dyn Fn(Value) + Send + Sync>>>,
}

impl Logger {
    pub fn new(path: Option<PathBuf>) -> Logger {
        let file = path.as_ref().and_then(|p| {
            if let Some(dir) = p.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            OpenOptions::new().create(true).append(true).open(p).ok()
        });
        Logger {
            inner: Arc::new(Inner {
                file: Mutex::new(file),
                path: Mutex::new(path),
                sink: Mutex::new(None),
            }),
        }
    }

    pub fn path(&self) -> Option<PathBuf> {
        self.inner.path.lock().ok().and_then(|p| p.clone())
    }

    pub fn with_sink(self, sink: Arc<dyn Fn(Value) + Send + Sync>) -> Logger {
        if let Ok(mut s) = self.inner.sink.lock() {
            *s = Some(sink);
        }
        self
    }

    /// Write one event. `fields` must be a JSON object; it is merged at the top level.
    pub fn event(&self, level: &str, evt: &str, code: &str, fields: Value) {
        let ts = Local::now().to_rfc3339_opts(SecondsFormat::Millis, false);
        let mut obj = Map::new();
        obj.insert("ts".into(), Value::String(ts));
        obj.insert("lvl".into(), Value::String(level.to_string()));
        obj.insert("evt".into(), Value::String(evt.to_string()));
        obj.insert("code".into(), Value::String(code.to_string()));
        if let Value::Object(m) = fields {
            for (k, v) in m {
                obj.insert(k, v);
            }
        }
        let line = Value::Object(obj);
        if let Ok(mut f) = self.inner.file.lock() {
            if let Some(file) = f.as_mut() {
                let _ = writeln!(file, "{}", line);
                let _ = file.flush();
            }
        }
        if let Ok(s) = self.inner.sink.lock() {
            if let Some(cb) = s.as_ref() {
                cb(line);
            }
        }
    }

    pub fn info(&self, evt: &str, code: &str, fields: Value) {
        self.event("info", evt, code, fields);
    }

    pub fn warn(&self, evt: &str, code: &str, fields: Value) {
        self.event("warn", evt, code, fields);
    }

    pub fn error(&self, evt: &str, code: &str, fields: Value) {
        self.event("error", evt, code, fields);
    }
}

/// Helper so callers can build `fields` tersely.
pub fn fields(pairs: &[(&str, Value)]) -> Value {
    let mut m = Map::new();
    for (k, v) in pairs {
        m.insert((*k).to_string(), v.clone());
    }
    Value::Object(m)
}

pub fn jstr(s: &str) -> Value {
    Value::String(s.to_string())
}

pub fn jnum(n: u64) -> Value {
    json!(n)
}

/// Default log location next to the app data dir.
pub fn default_log_path(base: &Path) -> PathBuf {
    base.join("logs").join("model-lab.log")
}
