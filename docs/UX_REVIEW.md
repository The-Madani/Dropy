# Interaction and workspace corrections — December 7, 2026

The owner reported browser-like zoom on Android, accidental exit on a single back
press, misplaced approvals and sent files on desktop, and repeated content across
platforms. Ease of use takes priority over adding features. This pass changes the
existing interface while preserving the approved logo, jade colors, Manrope and
Vazirmatn, languages, themes, transfer protocol and approval requirements.

## Workspace

- Incoming connection requests, file offers and unread messages share an attention
  area above the workspace on every screen. It stays visible while scrolling and
  has its own bounded scroll area for many requests. Accept and decline are labelled.
- Accepting a file from Settings or Devices returns to incoming transfers. Viewing
  an approved message opens the texts filter. A stale search cannot hide either.
- A compact send toolbar replaces the large illustrated drop area. The whole main
  area accepts file drops; text and links have one entry point.
- A single list contains current work and past transfers, with All, Sent, Received
  and Texts & links filters. Live entries replace their persisted metadata by ID.
  Active transfers lead; completed files stay where users saw them arrive.
- Browser receive rows retain their Save action. Discarding a temporary browser
  copy releases storage and leaves its history record. Historical entries do not
  pretend to offer a download. Sent and natively saved rows have no misleading
  dismiss control.
- Desktop devices sit beside the transfer list. On compact screens they follow it
  in the same document order. Device management remains available through navigation.
- Adding a device opens one connection dialog with Enter a code and My QR code
  choices. QR, address and invitation sharing are shown when requested. The old
  Receive files button, which opened the same pairing form, is removed.
- Selected files and text drafts survive pairing. An unfinished file selection is
  a normal inline action instead of an overlay covering content.

The separate History navigation destination, recent-history preview, permanently
visible QR rail and repeated privacy footer are removed. These changes consolidate
the same information without removing saved transfer records, verification codes,
manual pairing, discovery, rejection, cancellation or resume.

## Native interaction

Android WebView zoom support and built-in zoom controls are disabled in
`MainActivity`. System text scaling and the accessibility magnifier remain available.
Compact controls have 48px touch targets, and form text is 16px.

The Android back dispatcher first closes the current dialog or drawer, then returns
from another screen to Transfers. Back at the root requests confirmation; another
Back cancels that confirmation. Desktop window closure also requests confirmation.
The initial dialog focus is on Stay in Dropy. Only the explicit Exit action calls
Tauri's graceful exit API. The confirmation warns about active work and unsaved
temporary received files.

## Verification and remaining acceptance

The initial review used the development server without producing a production web
build, executable, installer or APK, as requested. Automated browser tests exercise
real file transfers; their native-back adapter is simulated, with separate unit
coverage of Tauri registration and desktop close prevention.

The owner subsequently authorized all packages. Rebuild the desktop and Android
candidates from the same committed revision; their verification reports identify
the exact source, package digests and remaining runtime acceptance checks.

Local screenshots in `.taste-skill/ux-review/` cover empty, waiting, incoming,
completed and pairing states. Two real browser peers supplied the transfer rows;
there is no demonstration data in the app. English/Persian, both themes and widths
320/360/390/768/1440 are included in the responsive review.

Android zoom, hardware/gesture Back, system font scaling and installed desktop close
behavior require runtime testing of the new native packages.
The owner's assessment of the new task flow is still an acceptance gate. This is
the first structural UX correction, not a claim that every usability issue is solved.

To check the shared interface without packaging:

```sh
npm run dev
# In a second terminal:
DROPY_E2E_BASE_URL=http://127.0.0.1:5173 npm run test:e2e
```

The existing default end-to-end configuration continues to use the packaged web
assets. The optional URL runs the same transfer scenarios against a running dev
server; the native-back simulation specifically needs that unbundled environment.
