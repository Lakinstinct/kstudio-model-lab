use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Job {
    BgRemoval,
    Matting,
    Upscale,
    FaceCrop,
    Color,
    Cleanup,
    Vectorize,
    Ocr,
}

impl Job {
    pub const ALL: [Job; 8] = [
        Job::BgRemoval,
        Job::Matting,
        Job::Upscale,
        Job::FaceCrop,
        Job::Color,
        Job::Cleanup,
        Job::Vectorize,
        Job::Ocr,
    ];

    pub fn id(self) -> &'static str {
        match self {
            Job::BgRemoval => "bg_removal",
            Job::Matting => "matting",
            Job::Upscale => "upscale",
            Job::FaceCrop => "face_crop",
            Job::Color => "color",
            Job::Cleanup => "cleanup",
            Job::Vectorize => "vectorize",
            Job::Ocr => "ocr",
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            Job::BgRemoval => "Background removal",
            Job::Matting => "Matting",
            Job::Upscale => "Upscale",
            Job::FaceCrop => "Face crop",
            Job::Color => "Colour",
            Job::Cleanup => "Cleanup",
            Job::Vectorize => "Vectorize",
            Job::Ocr => "OCR",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct FileSpec {
    pub name: String,
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ModelEntry {
    pub id: String,
    pub job: Job,
    pub name: String,
    /// Runner selector. See jobs::run for the list.
    pub kind: String,
    pub licence: String,
    pub params: String,
    pub size_note: String,
    pub cpu_note: String,
    pub notes: String,
    /// open | non_commercial | gated | paid | too_heavy | runner_pending
    #[serde(default)]
    pub needs: String,
    #[serde(default)]
    pub needs_note: String,
    #[serde(default)]
    pub price: String,
    #[serde(default)]
    pub permission: String,
    /// Working size override for the matte runners (RMBG runs at 1024).
    #[serde(default)]
    pub input_size: Option<u32>,
    #[serde(default)]
    pub test_only: bool,
    #[serde(default)]
    pub files: Vec<FileSpec>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Manifest {
    pub version: u32,
    pub models: Vec<ModelEntry>,
}

impl Manifest {
    pub fn embedded() -> Manifest {
        serde_json::from_str(include_str!("../../models/manifest.json"))
            .expect("models/manifest.json is embedded at build time and must be valid")
    }

    pub fn by_job(&self, job: Job) -> Vec<&ModelEntry> {
        self.models.iter().filter(|m| m.job == job).collect()
    }

    pub fn get(&self, id: &str) -> Option<&ModelEntry> {
        self.models.iter().find(|m| m.id == id)
    }

    /// Total bytes the manifest needs on disk for one job.
    pub fn job_bytes(&self, job: Job) -> u64 {
        self.by_job(job).iter().flat_map(|m| m.files.iter()).map(|f| f.size).sum()
    }
}
