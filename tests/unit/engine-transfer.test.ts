import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  CHUNK_SIZE,
  LEGACY_CHUNK_SIZE,
  decodeChunk,
  encodeChunk,
  type DataMessage,
} from '../../packages/protocol/src/index';
import type { TransportEvents } from '../../apps/web/src/services/transport';
import type { Sink } from '../../apps/web/src/services/storage';

const { connectSignal, createPeerTransport, makeSink, historyStore } = vi.hoisted(() => ({
  connectSignal: vi.fn(),
  createPeerTransport: vi.fn(),
  makeSink: vi.fn(),
  historyStore: { add: vi.fn(), list: vi.fn() },
}));
vi.mock('../../apps/web/src/services/signaling', () => ({
  connectSignal,
  trustCoordinator: vi.fn(),
}));
vi.mock('../../apps/web/src/services/runtime', () => ({
  isNative: () => true,
  localRuntime: async () => ({
    origin: 'http://127.0.0.1:40000',
    networkUrls: ['http://192.168.1.2:40000'],
    protocolVersion: 1,
  }),
}));
vi.mock('../../apps/web/src/services/storage', () => ({
  historyStore,
  makeSink,
  cleanOldTemporaryFiles: vi.fn(),
}));
vi.mock('../../apps/web/src/services/transport', () => ({
  transportSupport: () => ({ available: true, kind: 'native' }),
  createPeerTransport,
  transportError: vi.fn(),
}));

const peer = { id: '11111111-1111-4111-8111-111111111111', name: 'Phone', kind: 'phone' };
const file = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'آزمایش.txt',
  size: 3,
  mime: 'text/plain',
};
const bytes = new Uint8Array([1, 2, 3]);
const digest = Array.from(sha256(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');

function storage(value: string | null = null) {
  const values = new Map<string, string>(value ? [['dropy.settings', value]] : []);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, text: string) => values.set(key, text),
    removeItem: (key: string) => values.delete(key),
  };
}

async function connectedEngine() {
  let message!: (text: string) => void;
  let events!: TransportEvents;
  const send = vi.fn(async (data: string | ArrayBuffer) => {
    if (typeof data !== 'string') {
      const chunk = decodeChunk(data);
      void events.message(
        JSON.stringify({ type: 'ack', id: chunk.id, offset: chunk.offset + chunk.data.byteLength }),
      );
    }
  });
  connectSignal.mockImplementation(async (_origin, handlers) => {
    message = handlers.message;
    return { isOpen: true, send: vi.fn(async () => {}), close: vi.fn(async () => {}) };
  });
  createPeerTransport.mockImplementation((_initiator, handlers) => {
    events = handlers;
    return {
      isOpen: true,
      bufferedAmount: 0,
      maxMessageSize: 65536,
      start: async () => handlers.open('123 456'),
      send,
      close: vi.fn(),
    };
  });
  const { DropyEngine } = await import('../../apps/web/src/services/engine');
  const engine = new DropyEngine();
  engine.join('12345678', 'http://192.168.1.20:41234');
  await vi.waitFor(() => expect(message).toBeTypeOf('function'));
  message(JSON.stringify({ type: 'paired', device: peer, initiator: false }));
  return {
    engine,
    events,
    sent: () =>
      send.mock.calls.flatMap(([data]) => (typeof data === 'string' ? [JSON.parse(data)] : [])),
    binaryFrames: () =>
      send.mock.calls.flatMap(([data]) => (typeof data === 'string' ? [] : [data])),
    control: (data: DataMessage) => events.message(JSON.stringify(data)),
  };
}

