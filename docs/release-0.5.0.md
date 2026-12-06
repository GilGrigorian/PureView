# PureView 0.5.0

- Adds a Firefox Android development build and a local XPI. Firefox uses a dedicated worker with single-threaded WASM and releases idle model sessions. Chromium retains its offscreen runtime, hardware WebGPU support, and WASM fallback.
- Uses the same three model files, detection settings, mask rules, conservative audience filtering, and persistent detection cache as 0.4.0.
- Adds larger touch targets and a narrow-screen layout for the English and Hebrew popup and settings pages.
- Distributes Chromium under `dist/chrome-desktop` and Firefox under `dist/firefox-android`. Existing unpacked Chromium installs can reload from `dist` to keep their extension ID, preferences, and cache.

See the verification report for measured desktop results and Android test status. The local XPI is unsigned and this release has no public listing. [Verification and known limitations](mobile-performance-0.5.0.md) · [Phone installation and debugging](android.md)
