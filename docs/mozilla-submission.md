# Mozilla signing submission

This document is prepared for the maintainer and Mozilla reviewers. Upload and submission require the owner's explicit approval. The intended channel is **On your own**, Mozilla's self-distribution route. The public source repository and release downloads are `https://github.com/GilGrigorian/PureView` and tag `v0.7.0-beta.1`.

## Submission fields

| Field | Prepared value |
| --- | --- |
| Name | PureView — Image Protection |
| Version | 0.7.0 |
| Extension ID | `pureview@pureview-extension` |
| Channel | Self-distributed / unlisted |
| License | GNU AGPL-3.0 |
| Platforms | Firefox desktop 140+, Firefox Android 142+ |
| Summary | Local still-image modesty protection with customizable opaque masks. |
| Data collection | None. The manifest declares `required: ['none']`. |
| Privacy policy | `docs/privacy.md`, `docs/privacy-he.md`, and `docs/privacy-ar.md` in the source archive. |
| Website/source | `https://github.com/GilGrigorian/PureView` |
| Source package | `pureview-0.7.0-source.zip` from the same release candidate |

The upload candidate is the unsigned `pureview-0.7.0-firefox-android.xpi`. Its signed counterpart must be downloaded from Mozilla and supplied as the public Firefox installer. Retain the same ID. Publish the source ZIP beside it at no additional charge. Record signed-file checksums separately because signing changes the archive.

## Reviewer build

The tested build uses Windows x64, Node.js 24.18.0 and npm 11.16.0. Extract the matching source archive into an empty directory, then run the following commands. Model files are included and verified by SHA-256 during packaging. No Python environment, model export, browser download, credentials, or training is needed to build the extension.

```sh
npm ci
npm run build
npm run test:packages
```

Compare `dist/firefox-android` with the submitted unsigned package. Bundling and minification use locked esbuild 0.28.2. The source includes the exact ONNX files, model provenance, editable NudeNet checkpoint, relevant upstream source distributions, export recipe, and third-party notices. [Model verification](agpl-completion.md)

## Review notes

The extension injects concealment at `document_start` on HTTP and HTTPS pages. Supported images stay concealed while local inference runs. A nonpersistent Firefox background page shares an extension-local worker. All executable JavaScript, WASM, and models are packaged locally. There is no remote executable-code loading or external AI endpoint.

Website access allows early concealment and retrieval of the displayed image bytes from their host. The fallback fetch omits credentials and the referrer and rejects redirects. Storage retains preferences and bounded derived detection records. Original images and browsing URLs are excluded from the detection cache. [Privacy and permissions](privacy.md)

The ONNX Runtime loader contains a dynamic `import()` and can produce the `UNSAFE_VAR_ASSIGNMENT` validator warning. PureView sets the runtime path to its own packaged extension directory. Include the validator result and this explanation for review. The Firefox manifest uses a local worker and WASM CSP. Android was physically tested on Samsung Galaxy A52s 5G, Android 13, in Firefox Nightly. A signed standard-Firefox smoke test remains required after signing.

## After approval and signing

1. Create the public repository from the prepared initial commit and publish tag `v0.7.0-beta.1`.
2. Submit the XPI and source ZIP through AMO's self-distribution flow using the owner's Mozilla account.
3. Download the signed XPI and verify a permanent installation and browser restart on standard Firefox Android.
4. Upload the signed XPI, Chrome ZIP, matching source ZIP, and final checksums to the tagged GitHub release. Set the release as a prerelease.
5. Open the repository, tag, source download, and privacy-policy URLs from the published extension's About page. Verify downloads anonymously.

These steps are pending approval. The signed package and publicly reachable URLs cannot be verified before their creation. [Mozilla submission](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/) · [Reviewer source requirements](https://extensionworkshop.com/documentation/publish/source-code-submission/) · [Android installation](https://extensionworkshop.com/documentation/publish/install-self-distributed/)

## Optional community and support links

Publisher is Looplay Studios, business contact info@looplaystudios.com. The popup invitation is optional and has a Skip button. All filtering features work without joining or paying. Clicking the invitation opens an external English Brevo form; settings include the same link, PayPal support, and business email. No form, payment widget, analytics SDK, authentication, or registration backend is embedded. External HTTP requests occur only after a user clicks a link. The extension never receives an email address or payment credential and stores only an invitation-dismissed flag. Brevo manages mailing list PureView Users (ID 3) and double opt-in; PayPal manages payments. Both destinations and their privacy implications are disclosed.

The 0.7.0 UI supports English, Hebrew, and Arabic with RTL for Hebrew and Arabic. The added functionality is confined to UI and local language settings. All three model checksums and inference code are preserved.
