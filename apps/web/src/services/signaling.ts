import { isNative } from './runtime';
import { localOrigin } from './connection';

const coordinatorPins = new Map<string, string>();
export function trustCoordinator(origin: string, fingerprint?: string) {
  if (fingerprint) {
    coordinatorPins.set(origin, fingerprint);
  } else {
    coordinatorPins.delete(origin);
  }
}

interface SignalHandlers {
  message: (text: string) => void;
  close: () => void;
}

export interface SignalConnection {
  readonly isOpen: boolean;
  readonly fingerprint?: string;
  send(text: string): Promise<void>;
  close(): Promise<void>;
}

export async function connectSignal(
  origin: string,
  handlers: SignalHandlers,
  expectedFingerprint?: string,
): Promise<SignalConnection> {
  const native = isNative();
  const url = new URL('/signal', native ? localOrigin(origin) : origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  if (native) {
    const { invoke } = await import('@tauri-apps/api/core');
    const { id, fingerprint } = await invoke<{ id: string; fingerprint: string }>(
      'native_signal_connect',
      {
        origin: localOrigin(origin),
        fingerprint: expectedFingerprint ?? coordinatorPins.get(origin),
      },
    );
    if (coordinatorPins.size >= 64) {
      coordinatorPins.clear();
    }
    coordinatorPins.set(origin, fingerprint);
    let open = true;
    let sending = Promise.resolve();
    const close = async () => {
      if (open) {
        open = false;
        await invoke('native_signal_close', { id });
      }
    };
    const poll = async () => {
      try {
        while (open) {
          const message = await invoke<{ type: 'Text' | 'Close' | 'Idle'; data?: string }>(
            'native_signal_poll',
            { id },
          );
          if (!open) {
            return;
          }
          if (message.type === 'Text' && typeof message.data === 'string') {
            handlers.message(message.data);
          } else if (message.type === 'Close') {
            break;
          }
        }
      } finally {
        if (open) {
          await close().catch(() => {});
          handlers.close();
        }
      }
    };
    void poll().catch(() => {});
    return {
      fingerprint,
      get isOpen() {
        return open;
      },
      send(text) {
        sending = sending.then(() => invoke('native_signal_send', { id, text }));
        return sending;
      },
      close,
    };
  }

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('Could not reach this local Dropy device. Check its address and network.'));
    }, 15000);
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') {
        handlers.message(event.data);
      }
    };
    socket.onclose = () => {
      clearTimeout(timer);
      handlers.close();
    };
    socket.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Could not reach this local Dropy device.'));
    };
    socket.onopen = () => {
      clearTimeout(timer);
      resolve({
        get isOpen() {
          return socket.readyState === WebSocket.OPEN;
        },
        async send(text) {
          socket.send(text);
        },
        async close() {
          socket.onclose = null;
          socket.close();
        },
      });
    };
  });
}
