//! KStudio Model Lab core: model manifest, downloads, ONNX Runtime sessions,
//! one runner per job, structured event logging and live progress.
//!
//! Nothing here depends on the UI. The Tauri shell and the headless bench
//! binary both call into this crate, so a model that works in the bench
//! works in the window.

pub mod download;
pub mod engine;
pub mod imgutil;
pub mod jobs;
pub mod log;
pub mod manifest;
pub mod sys;

pub use manifest::{FileSpec, Job, Manifest, ModelEntry};
