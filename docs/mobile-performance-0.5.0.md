# PureView 0.5.0 mobile verification

PureView 0.5.0 packages the same NudeNet, MediaPipe, and MoveNet model files as 0.4.0. The Firefox target uses a single-threaded WASM worker, with one acquisition and one inference running at a time. It keeps viewport priority, cancels obsolete requests, and holds uncached images under the pending concealment rule. The worker can reuse detection records across lifecycles without loading a model. Its idle timeout releases the model sessions and WASM heap. The Firefox WASM binary is 14.2 MiB compared with the 27.4 MiB WebGPU-capable binary in the Chromium build. The Firefox XPI is approximately 45.3 MiB. These are disk sizes.

## Firefox desktop, using the mobile package

Firefox Nightly 164.0a1 on Windows loaded the generated XPI and returned WASM detection results. A deliberately delayed local runner image stayed hidden before approval. The screenshot regression verified a rendered mask pixel of RGBA `[0, 0, 0, 255]`. The suite also verified dynamic image loading and scrolling, Strict settings, the English-to-Hebrew switch, and reuse of the cache after disabling and re-enabling the Firefox add-on. After that worker restart, the cached runner was still masked and the model status was idle.

| Timed runner case | Navigation to approved image | Image load to approved image |
| --- | ---: | ---: |
| First Strict scan | 3,161 ms | 2,266 ms |
| Verified cached replay | 1,782 ms | 902 ms |

The fixture adds an 850 ms delay to each image response. A cached replay still fetches the bytes to verify their fingerprint. These timings are one run of each case on desktop Gecko with the mobile package. Desktop Chromium also checked the Hebrew layout at 320 CSS pixels and verified 44-pixel touch target heights. Actual touch behavior and screen rotation require Android.

On the 0.4.0 nine-photo fixture suite, desktop Firefox covered 100% of all 33 target samples that Chromium 0.4.0 protected. It covered 81.3% of the marked archival forearm and left the no-person market photo clear. It also fully covered all seven marked targets in the original reported photograph. Some photos produced different mask rectangle counts between browser engines. The archival comparison is evidence from one fixture. [Reported photograph and benchmark method](strict-accuracy.md)

## Chromium desktop regression against 0.4.0

The saved `bb4a0d8` build and 0.5.0 ran the same localhost corpus in Chrome for Testing 159 with WASM. The nine Strict fixture photos and the reported photograph matched in sampled target coverage, clear-area concealment, whole-image coverage, and mask rectangle counts on WASM and hardware WebGPU. The existing Chromium archival forearm miss remains. A browser-restart workload returned one disk hit with zero model initializations on each version.

| Local workload | Reveal median / P95, 0.4.0 | Reveal median / P95, 0.5.0 |
| --- | ---: | ---: |
| Strict, one, first launch | 2,418 / 2,418 ms | 2,552 / 2,552 ms |
| Strict, one, warm reload | 136 / 136 ms | 127 / 127 ms |
| Basic, 10, cold bytes | 427 / 664 ms | 389 / 728 ms |
| Religious, 50, cold bytes | 1,738 / 2,438 ms | 1,430 / 2,198 ms |
| Strict, 100, cold bytes | 1,515 / 2,368 ms | 1,393 / 2,165 ms |
| Strict, 100, warm reload | 198 / 301 ms | 192 / 292 ms |
| Custom, append and scroll | 2,102 / 2,257 ms | 2,369 / 2,563 ms |
| Strict, 10 plus two competing tabs | 1,967 / 2,651 ms | 1,831 / 3,008 ms |
| Strict, one, browser restart | 233 / 233 ms | 304 / 304 ms |

This is a single pass per scenario, with percentiles across visible images. Scroll, competing-tabs P95, and cached restart were slower in this pass. The data does not establish a general desktop speed change. [0.4.0 benchmark method](performance-0.4.0.md)

## Android test status

- **Emulator.** The Android 11 x86-64 AVD stayed offline in `adb`. Google’s accelerator check reported no installed host hypervisor. Software-mode boots with the stable and preview emulator builds, including a single-core 1.5 GiB attempt, did not reach an online Android guest. No extension inference or Android memory measurements were recorded in the emulator. [Android emulator acceleration requirements](https://developer.android.com/studio/run/emulator-acceleration)
- **Physical device.** A follow-up ran PureView on a Samsung Galaxy A52s 5G with Android 13 and Firefox Nightly. It verified local inference, advance concealment on the fixture, responsive source changes during rotation, and cached masks after the inference worker went idle. [On-device verification and measured results](galaxy-a52-0.5.0.md) · [Phone verification checklist](android.md)

## Remaining limitations

- Firefox takes the WASM path without depending on experimental or device-specific WebGPU availability. Larger photos and fresh Strict scans still need time and memory for image decoding and the original models. [WebGPU browser support](https://caniuse.com/webgpu)
- Temporary development installation and persistent distribution have different signing requirements. The local XPI is unsigned. A provider-managed device may allow only approved browsers and packages. [Private distribution guidance](https://extensionworkshop.com/documentation/publish/self-distribution/)
- Mozilla’s build linter reports zero errors and one warning in the bundled ONNX Runtime dynamic import. PureView supplies a fixed extension-local runtime directory. [ONNX Runtime Web deployment](https://onnxruntime.ai/docs/tutorials/web/deploy.html)
- Failed or unsupported scans follow the existing preset and Custom concealment policy. PureView can mask recognized regions in browser images within its permissions. The existing category and image-format limitations still apply. [Detection limitations](limitations.md)
