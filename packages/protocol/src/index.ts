import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
// Native frames are capped at 64 KiB; leave room for the 24-byte chunk header.
export const CHUNK_SIZE = 64 * 1024 - 24;
// A missing chunkSize in `accept` identifies a peer on the older v1 protocol.
export const LEGACY_CHUNK_SIZE = 16 * 1024;
export const MAX_MEMORY_FILE = 128 * 1024 * 1024;
export const MAX_FILE_SIZE = 1024 ** 4;
export const deviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(48),
  kind: z.enum(['desktop', 'laptop', 'phone', 'tablet']),
});
export type Device = z.infer<typeof deviceSchema>;
export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    version: z.literal(1),
    name: deviceSchema.shape.name,
    kind: deviceSchema.shape.kind,
    resume: z.string().max(128).optional(),
    discoverable: z.boolean(),
  }),
  z.object({ type: z.literal('invite') }),
  z.object({ type: z.literal('join'), credential: z.string().min(6).max(128) }),
  z.object({ type: z.literal('request'), target: z.string().uuid() }),
  z.object({ type: z.literal('answer'), requestId: z.string().uuid(), accept: z.boolean() }),
  z.object({ type: z.literal('signal'), target: z.string().uuid(), data: z.unknown() }),
  z.object({ type: z.literal('disconnect'), target: z.string().uuid() }),
  z.object({ type: z.literal('update'), name: deviceSchema.shape.name, discoverable: z.boolean() }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type ServerMessage =
  | { type: 'welcome'; device: Device; resume: string; discovery: boolean }
  | { type: 'devices'; devices: Device[] }
  | { type: 'invite'; token: string; code: string; expires: number }
  | { type: 'request'; requestId: string; device: Device }
  | { type: 'requested'; device: Device }
  | { type: 'paired'; device: Device; initiator: boolean }
  | { type: 'signal'; from: string; data: unknown }
  | { type: 'disconnected'; id: string }
  | { type: 'error'; message: string };

const fileMeta = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(255),
  size: z.number().int().min(0).max(MAX_FILE_SIZE),
  mime: z.string().max(256),
});
export const dataMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('offer'), file: fileMeta }),
  z.object({
    type: z.literal('accept'),
    id: z.string().uuid(),
    offset: z.number().int().nonnegative(),
    chunkSize: z.number().int().min(1).max(CHUNK_SIZE).optional(),
  }),
  z.object({
    type: z.literal('ack'),
    id: z.string().uuid(),
    offset: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal('finish'),
    id: z.string().uuid(),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.object({ type: z.literal('complete'), id: z.string().uuid() }),
  z.object({ type: z.literal('cancel'), id: z.string().uuid(), reason: z.string().max(200) }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('text'), id: z.string().uuid(), text: z.string().min(1).max(16000) }),
  z.object({ type: z.literal('text-ack'), id: z.string().uuid() }),
]);
export type DataMessage = z.infer<typeof dataMessageSchema>;
export type FileMeta = z.infer<typeof fileMeta>;

// A fixed binary header lets multiple files share one ordered channel safely.
export function encodeChunk(id: string, offset: number, data: ArrayBuffer): ArrayBuffer {
  const output = new Uint8Array(24 + data.byteLength);
  output.set(
    id
      .replaceAll('-', '')
      .match(/.{2}/g)!
      .map((hex) => parseInt(hex, 16)),
  );
  new DataView(output.buffer).setBigUint64(16, BigInt(offset));
  output.set(new Uint8Array(data), 24);
  return output.buffer;
}
export function decodeChunk(buffer: ArrayBuffer) {
  if (buffer.byteLength < 24 || buffer.byteLength > CHUNK_SIZE + 24) {
    throw new Error('Invalid chunk size');
  }
  const hex = Array.from(new Uint8Array(buffer, 0, 16), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const offset = Number(new DataView(buffer).getBigUint64(16));
  if (!Number.isSafeInteger(offset)) {
    throw new Error('Invalid offset');
  }
  return { id, offset, data: buffer.slice(24) };
}

export function safeName(name: string) {
  // eslint-disable-next-line no-control-regex -- Remove ASCII control characters from file names.
  const unsafeCharacters = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069/\\:*?"<>|]/g;

  const clean = name.replace(unsafeCharacters, '_').replace(/^\.+/, '_').trim();
  let result = '';
  let length = 0;
  const encoder = new TextEncoder();
  // Native filesystems commonly cap a component at 255 UTF-8 bytes. Keep whole
  // code points and Persian ZWNJ while leaving room for platform suffixes.
  for (const character of clean) {
    length += encoder.encode(character).length;
    if (length > 240) {
      break;
    }
    result += character;
  }
  result = result.replace(/[. ]+$/, '') || 'download';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(result)) {
    result = `_${result}`;
  }
  return result;
}
