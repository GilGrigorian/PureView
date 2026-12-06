# PureView 0.4.0 performance

PureView 0.4.0 revealed visible Strict images **2.6× faster** at the median on the cold-byte 100-image WASM page and **5.9× faster** with two competing tabs. The first uncached Strict image still took seconds. Across the full and short WASM runs, that cold scan improved from 2,834 to 2,467 ms in one run and went from 2,908 to 3,268 ms in the other.

## Workload and measurement

The baseline was the production bundle and source at `ce9ba10`. The two versions ran in headless Chrome for Testing 159 on Windows with an Intel Core i7-7700. Identical localhost pages served six real photos, with duplicate encoded content at different URLs. Cold-byte cases use distinct byte fingerprints and already-loaded model sessions as appropriate. The single-image cold case starts with a new browser profile. Warm reloads use the same URL and browser session. The restart case closes Chrome and reopens the same profile.

We measured the first 12 initially visible images at most, except on scroll where the fixture appended 20 images and collected at least 18 results through a second viewport. Each row is one run per version and backend. Percentiles describe images in that run. The identical repeated photos, local network, and headless environment limit how broadly these timings apply.

Reveal time runs from navigation until the extension signals that the visible image can be displayed with its computed mask, or can be displayed clear. HTML load time comes from the page navigation entry. “After image load” measures each image’s wait after the corresponding browser load event. Stopwatch probes ran in temporary test copies of both extensions. They are excluded from the installable build.

## WASM results

All times are in milliseconds. Cache ratios count completed raw-result lookups. Requests that share unfinished inference are recorded separately, so a lower cache ratio can coexist with less inference.

| Workload | First reveal 0.3 → 0.4 | Reveal median / P95 0.3 | Reveal median / P95 0.4 | Median after image load 0.3 → 0.4 | Cache hits 0.3 → 0.4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Strict, 1, first launch | 2,834 → 2,467 | 2,834 / 2,834 | 2,467 / 2,467 | 2,780 → 2,411 | 0/1 → 0/1 |
| Strict, 1, warm reload | 341 → 126 | 341 / 341 | 126 / 126 | 315 → 102 | 1/1 → 1/1 |
| Basic, 10, cold bytes | 178 → 146 | 610 / 1,460 | 421 / 713 | 578 → 346 | 4/10 → 4/10 |
| Religious, 50, cold bytes | 1,206 → 684 | 3,763 / 4,941 | 1,616 / 2,374 | 3,667 → 1,551 | 8/15 → 8/18 |
| Strict, 100, cold bytes | 774 → 456 | 3,547 / 4,742 | 1,377 / 2,122 | 3,467 → 1,308 | 9/15 → 7/15 |
| Strict, 100, warm reload | 322 → 150 | 467 / 830 | 195 / 310 | 427 → 153 | 15/15 → 15/15 |
| Custom, 10 + 20, scrolling | 686 → 430 | 4,512 / 5,105 | 2,151 / 2,266 | 654 → 174 | 18/24 → 19/26 |
| Strict, 10, plus two 50-image tabs | 4,241 → 967 | 9,429 / 13,847 | 1,592 / 2,581 | 9,317 → 1,494 | 20/40 → 4/24 |
| Strict, 1, browser restart | 1,896 → 260 | 1,896 / 1,896 | 260 / 260 | 1,864 → 225 | 0/1 → 1/1 |
| Protection off, 100 | 59 → 77 | 61 / 119 | 78 / 90 | 0 → 0 | — |

The cold 100-image page reached its load event at 144 ms in 0.3 and 153 ms in 0.4. The disabled control loaded at 143 and 132 ms. With two competing tabs the active page loaded at 149 and 159 ms. Most of the user-visible delay in these cases was the wait for censorship analysis. On the 100-image cold run, two incoming requests shared an active inference. With competing tabs, the number of cache lookups fell from 40 to 24 as work was deferred or canceled. The restart was one verified disk hit with zero model initializations and zero inference calls.

### Stage timings

| Instrumented stage | 0.3.0 | 0.4.0 |
| --- | ---: | ---: |
| NudeNet cold initialization / first inference | 914 / 221 | 915 / 211 |
| MediaPipe cold initialization / first inference | 270 / 539 | 253 / 293 |
| MoveNet cold initialization / first inference | 252 / 132 | 313 / 113 |
| Single cold image resource download / extension decode | 10 / 37 | 10 / 45 |
| Single cold preprocessing, NudeNet / MediaPipe / MoveNet | 15.3 / 4.8 / 11.5 | 14.3 / 3.3 / 3.1 |
| Cold 100, page byte acquisition P95 | 79.0 | 45.5 |
| Cold 100, offscreen byte acquisition P95 | 163.2 | 1.8 |
| Cold 100, bitmap decode median / P95 | 8.3 / 43.8 | 7.7 / 48.9 |
| Cold 100, NudeNet inference median / P95 | 101.8 / 117.8 | 52.2 / 67.7 |
| Cold 100, MediaPipe inference median / P95 | 395.0 / 484.6 | 173.5 / 204.8 |
| Cold 100, MoveNet inference median / P95 | 93.6 / 121.3 | 45.8 / 53.3 |
| Cold 100, page queue median / P95 | 2,063 / 3,490 | 684 / 1,653 |
| Competing tabs, page queue median / P95 | 7,868 / 10,979 | 876 / 1,751 |
| Cold 100, mask plan / paint medians | 0.2 / 0.4 | 0.2 / 0.4 |

