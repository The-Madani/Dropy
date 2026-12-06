import { afterEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { NativeTransport } from '../../apps/web/src/services/native-transport';
import type { TransportEvents } from '../../apps/web/src/services/transport';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const signal = {
  transport: 'dropy-tls-v1',
  session: '96274d48-0398-4852-9123-269e0bc46acc',
  addresses: ['127.0.0.1:12345'],
  certificate: [48, 1, 2],
};

function packet(kind: number, text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  const output = new Uint8Array(bytes.length + 1);
  output[0] = kind;
  output.set(bytes, 1);
  return output.buffer;
}

function setup(initial: ArrayBuffer[], initiator = false) {
  const peers = new Map<
    string,
    { packets: ArrayBuffer[]; waiting?: (packet: ArrayBuffer) => void }
  >();
  let currentId = '';
  const push = (value: ArrayBuffer, id = currentId) => {
    const peer = peers.get(id)!;
    if (peer.waiting) {
      const resolve = peer.waiting;
      peer.waiting = undefined;
      resolve(value);
    } else {
      peer.packets.push(value);
    }
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'native_peer_create') {
      currentId = `peer-${peers.size + 1}`;
      peers.set(currentId, { packets: peers.size ? [] : [...initial] });
      return currentId;
    }
    if (command === 'native_peer_poll') {
      const peer = peers.get((args as { id: string }).id)!;
      return peer.packets.length
        ? peer.packets.shift()
        : new Promise<ArrayBuffer>((resolve) => {
            peer.waiting = resolve;
          });
    }
    if (command === 'native_peer_close') {
      push(new Uint8Array([5]).buffer, (args as { id: string }).id);
    }
    return undefined;
  });
  const events: TransportEvents = {
    signal: vi.fn(),
    state: vi.fn(),
    open: vi.fn(),
    message: vi.fn(),
    drain: vi.fn(),
    error: vi.fn(),
  };
  const transport = new NativeTransport(initiator, events);
  return { transport, events, push };
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('native binary transport bridge', () => {
  it('exchanges native connection details and sends binary IPC with the peer header', async () => {
    const { transport, events } = setup([packet(2, JSON.stringify(signal)), packet(3, '123 456')]);
    await transport.start();
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    expect(events.signal).toHaveBeenCalledWith(signal);
    await transport.handleSignal(signal);
    expect(invoke).toHaveBeenCalledWith('native_peer_signal', { id: 'peer-1', signal });
    await transport.send(new Uint8Array([0, 255, 17]).buffer);
    expect(invoke).toHaveBeenCalledWith('native_peer_send', new Uint8Array([1, 0, 255, 17]), {
      headers: { 'x-dropy-peer': 'peer-1' },
    });
    expect(transport.bufferedAmount).toBe(0);
    transport.close();
  });

  it('waits for an asynchronous receive write before polling another frame', async () => {
    const { transport, events, push } = setup([packet(3, '123 456')]);
    let finish!: () => void;
    vi.mocked(events.message).mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await transport.start();
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    push(packet(0, 'write this first'));
    await vi.waitFor(() => expect(events.message).toHaveBeenCalledWith('write this first'));
    const polls = vi
      .mocked(invoke)
      .mock.calls.filter(([command]) => command === 'native_peer_poll').length;
    await Promise.resolve();
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_poll'),
    ).toHaveLength(polls);
    finish();
    await vi.waitFor(() =>
      expect(
        vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_poll'),
      ).toHaveLength(polls + 1),
    );
    transport.close();
  });

  it('rejects oversized messages and incompatible browser signaling', async () => {
    const { transport } = setup([packet(3, '123 456')]);
    await transport.start();
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    await expect(transport.send(new ArrayBuffer(65_537))).rejects.toThrow('limit');
    await expect(
      transport.handleSignal({ description: { type: 'offer', sdp: 'v=0' } }),
    ).rejects.toThrow('native Dropy app');
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_send'),
    ).toHaveLength(0);
    transport.close();
  });

  it('keeps queued writes ordered and accounts for their bytes until completion', async () => {
    const { transport } = setup([packet(3, '123 456')]);
    await transport.start();
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    const base = vi.mocked(invoke).getMockImplementation()!;
    let finish!: () => void;
    vi.mocked(invoke).mockImplementation(async (command, args, options) => {
      if (command === 'native_peer_send') {
        return new Promise<void>((resolve) => {
          finish = resolve;
        });
      }
      return base(command, args, options);
    });
    const first = transport.send('first');
    const second = transport.send('second');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(transport.bufferedAmount).toBe(11);
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_send'),
    ).toHaveLength(1);
    finish();
    await first;
    await vi.waitFor(() =>
      expect(
        vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_send'),
      ).toHaveLength(2),
    );
    finish();
    await second;
    expect(transport.bufferedAmount).toBe(0);
    transport.close();
  });

  it('rejects a changed certificate instead of silently trusting a resumed connection', async () => {
    const { transport } = setup([packet(3, '123 456')]);
    await transport.start();
    await transport.handleSignal(signal);
    await expect(
      transport.handleSignal({
        ...signal,
        session: '80bc8ded-46a1-40b1-bbc9-e022f712b21d',
        certificate: [48, 1, 3],
      }),
    ).rejects.toThrow('certificate changed');
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_create'),
    ).toHaveLength(1);
    transport.close();
  });

  it('allows the responding device to resume a broken connection with the same certificate', async () => {
    const { transport, events, push } = setup([packet(3, '123 456')]);
    await transport.start();
    await transport.handleSignal(signal);
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    push(new Uint8Array([5]).buffer);
    await vi.waitFor(() => expect(events.state).toHaveBeenCalledWith('reconnecting'));

    vi.useFakeTimers();
    transport.reconnect();
    await vi.advanceTimersByTimeAsync(3000);
    await transport.handleSignal({ ...signal, session: '80bc8ded-46a1-40b1-bbc9-e022f712b21d' });
    push(packet(3, '123 456'));
    await vi.advanceTimersByTimeAsync(0);

    expect(transport.isOpen).toBe(true);
    expect(events.open).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith('native_peer_signal', {
      id: 'peer-2',
      signal: { ...signal, session: '80bc8ded-46a1-40b1-bbc9-e022f712b21d' },
    });
    await expect(transport.handleSignal({ ...signal, certificate: [48, 1, 3] })).rejects.toThrow(
      'certificate changed',
    );
    transport.close();
  });

  it('allows a manual retry after exhausting automatic connection attempts', async () => {
    const { transport, events, push } = setup([packet(3, '123 456')], true);
    await transport.start();
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));
    const base = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation(async (command, args, options) => {
      if (command === 'native_peer_create') {
        throw new Error('Test: local network unavailable');
      }
      return base(command, args, options);
    });

    vi.useFakeTimers();
    push(new Uint8Array([5]).buffer);
    await vi.advanceTimersByTimeAsync(0);
    for (let attempt = 0; attempt < 4; attempt++) {
      await vi.advanceTimersByTimeAsync(3000);
    }
    expect(events.state).toHaveBeenLastCalledWith('failed');
    const creates = vi
      .mocked(invoke)
      .mock.calls.filter(([command]) => command === 'native_peer_create');
    expect(creates).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_create'),
    ).toHaveLength(5);

    vi.mocked(invoke).mockImplementation(base);
    transport.reconnect();
    await vi.advanceTimersByTimeAsync(3000);
    push(packet(3, '123 456'));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.isOpen).toBe(true);
    expect(events.open).toHaveBeenCalledTimes(2);
    transport.close();
  });

  it('cancels a scheduled retry when the other device already starts reconnecting', async () => {
    const { transport, events, push } = setup([packet(3, '123 456')], true);
    await transport.start();
    await transport.handleSignal(signal);
    await vi.waitFor(() => expect(transport.isOpen).toBe(true));

    vi.useFakeTimers();
    push(new Uint8Array([5]).buffer);
    await vi.advanceTimersByTimeAsync(0);
    expect(events.state).toHaveBeenCalledWith('reconnecting');
    await transport.handleSignal({ ...signal, session: '80bc8ded-46a1-40b1-bbc9-e022f712b21d' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_peer_create'),
    ).toHaveLength(2);
    push(packet(3, '123 456'));
    await vi.advanceTimersByTimeAsync(0);
    expect(transport.isOpen).toBe(true);
    transport.close();
  });
});
