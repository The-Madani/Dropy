# Dropy

Direct file sharing, a little closer. An English-first desktop and web application for moving files, text and links between devices on a local network. No accounts and no cloud file storage.

**Development preview, v0.1.0.** The web app and local signaling service are implemented. Tauri desktop source is included; native packaging and physical-device compatibility still require validation. This is not a claim of production readiness.

## Run locally

Requires **Node.js 24 or newer** and npm.

```sh
npm ci
npm run dev
```

Open `http://localhost:5173` on the host computer. The development server proxies signaling to port 8787. For a production web build with one local server:

```sh
npm run build
npm start
```

Open `http://localhost:8787`. On another device use the host computer's **LAN address**, not `localhost`. Both devices must open the same Dropy server. Allow the chosen port through your local firewall. Guest Wi-Fi/client isolation may block peer connections.

**Use trusted HTTPS for normal cross-device use.** Camera access and browser disk storage require a secure context; localhost is an exception only on the host computer. Plain HTTP LAN access has weaker signaling security and restricted browser capabilities. Never disable browser certificate checks as a workaround.

## What works

- English on first launch; optional Persian with RTL, with language and theme preferences saved locally.
- Responsive transfer workspace, devices, history, settings, light/dark/system themes.
- Real single-use QR invitations and 8-digit pairing codes; invitations expire after two minutes.
- Explicit connection approval, sender/receiver names and matching DTLS-fingerprint verification codes.
- Opt-in device visibility on the local signaling service. This is **not a Wi-Fi network scanner**.
- Direct, ordered WebRTC Data Channel file transfer; multiple simultaneous files and receive approval for each file.
- Bounded 16 KiB chunks, backpressure, receiver acknowledgments, SHA-256 integrity checks, percentage, speed and byte counts.
- Cancellation and checkpoint resume after a temporary send/connection interruption **while both sessions remain open**.
- Text and links with recipient approval. Links are never opened automatically.
- Local transfer metadata history, capped at 200 entries, with search, filters and clear history.
- Browser disk-backed temporary storage where supported; explicit Save file action after receipt.
- Tauri source with native save-dialog/file-write adapter. No placeholder brand logo; final logo is intentionally deferred.

## Connect two devices

1. Open the same Dropy server on both devices.
2. Scan an invitation, enter the other device's pairing code, or request a visible local device.
3. Accept the connection on the receiving device. Compare the six-digit security code on **both** devices.
4. Choose files and a connected recipient. The recipient accepts each file before any contents are sent.
5. Keep both apps open. On the web, click **Save file** when a received file is ready.

The signaling server only introduces devices and relays connection setup messages. File bytes and text messages use the direct peer channel; there is no file-upload endpoint, public STUN dependency or TURN relay. Direct-only operation intentionally fails with a useful error if the network blocks peer traffic.

## HTTPS and configuration

Copy `.env.example` to `.env`. The server loads it automatically. Vite loads `VITE_` build variables; never put a secret in any `VITE_` variable.

| Variable                | Purpose                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `HOST`, `PORT`          | Listening interface and port; defaults `0.0.0.0:8787`                                  |
| `TLS_KEY`, `TLS_CERT`   | Paths to a key/certificate trusted by **both** devices; enables HTTPS/WSS              |
| `APP_ORIGINS`           | Comma-separated browser origins allowed for a separate frontend/reverse proxy          |
| `DROPY_DISCOVERY`       | `on` for a trusted LAN service; **set `off` for public deployment or a reverse proxy** |
| `VITE_SIGNALING_ORIGIN` | Optional build-time default server origin for desktop/separate web deployments         |

For a local HTTPS deployment, obtain a certificate trusted by your devices, set the TLS paths, run `npm run build && npm start`, and open that HTTPS address on both devices. Keep keys outside the repository. A reverse proxy must forward WebSocket upgrades on `/signal` and route `/api` and web assets to this service. Forwarded requests are excluded from local discovery. IP addresses behind a reverse proxy do not establish LAN membership.

For packaged desktop apps, enter the server origin in **Settings → Connection server**, or set `VITE_SIGNALING_ORIGIN` before building. The desktop app is a client; it does not secretly start a bundled signaling service.

## Desktop

Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system, including Rust. Linux also requires the appropriate WebKitGTK and system development packages.

```sh
npm run desktop:dev
npm run desktop:build
```

Tauri uses the same React application with a separate native storage adapter. File permissions are restricted to the local application window and paths selected through the native save dialog. Cancelling a native receive may leave a **partial file** at the selected destination; Dropy never deletes a user-chosen destination automatically. An existing file selected for replacement can be truncated when receive is accepted.

No installer or native runtime has been validated in the current development environment because Rust and WebKitGTK development dependencies are missing. The final logo and platform icons will be added later.

## Storage, resume and privacy limits

- Web storage uses OPFS when available and checks remaining quota. Receipt into temporary browser storage is distinct from saving a file to Downloads.
- Fallback memory reception is limited to **128 MiB total** of retained files, with a 128 MiB per-file limit. Save and dismiss files to release it.
- Dismissing a received file removes its temporary copy. Abandoned OPFS copies older than 24 hours are cleaned on a later launch; the browser may evict data earlier.
- Resume uses receiver checkpoints in the same live session. Closing/reloading a page, closing the app, or losing the file handle ends resumability. This version does not promise restart-persistent resume.
- Mobile operating systems may suspend background tabs. Keep Dropy foregrounded.
- File metadata history stays in IndexedDB; text message contents remain in session memory, not history. Temporary file contents are local, not on the server.
- WebRTC encrypts the transport with DTLS. For peer authenticity use trusted HTTPS and compare the security codes; a friendly device name alone is not an identity proof.
- Pairing and discovery metadata (including device names and connection candidates) are visible to the signaling service. Server state is ephemeral and no payload logging is implemented.

## Development and checks

Code is automatically formatted with Prettier and checked with ESLint. See
[Code style and quality](docs/CODE_STYLE.md) for editor settings, Rust tools and conventions.

```sh
npm run format
npm run check
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

If a compatible Chrome is already installed, it can be used without downloading Playwright's browser:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome-stable npm run test:e2e
```

The end-to-end suite uses two isolated browser contexts and real WebRTC channels. It verifies downloaded bytes, concurrent/empty files, matching security codes, file rejection, text approval and resume after an injected transport-send interruption. It does not replace physical Android/iOS/Windows/macOS/Linux testing or a real Wi-Fi outage test. CI checks the web build, protocol/server tests and Chromium flows.

## Project structure

```text
apps/web/src/
  components/       Native dialog UI
  services/         Peer engine, streaming storage and history
  App.tsx           Transfer, devices, history and settings views
  styles.css        Shared responsive design tokens and themes
apps/signaling/src/ Local coordination and static web server
packages/protocol/  Versioned, validated messages and binary chunk framing
src-tauri/          Rust desktop host and restricted native permissions
tests/              Protocol/server and real-browser integration checks
docs/               Architecture, staged delivery and compatibility notes
```

## License

**GNU General Public License v3.0 only** (`GPL-3.0-only`). See [LICENSE](LICENSE). Fonts and dependencies retain their own licenses; the local fonts are Geist and Vazirmatn. The product is named **Dropy** throughout.
