import { isNative } from './runtime';
import { localOrigin } from './connection';

interface SignalHandlers {
  message: (text: string) => void;
  close: () => void;
}

export interface SignalConnection {
  readonly isOpen: boolean;
  send(text: string): Promise<void>;
  close(): Promise<void>;
}

export async function connectSignal(
  origin: string,
  handlers: SignalHandlers,
): Promise<SignalConnection> {
  const native = isNative();
  const url = new URL('/signal', native ? localOrigin(origin) : origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  if (native) {
    const { default: NativeWebSocket } = await import('@tauri-apps/plugin-websocket');
    const socket = await NativeWebSocket.connect(url.href, {
      headers: { Origin: 'tauri://localhost' },
      maxMessageSize: 64 * 1024,
      maxFrameSize: 64 * 1024,
      writeBufferSize: 0,
      maxWriteBufferSize: 128 * 1024,
    });
    let open = true;
    let sending = Promise.resolve();
    const unlisten = socket.addListener((message) => {
      if (message.type === 'Text') {
        handlers.message(message.data);
      } else if (message.type === 'Close' && open) {
        open = false;
        unlisten();
        handlers.close();
      }
    });
    return {
      get isOpen() {
        return open;
      },
      send(text) {
        // Keep hello, approval and ICE messages ordered across asynchronous IPC calls.
        sending = sending.then(() => socket.send(text));
        return sending;
      },
      async close() {
        if (open) {
          open = false;
          unlisten();
          await socket.disconnect();
        }
      },
    };
  }

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') {
        handlers.message(event.data);
      }
    };
    socket.onclose = handlers.close;
    socket.onerror = () => reject(new Error('Could not reach this local Dropy device.'));
    socket.onopen = () =>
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
  });
}
