# Install PureView beta

## Firefox for Android

Use Firefox for Android 142 or later on a device whose administrator permits Firefox and extensions. Download the **signed** PureView XPI from the [official beta release](https://github.com/GilGrigorian/PureView/releases/tag/v0.7.0-beta.1).

1. Open Firefox **Settings**, then **About Firefox**.
2. Tap the Firefox logo five times in quick succession.
3. Return to Settings and choose **Install Extension from File**.
4. Select the signed XPI and approve the requested website access.
5. Open **Extensions → PureView** to choose a preset or advanced settings.

If Firefox rejects an unsigned package, obtain the signed release. The development package needs the Nightly USB workflow described in [developer installation](android.md). Managed or filtered devices require their provider's approval. [Mozilla installation guide](https://extensionworkshop.com/documentation/publish/install-self-distributed/)

For updates, install the later signed release with the same extension ID. This beta has no custom automatic update server. To remove PureView, use Firefox's Extensions settings and remove the extension.

## Desktop Chrome

1. Download and extract `pureview-0.7.0-chrome-desktop.zip` from the same release.
2. Open `chrome://extensions` in Chrome 116 or later and enable **Developer mode**.
3. Select **Load unpacked** and choose the extracted folder containing `manifest.json`.
4. Open a website, then open PureView from the extensions menu.

For an update, extract to the existing installation folder and reload the extension. Removing and reinstalling can change its identity and local data.

PureView needs HTTP/HTTPS website access to conceal images before analysis. It scans locally using bundled models. Videos and animated content are outside its scope. [Privacy and permissions](privacy.md)

Registration and financial support are optional. All filtering works without joining or paying. Choose English, Hebrew, or Arabic in Advanced modesty settings.
