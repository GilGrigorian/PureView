# Strict real-photo benchmark

PureView 0.3.0 keeps the same three models. Strict combines lower-confidence pose landmarks with reliable MediaPipe skin evidence. If a pose is incomplete, it can retry MoveNet once on the most underexplained person crop. When skin evidence still extends past the pose, Strict retains it and can also conceal adjacent detected body foreground. It unions nearby masks and closes one-cell seams before drawing.

The optional **Whole-image fallback** extends concealment if enabled categories remain uncertain. Without that option, an ambiguous trace is used only if its plausible body categories are enabled. A disabled category or the selected audience stays saved when switching profiles. Basic and Religious keep their prior category definitions, scan levels and mask selection. Existing Custom settings stay intact unless the user enables **Conservative body coverage**.

## Results

The browser benchmark measures the visible mask from each version’s shipping Strict preset. The test uses identical photo bytes and three uncached scans per image, with sessions warmed first. The elapsed time includes local asset reads, hashing, decoding, inference and postprocessing. Both builds used Chrome for Testing 159 on WASM, on a Windows 10 machine with an Intel Core i7-7700.

| Photo | Marked area covered, 0.2 → 0.3 | Clear-area samples concealed, 0.2 → 0.3 | Whole photo concealed, 0.2 → 0.3 | Scan median, 0.2 → 0.3 |
| --- | ---: | ---: | ---: | ---: |
| Reclining in modern swimwear | 100% → 100% | 0% → 0% | 10.7% → 13.3% | 628 → 639 ms |
| Cropped legs from the beach photo | 100% → 100% | 100% → 14.8% | 100% → 48.3% | 640 → 640 ms |
| Seated cross-legged with bent arm | 99% → 100% | 2.8% → 6.7% | 35.1% → 38.1% | 624 → 622 ms |
| Seated fashion portrait | 0% → 100% | 25% → 25% | 12.7% → 16.7% | 610 → 607 ms |
| Seated with legs outstretched | 100% → 100% | 5.8% → 7% | 8.3% → 11.7% | 604 → 670 ms |
| Reclining in an archival swimwear photo | 0% → 0% | 0% → 0% | 0% → 0.9% | 553 → 510 ms |
| Two overlapping beach volleyball players | 100% → 100% | 100% → 10.7% | 100% → 56.1% | 582 → 579 ms |
| Two people seated cross-legged | 100% → 100% | 43% → 45.8% | 25.5% → 34.3% | 595 → 602 ms |
| Peaches and tomatoes, with no people | — | 0% → 0% | 0% → 0% | 513 → 513 ms |

The number of missed marked regions fell from 2 to 1 out of 34. A missed region had less than half of its marked interior concealed. The median of the nine per-photo scan medians was 604 ms before and 607 ms after. The two-person yoga photo used 34 mask rectangles instead of 116. Local coverage concealed slightly more clothing or background on several other cases. Both builds missed a small exposed forearm in the archival image.

## Reported screenshot

I also ran the published image from the user’s screenshot separately. The test served the article’s 728 × 441 image to each Chrome build on a local page. Marked shoulder, arm and leg areas went from **28.6% to 100% covered**, with missed areas falling from five to zero out of seven. The whole image went from 17.1% to 52.8% concealed, and the three marked background samples stayed visible. The mask count fell from 59 to 23. Median scan time went from 614 to 718 ms. The article image is excluded from this repository and the nine-photo table. [Reported article](https://sport1.maariv.co.il/square/article/2012959/)

Sample boxes are manually marked interiors of visible body regions and areas intended to remain clear. The same boxes serve both builds. Percentages sampled across those boxes describe these photos. Full-image concealment from the 0.2.0 preset counts toward its measured coverage and unnecessary concealment. Garment classification, live-site performance, and population-level recall and precision fall outside these measurements.

## Reproduce

Build the extension and run `npm run test:strict`. To reproduce this 0.2.0 comparison, set `PV_BASELINE` to a saved 0.2.0 build. PureView 0.6.0 otherwise looks for a saved 0.5.0 build at `.cache/baseline-0.5.0/chrome-desktop`. Without a baseline, the command checks the current release’s regressions. `PV_STRICT_FIXTURES` can point to a private local fixture directory that contains JPEGs and a `samples.json` shaped like the repository’s fixture manifest. Set `PV_STRICT_REPORTED` to a local copy of the 728 × 441 photograph to append the reported case with the seven marked regions.

The real-photo tests are excluded from `dist`. [Fixture attributions](../test/assets/strict/ATTRIBUTION.md) · [Marked sample coordinates](../test/assets/strict/samples.json)
