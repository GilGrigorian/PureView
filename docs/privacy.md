# PureView privacy policy

Effective December 6, 2026 · [עברית](privacy-he.md) · [العربية](privacy-ar.md)

PureView loads its executable code, model, and runtime from the installed extension. Model inference, preprocessing and censorship run on your device. It has no telemetry, accounts, advertising, analytics endpoint, or image uploading.

To scan a displayed image, PureView reads its encoded bytes where available. It may request that same image again from its hosting site. Same-origin requests in the page can use the browser’s existing same-origin credentials. The extension’s fallback uses GET and omits credentials and the referrer. Its fallback disallows redirects and limits cross-origin requests to standard HTTPS ports on public-looking domain names. Website image hosts can see the image requests they receive.

PureView saves modesty presets, the selected audience, other preferences, and sites explicitly paused by the user to the browser’s extension-local storage. The list of paused sites is configuration. An extension-local IndexedDB cache stores up to 384 detection records. Records expire after three days and are cleaned up on a later cache open or lookup. Each record is keyed by a fingerprint of the encoded image bytes using a random key unique to the installation. It contains dimensions, detection labels and scores, and derived region coordinates. An analysis revision change invalidates the cache.

PureView does not store visited URLs, originals, thumbnails, raw segmentation pixels, or pose landmarks in that cache. It does not track browsing history or sync preferences. Open pages keep temporary image state and counters. The browser manages its HTTP cache separately. Use the browser’s extension settings to remove PureView and its local data.

| Permission or access | Purpose |
| --- | --- |
| `storage` | Saves global preferences and explicit site exceptions locally. |
| `offscreen` (Chromium) | Shares one hidden inference runtime across pages. Firefox uses an extension-local worker. |
| HTTP/HTTPS access | Injects early page protection, checks the active site, and retrieves eligible image assets from their image hosts. |

PureView does not request history, cookie-management, download, browsing-data, or screen-capture permissions. The browser controls extension access in private browsing and on restricted pages. PureView protects supported still images. Video, animated images, and images rendered into a webpage canvas are outside its detection scope.

PureView is published by Looplay Studios. Contact info@looplaystudios.com for privacy or business questions.

## Optional community registration and support

All filtering features are free and unrestricted. Community registration and financial support are voluntary and independent of filtering. The extension saves only whether the community invitation was skipped or its join link clicked. It does not record whether you registered or donated.

Only after you click Join community does the hosted Brevo form open in a new tab. The form is currently English-only. The extension does not collect your email address. Information you enter in the form is provided to Looplay Studios through Brevo, which manages the PureView Users mailing list, double opt-in confirmation, and unsubscribe requests. Read the notices on the hosted form and in its emails. Use the unsubscribe link in those emails to leave the list. Removing the extension does not cancel an external mailing-list subscription.

Only after you click Support via PayPal does the official https://paypal.me/LooplayStudios page open in a new tab. PayPal manages payment details, page language, and its own privacy terms. The extension does not handle money, payment credentials, or donation status. Brevo and PayPal may receive normal connection information such as your IP address and apply their own cookies when you visit. The extension makes no automatic requests to either provider. Business contact opens your mail application for info@looplaystudios.com after a click.
