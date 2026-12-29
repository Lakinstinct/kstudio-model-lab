# Native inference for the desktop build

The web lab runs every model inside a browser tab, which is why this sandbox stopped at a
105 second cap on two cores and 2 GB of RAM. The desktop build is not bound by that: it can use the
machine's real memory and a native runtime. This file is the design, with what is measured and what
is not.

## Runtime

- **CPU path:** ONNX Runtime through the `ort` crate, one session per model, `intra_threads` set to
  the physical core count.
- **GPU path:** the same sessions built with the DirectML execution provider on Windows. If the
  adapter cannot take the graph (missing operator coverage, or not enough VRAM), the session falls
  back to CPU and says so in the log rather than failing the run.
- **No browser tab.** The frontend asks the Rust side for a run; Rust owns the session, the weights
  and the memory.

## Memory rules the app follows

1. **Weights are streamed, not slurped.** A 1 GB graph is memory-mapped and the run starts; the
   whole file is never held twice (once on disk, once in a JS buffer).
2. **One session resident at a time.** A model is unloaded after its run unless it is pinned in
   Settings; the cache keeps the file on disk, not the session in memory.
3. **A model that does not fit is refused before it starts**, with the number it wanted and the
   number available, the same way `canRun` refuses a licence today.
4. **Peak RAM is reported per run** in the log line, so the table below can be replaced with
   measured numbers instead of estimates.

## Per model

| Model | Disk | Peak RAM | Device on a UHD 620 / 8 GB laptop |
| --- | --- | --- | --- |
| MediaPipe Selfie Segmenter | 244 KB | 240 MB measured in a browser tab | CPU, comfortable |
| MODNet q8 | 6.6 MB | 478 MB measured in a browser tab | CPU, comfortable |
| MODNet FP32 | 25.9 MB | 507 MB measured in a browser tab | CPU, comfortable |
| U2Net human | 176 MB | not measured | CPU, slow but fits |
| U2Net full | 176 MB | not measured | CPU, slow but fits |
| Silueta | 168 MB | not measured | CPU, slow but fits |
| ISNet general | 44 MB | not measured | CPU, fits |
| BiRefNet lite | 114.5 MB | not measured | CPU only; 1024 input makes it slow on the iGPU |
| BiRefNet portrait | 489 MB | not measured | 8 GB is tight; 16 GB preferred |
| BiRefNet general | 467 MB | not measured | 8 GB is tight; 16 GB preferred |
| BEN2 | 222.9 MB | not measured | CPU, fits |
| RMBG 1.4 | 44.4 MB | not measured | CPU, fits |
| RMBG 2.0 | 349 MB | not measured | needs the depth tensor too; 16 GB preferred |
| withoutBG open | 104 MB + 350 MB | not measured | two graphs resident; 16 GB preferred |
| withoutBG BiRefNet | 1.04 GB | not measured | 16 GB and ideally a discrete GPU |
| BiRefNet toonout | 492 MB | not measured | 16 GB preferred |

## His laptop

Dell Latitude 5490, i5-8250U (4 cores, 8 threads), 8 GB, Intel UHD 620, no discrete GPU.
Usable today: MediaPipe, MODNet q8, MODNet FP32, ISNet, RMBG 1.4, BEN2, U2Net family and Silueta,
all on CPU. Tight but possible: BiRefNet lite. Needs 16 GB or a discrete GPU: BiRefNet portrait,
BiRefNet general, RMBG 2.0, withoutBG open, withoutBG BiRefNet, toonout.

## Status

Not built yet. The manifest now carries disk size and the measured peak for the three models that
ran, and every other row says "peak RAM not measured" rather than a guess. Wiring `ort` with the
DirectML provider and the unload policy is the next work item; it needs a Rust build on the runner
to prove, and it has not been started.
