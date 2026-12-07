import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '@noble/hashes/sha2.js';
import { encodeChunk, type DataMessage } from '../../packages/protocol/src/index';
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
  const send = vi.fn(async (_data: string | ArrayBuffer) => {});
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
