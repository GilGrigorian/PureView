# Limitations

## Category support

| Status | Categories | Evidence |
| --- | --- | --- |
| Supported | Face, exposed chest, armpits, exposed abdomen, buttocks, feet, nudity, covered intimate areas | NudeNet anatomical boxes. Nudity covers exposed genitalia and anus. Chest and buttocks are separate settings. Covered intimate regions can include ordinary clothing. |
| Supported | Hair | MediaPipe’s learned hair pixels. Small, distant, occluded, and strongly backlit hair may be missed. |
| Experimental | Exposed shoulders, arms, thighs, knees, lower legs | Agreement between MediaPipe body-skin pixels and MoveNet’s approximate joint positions. Performance depends on pose, crop, image resolution and subject visibility. |
| Unavailable | Neck, cleavage, swimwear, underwear, tight clothing, sexual content | The models lack reliable categories for these concepts. MediaPipe’s generic clothes class does not identify a garment type or fit. |

The Women and Men options use strong, unambiguous NudeNet face or anatomy labels as appearance cues for the individual detection. Unknown or conflicting detections and segmentation regions still receive protection when their category is enabled. The models do not establish a person’s gender identity. PureView does not use hair length to classify people.

Strict conceals failed scans and can cover reliable exposed-skin regions even when pose landmarks are missing. It can extend into nearby body foreground when the selected categories permit it. The optional whole-image fallback covers unresolved enabled regions and may also conceal unselected areas. A person or body part missed by both models can remain visible without triggering uncertainty. MoveNet considers up to six candidates per pass and can retry one local crop. Distant, cut-off, and obscured people remain difficult. The benchmark includes real fashion and swimwear photographs. It measures visible body coverage, as garment classification remains unavailable. [Strict real-photo benchmark](strict-accuracy.md)

## Current coverage

- PureView protects ordinary HTML images in pages and eligible frames where the browser injects its content script. It has best-effort support for many CSS backgrounds. Browser internal or restricted pages, file URLs, closed shadow roots, CSS pseudo-elements, inline SVG, and canvas fall outside this release’s coverage.
- The scan accepts still JPEG, PNG and WebP images up to 8 MiB encoded and 32 megapixels. Animated formats, GIF, AVIF and SVG image files go through the selected failure policy when the image is discoverable. In the Firefox build, an image remains concealed during retryable analysis failures. Recovery can run when the browser comes back online or the page returns to the foreground.
- A single non-repeating CSS background with standard sizing, clipping and positioning can receive selective masks. Repeated or fixed backgrounds with detections may have the entire background image removed. Multi-layer images and CSS `image-set()` are concealed in Strict and left visible in Basic or Religious. Background discovery depends on page style calculation and can occur after an initial paint. Disabling background scanning turns off that coverage in all presets.
- Native `<img>` elements are concealed from the initial injected stylesheet while a scan is pending, including lazy images until they enter the scan area. Page styles can override extension CSS. Content hidden in unsupported DOM surfaces, page-authored spatial effects, and responsive or script-driven changes that race with painting can leave gaps. PureView is intended for ordinary sites. Sites that actively override or remove the extension’s rendering can bypass it.
- CORS, site policy, expiring links, authentication, redirects, request-dependent image variants and browser caching can affect retrieval. When PureView must retrieve a copy, it can verify the rendered image’s aspect ratio but cannot always confirm identical bytes. Strict is a failure policy for encountered images. It does not guarantee that every image is discoverable, analyzed correctly or compliant with a religious standard.
- **Video is outside the protection scope.** This includes embedded videos, autoplay clips, live streams, and their rendered frames. PureView may check an ordinary still thumbnail displayed in a supported image element.
- General clothing classification, sexual activity, and community-specific rules remain unsupported. This release is focused on Android stabilization and private beta readiness.