The original offscreen queue serialized acquisition and inference. The 0.4 timings combine short acquisition-queue samples with inference-queue samples. For that reason the page-side wait is the comparable queue metric in this table.

### Responsiveness and resource use

| WASM workload | Timer-delay P95 ms | Click to next frame P95 ms | Page tasks over 50 ms | Page JS heap MiB | Non-GPU CPU seconds | GPU-process CPU seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Strict, 1, first launch | 0.9 → 1.0 | 11.0 → 12.1 | 1 → 0 | 5.28 → 5.83 | 9.73 → 10.88 | 0.04 → 0.03 |
| Strict, 100, cold bytes | 1.5 → 4.3 | 14.0 → 12.0 | 3 → 0 | 15.09 → 17.02 | 6.33 → 7.42 | 0.06 → 0.04 |
| Strict, 100, warm reload | 58.4 → 10.1 | 15.7 → 4.9 | 3 → 0 | 36.21 → 17.43 | 1.98 → 1.16 | 0.02 → 0.02 |
| Strict, competing tabs | 1.2 → 1.0 | 12.5 → 14.7 | 2 → 0 | 39.19 → 19.63 | 19.99 → 11.35 | 0.21 → 0.09 |
| Protection off, 100 | 18.2 → 35.0 | 15.3 → 16.2 | 0 → 0 | 7.81 → 7.92 | 0.96 → 0.63 | 0.03 → 0.03 |

Process CPU seconds sum Chrome process activity over the workload. More WASM threads can use more total CPU while returning results sooner, as the cold 100-image run shows. The page JS heap is a snapshot from the measured tab. Native, GPU and WASM memory peaks are outside that measurement. Click-to-frame P95 is the worse of two probes per row. Timer-delay P95 samples a 25 ms interval. These are local responsiveness indicators.

## Hardware WebGPU results

Chrome selected the NVIDIA GTX 1660 SUPER’s Turing adapter. Both versions reported WebGPU for NudeNet. MediaPipe and MoveNet ran on WASM.

| Workload | Reveal median / P95 0.3 | Reveal median / P95 0.4 | Median after image load 0.3 → 0.4 | Cache hits 0.3 → 0.4 | Timer-delay P95 ms 0.3 → 0.4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Strict, 1, first launch | 4,929 / 4,929 | 4,783 / 4,783 | 4,846 → 4,713 | 0/1 → 0/1 | 1.0 → 1.6 |
| Strict, 1, warm reload | 365 / 365 | 127 / 127 | 338 → 100 | 1/1 → 1/1 | 49.5 → 10.9 |
| Basic, 10, cold bytes | 368 / 1,088 | 299 / 506 | 327 → 239 | 4/10 → 2/10 | 58.6 → 10.6 |
| Religious, 50, cold bytes | 3,161 / 4,407 | 1,647 / 2,898 | 3,093 → 1,518 | 8/14 → 3/16 | 1.8 → 1.1 |
| Strict, 100, cold bytes | 3,303 / 4,720 | 1,707 / 3,002 | 3,225 → 1,633 | 9/15 → 3/16 | 2.6 → 1.5 |
| Strict, 100, warm reload | 422 / 844 | 139 / 309 | 377 → 57 | 15/15 → 15/15 | 47.2 → 26.7 |
| Custom, 10 + 20, scrolling | 4,098 / 4,660 | 2,201 / 2,463 | 696 → 129 | 17/23 → 17/26 | 7.6 → 5.1 |
| Strict, 10, plus two 50-image tabs | 9,892 / 13,391 | 2,887 / 3,983 | 9,788 → 2,723 | 18/38 → 2/31 | 1.1 → 1.1 |
| Strict, 1, browser restart | 2,404 / 2,404 | 234 / 234 | 2,336 → 173 | 0/1 → 1/1 | 1.5 → 8.7 |
| Protection off, 100 | 71 / 214 | 73 / 100 | 0 → 0 | — | 67.8 → 32.1 |

