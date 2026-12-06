# PureView 0.4.0

- Prioritizes viewport images, prefetches nearby images at lower priority, and cancels obsolete requests when scrolling or switching tabs.
- Shares in-progress inference for identical image bytes and reuses verified detections across reloads, tabs, and browser restarts. The bounded local cache stores keyed fingerprints and detection geometry.
- Reuses model sessions and image preprocessing buffers. WASM uses up to three threads on supported devices. NudeNet uses hardware WebGPU when available and falls back to WASM.
- Retains existing presets, conservative audience filtering, opaque masks, and pending concealment. The models, resolutions, detection thresholds, and settings interface are unchanged.

The nine-photo Strict benchmark matched 0.3.0 for target coverage, clear-area concealment, and mask count. All seven marked regions in the originally reported photograph remained fully covered. The archival photo still has the previously documented forearm miss.

Load the `dist` folder as an unpacked Chromium extension. [Performance results and remaining bottlenecks](performance-0.4.0.md)
