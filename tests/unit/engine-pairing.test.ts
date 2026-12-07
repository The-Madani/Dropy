import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { connectSignal } = vi.hoisted(() => ({ connectSignal: vi.fn() }));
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
  historyStore: {},
  makeSink: vi.fn(),
  cleanOldTemporaryFiles: vi.fn(),
}));
vi.mock('../../apps/web/src/services/transport', () => ({
  transportSupport: () => ({ available: true, kind: 'native' }),
  createPeerTransport: vi.fn(),
  transportError: vi.fn(),
}));

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('location', { origin: 'http://tauri.localhost' });
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  connectSignal.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe('native address and code pairing', () => {
  it('switches from its own coordinator and sends the Persian code after the selected host welcomes it', async () => {
    const connections: { origin: string; message: (text: string) => void; sent: string[] }[] = [];
    connectSignal.mockImplementation(async (origin, handlers) => {
      const sent: string[] = [];
      connections.push({ origin, message: handlers.message, sent });
      return {
        isOpen: true,
        send: async (text: string) => {
          sent.push(text);
        },
        close: async () => {},
      };
    });
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    const engine = new DropyEngine();
    engine.updateSettings({ ...engine.getSnapshot().settings, server: 'http://127.0.0.1:40000' });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    connections[0].message(
      JSON.stringify({
        type: 'welcome',
        resume: 'first',
        device: { id: 'first' },
        discovery: true,
      }),
    );
    expect(engine.join('۱۲۳۴ ۵۶۷۸', 'http://192.168.1.20:41234')).toBe(true);
    expect(engine.getSnapshot().invite).toBeUndefined();
    await vi.waitFor(() => expect(connections).toHaveLength(2));
    expect(connections[1].origin).toBe('http://192.168.1.20:41234');
    expect(connections[1].sent.some((text) => JSON.parse(text).type === 'join')).toBe(false);
    connections[1].message(
      JSON.stringify({
        type: 'welcome',
        resume: 'second',
        device: { id: 'second' },
        discovery: true,
      }),
    );
    expect(connections[1].sent.map((text) => JSON.parse(text))).toContainEqual({
      type: 'join',
      credential: '12345678',
    });
  });

  it('keeps a join pending during connection setup and rejects invalid endpoints without changing settings', async () => {
    let welcome!: (text: string) => void;
    const sent: string[] = [];
    connectSignal.mockImplementation(async (_origin, handlers) => {
      welcome = handlers.message;
      return {
        isOpen: true,
        send: async (text: string) => {
          sent.push(text);
        },
        close: async () => {},
      };
    });
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    const engine = new DropyEngine();
    expect(engine.join('12345678', 'https://example.com')).toBe(false);
    expect(engine.getSnapshot().settings.server).toBe('');
    expect(connectSignal).not.toHaveBeenCalled();
    expect(engine.join('12345678', 'http://192.168.1.20:41234')).toBe(true);
    await vi.waitFor(() => expect(welcome).toBeTypeOf('function'));
    welcome(
      JSON.stringify({
        type: 'welcome',
        resume: 'second',
        device: { id: 'second' },
        discovery: true,
      }),
    );
    expect(sent.map((text) => JSON.parse(text))).toContainEqual({
      type: 'join',
      credential: '12345678',
    });
  });

  it('requests a discovered host only after connecting to its coordinator', async () => {
    let welcome!: (text: string) => void;
    const sent: string[] = [];
    connectSignal.mockImplementation(async (_origin, handlers) => {
      welcome = handlers.message;
      return {
        isOpen: true,
        send: async (text: string) => {
          sent.push(text);
        },
        close: async () => {},
      };
    });
    const { DropyEngine } = await import('../../apps/web/src/services/engine');
    const engine = new DropyEngine();
    engine.requestNearby({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Phone',
      kind: 'phone',
      origin: 'http://192.168.43.1:40001',
    });
    await vi.waitFor(() => expect(welcome).toBeTypeOf('function'));
    expect(sent.map((text) => JSON.parse(text).type)).not.toContain('request');
    welcome(
      JSON.stringify({ type: 'welcome', resume: 'new', device: { id: 'second' }, discovery: true }),
    );
    expect(sent.map((text) => JSON.parse(text))).toContainEqual({
      type: 'request',
      target: '11111111-1111-4111-8111-111111111111',
    });
  });
});
