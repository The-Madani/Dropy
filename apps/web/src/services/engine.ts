import { sha256 } from '@noble/hashes/sha2.js';
import {
  CHUNK_SIZE,
  LEGACY_CHUNK_SIZE,
  MAX_FILE_SIZE,
  PROTOCOL_VERSION,
  dataMessageSchema,
  decodeChunk,
  encodeChunk,
  safeName,
  type ClientMessage,
  type ServerMessage,
  type Device,
  type FileMeta,
  type DataMessage,
} from '../../../../packages/protocol/src/index';
import {
  makeSink,
  historyStore,
  cleanOldTemporaryFiles,
  type Sink,
  type HistoryEntry,
} from './storage';
import { localOrigin, parsePairingTarget } from './connection';
import { isNative, localRuntime, type NativeRuntime } from './runtime';
import { connectSignal, trustCoordinator, type SignalConnection } from './signaling';
import {
  createPeerTransport,
  transportError,
  transportSupport,
  type PeerTransport,
  type TransportSupport,
} from './transport';

export type TransferStatus =
  | 'offered'
  | 'waiting'
  | 'receiving'
  | 'sending'
  | 'paused'
  | 'verifying'
  | 'completed'
  | 'cancelled'
  | 'failed';
export interface Transfer {
  id: string;
  peerId: string;
  peerName: string;
  name: string;
  size: number;
  direction: 'send' | 'receive';
  status: TransferStatus;
  bytes: number;
  speed: number;
  error?: string;
  url?: string;
  saved?: boolean;
  location?: string;
  started: number;
}
export interface Peer {
  device: Device;
  state: 'connecting' | 'connected' | 'reconnecting' | 'failed';
  verification?: string;
}
export interface TextMessage {
  id: string;
  peerId: string;
  peerName: string;
  text: string;
  direction: 'send' | 'receive';
  status: 'pending' | 'received' | 'delivered';
  date: number;
}
export interface Settings {
  name: string;
  theme: 'light' | 'dark' | 'system';
  language: 'en' | 'fa';
  discoverable: boolean;
  networkDiscovery: boolean;
  server: string;
}
export interface EngineState {
  status: 'connecting' | 'online' | 'offline';
  self?: Device;
  devices: Device[];
  peers: Peer[];
  requests: { requestId: string; device: Device }[];
  transfers: Transfer[];
  history: HistoryEntry[];
  texts: TextMessage[];
  invite?: { token: string; code: string; expires: number };
  error?: string;
  notice?: string;
  discovery: boolean;
  settings: Settings;
  networkUrls: string[];
  nearby: (Device & { origin: string })[];
  discoveryAvailable: boolean;
  coordinatorFingerprint?: string;
  transport: TransportSupport;
}
type Hash = ReturnType<typeof sha256.create>;
type Outgoing = {
  file: File;
  offset: number;
  chunkSize: number;
  running: boolean;
  generation: number;
  sample: number;
  sampleTime: number;
  wake?: () => void;
};
const MAX_IN_FLIGHT_BYTES = 1024 * 1024;
const MAX_BUFFERED_BYTES = 256 * 1024;
const ACK_INTERVAL_BYTES = CHUNK_SIZE * 4;
type Incoming = {
  meta: FileMeta;
  sink?: Sink;
  hash: Hash;
  offset: number;
  lastAcknowledged: number;
  sample: number;
  sampleTime: number;
  finalizing?: Promise<void>;
};
type Connection = {
  transport: PeerTransport;
  queue: Promise<void>;
};

