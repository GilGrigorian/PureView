# Install and test PureView on Android

PureView 0.6.0 targets Firefox for Android 142 or later. The local XPI is an unsigned development package. Use Firefox Nightly for the USB test below. A permanent installation on a release browser requires an appropriately signed build and any approval required by the device provider. [Private beta signing and installation](android-beta.md) · [Firefox development installation](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/)

## Temporary installation on a test phone

1. On the development computer, run `npm ci` and `npm run build` from the PureView workspace. Install Android Platform Tools and put `adb` on the PATH.
2. On a phone that permits development testing, install Firefox Nightly for Developers, open a browser tab, and enable **Remote debugging via USB** in Firefox settings. Enable **USB debugging** in Android Developer options if permitted by the device administrator.
3. Connect the phone by USB. Accept the debugging prompt for your computer. Run `adb devices -l` and use the serial whose state is `device`.
4. In PowerShell, replace `YOUR_SERIAL` with that serial and run the command below. Leave the process running while testing.

```powershell
npx.cmd --yes web-ext run --target=firefox-android --source-dir=dist/firefox-android --adb-device YOUR_SERIAL --firefox-apk org.mozilla.fenix --no-reload
```

5. In Firefox on the phone, open the browser menu and select **Extensions** and **PureView**. Grant access to websites if asked. Choose **Strict** and open **Advanced modesty settings** to verify the options page opens. If the browser or device administrator blocks developer installation, use an authorized test device or ask the provider for an approved installation path.

The add-on package is `dist/pureview-0.6.0-firefox-android.xpi`. The command above uses the matching unpacked directory. A privately signed XPI can be installed through Firefox for Android’s **Install Extension from File** workflow on an approved device. [Mozilla file installation instructions](https://extensionworkshop.com/documentation/publish/install-self-distributed/)

## Verify protection on the phone

Start `npm run fixture` on the computer. In a second terminal run `adb -s YOUR_SERIAL reverse tcp:4173 tcp:4173`. Then open `http://127.0.0.1:4173/mobile` in Firefox on the phone.

| Check | What to observe |
| --- | --- |
| First scan | The delayed runner remains concealed until Strict displays the photograph with opaque black masks. Reload and repeat. |
| Dynamic content | Tap **Append a runner photograph**. The added image stays concealed until its mask is ready. |
| Scroll and rotate | Scroll to the lower image. Rotate from portrait to landscape and back. The source changes, concealment applies again, and the new image gets its own result. |
| Settings | Switch from Strict to Basic and back on the same page. In Advanced, choose Hebrew, verify right-to-left controls fit in portrait, and edit a category to select Custom. |
| Backgrounding | Start a slow reload, go to the Android home screen, then return. The page keeps unapproved images concealed while analysis resumes. |
| Restart | With an approved persistent installation, force-stop Firefox in Android’s app settings, reopen it, and return to the same fixture. Verify the preset persisted and the previously scanned image is masked. A temporary developer add-on can be removed at browser restart. |
| Memory and timing | Compare a first Strict load and a warm replay. Take the memory sample shown below after each, and record the phone model, Android build, Firefox version, and preset. |

```powershell
adb -s YOUR_SERIAL shell dumpsys meminfo org.mozilla.fenix
adb -s YOUR_SERIAL shell top -b -n 1
```

For a persistent-cache check, leave the browser open for at least 45 seconds with PureView’s popup closed, then reload the fixture. In the debugger, query the model status from the PureView options page after the image has been approved. An idle model status after successful masking indicates the scan was answered without initializing NudeNet. Other images or tabs can independently start a model session.

```js
await browser.runtime.sendMessage({ type: 'model-status' })
```

## Debugging

- On desktop Firefox, open `about:debugging`, enable USB devices, select the connected phone, and select **Connect**. Use **Main Process** under **Processes** to see extension errors and the inference worker. Inspect the fixture tab to check that the image moves from `data-pureview-image="pending"` to `masked` or `clear`. A blocked result stays concealed. [Firefox remote debugging](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/)
- Use `adb -s YOUR_SERIAL logcat` for Android or Firefox process errors. The extension has no telemetry. Keep any screenshots and console excerpts from personal browsing private.
- The repository’s GeckoDriver suite can exercise the Firefox package when an authorized Android device or emulator is online. Set `PV_ANDROID_SERIAL` to its serial, `PV_ADB` and `PV_GECKODRIVER` to the tool paths, and run `npm run test:firefox`. It loads the local XPI temporarily, uses `adb reverse` for the fixture port, and captures app PSS. For desktop Gecko, unset `PV_ANDROID_SERIAL` and set `PV_FIREFOX` if Firefox is outside its standard install location. [GeckoDriver Android capabilities](https://developer.mozilla.org/en-US/docs/Web/WebDriver/Reference/Capabilities/firefoxOptions)
- End the local connection with `adb -s YOUR_SERIAL reverse --remove tcp:4173`.
