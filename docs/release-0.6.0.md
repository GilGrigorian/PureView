# PureView 0.6.0

- Firefox Android passes bounded encoded image bytes to inference without Base64. Visible images can move ahead of nearby queued work. The worker releases decoded images before writing detection records.
- Temporary Firefox fetch or model failures keep the image concealed. Scans can retry after the browser reconnects or a tab comes to the foreground. Unsupported formats still follow the selected failure policy.
- The Firefox model worker can retire while the popup checks status, and slow status replies leave active scans running.
- The build retains the three pinned models, four presets, 14 supported categories, conservative audience filtering, and the verified detection cache.
- The unsigned Firefox package keeps the stable extension ID and includes English and Hebrew privacy notices. The Chromium desktop build remains available.

[A52s measurements and reliability checks](android-stabilization-0.6.0.md) · [Private beta installation and blockers](android-beta.md)
