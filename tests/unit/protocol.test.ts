import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  CHUNK_SIZE,
  LEGACY_CHUNK_SIZE,
  encodeChunk,
  decodeChunk,
  clientMessageSchema,
  dataMessageSchema,
  safeName,
} from '../../packages/protocol/src/index';

describe('Dropy transfer protocol', () => {
  it('round-trips binary chunks and large offsets without corrupting bytes', () => {
    const id = randomUUID();
    const data = new Uint8Array([0, 1, 127, 255]).buffer;
    const chunk = decodeChunk(encodeChunk(id, 2 ** 34, data));
    expect(chunk.id).toBe(id);
    expect(chunk.offset).toBe(2 ** 34);
    expect(new Uint8Array(chunk.data)).toEqual(new Uint8Array(data));
  });
  it('rejects malformed and oversized chunk frames', () => {
    expect(() => decodeChunk(new ArrayBuffer(23))).toThrow();
    expect(() => decodeChunk(new ArrayBuffer(CHUNK_SIZE + 25))).toThrow();
    const frame = new ArrayBuffer(24);
    new DataView(frame).setBigUint64(16, 2n ** 63n);
    expect(() => decodeChunk(frame)).toThrow('offset');
  });
  it('validates protocol versions and bounded names', () => {
    const hello = {
      type: 'hello',
      version: 1,
      name: 'My phone',
      kind: 'phone',
      discoverable: true,
    };
    expect(clientMessageSchema.safeParse(hello).success).toBe(true);
    expect(clientMessageSchema.safeParse({ ...hello, version: 9 }).success).toBe(false);
    expect(clientMessageSchema.safeParse({ ...hello, name: 'x'.repeat(49) }).success).toBe(false);
  });
  it('rejects negative sizes, invalid checksums and oversized text', () => {
    expect(
      dataMessageSchema.safeParse({
        type: 'offer',
        file: { id: randomUUID(), name: 'a', size: -1, mime: '' },
      }).success,
    ).toBe(false);
    expect(
      dataMessageSchema.safeParse({ type: 'finish', id: randomUUID(), digest: 'success' }).success,
    ).toBe(false);
    expect(
      dataMessageSchema.safeParse({ type: 'text', id: randomUUID(), text: 'x'.repeat(16001) })
        .success,
    ).toBe(false);
  });
  it('negotiates larger chunks while retaining the original v1 default', () => {
    const legacy = { type: 'accept', id: randomUUID(), offset: 0 };
    expect(dataMessageSchema.safeParse(legacy).success).toBe(true);
    expect(dataMessageSchema.safeParse({ ...legacy, chunkSize: CHUNK_SIZE }).success).toBe(true);
    expect(dataMessageSchema.safeParse({ ...legacy, chunkSize: CHUNK_SIZE + 1 }).success).toBe(
      false,
    );
    expect(LEGACY_CHUNK_SIZE).toBe(16 * 1024);
    expect(CHUNK_SIZE + 24).toBe(64 * 1024);
  });
  it('keeps file names inside a single safe path component', () => {
    const result = safeName('../../test\\evil\u0000.txt');
    expect(result).not.toMatch(/[/\\]/);
    expect(result).not.toContain('\u0000');
    expect(result).not.toMatch(/^\./);
    expect(safeName('photo.jpg')).toBe('photo.jpg');
  });
  it('preserves Persian joining while bounding Unicode filenames and Windows reserved names', () => {
    expect(safeName('نیم\u200cفاصله.txt')).toBe('نیم\u200cفاصله.txt');
    expect(new TextEncoder().encode(safeName('ف'.repeat(255))).length).toBeLessThanOrEqual(240);
    expect(safeName('CON.txt')).toBe('_CON.txt');
    expect(safeName('nul')).toBe('_nul');
    expect(safeName('file.txt. ')).toBe('file.txt');
    expect(safeName('fake\u202egpj.exe')).not.toContain('\u202e');
    expect(safeName('📁'.repeat(255))).not.toContain('\ufffd');
  });
});
