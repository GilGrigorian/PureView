# Private Android beta

## Current release status

PureView uses the stable Firefox identifier `pureview@pureview-extension`. The production build creates an unsigned XPI in `dist`. The development XPI can be tested through Firefox Nightly and USB. Standard Firefox for Android requires a Mozilla-signed XPI for a permanent install. Version 0.7.0 is a local signing candidate awaiting approval. [Mozilla enterprise distribution and signing](https://extensionworkshop.com/documentation/enterprise/enterprise-distribution/)

## Maintainer checklist

1. Use the AGPL source archive, model-source inventory, and notices with the corresponding release. Review the documented photo exclusion and historical commit privacy before approving publication. [Source distribution](source-distribution.md)
2. With an approved Mozilla Add-ons account, submit the release in the **self-distributed** channel. Use the current build with the existing extension ID. Complete the review questionnaire, provide the relevant privacy policy text, and attach the matching source archive for the bundled code. The product does not need a paid developer account, hosting service, or backend for this path. [Mozilla signing and distribution](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/) · [Mozilla source code submission](https://extensionworkshop.com/documentation/publish/source-code-submission/)
3. Build with `npm ci` and `npm run build`. Verify the artifacts with `npm run test:packages` and `npx web-ext lint --source-dir=dist/firefox-android --self-hosted`. Record the SHA-256 of the approved unsigned XPI and the corresponding source commit. Keep the ONNX Runtime loader’s dynamic import warning available for review. PureView gives it a fixed extension-local runtime directory. [Mozilla add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/)
4. After Mozilla accepts and signs the build, download the signed XPI and try it in **standard Firefox for Android**. Verify permissions, Strict protection, settings, and a warm repeated-image scan after an actual browser restart. Keep the same stable ID for updates. Deliver the signed file, matching source, and the English, Hebrew, and Arabic privacy policies together after publication approval. PureView has no custom update server, so send later signed beta versions through the approved release channel. [Mozilla self-distribution](https://extensionworkshop.com/documentation/publish/self-distribution/)

[Privacy policy in English](privacy.md) · [מדיניות הפרטיות בעברית](privacy-he.md)

### Build from the reviewer source archive

The release was built with Node.js 24.18.0 and npm 11.16.0 on Windows x64. The complete source archive is `dist/pureview-0.7.0-source.zip`. Extract it into a clean directory and run the commands below. The archive preserves the release checkout’s line endings. The build verifies each model’s SHA-256 before packaging. Include this archive with the distribution and with Mozilla's source review. Its model provenance and export instructions are in `vendor/README.md`.

```sh
npm ci
npm run build
npm run test:packages
```

## Install a signed beta on your phone

1. Save the **signed PureView XPI** sent to you by the beta organizer.
2. In Firefox, open **Settings** and then **About Firefox**.
3. Tap the Firefox logo five times. Go back to **Settings** and choose **Install Extension from File**.
4. Pick the PureView XPI and tap **Add**. The permission to access websites lets PureView conceal images before checking them on your device.
5. Open **Extensions** in the Firefox menu and choose **PureView**. Select your protection level or open **Advanced modesty settings**.

These steps do not require USB debugging. On a managed or filtered phone, the provider must permit Firefox and the add-on. If the installation menu is unavailable or the file is rejected, contact the beta organizer or device provider. [Firefox Android file installation](https://extensionworkshop.com/documentation/publish/install-self-distributed/)

PureView checks supported still images. It does not censor video or live streams, animated images, or content drawn into a canvas. Firefox’s internal and other restricted pages follow browser rules. [Known limitations](limitations.md)
