# Security policy

Dropy is an early development preview. Do not expose a LAN-configured server directly to the internet or treat this preview as independently security-audited.

- Use a trusted HTTPS origin and compare the connection verification code on both devices.
- The embedded Rust coordinator currently uses plain LAN WebSocket signaling. Native file transport separately uses mutual TLS 1.3 with exact certificate pins and matching comparison codes; browser file transport uses WebRTC/DTLS. A pin learned through unauthenticated signaling alone does not establish identity. Use a trusted network and compare codes. Authenticated/encrypted signaling setup is still pending.
- Native reconnections preserve the open app identities and peer certificate pin. A changed peer certificate requires pairing again; do not bypass this check to resume a file.
- Approve only devices and files you recognize. Device names are self-reported.
- Set `DROPY_DISCOVERY=off` for public deployments and reverse proxies. Configure explicit `APP_ORIGINS`.
- Keep TLS keys, tokens and `.env` out of Git. No credentials are needed in frontend build variables.
- Do not open executable or untrusted received files without inspecting them.

Please report suspected vulnerabilities through the repository's private vulnerability reporting channel if available. Avoid including private file contents, credentials or active invitation tokens in public issues. No private reporting channel is claimed to be configured automatically by this source tree.
