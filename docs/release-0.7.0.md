# PureView 0.7.0 public beta candidate

PureView is published by Looplay Studios and is completely free under AGPL-3.0. Every filtering feature is unrestricted. The long-term goal is 1,000,000 active users. Development is supported through voluntary financial support, sponsorships, and future business partnerships.

The first popup offers an optional community invitation with a Skip button. Joining opens the supplied Brevo form in a new tab after a click. Settings provide permanent registration and PayPal support links, the requested voluntary-support message, and a business/sponsorship contact at info@looplaystudios.com. Brevo manages the PureView Users list, ID 3, including double opt-in and unsubscribe management. The extension does not collect emails, manage subscriptions, process payments, or store donation status.

English, Hebrew, and Arabic cover all interface keys. Hebrew and Arabic use RTL layout. The hosted registration form is in English, and PayPal controls its page language. Source and third-party legal pages that use English are labeled accordingly. Privacy policies are included in all three languages.

The three production model files and inference implementation are retained. Community controls do not initialize a model, change a preset, or gate any filtering. External links have no trackers or embedded provider assets and open only through user interaction. Functional UI tests intercept outgoing requests and verify zero automatic contacts, skip/join persistence, unchanged filtering preferences, and mobile layouts.

Public release tag is `v0.7.0-beta.1` at the intended repository https://github.com/GilGrigorian/PureView. Publication and signing require owner approval. The Firefox XPI is unsigned until Mozilla signs it. A signed standard-Firefox Android installation and restart check remains part of release verification. A maintainer should test the hosted form's confirmation/unsubscribe emails and confirm the PayPal business profile before public release.
