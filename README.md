# PureView

PureView helps religious users apply their chosen modesty settings to still images while browsing. It conceals supported images before analysis and renders opaque masks over detected regions. All AI inference runs locally on the device.

This is the first open-source beta, version 0.7.0. Firefox for Android is the primary platform, with desktop Chrome support. The Android pipeline has been tested on a physical Samsung Galaxy A52s 5G running Android 13. Detection can miss regions, and some images may remain concealed when analysis fails. Video, live streams, animation, and canvas content are outside the protection scope.

PureView is published by Looplay Studios and is completely free under AGPL-3.0. All filtering features are unrestricted. Voluntary support, sponsorships, and future business partnerships fund development. Our long-term goal is 1,000,000 active users.

## Community and support

The optional in-extension invitation opens the hosted Brevo form in a new tab after a click. Skip it to continue using every filtering feature. Brevo handles double opt-in and unsubscribe management. The form is currently in English. Settings also provide a permanent community link and [voluntary PayPal support](https://paypal.me/LooplayStudios). For business, sponsorship, or privacy questions, contact [info@looplaystudios.com](mailto:info@looplaystudios.com).

## Install

Use the [beta downloads](https://github.com/GilGrigorian/PureView/releases/tag/v0.7.0-beta.1) and follow the [installation instructions](docs/installation.md). Permanent installation in standard Firefox for Android requires the Mozilla-signed XPI. An unsigned development XPI is intended for the Firefox Nightly USB workflow.

Chrome users can extract the desktop ZIP, open `chrome://extensions`, enable Developer mode, and select **Load unpacked**. Choose the extracted folder containing `manifest.json`.

## Protection settings

Choose Basic, Religious, Strict, or Custom. Advanced settings provide 14 supported categories, conservative audience filtering, sensitivity, mask padding, and optional whole-image concealment. Hair and limb analysis has experimental accuracy. The interface supports English, Hebrew, and Arabic with RTL layout. [Supported categories and limitations](docs/limitations.md)

The extension has no accounts, advertising, analytics, or external AI service. Preferences and bounded detection results are stored locally. Website image hosts can receive requests for images being checked. [Privacy policy](docs/privacy.md) · [מדיניות פרטיות](docs/privacy-he.md) · [سياسة الخصوصية](docs/privacy-ar.md)

## Build from source

Use Node.js 24.18.0 and npm 11.16.0 for the tested build environment. Node.js 22.18 or later is supported. On Windows, use `npm.cmd` if PowerShell blocks the npm shim.

```sh
npm ci
npm run build
npm run test:packages
npm test
```

The build verifies the three production model fingerprints and creates `dist/chrome-desktop`, `dist/firefox-android`, and the unsigned Firefox XPI. It preserves the bundled production ONNX models. The optional checkpoint export verification uses a separate Python environment. [Model source and export instructions](vendor/README.md) · [Reviewer build instructions](docs/mozilla-submission.md)

## Source and licensing

PureView is distributed under [GNU AGPL-3.0](LICENSE). Commercial redistribution is permitted under its terms. Third-party models, libraries, and photographs retain their original licenses and notices. The source archive includes the editable NudeNet checkpoint, matching Ultralytics sources, inference code, and export instructions. [Third-party notices](licenses/README.md) · [Source distribution](docs/source-distribution.md)

The matching [source ZIP](https://github.com/GilGrigorian/PureView/releases/download/v0.7.0-beta.1/pureview-0.7.0-source.zip) accompanies the beta downloads. [Release notes](docs/release-0.7.0.md)

## Report a problem

Use the [issue tracker](https://github.com/GilGrigorian/PureView/issues). Include your browser version, device model, preset, and steps to reproduce. Share screenshots, image URLs, or diagnostics only when you choose to make them public. Remove personal information before posting.
