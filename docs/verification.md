# Verification and measured performance

The 0.3.0 release compares both browser builds on nine real photographs and separately checks the reported screenshot’s original image. It adds regression coverage for retained skin evidence with missing landmarks, distinct people, cropped and rotated pose coordinates, optional whole-image fallback, category exclusions, and a browser screenshot check over a closed seam. [0.3.0 accuracy and performance](strict-accuracy.md)

## 0.2.0 reference measurements

Tests ran on Windows 10 x64 with an Intel Core i7-7700, Node.js 24.18.0 and Chrome for Testing 159.0.8154.6. The fixtures included synthetic patterns, a NASA portrait, and a U.S. Army race photograph. The WebGPU run used SwiftShader for NudeNet. Both supplemental models used WASM in each browser run.

| Test | Observed result |
| --- | --- |
| Node WASM NudeNet session creation, including file read | 495 ms |
| Node WASM first inference, 320 × 320 uniform input | 454 ms |
| Node WASM next nine inferences, model execution only | 128–185 ms, median 151 ms |
| Chrome WASM navigation to the first analyzed Basic image | 1.53 s |
| Chrome WASM runner image, warm NudeNet session only | 249 ms |
| Chrome WASM runner image, first hair analysis with NudeNet result cached | 836 ms |
| Chrome WASM runner image, first limb analysis with MediaPipe warm and NudeNet result cached | 951 ms |
| Chrome WASM runner image, repeat with both model results cached | 39 ms |
| Chrome software WebGPU navigation to the first analyzed Basic image | 11.05 s |

The Node measurement uses one WASM thread and omits image decoding and painting. Chrome request timings include acquisition, hashing, decoding, any model initialization and postprocessing. The limb upgrade reruns MediaPipe and initializes MoveNet on that first request. A hair-only profile skips MoveNet. The supplemental models add 35,503,729 bytes to the build. The unquantized MoveNet probe on the runner photo yielded all six supplemental categories with a 109 ms pose inference at a 256-pixel long edge. The INT8 export at the same size took 741 ms and yielded no usable poses. The SwiftShader timing is a browser compatibility measurement on a software adapter. Hardware GPU throughput, memory peaks, real-site latency and population-level protection accuracy remain unmeasured.

`npm test` covers coordinate conversion, RGB preprocessing, CSS cropping, region merging, source replacement, caching, queue cancellation, per-category rules, uncertainty, settings migration, local defaults and locale parity. `npm run test:model` runs the unchanged NudeNet ONNX through WASM. `npm run test:browser` checks real outputs from all three models, early concealment, dynamic and responsive image changes, scrolling, resizing, CSS backgrounds, strict failure handling, English and Hebrew RTL, and policy changes without a reload. The runner test verifies that all six additional categories produce usable regions. It also checks a black pixel in a real hair mask, removal of that mask after disabling the category, and whole-image concealment. Rendering and resize tests additionally use deterministic mock boxes. The test assets are kept out of the installable extension.
