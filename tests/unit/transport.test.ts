import { afterEach, describe, expect, it, vi } from 'vitest';
import { transportError, transportSupport } from '../../apps/web/src/services/transport';
import { verificationCode } from '../../apps/web/src/services/webrtc';

afterEach(() => vi.unstubAllGlobals());

describe('transfer capability detection', () => {
  it('distinguishes an insecure origin from an unavailable transport', () => {
    vi.stubGlobal('isSecureContext', false);
    vi.stubGlobal('RTCPeerConnection', undefined);
    expect(transportSupport()).toEqual({ available: false, reason: 'insecure-context' });
    expect(transportError(transportSupport())).toContain('trusted HTTPS');
  });

  it('reports missing WebRTC APIs without constructing a peer connection', () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('RTCPeerConnection', undefined);
    vi.stubGlobal('RTCDataChannel', undefined);
    expect(transportSupport()).toEqual({ available: false, reason: 'webrtc-unavailable' });
    expect(transportError(transportSupport())).toContain('native transport');
  });

  it('requires a data channel as well as a peer connection', () => {
    const peer = vi.fn();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('RTCPeerConnection', peer);
    vi.stubGlobal('RTCDataChannel', undefined);
    expect(transportSupport().available).toBe(false);
    vi.stubGlobal('RTCDataChannel', vi.fn());
    expect(transportSupport()).toEqual({ available: true });
    expect(peer).not.toHaveBeenCalled();
  });

  it('uses the native backend when the WebView has no WebRTC APIs', () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    vi.stubGlobal('RTCPeerConnection', undefined);
    vi.stubGlobal('RTCDataChannel', undefined);
    expect(transportSupport()).toEqual({ available: true });
  });
});

describe('peer certificate verification', () => {
  const fingerprint = (value: string) =>
    `v=0\r\na=fingerprint:sha-256 ${Array(32).fill(value).join(':')}\r\n`;

  it('shows the same six-digit code to both peers, including lowercase fingerprints', () => {
    const code = verificationCode(fingerprint('AB'), fingerprint('CD'));
    expect(code).toMatch(/^\d{3} \d{3}$/);
    expect(verificationCode(fingerprint('cd'), fingerprint('ab'))).toBe(code);
    expect(verificationCode(fingerprint('AB'), fingerprint('EF'))).not.toBe(code);
  });

  it('never generates a security code from missing or malformed fingerprints', () => {
    expect(() => verificationCode('', fingerprint('AB'))).toThrow('fingerprint');
    expect(() => verificationCode(fingerprint('AB'), 'a=fingerprint:sha-256 12:34')).toThrow(
      'fingerprint',
    );
  });
});
