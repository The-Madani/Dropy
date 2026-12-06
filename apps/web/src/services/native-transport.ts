import { invoke } from '@tauri-apps/api/core';
import { z } from 'zod';
import type { PeerTransport, TransportEvents } from './transport';

const signalSchema = z.object({
  transport: z.literal('dropy-tls-v1'),
  session: z.string().uuid(),
  addresses: z.array(z.string().max(64)).min(1).max(8),
  certificate: z.array(z.number().int().min(0).max(255)).min(1).max(4096),
});
const MAX_FRAME_SIZE = 65_536;
const MAX_QUEUED_BYTES = 2 * 1024 * 1024;
const MAX_QUEUED_FRAMES = 128;

export class NativeTransport implements PeerTransport {
  readonly maxMessageSize = MAX_FRAME_SIZE;
  private readonly decoder = new TextDecoder('utf-8', { fatal: true });
  private ready?: Promise<string>;
  private writes: Promise<void> = Promise.resolve();
  private signals: Promise<void> = Promise.resolve();
  private generation = 0;
  private opened = false;
  private closed = false;
  private remoteSession?: string;
  private remoteCertificate?: number[];
  private queuedBytes = 0;
  private queuedFrames = 0;
  private attempts = 0;
  private retry?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly initiator: boolean,
    private readonly events: TransportEvents,
  ) {}

  get isOpen() {
    return this.opened && !this.closed;
  }

  get bufferedAmount() {
    return this.queuedBytes;
  }

  async start() {
    if (!this.ready && !this.closed) {
      await this.restart();
    }
  }

  private async restart() {
    clearTimeout(this.retry);
    this.retry = undefined;
    const previous = this.ready;
    const generation = ++this.generation;
    this.opened = false;
    this.remoteSession = undefined;
    this.writes = Promise.resolve();
    this.ready = (async () => {
      if (previous) {
        const id = await previous.catch(() => undefined);
        if (id) {
          await invoke('native_peer_close', { id });
        }
      }
      const id = await invoke<string>('native_peer_create', { initiator: this.initiator });
      if (this.closed || generation !== this.generation) {
        await invoke('native_peer_close', { id });
        throw new Error('The native connection was closed.');
      }
      void this.poll(id, generation).catch((error: unknown) => this.failed(error, generation));
      return id;
    })();
    await this.ready;
  }

  private async poll(id: string, generation: number) {
    while (!this.closed && generation === this.generation) {
      const response = await invoke<ArrayBuffer>('native_peer_poll', { id });
      if (this.closed || generation !== this.generation) {
        return;
      }
      const packet = new Uint8Array(response);
      if (!packet.length || packet.length > MAX_FRAME_SIZE + 1) {
        throw new Error('The native transport returned an invalid frame.');
      }
      const payload = packet.subarray(1);
      switch (packet[0]) {
        case 0:
          await this.events.message(this.decoder.decode(payload));
          break;
        case 1:
          await this.events.message(payload.slice().buffer);
          break;
        case 2:
          this.events.signal(signalSchema.parse(JSON.parse(this.decoder.decode(payload))));
          break;
        case 3: {
          const code = this.decoder.decode(payload);
          if (!/^\d{3} \d{3}$/.test(code)) {
            throw new Error('The native connection did not provide a valid verification code.');
          }
          clearTimeout(this.retry);
          this.retry = undefined;
          this.attempts = 0;
          this.opened = true;
          this.events.open(code);
          break;
        }
        case 4:
          throw new Error(this.decoder.decode(payload));
        case 5:
          throw new Error('The direct connection was interrupted. Transfers have been paused.');
        case 6:
          break;
        default:
          throw new Error('The native transport returned an unknown frame type.');
      }
    }
  }

  private failed(error: unknown, generation: number) {
    if (this.closed || generation !== this.generation) {
      return;
    }
    this.opened = false;
    this.events.state('reconnecting');
    this.events.error(error);
    if (this.initiator) {
      this.scheduleReconnect();
    }
  }

  handleSignal(value: unknown): Promise<void> {
    const result = this.signals
      .catch(() => undefined)
      .then(async () => {
        if (this.closed) {
          return;
        }
        const parsed = signalSchema.safeParse(value);
        if (!parsed.success) {
          throw new Error(
            'The other device uses an incompatible transport. Open the native Dropy app on both devices.',
          );
        }
        const signal = parsed.data;
        if (
          this.remoteCertificate &&
          (signal.certificate.length !== this.remoteCertificate.length ||
            signal.certificate.some((byte, index) => byte !== this.remoteCertificate?.[index]))
        ) {
          throw new Error(
            'The other device’s certificate changed. Disconnect and pair again before transferring.',
          );
        }
        if (signal.session === this.remoteSession) {
          return;
        }
        if (this.remoteSession) {
          this.events.state('reconnecting');
          await this.restart();
        }
        if (!this.ready) {
          await this.start();
        }
        const id = await this.ready;
        this.remoteSession = signal.session;
        this.remoteCertificate = signal.certificate;
        await invoke('native_peer_signal', { id, signal });
      });
    this.signals = result;
    return result;
  }

  async send(data: string | ArrayBuffer) {
    if (!this.isOpen || !this.ready) {
      throw new Error('The native connection is not open.');
    }
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
    if (
      bytes.byteLength > MAX_FRAME_SIZE ||
      this.queuedFrames >= MAX_QUEUED_FRAMES ||
      this.queuedBytes + bytes.byteLength > MAX_QUEUED_BYTES
    ) {
      throw new Error('The native outgoing queue or frame limit was exceeded.');
    }
    const packet = new Uint8Array(bytes.byteLength + 1);
    packet[0] = typeof data === 'string' ? 0 : 1;
    packet.set(bytes, 1);
    const generation = this.generation;
    const ready = this.ready;
    this.queuedBytes += bytes.byteLength;
    this.queuedFrames++;
    const written = this.writes.then(async () => {
      if (!this.isOpen || generation !== this.generation) {
        throw new Error('The native connection changed while sending.');
      }
      const id = await ready;
      await invoke('native_peer_send', packet, { headers: { 'x-dropy-peer': id } });
    });
    this.writes = written.catch(() => undefined);
    try {
      await written;
    } finally {
      this.queuedBytes -= bytes.byteLength;
      this.queuedFrames--;
      this.events.drain();
    }
  }

  reconnect() {
    if (this.closed || this.opened || this.retry) {
      return;
    }
    // Either device can explicitly retry, including after automatic attempts run out.
    this.attempts = 0;
    this.events.state('reconnecting');
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed || this.opened || this.retry) {
      return;
    }
    if (++this.attempts > 4) {
      this.events.state('failed');
      return;
    }
    this.retry = setTimeout(() => {
      this.retry = undefined;
      if (!this.closed) {
        void this.restart().catch((error: unknown) => this.failed(error, this.generation));
      }
    }, 3000);
  }

  close() {
    this.closed = true;
    this.opened = false;
    this.generation++;
    clearTimeout(this.retry);
    void this.ready?.then((id) => invoke('native_peer_close', { id })).catch(() => undefined);
  }
}
