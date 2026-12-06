# PureView 0.5.0 on a physical Galaxy A52s

The USB device identified itself as Samsung `SM-A528B` (Galaxy A52s 5G), running Android 13. The test installed the 0.5.0 development build in Firefox Nightly 164.0a1 as a temporary add-on. It used local fixture pages served over USB, including photographs from the existing benchmark corpus. This was physical-device testing.

## Protection and controls

- Firefox reported **WASM** while masking real photos locally. The first scan of each visible image in the timed Strict runs began at zero opacity. The runner received 20 SVG regions with black fill and opacity 1.
- All 14 supported category controls were toggled in both directions and checked against saved settings. All four presets, all three audience choices, sensitivity, padding, whole-image concealment, failed-scan concealment, conservative coverage, the uncertainty fallback, background scanning, and reset-to-default settings persisted from the UI. All six unsupported categories remained marked unavailable.
- Whole-image concealment redrew the existing masked photograph in place. On a separate local fixture, the unsupported SVG was blocked with failed-scan concealment enabled and cleared when that preference was turned off. Applying a saved pause to one local origin left protection active on the other.
- Hebrew used right-to-left layout and English used left-to-right layout. Both fit within the phone’s 342 CSS-pixel portrait viewport. All three theme choices persisted.
- A dynamically appended runner started hidden and later appeared masked. Scrolling to the lazy runner showed its mask. Rotating the phone changed the responsive source from the runner to a green pattern, which cleared. Returning to portrait restored the runner and its masks. The phone’s original rotation mode was restored.

## Timing and memory

The first two rows use identical photo bytes. The miss was measured with model sessions already loaded. The larger pages contained eight images in the initial viewport. Times are from navigation unless otherwise specified.

| Workload | Median browser image load | Approved reveal median / P95 | Median wait after image load |
| --- | ---: | ---: | ---: |
| Strict, 1 image, detection cache miss | 160 ms | 1,478 / 1,478 ms | 1,318 ms |
| Strict, 1 image, cached replay | 90 ms | 200 / 200 ms | 110 ms |
| Strict, 1 image, disk replay after idle | 95 ms | 243 / 243 ms | 148 ms |
| Strict, 1 image, first model scan after idle | 90 ms | 2,408 / 2,408 ms | 2,318 ms |
| Strict, 10 images, 8 initially visible | 111 ms | 6,016 / 10,380 ms | 5,905 ms |
| Strict, 50 images, 8 initially visible | 136 ms | 5,288 / 9,672 ms | 5,152 ms |
| Protection off, same 50-image fixture | 103 ms | — | — |

The tested pages continued to process timers while images were concealed. The 50 ms timer’s P95 delay was about 2 ms in these samples. Dense uncached Strict pages still took around 10 seconds to finish approving all eight initially visible images. The browser had loaded the image bytes much earlier. These figures are single local runs, and Android scheduling, photo content, source servers, and the mix of open tabs can affect the results.

After a 52-second idle interval, the runner was masked from cached data with the model status still idle. Changing the encoded bytes produced a fresh scan and returned model status to ready on WASM. This establishes cache reuse after the inference worker idles on the phone. A temporary add-on installation does not establish restart behavior for a persistently installed package.

Android’s `dumpsys meminfo` reported **290 MiB PSS** for the Firefox parent process before the test install, **354 MiB** after the single Strict scan, and **412 MiB** after the 50-image workload. Nine Firefox processes sampled in sequence after the grid totaled about **1,722 MiB PSS**. That total includes the browser and its other tabs, GPU and utility processes. The measurements sample shared Firefox memory and do not isolate PureView’s allocation or peak memory.

## Compatibility fix

Firefox Android warned that Manifest V3 does not accept `background.persistent`. The rebuilt Firefox package omits the field and relies on the Manifest V3 event-page default. The three model files, detection thresholds, and mask logic were untouched. The package verification, lint, and all 19 unit tests passed. The tested temporary add-on remains active on the phone. The corrected XPI is ready for a reload once a local test fixture is in the foreground.
