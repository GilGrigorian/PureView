# PureView 0.6.0 Android stabilization

## Matched A52s comparison

Both packages were loaded temporarily into Firefox Nightly 164.0a1 on the same Samsung Galaxy A52s 5G running Android 13. Both used Strict, the same locally served photographs and viewport, and fresh content fingerprints for the cold and grid cases. These are one paired pass per workload. The earlier physical report gives a separate reference run. [Original on-device benchmark](galaxy-a52-0.5.0.md)

| Workload | 0.5.0 median / P95 | 0.6.0 median / P95 |
| --- | ---: | ---: |
| First Strict reveal, models cold | 2,577 / 2,577 ms | 2,504 / 2,504 ms |
| Cached replay, same encoded bytes | 205 / 205 ms | 168 / 168 ms |
| Strict, 50 images, eight initially visible | 4,886 / 9,265 ms | 4,860 / 9,224 ms |

The warm reveal was 37 ms faster in this run. The first cold scan still spent about 2.42 seconds after the browser loaded the image in both versions. The dense grid medians and P95 were effectively flat. The browser loaded visible grid images in 123–125 ms at the median, with the remaining wait due to protection analysis. The page’s 50 ms timer had a 2 ms P95 delay in both grid samples. This fixture does not establish a general browsing speed or input latency improvement.

The device reused a 0.5.0 disk result in 0.6.0 after replacement. The runner appeared with its mask in 204 ms and the model status stayed idle. The Strict preference survived the replacement. The cache is still keyed on the image bytes, so a mutable URL does not bypass analysis. Model initialization remains lazy. The checkpoint used one WASM thread on Firefox Android and 0.6.0 keeps that runtime configuration. [ONNX Runtime Web threading requirements](https://onnxruntime.ai/docs/tutorials/web/performance-diagnosis.html)

## Android reliability

On the phone, the local server returned 503 to every analysis fetch after the browser itself had loaded the JPEG. Basic kept the image at zero opacity through the failed attempts. Enabling the fixture’s recovery and notifying the page that it was online let the local scan complete. In the tab-switch test, a second foreground photo was masked while the first tab’s image was pending and hidden. Returning to the first tab completed its mask.

Sending Nightly to the Android home screen kept a pending image hidden at zero opacity. Returning to Nightly completed the mask. After a full Nightly process stop and restart, reinstalling the temporary XPI under the same ID restored the enabled state and Strict preference. A repeated image appeared masked in 192 ms with the model idle before and after, confirming that the result was served from persistent cache. Permanent installation in standard Firefox needs a signed build for its own restart test.

A 121-second run cycled through ten 50-image pages, appended more photos, and scrolled to them. The harness recorded 180 visible approvals and zero blocked results for those samples. Initial viewport reveal was 5,792 ms at the median and 9,298 ms at P95. The 50 ms timer’s P95 delay was 2 ms. This is a short stress test of local pages.

The phone also opened an image-heavy Wikipedia article with 338 image elements. An initial scroll sample found browser-loaded images that stayed blocked at zero opacity in Strict. A targeted follow-up on the same page retrieved the JPEG from Wikimedia and verified that the JPEG and an adjacent PNG were cleared after analysis. The initial blocked assets were not diagnosed, and the smoke test did not measure page-wide reveal latency. [Public test article](https://en.wikipedia.org/wiki/List_of_tallest_buildings)

### Memory and thermal snapshots

| Snapshot | 0.5.0 | 0.6.0 |
| --- | ---: | ---: |
| Firefox parent PSS before workload | 322 MiB | 299 MiB |
| Firefox parent PSS after grid | 341 MiB | 324 MiB |
| AP sensor before / after grid | 30.3 → 33.9 °C | 30.6 → 33.8 °C |
| Battery sensor before / after grid | 28.3 → 28.3 °C | 28.4 → 28.4 °C |

PSS is a Firefox parent process snapshot. Browser state and other tabs contribute to these numbers. The two runs started at different memory levels, and this does not establish a PureView memory reduction. Android reported thermal status zero at both grid endpoints. The phone was USB-powered at 100% charge throughout these samples. Battery drain and energy per scan were not measurable in this setup.

During the 121-second run, Firefox parent PSS rose from 360 to 421 MiB. The AP sensor went from 33.0 to 37.7 °C, and the battery sensor went from 28.4 to 28.6 °C. Android reported thermal status zero at both samples. These endpoints do not measure peak temperature, component memory, or a long-session leak.

## Accuracy and desktop regression

The three shipped model hashes and Firefox preset and category definitions match 0.5.0. Chromium matched the checkpoint’s Strict coverage, sampled unnecessary concealment, total mask area, and mask rectangle counts on all ten benchmark photos on WASM and hardware WebGPU. Firefox desktop reproduced the measured 0.5.0 benchmark targets, including full coverage of all seven marked areas in the originally reported photo. The Firefox suite checked an opaque rendered mask pixel and blocked a browser-loaded image through two failed acquisition attempts until the local fixture recovered. A test-only package simulated two failed reads of the bundled NudeNet model. It kept the image concealed and later rendered the mask after the model recovered. The release package contains no fault injection.

On the phone, 33 target regions across the nine repository photographs had 97.8–100% sampled coverage. The known reclining-photo forearm target had 67.5% coverage in the phone viewport. The market negative control stayed clear. This phone run describes 0.6.0 coverage. The paired on-device performance run did not collect per-target 0.5.0 geometry.

## Beta gates

Mozilla’s local validator reported zero errors and one warning for ONNX Runtime’s bundled dynamic import. The extension supplies the packaged runtime path. The standard Firefox permanent-install path still needs an approved unlisted signing submission, the signed artifact, resolution of the source licensing checklist, and a validation run with that signed build. [Beta readiness](android-beta.md) · [License gates](../licenses/README.md)