function initialSettings(): Settings {
  let saved: Partial<Settings> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem('dropy.settings') ?? '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      saved = value;
    }
  } catch {
    /* Use English on first launch. */
  }
  const mobile = /Android|iPhone|iPad/.test(navigator.userAgent);
  let server = '';
  if (typeof saved.server === 'string' && saved.server) {
    try {
      server = normalizeServer(saved.server);
    } catch {
      /* Recover invalid saved endpoints using this app's embedded coordinator. */
    }
  }
  return {
    name:
      typeof saved.name === 'string'
        ? saved.name.trim().slice(0, 48) || 'My device'
        : mobile
          ? 'My phone'
          : 'My computer',
    theme: ['dark', 'light', 'system'].includes(saved.theme ?? '') ? saved.theme! : 'system',
    language: saved.language === 'fa' ? 'fa' : 'en',
    discoverable: typeof saved.discoverable === 'boolean' ? saved.discoverable : true,
    networkDiscovery: saved.networkDiscovery === true,
    server,
  };
}
function normalizeServer(value: string): string {
  if (!value.trim()) {
    return '';
  }
  if (isNative()) {
    return localOrigin(value);
  }
  const url = new URL(value.trim());
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error('Use a device address without a path, password or query.');
  }
  return url.origin;
}
function readResumeToken() {
  try {
    return sessionStorage.getItem('dropy.resume') ?? undefined;
  } catch {
    return undefined;
  }
}
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function formatBytes(bytes: number) {
  if (!bytes) {
    return '0 B';
  }
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4);
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]}`;
}
export class DropyEngine {
  private state: EngineState = {
    status: 'connecting',
    devices: [],
    peers: [],
    requests: [],
    transfers: [],
    history: [],
    texts: [],
    discovery: false,
    settings: initialSettings(),
    networkUrls: [],
    nearby: [],
    discoveryAvailable: false,
    transport: transportSupport(),
  };
  private listeners = new Set<() => void>();
  private ws?: SignalConnection;
  private nativeRuntime?: NativeRuntime;
  private connectionGeneration = 0;
  private reconnect?: ReturnType<typeof setTimeout>;
  private inviteTimer?: ReturnType<typeof setInterval>;
  private connections = new Map<string, Connection>();
  private outgoing = new Map<string, Outgoing>();
  private incoming = new Map<string, Incoming>();
  private started = false;
  private retryCount = 0;
  private joinToken?: string;
  private requestTarget?: string;
  private refreshingNetwork = false;
  private resumeToken = readResumeToken();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getSnapshot = () => this.state;
  private patch(part: Partial<EngineState>) {
    this.state = { ...this.state, ...part };
    for (const fn of this.listeners) {
      fn();
    }
  }
  private transfer(id: string, part: Partial<Transfer>) {
    this.patch({
      transfers: this.state.transfers.map((t) => (t.id === id ? { ...t, ...part } : t)),
    });
  }
  clearMessage = () => this.patch({ error: undefined, notice: undefined });
  reportError = (error: unknown) =>
    this.patch({ error: error instanceof Error ? error.message : String(error) });
  start() {
    if (this.started) {
      return;
    }
    this.started = true;
    this.joinToken = new URLSearchParams(location.hash.slice(1)).get('pair') ?? undefined;
    if (this.joinToken) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    historyStore
      .list()
      .then((history) => this.patch({ history }))
      .catch(() => this.patch({ notice: 'Local history is unavailable in this browser.' }));
    cleanOldTemporaryFiles().catch(() => {});
    this.connect();
    setInterval(() => {
      void this.refreshNetwork();
    }, 5000);
    this.inviteTimer = setInterval(() => {
      if (
        this.state.status === 'online' &&
        this.state.transport.available &&
        (!this.state.invite || this.state.invite.expires < Date.now() + 10000)
      ) {
        this.signal({ type: 'invite' });
      }
    }, 10000);
    window.addEventListener('online', () => {
      if (!this.ws?.isOpen) {
        this.connect();
      }
    });
    window.addEventListener('beforeunload', (e) => {
      if (
        this.state.transfers.some((t) =>
          ['sending', 'receiving', 'paused', 'verifying'].includes(t.status),
        )
      ) {
        e.preventDefault();
      }
    });
  }
  updateSettings(settings: Settings) {
    const next = {
      ...settings,
      name: settings.name.trim().slice(0, 48) || 'My device',
      server: settings.server.trim().replace(/\/$/, ''),
    };
    try {
      next.server = normalizeServer(next.server);
    } catch {
      this.reportError('Enter a local device address, for example http://192.168.1.20:8787');
      return false;
    }
    const changedServer = next.server !== this.state.settings.server;
    try {
      localStorage.setItem('dropy.settings', JSON.stringify(next));
    } catch {
      this.patch({
        notice: 'Settings apply for this session, but could not be saved on this device.',
      });
    }
    this.patch({ settings: next });
    if (changedServer) {
      for (const id of this.connections.keys()) {
        this.disconnect(id);
      }
      this.resumeToken = undefined;
      try {
        sessionStorage.removeItem('dropy.resume');
      } catch {
        /* Keep the token in memory when session storage is unavailable. */
      }
      this.connect();
    } else {
      this.signal({ type: 'update', name: next.name, discoverable: next.discoverable });
    }
    void this.refreshNetwork();
    return true;
  }
  private endpoint() {
    return (
      this.state.settings.server ||
      this.nativeRuntime?.origin ||
      import.meta.env.VITE_SIGNALING_ORIGIN ||
      location.origin
    );
  }
  private async connect() {
    const generation = ++this.connectionGeneration;
    clearTimeout(this.reconnect);
    const old = this.ws;
    this.ws = undefined;
    if (old) {
      old.close().catch(this.reportError);
    }
    this.patch({ status: 'connecting', invite: undefined, devices: [] });
    try {
      this.nativeRuntime = await localRuntime({
        discoverable: this.state.settings.networkDiscovery && this.state.settings.discoverable,
      });
      if (generation !== this.connectionGeneration) {
        return;
      }
      const origin = new URL(this.endpoint());
      if (!['http:', 'https:'].includes(origin.protocol)) {
        throw new Error('The local connection service did not return a usable address.');
      }
      let ownFingerprint: string | undefined;
      if (this.nativeRuntime?.origin === origin.origin && this.nativeRuntime.certificate) {
        ownFingerprint = Array.from(
          sha256(new Uint8Array(this.nativeRuntime.certificate)),
          (byte) => byte.toString(16).padStart(2, '0'),
        ).join('');
      }
      const ws = await connectSignal(
        origin.origin,
        {
          message: (text) => {
            if (generation !== this.connectionGeneration) {
              return;
            }
            try {
              this.onSignal(JSON.parse(text));
            } catch {
              this.reportError('The other device sent an invalid connection response.');
            }
          },
          close: () => this.scheduleReconnect(generation),
        },
        ownFingerprint,
      );
      if (generation !== this.connectionGeneration) {
        await ws.close();
        return;
      }
      this.ws = ws;
      this.patch({ coordinatorFingerprint: ws.fingerprint });
      this.signal({
        type: 'hello',
        version: PROTOCOL_VERSION,
        name: this.state.settings.name,
        kind: /iPad|Tablet/.test(navigator.userAgent)
          ? 'tablet'
          : /Android|iPhone/.test(navigator.userAgent)
            ? 'phone'
            : 'laptop',
        resume: this.resumeToken,
        discoverable: this.state.settings.discoverable,
      });
      if (this.nativeRuntime) {
        this.patch({
          networkUrls:
            origin.origin === this.nativeRuntime.origin
              ? this.nativeRuntime.networkUrls
              : [origin.origin],
        });
      } else {
        fetch(new URL('/api/config', origin))
          .then((r) => r.json())
          .then(
            (config) =>
              generation === this.connectionGeneration &&
              this.patch({ networkUrls: Array.isArray(config.urls) ? config.urls : [] }),
          )
          .catch(() => {});
      }
    } catch (error) {
      if (generation !== this.connectionGeneration) {
        return;
      }
      this.scheduleReconnect(generation);
      this.reportError(error);
    }
  }
  private scheduleReconnect(generation: number) {
    if (generation !== this.connectionGeneration) {
      return;
    }
    this.patch({ status: 'offline', invite: undefined, devices: [] });
    clearTimeout(this.reconnect);
    this.reconnect = setTimeout(
      () => this.connect(),
      Math.min(1000 * 2 ** this.retryCount++, 15000),
    );
  }
  retry = () => {
    this.retryCount = 0;
    this.connect();
  };
  private async refreshNetwork() {
    if (!isNative() || this.refreshingNetwork || !this.nativeRuntime) {
      return;
    }
    this.refreshingNetwork = true;
    const generation = this.connectionGeneration;
    try {
      const ownHost = this.endpoint() === this.nativeRuntime.origin;
      const runtime = await localRuntime({
        discoverable: this.state.settings.networkDiscovery && this.state.settings.discoverable,
        device: ownHost && this.state.status === 'online' ? this.state.self : undefined,
      });
      if (!runtime || generation !== this.connectionGeneration) {
        return;
      }
      this.nativeRuntime = runtime;
      this.patch({
        networkUrls: ownHost ? runtime.networkUrls : [this.endpoint()],
        nearby: runtime.nearby ?? [],
        discoveryAvailable: runtime.discoveryAvailable ?? false,
      });
    } catch (error) {
      this.reportError(error);
    } finally {
      this.refreshingNetwork = false;
    }
  }
  private signal(msg: ClientMessage) {
    if (this.ws?.isOpen) {
      const generation = this.connectionGeneration;
      this.ws.send(JSON.stringify(msg)).catch((error: unknown) => {
        if (generation === this.connectionGeneration) {
          this.reportError(error);
          this.scheduleReconnect(generation);
        }
      });
    }
  }
  refreshInvite = () => {
    if (this.state.transport.available) {
      this.signal({ type: 'invite' });
    }
  };
  private requireTransport() {
    if (this.state.transport.available) {
      return true;
    }
    this.reportError(transportError(this.state.transport));
    return false;
  }
  join = (credential: string, host?: string): boolean => {
    if (!this.requireTransport()) {
      return false;
    }
    try {
      const target = parsePairingTarget(credential);
      this.requestTarget = undefined;
      if (isNative() && !target.origin && host?.trim()) {
        target.origin = localOrigin(host);
      }
      if (isNative() && target.origin) {
        trustCoordinator(target.origin, target.fingerprint);
      }
      if (
        isNative() &&
        target.origin === this.endpoint() &&
        target.fingerprint &&
        this.ws?.fingerprint &&
        this.ws.fingerprint !== target.fingerprint
      ) {
        if (this.state.peers.length) {
          throw new Error('Disconnect your current devices before joining another local host.');
        }
        this.joinToken = target.credential;
        this.retry();
        this.clearMessage();
        return true;
      }
      if (isNative() && target.origin && target.origin !== this.endpoint()) {
        if (this.state.peers.length) {
          throw new Error('Disconnect your current devices before joining another local host.');
        }
        this.joinToken = target.credential;
        if (!this.updateSettings({ ...this.state.settings, server: target.origin })) {
          this.joinToken = undefined;
          return false;
        }
      } else {
        if (this.ws?.isOpen && this.state.status === 'online') {
          this.signal({ type: 'join', credential: target.credential });
        } else {
          this.joinToken = target.credential;
          this.retry();
        }
      }
      this.clearMessage();
      return true;
    } catch (error) {
      this.reportError(error);
      return false;
    }
  };
  request = (id: string) => {
    if (this.requireTransport()) {
      this.signal({ type: 'request', target: id });
    }
  };
  requestNearby = (device: Device & { origin: string }) => {
    if (!this.requireTransport()) {
      return;
    }
    if (device.origin === this.endpoint()) {
      this.request(device.id);
      return;
    }
    if (this.state.peers.length) {
      this.reportError('Disconnect your current devices before joining another local host.');
      return;
    }
    this.joinToken = undefined;
    this.requestTarget = device.id;
    if (!this.updateSettings({ ...this.state.settings, server: device.origin })) {
      this.requestTarget = undefined;
    }
  };
  answer = (requestId: string, accept: boolean) => {
    if (accept && !this.requireTransport()) {
      accept = false;
    }
    this.signal({ type: 'answer', requestId, accept });
    this.patch({ requests: this.state.requests.filter((r) => r.requestId !== requestId) });
  };
  private onSignal(msg: ServerMessage) {
    switch (msg.type) {
      case 'welcome':
        if (this.state.self && this.state.self.id !== msg.device.id) {
          for (const id of this.connections.keys()) {
            this.disconnect(id, false);
          }
          this.patch({
            requests: [],
            notice: 'The connection session expired. Pair your devices again.',
          });
        }
        this.resumeToken = msg.resume;
        try {
          sessionStorage.setItem('dropy.resume', msg.resume);
        } catch {
          /* Reconnect can use the in-memory token. */
        }
        this.retryCount = 0;
        this.patch({ self: msg.device, status: 'online', discovery: msg.discovery });
        void this.refreshNetwork();
        if (this.state.transport.available) {
          this.refreshInvite();
        }
        if (this.joinToken) {
          this.join(this.joinToken);
          this.joinToken = undefined;
        }
        if (this.requestTarget) {
          this.request(this.requestTarget);
          this.requestTarget = undefined;
        }
        break;
      case 'devices':
        this.patch({ devices: msg.devices });
        break;
      case 'invite':
        this.patch({ invite: msg });
        break;
      case 'request':
        if (!this.state.transport.available) {
          this.signal({ type: 'answer', requestId: msg.requestId, accept: false });
          break;
        }
        this.patch({
          requests: [...this.state.requests.filter((r) => r.requestId !== msg.requestId), msg],
        });
        break;
      case 'requested':
        this.patch({
          notice: `Waiting for ${msg.device.name} to accept. The request expires in one minute.`,
        });
        break;
      case 'paired':
        this.createPeer(msg.device, msg.initiator);
        this.patch({ notice: undefined });
        break;
      case 'signal': {
        const connection = this.connections.get(msg.from);
        connection?.transport.handleSignal(msg.data).catch((error: unknown) => {
          if (this.connections.get(msg.from) === connection) {
            this.reportError(error);
          }
        });
        break;
      }
      case 'disconnected':
        this.disconnect(msg.id, false);
        break;
      case 'error':
        this.patch({ error: msg.message, notice: undefined });
        break;
    }
  }
  private setPeer(id: string, part: Partial<Peer>) {
    this.patch({
      peers: this.state.peers.map((p) => (p.device.id === id ? { ...p, ...part } : p)),
    });
  }
  private createPeer(device: Device, initiator: boolean) {
    if (!this.requireTransport()) {
      this.signal({ type: 'disconnect', target: device.id });
      return;
    }
    this.connections.get(device.id)?.transport.close();
    const current = () => this.connections.get(device.id) === connection;
    let transport: PeerTransport;
    try {
      transport = createPeerTransport(initiator, {
        signal: (data) => {
          if (current()) {
            this.signal({ type: 'signal', target: device.id, data });
          }
        },
        state: (state) => {
          if (current()) {
            this.setPeer(device.id, { state });
            if (state !== 'connected') {
              this.pausePeer(device.id);
            }
          }
        },
        open: (verification) => {
          if (current()) {
            this.setPeer(device.id, { state: 'connected', verification });
            this.send(device.id, { type: 'resume' });
            this.resumeOutgoing(device.id);
          }
        },
        message: (data) => {
          if (!current()) {
            return;
          }
          // Keep asynchronous disk writes ordered, independently of the transport.
          connection.queue = connection.queue
            .then(() => {
              if (current()) {
                return typeof data === 'string'
                  ? this.receiveControl(device.id, data)
                  : this.receiveChunk(device.id, data);
              }
            })
            .catch(this.reportError);
          return connection.queue;
        },
        drain: () => {
          if (current()) {
            for (const transfer of this.state.transfers) {
              if (transfer.peerId === device.id) {
                this.outgoing.get(transfer.id)?.wake?.();
              }
            }
          }
        },
        error: (error) => {
          if (current()) {
            this.reportError(error);
          }
        },
      });
    } catch (error) {
      this.connections.delete(device.id);
      this.signal({ type: 'disconnect', target: device.id });
      this.reportError(error);
      return;
    }
    const connection: Connection = { transport, queue: Promise.resolve() };
    this.connections.set(device.id, connection);
    this.patch({
      peers: [
        ...this.state.peers.filter((p) => p.device.id !== device.id),
        { device, state: 'connecting' },
      ],
    });
    transport.start().catch((error: unknown) => {
      if (current()) {
        this.setPeer(device.id, { state: 'failed' });
        this.reportError(error);
      }
    });
  }
  reconnectPeer = (id: string) => {
    const c = this.connections.get(id);
    if (!c) {
      return;
    }
    if (c.transport.isOpen) {
      this.send(id, { type: 'resume' });
      this.resumeOutgoing(id);
    } else {
      c.transport.reconnect();
    }
  };
  private send(id: string, msg: DataMessage) {
    const connection = this.connections.get(id);
    if (connection?.transport.isOpen) {
      connection.transport.send(JSON.stringify(msg)).catch((error: unknown) => {
        if (this.connections.get(id) === connection) {
          this.reportError(error);
        }
      });
      return true;
    }
    return false;
  }
  private peerName(id: string) {
    return this.state.peers.find((p) => p.device.id === id)?.device.name ?? 'Device';
  }
  private pausePeer(id: string) {
    for (const t of this.state.transfers.filter(
      (t) => t.peerId === id && ['sending', 'receiving', 'verifying'].includes(t.status),
    )) {
      if (this.incoming.get(t.id)?.finalizing) {
        continue;
      }
      this.transfer(t.id, { status: 'paused', speed: 0 });
      const out = this.outgoing.get(t.id);
      if (out) {
        out.generation++;
        out.wake?.();
      }
    }
  }
  sendFiles = (peerId: string, files: File[]) => {
    if (!this.connections.get(peerId)?.transport.isOpen) {
      this.reportError('Connect to a device before sending.');
      return false;
    }
    if (files.length > 100 || this.outgoing.size + files.length > 100) {
      this.reportError('Send up to 100 files at a time.');
      return false;
    }
    if (
      files.some(
        (file) => !Number.isSafeInteger(file.size) || file.size < 0 || file.size > MAX_FILE_SIZE,
      )
    ) {
      this.reportError('Each file must be no larger than 1 TiB.');
      return false;
    }
    for (const file of files) {
      const id = newId();
      this.outgoing.set(id, {
        file,
        offset: 0,
        chunkSize: LEGACY_CHUNK_SIZE,
        running: false,
        generation: 0,
        sample: 0,
        sampleTime: performance.now(),
      });
      this.patch({
        transfers: [
          ...this.state.transfers,
          {
            id,
            peerId,
            peerName: this.peerName(peerId),
            name: safeName(file.name),
            size: file.size,
            direction: 'send',
            status: 'waiting',
            bytes: 0,
            speed: 0,
            started: Date.now(),
          },
        ],
      });
      this.sendOffer(id);
    }
    return true;
  };
  private sendOffer(id: string) {
    const out = this.outgoing.get(id);
    const t = this.state.transfers.find((t) => t.id === id);
    if (!out || !t) {
      return;
    }
    this.send(t.peerId, {
      type: 'offer',
      file: { id, name: t.name, size: out.file.size, mime: out.file.type },
    });
  }
  private resumeOutgoing(id: string) {
    for (const t of this.state.transfers) {
      if (t.peerId === id && this.outgoing.has(t.id)) {
        this.sendOffer(t.id);
      }
    }
    for (const message of this.state.texts) {
      if (message.peerId === id && message.direction === 'send' && message.status === 'pending') {
        this.send(id, { type: 'text', id: message.id, text: message.text });
      }
    }
  }
  acceptFile = async (id: string) => {
    const item = this.incoming.get(id);
    const t = this.state.transfers.find((t) => t.id === id);
    if (!item || !t || t.status !== 'offered') {
      return;
    }
    this.transfer(id, { status: 'waiting' });
    try {
      item.sink = await makeSink(item.meta);
      if (this.state.transfers.find((t) => t.id === id)?.status !== 'waiting') {
        await item.sink.abort();
        return;
      }
      this.transfer(id, { status: 'receiving', location: item.sink.location });
      if (
        !this.send(t.peerId, {
          type: 'accept',
          id,
          offset: item.offset,
          chunkSize: CHUNK_SIZE,
        })
      ) {
        this.transfer(id, { status: 'paused' });
      }
    } catch (error) {
      this.cancel(id, (error as Error).message);
      this.reportError(error);
    }
  };
  private async receiveControl(peerId: string, text: string) {
    if (text.length > 65536 || new TextEncoder().encode(text).byteLength > 65536) {
      throw new Error('Oversized transfer message.');
    }
    let result;
    try {
      result = dataMessageSchema.safeParse(JSON.parse(text));
    } catch {
      throw new Error('Invalid transfer message.');
    }
    if (!result.success) {
      throw new Error('Invalid transfer message.');
    }
    const msg = result.data;
    if (msg.type === 'resume') {
      this.resumeOutgoing(peerId);
      return;
    }
    if (msg.type === 'text') {
      const previous = this.state.texts.find((t) => t.id === msg.id);
      if (previous && (previous.peerId !== peerId || previous.direction !== 'receive')) {
        throw new Error('Message identity mismatch.');
      }
      if (previous?.status === 'delivered') {
        this.send(peerId, { type: 'text-ack', id: msg.id });
      } else if (!previous) {
        this.patch({
          texts: [
            ...this.state.texts.slice(-99),
            {
              id: msg.id,
              peerId,
              peerName: this.peerName(peerId),
              text: msg.text,
              direction: 'receive',
              status: 'received',
              date: Date.now(),
            },
          ],
        });
      }
      return;
    }
    if (msg.type === 'text-ack') {
      const text = this.state.texts.find(
        (t) => t.id === msg.id && t.peerId === peerId && t.direction === 'send',
      );
      if (text?.status === 'pending') {
        this.patch({
          texts: this.state.texts.map((t) => (t === text ? { ...t, status: 'delivered' } : t)),
        });
        this.recordText(text);
      }
      return;
    }
    if (msg.type === 'offer') {
      const old = this.state.transfers.find((t) => t.id === msg.file.id);
      if (old && old.peerId !== peerId) {
        throw new Error('Transfer identity mismatch.');
      }
      if (old) {
        if (old.size !== msg.file.size || old.name !== safeName(msg.file.name)) {
          throw new Error('File metadata changed.');
        }
        const item = this.incoming.get(old.id);
        if (old.status === 'completed') {
          this.send(peerId, { type: 'complete', id: old.id });
        } else if (['cancelled', 'failed'].includes(old.status)) {
          this.send(peerId, { type: 'cancel', id: old.id, reason: 'Transfer ended.' });
        } else if (item?.sink && !item.finalizing) {
          this.transfer(old.id, { status: 'receiving' });
          item.lastAcknowledged = item.offset;
          this.send(peerId, {
            type: 'accept',
            id: old.id,
            offset: item.offset,
            chunkSize: CHUNK_SIZE,
          });
        }
        return;
      }
      if (this.incoming.size >= 100) {
        this.send(peerId, {
          type: 'cancel',
          id: msg.file.id,
          reason: 'The receiving queue is full.',
        });
        return;
      }
      this.incoming.set(msg.file.id, {
        meta: msg.file,
        hash: sha256.create(),
        offset: 0,
        lastAcknowledged: 0,
        sample: 0,
        sampleTime: performance.now(),
      });
      this.patch({
        transfers: [
          ...this.state.transfers,
          {
            id: msg.file.id,
            peerId,
            peerName: this.peerName(peerId),
            name: safeName(msg.file.name),
            size: msg.file.size,
            direction: 'receive',
            status: 'offered',
            bytes: 0,
            speed: 0,
            started: Date.now(),
          },
        ],
      });
      return;
    }
    const t = this.state.transfers.find((t) => t.id === msg.id && t.peerId === peerId);
    if (!t) {
      return;
    }
    if (msg.type === 'cancel') {
      this.cancel(msg.id, msg.reason, false);
      return;
    }
    const out = this.outgoing.get(msg.id);
    if (msg.type === 'accept' && out) {
      if (msg.offset > out.file.size) {
        throw new Error('Invalid resume offset.');
      }
      out.offset = msg.offset;
      // Older v1 peers omit this field and only accept the original 16 KiB chunks.
      out.chunkSize = msg.chunkSize ?? LEGACY_CHUNK_SIZE;
      out.generation++;
      const generation = out.generation;
      out.wake?.();
      this.transfer(msg.id, { bytes: msg.offset, status: 'sending', error: undefined });
      this.pump(msg.id).catch((error) => {
        if (this.outgoing.get(msg.id) === out && out.generation === generation) {
          this.transfer(msg.id, { status: 'paused', speed: 0, error: (error as Error).message });
        }
      });
      return;
    }
    if (msg.type === 'ack' && out && msg.offset <= out.file.size && msg.offset >= out.offset) {
      out.offset = msg.offset;
      out.wake?.();
      const now = performance.now();
      if (now - out.sampleTime > 150 || msg.offset === t.size) {
        const speed = (msg.offset - out.sample) / Math.max((now - out.sampleTime) / 1000, 0.001);
        out.sample = msg.offset;
        out.sampleTime = now;
        this.transfer(msg.id, { bytes: msg.offset, speed });
      }
      return;
    }
    if (
      msg.type === 'complete' &&
      out &&
      ['sending', 'verifying', 'paused', 'waiting'].includes(t.status)
    ) {
      this.transfer(msg.id, { status: 'completed', bytes: t.size, speed: 0 });
      this.outgoing.delete(msg.id);
      out.generation++;
      out.wake?.();
      this.record({ ...t, status: 'completed' });
      return;
    }
    if (msg.type === 'finish' && t.direction === 'receive') {
      if (t.status === 'completed') {
        this.send(peerId, { type: 'complete', id: t.id });
        return;
      }
      const incoming = this.incoming.get(msg.id);
      if (!incoming || incoming.finalizing || ['cancelled', 'failed'].includes(t.status)) {
        return;
      }
      if (!incoming?.sink || incoming.offset !== t.size) {
        throw new Error('The file is incomplete.');
      }
      this.transfer(msg.id, { status: 'verifying' });
      if (
        incoming.hash
          .clone()
          .digest()
          .reduce((hex, b) => hex + b.toString(16).padStart(2, '0'), '') !== msg.digest
      ) {
        this.cancel(t.id, 'File integrity check failed.');
        return;
      }
      // A system save picker must not block chunks, cancellation or other files.
      incoming.finalizing = this.finalizeReceive(t, incoming);
      void incoming.finalizing.catch((error: unknown) => {
        if (this.incoming.get(t.id) === incoming) {
          const reason =
            error instanceof Error ? error.message : 'Could not save the received file.';
          this.cancel(t.id, reason);
          this.reportError(error);
        }
      });
    }
  }
  private async finalizeReceive(t: Transfer, incoming: Incoming) {
    const blob = await incoming.sink!.finish();
    if (this.incoming.get(t.id) !== incoming) {
      await incoming.sink!.dispose();
      return;
    }
    this.transfer(t.id, {
      status: 'completed',
      bytes: t.size,
      speed: 0,
      url: blob ? URL.createObjectURL(blob) : undefined,
      saved: !blob,
    });
    this.send(t.peerId, { type: 'complete', id: t.id });
    this.record({ ...t, status: 'completed' });
  }
  private async receiveChunk(peerId: string, buffer: ArrayBuffer) {
    const { id, offset, data } = decodeChunk(buffer);
    const incoming = this.incoming.get(id);
    const t = this.state.transfers.find((t) => t.id === id && t.peerId === peerId);
    if (!incoming?.sink || !t || !['receiving', 'paused'].includes(t.status)) {
      return;
    }
    if (offset < incoming.offset) {
      incoming.lastAcknowledged = incoming.offset;
      this.send(peerId, { type: 'ack', id, offset: incoming.offset });
      return;
    }
    if (offset !== incoming.offset || offset + data.byteLength > t.size || !data.byteLength) {
      this.cancel(id, 'Unexpected file chunk.');
      return;
    }
    try {
      await incoming.sink.write(data, offset);
      if (this.incoming.get(id) !== incoming) {
        return;
      }
      incoming.hash.update(new Uint8Array(data));
      incoming.offset += data.byteLength;
      const now = performance.now();
      if (now - incoming.sampleTime > 150 || incoming.offset === t.size) {
        const speed =
          (incoming.offset - incoming.sample) / Math.max((now - incoming.sampleTime) / 1000, 0.001);
        incoming.sample = incoming.offset;
        incoming.sampleTime = now;
        this.transfer(id, { bytes: incoming.offset, status: 'receiving', speed });
      }
      if (
        incoming.offset - incoming.lastAcknowledged >= ACK_INTERVAL_BYTES ||
        incoming.offset === t.size
      ) {
        incoming.lastAcknowledged = incoming.offset;
        this.send(peerId, { type: 'ack', id, offset: incoming.offset });
      }
    } catch (error) {
      this.cancel(id, 'Could not write the file. Check available storage.');
      throw error;
    }
  }
  private async pump(id: string) {
    const out = this.outgoing.get(id);
    const t = this.state.transfers.find((t) => t.id === id);
    if (!out || !t || out.running) {
      return;
    }
    out.running = true;
    const generation = out.generation;
    const transport = this.connections.get(t.peerId)?.transport;
    const negotiatedMax = transport?.maxMessageSize;
    const chunkSize = Math.min(
      out.chunkSize,
      negotiatedMax && Number.isFinite(negotiatedMax) ? negotiatedMax - 24 : out.chunkSize,
    );
    if (chunkSize < 1) {
      out.running = false;
      throw new Error('This peer does not support file-sized data messages.');
    }
    const valid = () =>
      this.outgoing.get(id) === out &&
      out.generation === generation &&
      transport?.isOpen &&
      this.state.transfers.find((t) => t.id === id)?.status === 'sending';
    const wait = () =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          out.wake = undefined;
          reject(new Error('Waiting for the other device. Keep both apps open, then resume.'));
        }, 15000);
        out.wake = () => {
          clearTimeout(timer);
          out.wake = undefined;
          resolve();
        };
      });
    try {
      const hash = sha256.create();
      let position = 0;
      while (position < out.offset && valid()) {
        const end = Math.min(position + 1024 * 1024, out.offset);
        hash.update(new Uint8Array(await out.file.slice(position, end).arrayBuffer()));
        position = end;
      }
      position = out.offset;
      while (position < out.file.size && valid()) {
        if (
          position - out.offset >= MAX_IN_FLIGHT_BYTES ||
          transport!.bufferedAmount > MAX_BUFFERED_BYTES
        ) {
          await wait();
          continue;
        }
        const data = await out.file.slice(position, position + chunkSize).arrayBuffer();
        if (!valid()) {
          return;
        }
        hash.update(new Uint8Array(data));
        await transport!.send(encodeChunk(id, position, data));
        position += data.byteLength;
      }
      while (out.offset < out.file.size && valid()) {
        await wait();
      }
      if (valid()) {
        this.transfer(id, { status: 'verifying', speed: 0 });
        this.send(t.peerId, {
          type: 'finish',
          id,
          digest: Array.from(hash.digest(), (b) => b.toString(16).padStart(2, '0')).join(''),
        });
      }
    } finally {
      out.running = false;
      if (
        out.generation !== generation &&
        this.outgoing.has(id) &&
        this.state.transfers.find((t) => t.id === id)?.status === 'sending'
      ) {
        queueMicrotask(() => this.pump(id).catch(this.reportError));
      }
    }
  }
  cancel = (id: string, reason = 'Transfer cancelled.', notify = true) => {
    const t = this.state.transfers.find((t) => t.id === id);
    if (!t || ['completed', 'failed', 'cancelled'].includes(t.status)) {
      return;
    }
    if (notify) {
      this.send(t.peerId, { type: 'cancel', id, reason });
    }
    const out = this.outgoing.get(id);
    if (out) {
      out.generation++;
      out.wake?.();
      this.outgoing.delete(id);
    }
    this.incoming
      .get(id)
      ?.sink?.abort()
      .catch(() => {});
    this.incoming.delete(id);
    this.transfer(id, { status: 'cancelled', error: reason, speed: 0 });
    this.record({ ...t, status: 'cancelled' });
  };
  disconnect = (id: string, notify = true) => {
    if (notify) {
      this.signal({ type: 'disconnect', target: id });
    }
    for (const t of this.state.transfers.filter((t) => t.peerId === id)) {
      this.cancel(t.id, 'Device disconnected.', false);
    }
    const c = this.connections.get(id);
    this.connections.delete(id);
    c?.transport.close();
    this.patch({ peers: this.state.peers.filter((p) => p.device.id !== id) });
  };
  sendText = (peerId: string, text: string) => {
    if (!text.trim() || text.length > 16000) {
      return false;
    }
    const id = newId();
    if (
      new TextEncoder().encode(JSON.stringify({ type: 'text', id, text: text.trim() })).byteLength >
      65536
    ) {
      this.reportError('This message is too large. Shorten it and try again.');
      return false;
    }
    if (this.send(peerId, { type: 'text', id, text: text.trim() })) {
      this.patch({
        texts: [
          ...this.state.texts.slice(-99),
          {
            id,
            peerId,
            peerName: this.peerName(peerId),
            text: text.trim(),
            direction: 'send',
            status: 'pending',
            date: Date.now(),
          },
        ],
      });
      return true;
    } else {
      this.reportError('Connect to this device before sending.');
      return false;
    }
  };
  acceptText = (id: string) => {
    const text = this.state.texts.find((t) => t.id === id && t.direction === 'receive');
    if (!text || text.status !== 'received') {
      return;
    }
    this.send(text.peerId, { type: 'text-ack', id });
    this.patch({
      texts: this.state.texts.map((t) => (t.id === id ? { ...t, status: 'delivered' } : t)),
    });
    this.recordText(text);
  };
  private recordText(text: TextMessage) {
    historyStore
      .add({
        id: text.id,
        name: 'Text or link',
        size: new TextEncoder().encode(text.text).byteLength,
        peer: text.peerName,
        direction: text.direction,
        kind: 'text',
        status: 'completed',
        date: Date.now(),
      })
      .then(() => this.refreshHistory())
      .catch(() => {});
  }
  private record(t: Transfer) {
    historyStore
      .add({
        id: t.id,
        name: t.name,
        size: t.size,
        peer: t.peerName,
        direction: t.direction,
        kind: 'file',
        status:
          t.status === 'completed' ? 'completed' : t.status === 'failed' ? 'failed' : 'cancelled',
        date: Date.now(),
      })
      .then(() => this.refreshHistory())
      .catch(() =>
        this.patch({ notice: 'The transfer finished, but local history could not be saved.' }),
      );
  }
  private async refreshHistory() {
    this.patch({ history: await historyStore.list() });
  }
  clearHistory = async () => {
    await historyStore.clear();
    this.patch({ history: [] });
  };
  dismissTransfer = async (id: string) => {
    const t = this.state.transfers.find((t) => t.id === id);
    if (!t || !['completed', 'failed', 'cancelled'].includes(t.status)) {
      return;
    }
    if (t.url) {
      URL.revokeObjectURL(t.url);
    }
    await this.incoming.get(id)?.sink?.dispose();
    this.incoming.delete(id);
    this.patch({ transfers: this.state.transfers.filter((t) => t.id !== id) });
  };
}
export const engine = new DropyEngine();