The first hardware WebGPU inference took 1,558 ms in 0.3 and 1,923 ms in 0.4. Warm NudeNet inference on the cold-byte 100-image page took 26 versus 41 ms at the median. MediaPipe improved from 459 to 244 ms and MoveNet from 108 to 60 ms. The 100-image cold and warm runs each went from three long page tasks to zero. Their page-load times rose from 188 to 274 ms and from 45 to 89 ms, respectively, even as approved images appeared sooner. The uncertainty in page load also showed up in the disabled control, which went from 214 to 144 ms.

On the cold 100-image page, total non-GPU Chrome CPU went from 6.39 to 9.38 seconds and GPU-process CPU from 0.25 to 0.29 seconds. With competing tabs, they fell from 19.07 to 14.92 seconds and 0.74 to 0.43 seconds. The card-wide `nvidia-smi` samples for the cold 100-image case showed 25% → 21% median utilization, 30% → 27% peak utilization, and 2,865 → 2,852 MiB peak VRAM in 250 ms samples. The competing-tabs run had 22% → 15% median utilization and 2,880 → 2,967 MiB peak VRAM. These board-wide samples include other applications and can miss shorter spikes. They cannot isolate PureView’s VRAM use.

## Software WebGPU compatibility run

The following runs forced the SwiftShader software adapter in temporary test builds. The production build uses WASM when only a software adapter is available. GPU-process CPU is reported here as CPU activity from the graphics process. It does not measure GPU hardware utilization.

| Workload | Reveal median / P95 0.3 | Reveal median / P95 0.4 | Cache hits 0.3 → 0.4 | Timer-delay P95 ms 0.3 → 0.4 |
| --- | ---: | ---: | ---: | ---: |
| Strict, 1, first launch | 12,028 / 12,028 | 11,870 / 11,870 | 0/1 → 0/1 | 11.8 → 13.3 |
| Strict, 1, warm reload | 441 / 441 | 239 / 239 | 1/1 → 1/1 | 60.6 → 30.0 |
| Basic, 10, cold bytes | 19,254 / 23,588 | 12,735 / 24,247 | 4/10 → 2/10 | 19.9 → 20.1 |
| Religious, 50, cold bytes | 20,335 / 24,921 | 17,971 / 26,221 | 8/14 → 5/17 | 17.2 → 21.4 |
| Strict, 100, cold bytes | 16,510 / 25,019 | 14,909 / 28,639 | 9/16 → 4/18 | 16.7 → 23.3 |
| Strict, 100, warm reload | 276 / 1,050 | 381 / 1,118 | 16/16 → 15/15 | 64.4 → 26.8 |
| Custom, 10 + 20, scrolling | 25,101 / 25,736 | 29,772 / 30,469 | 16/22 → 18/27 | 18.2 → 23.3 |
| Strict, 10, plus two 50-image tabs | 58,697 / 76,300 | 16,680 / 28,554 | 19/38 → 1/24 | 16.5 → 20.0 |
| Strict, 1, browser restart | 10,601 / 10,601 | 306 / 306 | 0/1 → 1/1 | 14.3 → 15.7 |
| Protection off, 100 | 77 / 109 | 102 / 104 | — | 53.9 → 78.7 |

NudeNet’s first inference took 8.46–8.56 s on SwiftShader. The 100-image cold run consumed about 132–133 GPU-process CPU seconds and had worse P95 in 0.4. This backend also increased page-load variance, including in the unprotected control. Faster software WebGPU tails were inconsistent.

## Remaining bottlenecks

- A first-time Strict scan that needs all three models still pays to load all three sessions. Initialization alone accounted for 1.48 s on the first 0.4 WASM scan. MediaPipe was the slowest model on subsequent WASM scans.
- A running ONNX call must return before the shared inference slot can be reassigned. For a cold 100-image page, many unique visible photos still queue even with improved prioritization.
- Persistent cache hits still acquire and verify encoded bytes. Different encodings of the same photograph get separate fingerprints. Browser request, decode and messaging costs vary by website and device.

## Accuracy regression

The production WASM and hardware WebGPU comparisons reproduced 0.3.0’s sampled mask coverage, clear-area concealment, and mask counts on all nine fixture photos. The separately supplied article photograph matched as well. Both versions concealed 100% of the seven marked areas, covered 52.8% of the photograph overall, and left all three background samples clear. Both used 23 mask rectangles. The nine-photo fixtures still have the one known archival forearm miss. [Strict photo benchmark](strict-accuracy.md)

## Reproduce

Build `ce9ba10` in a separate checkout. Copy its `src` and `dist` into `.cache/source-0.3.0/src` and `.cache/baseline-0.3.0` in the 0.4 workspace. Install the pinned browser as described in the README. Run `npm run build`, set `PV_PERF_COMPARE=1`, and run `npm run test:performance`. Repeat with `PV_PERF_BACKEND=webgpu-hardware` or `PV_PERF_BACKEND=webgpu` for the hardware and software WebGPU comparisons. The benchmark emits one JSON record per workload with stage counts, medians, P95s, cache results, and resource measurements.
