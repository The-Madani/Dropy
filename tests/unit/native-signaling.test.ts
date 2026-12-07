import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { connectSignal, trustCoordinator } from '../../apps/web/src/services/signaling';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../../apps/web/src/services/runtime', () => ({ isNative: () => true }));

beforeEach(() => {
  vi.resetAllMocks();
  trustCoordinator('http://192.168.1.2:40000');
});
afterEach(() => vi.unstubAllGlobals());

describe('encrypted native signaling adapter', () => {
  it('pins the coordinator, orders hello before requests and stops polling on close', async () => {
    const frames: string[] = [];
    let receive!: (frame: { type: string; data?: string }) => void;
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === 'native_signal_connect') {
        return { id: 'socket', fingerprint: 'a'.repeat(64), encrypted: true };
      }
      if (command === 'native_signal_poll') {
        return new Promise((resolve) => {
          receive = resolve;
        });
      }
      if (command === 'native_signal_send') {
        frames.push((args as { text: string }).text);
      }
    });
    const handlers = { message: vi.fn(), close: vi.fn() };
    const connection = await connectSignal('http://192.168.1.2:40000', handlers);
    expect(connection.fingerprint).toBe('a'.repeat(64));
    await Promise.all([connection.send('hello'), connection.send('invite')]);
    expect(frames).toEqual(['hello', 'invite']);
    receive({ type: 'Text', data: 'welcome' });
    await vi.waitFor(() => expect(handlers.message).toHaveBeenCalledWith('welcome'));
    await connection.close();
    receive({ type: 'Text', data: 'stale' });
    expect(connection.isOpen).toBe(false);
    await Promise.resolve();
    expect(handlers.message).toHaveBeenCalledOnce();
    expect(handlers.close).not.toHaveBeenCalled();

    const reconnected = await connectSignal('http://192.168.1.2:40000', handlers);
    expect(invoke).toHaveBeenLastCalledWith('native_signal_poll', { id: 'socket' });
    expect(
      vi.mocked(invoke).mock.calls.filter(([command]) => command === 'native_signal_connect')[1][1],
    ).toMatchObject({ fingerprint: 'a'.repeat(64) });
    await reconnected.close();
  });

  it('closes a failed socket and notifies the engine exactly once', async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'native_signal_connect') {
        return { id: 'socket', fingerprint: 'b'.repeat(64) };
      }
      if (command === 'native_signal_poll') {
        return { type: 'Close' };
      }
    });
    const handlers = { message: vi.fn(), close: vi.fn() };
    const connection = await connectSignal('http://192.168.1.2:40000', handlers);
    await vi.waitFor(() => expect(handlers.close).toHaveBeenCalledOnce());
    expect(connection.isOpen).toBe(false);
    expect(invoke).toHaveBeenCalledWith('native_signal_close', { id: 'socket' });
  });
});