function sink(): Sink {
  return {
    write: vi.fn(async () => {}),
    finish: vi.fn(async () => null),
    abort: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
    location: 'private cache',
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('location', { origin: 'http://tauri.localhost' });
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  historyStore.list.mockResolvedValue([]);
  historyStore.add.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('receive finalization', () => {
  it('processes other messages and cancellation while a save picker is open', async () => {
    const target = sink();
    let finish!: (blob: null) => void;
    vi.mocked(target.finish).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    makeSink.mockResolvedValue(target);
    const { engine, control, events, sent } = await connectedEngine();
    await control({ type: 'offer', file });
    await engine.acceptFile(file.id);
    expect(sent()).toContainEqual({
      type: 'accept',
      id: file.id,
      offset: 0,
      chunkSize: CHUNK_SIZE,
    });
    await events.message(encodeChunk(file.id, 0, bytes.buffer));
    await control({ type: 'finish', id: file.id, digest });
    expect(engine.getSnapshot().transfers[0].status).toBe('verifying');

    const other = { ...file, id: '33333333-3333-4333-8333-333333333333' };
    await control({ type: 'offer', file: other });
    expect(engine.getSnapshot().transfers[1].status).toBe('offered');
    await control({ type: 'finish', id: file.id, digest });
    await control({ type: 'offer', file });
    expect(target.finish).toHaveBeenCalledOnce();
    expect(engine.getSnapshot().transfers[0].status).toBe('verifying');

    await control({ type: 'cancel', id: file.id, reason: 'Sender cancelled.' });
    expect(target.abort).toHaveBeenCalledOnce();
    finish(null);
    await vi.waitFor(() => expect(target.dispose).toHaveBeenCalledOnce());
    expect(engine.getSnapshot().transfers[0].status).toBe('cancelled');
    expect(sent()).not.toContainEqual({ type: 'complete', id: file.id });
  });

  it('saves only once and acknowledges repeated finish or offer messages after completion', async () => {
    const target = sink();
    makeSink.mockResolvedValue(target);
    const { engine, control, events, sent } = await connectedEngine();
    await control({ type: 'offer', file });
    await engine.acceptFile(file.id);
    await events.message(encodeChunk(file.id, 0, bytes.buffer));
    await control({ type: 'finish', id: file.id, digest });
    await vi.waitFor(() => expect(engine.getSnapshot().transfers[0].status).toBe('completed'));
    await control({ type: 'finish', id: file.id, digest });
    await control({ type: 'offer', file });
    expect(target.finish).toHaveBeenCalledOnce();
    expect(sent().filter((message) => message.type === 'complete')).toHaveLength(3);
    expect(historyStore.add).toHaveBeenCalledOnce();
  });

  it('batches native acknowledgements but always acknowledges the final partial window', async () => {
    const target = sink();
    makeSink.mockResolvedValue(target);
    const { engine, control, events, sent } = await connectedEngine();
    const largeFile = { ...file, size: CHUNK_SIZE * 5 };
    const data = new Uint8Array(CHUNK_SIZE);
    await control({ type: 'offer', file: largeFile });
    await engine.acceptFile(file.id);

    for (let index = 0; index < 4; index++) {
      await events.message(encodeChunk(file.id, index * CHUNK_SIZE, data.slice().buffer));
    }
    const acknowledgements = () => sent().filter((message) => message.type === 'ack');
    expect(acknowledgements()).toEqual([{ type: 'ack', id: file.id, offset: CHUNK_SIZE * 4 }]);

    await events.message(encodeChunk(file.id, CHUNK_SIZE * 4, data.slice().buffer));
    expect(acknowledgements()).toEqual([
      { type: 'ack', id: file.id, offset: CHUNK_SIZE * 4 },
      { type: 'ack', id: file.id, offset: CHUNK_SIZE * 5 },
    ]);
  });

  it('releases a legacy sender at its 256 KiB in-flight limit', async () => {
    const target = sink();
    makeSink.mockResolvedValue(target);
    const { engine, control, events, sent } = await connectedEngine();
    const transferSize = LEGACY_CHUNK_SIZE * 16 + 1;
    const legacyFile = { ...file, size: transferSize };
    const data = new Uint8Array(LEGACY_CHUNK_SIZE);
    await control({ type: 'offer', file: legacyFile });
    await engine.acceptFile(file.id);

    for (let index = 0; index < 16; index++) {
      await events.message(encodeChunk(file.id, index * LEGACY_CHUNK_SIZE, data.slice().buffer));
    }
    expect(sent().filter((message) => message.type === 'ack')).toEqual([
      { type: 'ack', id: file.id, offset: LEGACY_CHUNK_SIZE * 16 },
    ]);

    await events.message(encodeChunk(file.id, LEGACY_CHUNK_SIZE * 16, new Uint8Array([1]).buffer));
    expect(sent().filter((message) => message.type === 'ack')).toEqual([
      { type: 'ack', id: file.id, offset: LEGACY_CHUNK_SIZE * 16 },
      { type: 'ack', id: file.id, offset: transferSize },
    ]);
  });

  it('cancels corrupt contents without opening a save picker', async () => {
    const target = sink();
    makeSink.mockResolvedValue(target);
    const { engine, control, events } = await connectedEngine();
    await control({ type: 'offer', file });
    await engine.acceptFile(file.id);
    await events.message(encodeChunk(file.id, 0, bytes.buffer));
    await control({ type: 'finish', id: file.id, digest: '0'.repeat(64) });
    expect(engine.getSnapshot().transfers[0].status).toBe('cancelled');
    expect(target.abort).toHaveBeenCalledOnce();
    expect(target.finish).not.toHaveBeenCalled();
  });
});

describe('transfer chunk negotiation', () => {
  it('uses the larger negotiated chunks and preserves ordered acknowledgements', async () => {
    const { engine, control, binaryFrames, sent } = await connectedEngine();
    const file = new File([new Uint8Array(1024 * 1024)], 'large.bin');
    expect(engine.sendFiles(peer.id, [file])).toBe(true);
    const transfer = engine.getSnapshot().transfers[0];
    await control({ type: 'accept', id: transfer.id, offset: 0, chunkSize: CHUNK_SIZE });
    await vi.waitFor(() => expect(sent().some((message) => message.type === 'finish')).toBe(true));

    const chunks = binaryFrames().map(decodeChunk);
    expect(chunks).toHaveLength(17);
    expect(chunks.map(({ offset }) => offset)).toEqual(
      Array.from({ length: chunks.length }, (_, index) => index * CHUNK_SIZE),
    );
    expect(chunks.at(-1)?.data.byteLength).toBe(1024 * 1024 - CHUNK_SIZE * 16);
    await control({ type: 'complete', id: transfer.id });
    expect(engine.getSnapshot().transfers[0].status).toBe('completed');
  });

  it('falls back to 16 KiB chunks when communicating with an older v1 receiver', async () => {
    const { engine, control, binaryFrames, sent } = await connectedEngine();
    const file = new File([new Uint8Array(1024 * 1024)], 'legacy.bin');
    expect(engine.sendFiles(peer.id, [file])).toBe(true);
    const transfer = engine.getSnapshot().transfers[0];
    await control({ type: 'accept', id: transfer.id, offset: 0 });
    await vi.waitFor(() => expect(sent().some((message) => message.type === 'finish')).toBe(true));

    const chunks = binaryFrames().map(decodeChunk);
    expect(chunks).toHaveLength(64);
    expect(chunks.every(({ data }) => data.byteLength === LEGACY_CHUNK_SIZE)).toBe(true);
  });
});

describe('saved settings recovery', () => {
  it.each(['null', '[]', '42', '"wrong"', '{broken'])('recovers from %s', async (value) => {
    vi.stubGlobal('localStorage', storage(value));
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    expect(new DropyEngine().getSnapshot().settings).toMatchObject({
      name: 'My phone',
      discoverable: true,
    });
  });

  it('normalizes blank names and invalid visibility settings', async () => {
    vi.stubGlobal('localStorage', storage('{"name":"  ","discoverable":"yes"}'));
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    expect(new DropyEngine().getSnapshot().settings).toMatchObject({
      name: 'My device',
      discoverable: true,
    });
  });
  it('discards an invalid saved host and keeps discovery disabled until selected', async () => {
    vi.stubGlobal('localStorage', storage('{"server":"https://untrusted.example"}'));
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    expect(new DropyEngine().getSnapshot().settings).toMatchObject({
      server: '',
      networkDiscovery: false,
    });
  });
  it('connects when persistent and session storage are blocked', async () => {
    const blocked = {
      getItem() {
        throw new Error('Blocked');
      },
      setItem() {
        throw new Error('Blocked');
      },
      removeItem() {
        throw new Error('Blocked');
      },
    };
    vi.stubGlobal('localStorage', blocked);
    vi.stubGlobal('sessionStorage', blocked);
    const { engine } = await connectedEngine();
    expect(engine.getSnapshot().peers[0].state).toBe('connected');
  });
});

describe('text delivery and recovery', () => {
  it('accepts escaped text within the transport limit and acknowledges duplicate delivery without duplicate history', async () => {
    const { engine, control, sent } = await connectedEngine();
    const text = '"'.repeat(15000);
    await control({ type: 'text', id: file.id, text });
    expect(engine.getSnapshot().texts[0].text).toBe(text);
    engine.acceptText(file.id);
    engine.acceptText(file.id);
    await control({ type: 'text', id: file.id, text });
    expect(sent().filter((message) => message.type === 'text-ack')).toHaveLength(2);
    expect(historyStore.add).toHaveBeenCalledOnce();
  });

  it('retries pending messages after reconnection and records a repeated acknowledgement only once', async () => {
    const { engine, events, control, sent } = await connectedEngine();
    expect(engine.sendText(peer.id, 'سلام')).toBe(true);
    const message = engine.getSnapshot().texts[0];
    events.open('123 456');
    expect(sent().filter((message) => message.type === 'text')).toHaveLength(2);
    await control({ type: 'text-ack', id: message.id });
    await control({ type: 'text-ack', id: message.id });
    expect(engine.getSnapshot().texts[0].status).toBe('delivered');
    expect(historyStore.add).toHaveBeenCalledOnce();
  });

  it('rejects messages whose escaped encoding exceeds a native frame', async () => {
    const { engine, sent } = await connectedEngine();
    expect(engine.sendText(peer.id, '\u0000'.repeat(16000))).toBe(false);
    expect(engine.getSnapshot().texts).toHaveLength(0);
    expect(sent().filter((message) => message.type === 'text')).toHaveLength(0);
  });
});
