import { describe, expect, it } from 'vitest';
import {
  invitationUrl,
  localOrigin,
  parsePairingTarget,
} from '../../apps/web/src/services/connection';

describe('local app connection addresses', () => {
  it('accepts local addresses and rejects public, credential-bearing or ambiguous endpoints', () => {
    for (const value of [
      'http://192.168.1.20:8787',
      'http://10.0.0.1:4567',
      'http://127.0.0.1:1234',
      'http://169.254.1.2:1234',
      'http://[::1]:1234',
    ]) {
      expect(localOrigin(value)).toBe(value);
    }
    for (const value of [
      'https://example.com',
      'http://8.8.8.8',
      'http://0.0.0.0',
      'http://localhost.evil.example',
      'http://user:password@192.168.1.2',
      'http://192.168.1.2/path',
      'http://192.168.1.2?token=secret',
      'file:///etc/passwd',
      'ws://192.168.1.2',
    ]) {
      expect(() => localOrigin(value)).toThrow();
    }
  });

  it('carries the host and invitation in the QR without requiring a public website', () => {
    const token = 'a'.repeat(64);
    const url = invitationUrl('http://192.168.1.20:4567', token, true);
    expect(url).toMatch(/^dropy:\/\/pair\?/);
    expect(parsePairingTarget(url)).toEqual({
      origin: 'http://192.168.1.20:4567',
      credential: token,
    });
    expect(new URL(url).searchParams.has('pair')).toBe(false);
  });

  it('keeps the code-only path available without a camera', () => {
    expect(parsePairingTarget('1234 5678')).toEqual({ credential: '12345678' });
    expect(parsePairingTarget('1234-5678')).toEqual({ credential: '12345678' });
    expect(() => parsePairingTarget('1234')).toThrow();
    expect(() =>
      parsePairingTarget('dropy://pair?origin=https://example.com#pair=' + 'a'.repeat(64)),
    ).toThrow();
  });
});
