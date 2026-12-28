//! ONNX Runtime sessions, one per model, CPU execution provider only.
//!
//! Each runner owns its session: it is created when a run starts and dropped
//! when the run ends, which releases the model's memory before the next model
//! loads. A model that fails to load returns a code and a reason; it never
//! takes the process down.

use ort::session::builder::GraphOptimizationLevel;
use ort::session::Session;
use ort::value::Tensor;
use std::path::Path;

pub struct Engine {
    env: ort::environment::Environment,
    pub threads: usize,
}

impl Engine {
    pub fn new(threads: usize) -> Result<Engine, String> {
        #[cfg(target_os = "linux")]
        let builder = {
            let path = std::env::var("ORT_DYLIB_PATH")
                .unwrap_or_else(|_| "/usr/lib/libonnxruntime.so".to_string());
            ort::init_from(&path).map_err(|e| format!("E-MDL-110 onnxruntime load {path}: {e}"))?
        };
        #[cfg(not(target_os = "linux"))]
        let builder = ort::init();
        let env = builder
            .with_name("kstudio-model-lab")
            .build()
            .map_err(|e| format!("E-MDL-101 onnxruntime init: {e}"))?;
        Ok(Engine { env, threads })
    }

    pub fn load(&self, path: &Path) -> Result<Session, String> {
        if !path.is_file() {
            return Err(format!("E-MDL-102 model file missing: {}", path.display()));
        }
        Session::builder(&self.env)
            .map_err(|e| format!("E-MDL-103 builder: {e}"))?
            .with_optimization_level(GraphOptimizationLevel::Level3)
            .map_err(|e| format!("E-MDL-104 optimizations: {e}"))?
            .with_intra_threads(self.threads)
            .map_err(|e| format!("E-MDL-105 threads: {e}"))?
            .commit_from_file(path)
            .map_err(|e| format!("E-MDL-106 load {}: {e}", path.display()))
    }

    pub fn input_name(&self, s: &Session, idx: usize) -> String {
        s.inputs().get(idx).map(|o| o.name().to_string()).unwrap_or_default()
    }
}

pub fn tensor(shape: [i64; 4], data: Vec<f32>) -> Result<Tensor<f32>, String> {
    Tensor::from_array((shape, data)).map_err(|e| format!("E-RUN-203 tensor: {e}"))
}

pub fn tensor3(shape: [i64; 3], data: Vec<f32>) -> Result<Tensor<f32>, String> {
    Tensor::from_array((shape, data)).map_err(|e| format!("E-RUN-204 tensor: {e}"))
}

/// One named input, dispatched on the name the model actually declares.
pub fn run_named<'s>(
    session: &'s mut Session,
    name: &str,
    t: Tensor<f32>,
) -> Result<ort::session::SessionOutputs<'s>, String> {
    let r = match name {
        "input" => session.run(ort::inputs! {"input" => t}),
        "input.1" => session.run(ort::inputs! {"input.1" => t}),
        "pixel_values" => session.run(ort::inputs! {"pixel_values" => t}),
        "images" => session.run(ort::inputs! {"images" => t}),
        "x" => session.run(ort::inputs! {"x" => t}),
        "input_image" => session.run(ort::inputs! {"input_image" => t}),
        "rgb_matting" => session.run(ort::inputs! {"rgb_matting" => t}),
        "image" => session.run(ort::inputs! {"image" => t}),
        "images" => session.run(ort::inputs! {"images" => t}),
        other => return Err(format!("E-RUN-205 unsupported input name '{other}'")),
    };
    r.map_err(|e| format!("E-RUN-206 inference: {e}"))
}

pub fn run_pair<'s>(
    session: &'s mut Session,
    a: Tensor<f32>,
    b: Tensor<f32>,
) -> Result<ort::session::SessionOutputs<'s>, String> {
    let names: Vec<String> = session.inputs().iter().map(|o| o.name().to_string()).collect();
    let joined = names.join("+");
    let r = match joined.as_str() {
        "image+mask" => session.run(ort::inputs! {"image" => a, "mask" => b}),
        "images+masks" => session.run(ort::inputs! {"images" => a, "masks" => b}),
        "input+mask" => session.run(ort::inputs! {"input" => a, "mask" => b}),
        "rgb_depth+rgb_matting" => session.run(ort::inputs! {"rgb_depth" => a, "rgb_matting" => b}),
        other => return Err(format!("E-RUN-207 unsupported input pair '{other}'")),
    };
    r.map_err(|e| format!("E-RUN-208 inference: {e}"))
}

/// withoutBG's coarse stage: six named inputs, one pass.
pub fn run_withoutbg<'s>(
    session: &'s mut Session,
    depth: Tensor<f32>,
    matte: Tensor<f32>,
    f0: Tensor<f32>,
    f1: Tensor<f32>,
    f2: Tensor<f32>,
    f3: Tensor<f32>,
) -> Result<ort::session::SessionOutputs<'s>, String> {
    session
        .run(ort::inputs! {
            "rgb_depth" => depth,
            "rgb_matting" => matte,
            "f0" => f0, "f1" => f1, "f2" => f2, "f3" => f3
        })
        .map_err(|e| format!("E-RUN-213 inference: {e}"))
}

/// Named output as (shape, data) so it can be fed straight into the next stage.
pub fn output_named(
    outputs: &ort::session::SessionOutputs<'_>,
    name: &str,
) -> Result<(Vec<i64>, Vec<f32>), String> {
    let v = outputs
        .get(name)
        .ok_or_else(|| format!("E-RUN-214 output '{name}' missing"))?;
    let (shape, data) = v
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("E-RUN-215 output '{name}' not f32: {e}"))?;
    let dims: Vec<i64> = shape.as_ref().to_vec();
    Ok((dims, data.to_vec()))
}

/// First output as f32, whatever the model calls it.
pub fn first_f32(outputs: &ort::session::SessionOutputs<'_>) -> Result<Vec<f32>, String> {
    let v = outputs.iter().next().ok_or("E-RUN-209 model produced no output")?;
    let (_shape, data) = v
        .1
        .try_extract_tensor::<f32>()
        .map_err(|e| format!("E-RUN-210 output is not f32: {e}"))?;
    Ok(data.to_vec())
}

/// Output by index, f32.
pub fn output_f32(outputs: &ort::session::SessionOutputs<'_>, idx: usize) -> Result<Vec<f32>, String> {
    let mut it = outputs.iter();
    let mut i = 0;
    loop {
        match it.next() {
            Some((_, v)) if i == idx => {
                let (_s, d) = v
                    .try_extract_tensor::<f32>()
                    .map_err(|e| format!("E-RUN-211 output {idx} not f32: {e}"))?;
                return Ok(d.to_vec());
            }
            Some(_) => i += 1,
            None => return Err(format!("E-RUN-212 output index {idx} missing")),
        }
    }
}
