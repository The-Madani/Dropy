import { WebRtcTransport } from './webrtc';
import { NativeTransport } from './native-transport';
import { isNative } from './runtime';

export type TransportState = 'connecting' | 'connected' | 'reconnecting' | 'failed';
export type TransportSupport =
  { available: true } | { available: false; reason: 'insecure-context' | 'webrtc-unavailable' };

export interface TransportEvents {
  signal(data: unknown): void;
  state(state: TransportState): void;
  open(verification: string): void;
  message(data: string | ArrayBuffer): void | Promise<void>;
  drain(): void;
  error(error: unknown): void;
}

export interface PeerTransport {
  readonly isOpen: boolean;
  readonly bufferedAmount: number;
  readonly maxMessageSize: number | undefined;
  start(): Promise<void>;
  handleSignal(data: unknown): Promise<void>;
  send(data: string | ArrayBuffer): Promise<void>;
  reconnect(): void;
  close(): void;
}

export function transportSupport(): TransportSupport {
  if (isNative()) {
    return { available: true };
  }
  if (!globalThis.isSecureContext) {
    return { available: false, reason: 'insecure-context' };
  }
  if (
    typeof globalThis.RTCPeerConnection !== 'function' ||
    typeof globalThis.RTCDataChannel !== 'function'
  ) {
    return { available: false, reason: 'webrtc-unavailable' };
  }
  return { available: true };
}

export function transportError(support: TransportSupport): string {
  if (support.available) {
    return '';
  }
  return support.reason === 'insecure-context'
    ? 'File transfer needs a secure application context. Use the installed app or trusted HTTPS.'
    : 'This system’s WebView does not support file transfer yet. A native transport is required.';
}

export function createPeerTransport(initiator: boolean, events: TransportEvents): PeerTransport {
  const support = transportSupport();
  if (!support.available) {
    throw new Error(transportError(support));
  }
  return isNative()
    ? new NativeTransport(initiator, events)
    : new WebRtcTransport(initiator, events);
}
