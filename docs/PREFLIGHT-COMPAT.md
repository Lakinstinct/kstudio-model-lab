# What we took from ai-file-sorter's compatibility check

Reference: `hyperfield/ai-file-sorter` (C++/Qt). Read: `app/lib/BackendHardwareProbe.cpp`,
`app/lib/WindowsCudaProbe.cpp`, `app/lib/MacMetalProbe.mm`, `app/lib/BackendHardwarePolicy.cpp`,
`app/lib/SuitabilityBenchmarkResults.cpp`, `app/include/SuitabilityBenchmarkResults.hpp`, `TESTS.md`.

## What their mechanisms do

| Mechanism | Where | What it does |
| --- | --- | --- |
| Backend probe before install | `BackendHardwareProbe.cpp` | Loads `vulkan-1.dll` / `libvulkan` and enumerates physical devices, checks CUDA through `WindowsCudaProbe`, Metal through `MacMetalProbe`. Advice is available before any runtime pack is installed. |
| Hardware policy | `BackendHardwarePolicy.cpp` | Turns the probe result plus CPU thread count into which pack to install and which device to run on. |
| Suitability benchmark | `SuitabilityBenchmarkResults.{hpp,cpp}` | One timed run per (model, backend, visual) pair, with separate seconds for categorization, document and image, a success flag per kind, and a `tested_at` stamp. |
| Merge, not append | `merge_result` | A new measurement replaces the pair it belongs to and leaves every other pair alone. |
| Retry only the failures | `failed_pairs` | The failed pairs are the retry list, so a retry does not rerun what already passed. |
| Named fallback | `GpuLowMemoryFallbackToCpu` | When VRAM cannot be read or is too low, the status says so by name instead of hanging or guessing. |

## What we adopted

1. **A backend probe that names its reason.** `assets/bench.js: probeBackends()`. It asks WebGPU for an
   adapter, reads the adapter name and `limits.maxBufferSize`, and returns a named status:
   `GpuOk`, `GpuLowMemoryFallbackToCpu`, `GpuSoftwareAdapterFallbackToCpu`, `GpuNoAdapterFallbackToCpu`,
   `GpuAbsentFallbackToCpu`, `GpuProbeFailedFallbackToCpu`. Browsers do not expose VRAM, so the limit we
   can actually read is the buffer size, and the code says exactly that.
2. **A measured run per model, not an estimate.** `assets/app.js: measureModel()`. It loads a real
   photo (2000x2500 portrait, 2000x1125 landscape), runs the model for real, and records the wall time,
   the working resolution the model actually used, the backend, and a JS heap peak.
3. **A tier that names the number that earned it.** `assets/bench.js: TIERS / tierOf()`. optimal under
   4 s, acceptable under 12 s, slow above, all at 2000x2500, and the row prints the number and the
   rule: "42375 ms is over 12 s at 2000x2500".
4. **Results kept per machine.** `localStorage` key `ksl-bench-v1`, keyed by a fingerprint of cores,
   memory and GPU name. A second launch shows the stored result instead of measuring again.
5. **Merge per pair, retry per model.** `mergeResult()` replaces the (model, backend) pair and leaves
   the rest; every measured row has its own re-run button, and there is a retry list for the failures.
6. **The benchmark runs from preflight, before any model is used**, and the recommendation is computed
   from those measurements where they exist, falling back to the row's own numbers where they do not.

## What we did not take

- **Their C++ and Qt.** The mechanisms port; the code does not. Ours is JS in the page and Rust in the
  core, so nothing was copied across.
- **A separate installer for runtime packs.** They install backend packs per device. We ship one Inno
  installer and download weights on first use, so there is no pack to choose.
- **Their GPU enumeration.** Vulkan, CUDA and Metal do not exist as page APIs. The native side can probe
  them, and that is the desktop GPU work still open; in the page the honest answer is the WebGPU
  adapter probe above.
- **Blocking the app until the benchmark finishes.** A full benchmark is minutes of work. It runs from
  preflight on demand, and its results persist, which is the same outcome without a launch that hangs.

## Where ours differs by design

- **Peak memory** comes from the process working set in the Rust core (real RSS) and from the JS heap in
  the page (a proxy, labelled as such). We never call a proxy a measurement of the machine.
- **Working resolution is a first-class field**, because a model that quietly downsizes to 256 px is
  fast and useless; MODNet q8 measures 42,375 ms at a 256 px working size on the 2000x2500 photo, and
  the row says so.
