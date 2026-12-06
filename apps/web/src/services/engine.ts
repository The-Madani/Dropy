import { sha256 } from '@noble/hashes/sha2.js';
import {
  CHUNK_SIZE,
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
import { connectSignal, type SignalConnection } from './signaling';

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
}
type Hash = ReturnType<typeof sha256.create>;
type Outgoing = {
  file: File;
  offset: number;
  running: boolean;
  generation: number;
  sample: number;
  sampleTime: number;
  wake?: () => void;
};
type Incoming = {
  meta: FileMeta;
  sink?: Sink;
  hash: Hash;
  offset: number;
  sample: number;
  sampleTime: number;
};
type Connection = {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  initiator: boolean;
  queue: Promise<void>;
  candidates: RTCIceCandidateInit[];
  retry?: ReturnType<typeof setTimeout>;
  attempts: number;
};

function initialSettings(): Settings {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(localStorage.getItem('dropy.settings') ?? '{}');
  } catch {
    /* Use English on first launch. */
  }
  const mobile = /Android|iPhone|iPad/.test(navigator.userAgent);
  return {
    name:
      typeof saved.name === 'string'
        ? saved.name.slice(0, 48)
        : mobile
          ? 'My phone'
          : 'My computer',
    theme: ['dark', 'light', 'system'].includes(saved.theme ?? '') ? saved.theme! : 'system',
    language: saved.language === 'fa' ? 'fa' : 'en',
    discoverable: saved.discoverable ?? true,
    server: typeof saved.server === 'string' ? saved.server : '',
  };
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
    this.inviteTimer = setInterval(() => {
      if (
        this.state.status === 'online' &&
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
    if (next.server) {
      try {
        if (isNative()) {
          next.server = localOrigin(next.server);
        }
        const url = new URL(next.server);
        if (
          !['https:', 'http:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          url.pathname !== '/'
        ) {
          throw new Error();
        }
      } catch {
        this.reportError('Enter a local device address, for example http://192.168.1.20:8787');
        return false;
      }
    }
    const changedServer = next.server !== this.state.settings.server;
    localStorage.setItem('dropy.settings', JSON.stringify(next));
    this.patch({ settings: next });
    if (changedServer) {
      for (const id of this.connections.keys()) {
        this.disconnect(id);
      }
      sessionStorage.removeItem('dropy.resume');
      this.connect();
    } else {
      this.signal({ type: 'update', name: next.name, discoverable: next.discoverable });
    }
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
    this.patch({ status: 'connecting' });
    try {
      this.nativeRuntime ??= await localRuntime();
      if (generation !== this.connectionGeneration) {
        return;
      }
      const origin = new URL(this.endpoint());
      if (!['http:', 'https:'].includes(origin.protocol)) {
        throw new Error('The local connection service did not return a usable address.');
      }
      const ws = await connectSignal(origin.origin, {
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
      });
      if (generation !== this.connectionGeneration) {
        await ws.close();
        return;
      }
      this.ws = ws;
      this.signal({
        type: 'hello',
        version: PROTOCOL_VERSION,
        name: this.state.settings.name,
        kind: /iPad|Tablet/.test(navigator.userAgent)
          ? 'tablet'
          : /Android|iPhone/.test(navigator.userAgent)
            ? 'phone'
            : 'laptop',
        resume: sessionStorage.getItem('dropy.resume') ?? undefined,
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
  refreshInvite = () => this.signal({ type: 'invite' });
  join = (credential: string) => {
    try {
      const target = parsePairingTarget(credential);
      if (isNative() && target.origin && target.origin !== this.endpoint()) {
        if (this.state.peers.length) {
          throw new Error('Disconnect your current devices before joining another local host.');
        }
        this.joinToken = target.credential;
        if (!this.updateSettings({ ...this.state.settings, server: target.origin })) {
          this.joinToken = undefined;
        }
      } else {
        this.signal({ type: 'join', credential: target.credential });
      }
    } catch (error) {
      this.reportError(error);
    }
  };
  request = (id: string) => this.signal({ type: 'request', target: id });
  answer = (requestId: string, accept: boolean) => {
    this.signal({ type: 'answer', requestId, accept });
    this.patch({ requests: this.state.requests.filter((r) => r.requestId !== requestId) });
  };
  private onSignal(msg: ServerMessage) {
    switch (msg.type) {
      case 'welcome':
        sessionStorage.setItem('dropy.resume', msg.resume);
        this.retryCount = 0;
        this.patch({ self: msg.device, status: 'online', discovery: msg.discovery });
        this.refreshInvite();
        if (this.joinToken) {
          this.join(this.joinToken);
          this.joinToken = undefined;
        }
        break;
      case 'devices':
        this.patch({ devices: msg.devices });
        break;
      case 'invite':
        this.patch({ invite: msg });
        break;
      case 'request':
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
      case 'signal':
        this.handleRTCSignal(msg.from, msg.data).catch(this.reportError);
        break;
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
    this.connections.get(device.id)?.pc.close();
    // LAN-first: no TURN relay and no public STUN dependency.
    const pc = new RTCPeerConnection({ iceServers: [] });
    const connection: Connection = {
      pc,
      initiator,
      queue: Promise.resolve(),
      candidates: [],
      attempts: 0,
    };
    this.connections.set(device.id, connection);
    this.patch({
      peers: [
        ...this.state.peers.filter((p) => p.device.id !== device.id),
        { device, state: 'connecting' },
      ],
    });
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.signal({
          type: 'signal',
          target: device.id,
          data: { candidate: e.candidate.toJSON() },
        });
      }
    };
    pc.ondatachannel = (e) => this.attachChannel(device.id, e.channel);
    pc.onconnectionstatechange = () => {
      if (this.connections.get(device.id) !== connection) {
        return;
      }
      if (pc.connectionState === 'connected') {
        clearTimeout(connection.retry);
        connection.retry = undefined;
        connection.attempts = 0;
        this.setPeer(device.id, { state: 'connected' });
        this.send(device.id, { type: 'resume' });
        this.resumeOutgoing(device.id);
      }
      if (['disconnected', 'failed'].includes(pc.connectionState)) {
        this.setPeer(device.id, { state: 'reconnecting' });
        this.pausePeer(device.id);
        clearTimeout(connection.retry);
        connection.retry = undefined;
        if (initiator) {
          this.scheduleRestart(device.id);
        }
      }
    };
    if (initiator) {
      this.attachChannel(device.id, pc.createDataChannel('dropy-v1', { ordered: true }));
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() =>
          this.signal({
            type: 'signal',
            target: device.id,
            data: { description: pc.localDescription },
          }),
        )
        .catch(this.reportError);
    }
    connection.retry = setTimeout(() => {
      if (pc.connectionState !== 'connected') {
        this.setPeer(device.id, { state: 'failed' });
        this.patch({
          error:
            'Could not connect directly. Check that both devices are on the same network and client isolation is disabled.',
        });
      }
    }, 20000);
  }
  private scheduleRestart(id: string) {
    const c = this.connections.get(id);
    if (!c || c.retry || !c.initiator) {
      return;
    }
    c.retry = setTimeout(async () => {
      c.retry = undefined;
      if (++c.attempts > 4) {
        this.setPeer(id, { state: 'failed' });
        return;
      }
      try {
        await c.pc.setLocalDescription(await c.pc.createOffer({ iceRestart: true }));
        this.signal({ type: 'signal', target: id, data: { description: c.pc.localDescription } });
      } catch {
        /* Retry is bounded. */
      }
      if (c.pc.connectionState !== 'connected') {
        this.scheduleRestart(id);
      }
    }, 3000);
  }
  reconnectPeer = (id: string) => {
    const c = this.connections.get(id);
    if (!c) {
      return;
    }
    clearTimeout(c.retry);
    c.retry = undefined;
    c.attempts = 0;
    if (c.channel?.readyState === 'open' && c.pc.connectionState === 'connected') {
      this.send(id, { type: 'resume' });
      this.resumeOutgoing(id);
    } else if (c.initiator) {
      this.scheduleRestart(id);
    } else {
      this.send(id, { type: 'resume' });
    }
  };
  private async handleRTCSignal(id: string, value: unknown) {
    const c = this.connections.get(id);
    if (!c || !value || typeof value !== 'object') {
      return;
    }
    const signal = value as {
      description?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    };
    if (
      signal.description &&
      ['offer', 'answer'].includes(signal.description.type) &&
      typeof signal.description.sdp === 'string'
    ) {
      await c.pc.setRemoteDescription(signal.description);
      for (const candidate of c.candidates.splice(0)) {
        await c.pc.addIceCandidate(candidate);
      }
      if (signal.description.type === 'offer') {
        await c.pc.setLocalDescription(await c.pc.createAnswer());
        this.signal({ type: 'signal', target: id, data: { description: c.pc.localDescription } });
      }
    } else if (signal.candidate) {
      if (c.pc.remoteDescription) {
        await c.pc.addIceCandidate(signal.candidate);
      } else if (c.candidates.length < 128) {
        c.candidates.push(signal.candidate);
      }
    }
  }
  private attachChannel(id: string, channel: RTCDataChannel) {
    const c = this.connections.get(id)!;
    if (c.channel && c.channel !== channel) {
      channel.close();
      return;
    }
    c.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = 65536;
    channel.onopen = () => {
      this.setPeer(id, { state: 'connected' });
      const prints = [c.pc.localDescription?.sdp, c.pc.remoteDescription?.sdp]
        .map((sdp) => sdp?.match(/a=fingerprint:sha-256 (.+)/)?.[1] ?? '')
        .sort()
        .join('|');
      const digest = sha256(new TextEncoder().encode(prints));
      const code = (new DataView(digest.buffer).getUint32(0) % 1000000).toString().padStart(6, '0');
      this.setPeer(id, { verification: `${code.slice(0, 3)} ${code.slice(3)}` });
      this.send(id, { type: 'resume' });
      this.resumeOutgoing(id);
    };
    channel.onmessage = (e) => {
      // Serializing writes prevents an asynchronous disk write from reordering chunks.
      c.queue = c.queue
        .then(() =>
          typeof e.data === 'string'
            ? this.receiveControl(id, e.data)
            : this.receiveChunk(id, e.data),
        )
        .catch((error) => {
          this.reportError(error);
        });
    };
    channel.onclose = () => {
      this.pausePeer(id);
      this.setPeer(id, { state: 'failed' });
    };
    channel.onerror = () =>
      this.patch({ error: 'The direct connection was interrupted. Transfers have been paused.' });
  }
  private send(id: string, msg: DataMessage) {
    const ch = this.connections.get(id)?.channel;
    if (ch?.readyState === 'open') {
      ch.send(JSON.stringify(msg));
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
      this.transfer(t.id, { status: 'paused', speed: 0 });
      const out = this.outgoing.get(t.id);
      if (out) {
        out.generation++;
        out.wake?.();
      }
    }
  }
  sendFiles = (peerId: string, files: File[]) => {
    if (this.connections.get(peerId)?.channel?.readyState !== 'open') {
      this.reportError('Connect to a device before sending.');
      return;
    }
    if (files.length > 100 || this.outgoing.size + files.length > 100) {
      this.reportError('Send up to 100 files at a time.');
      return;
    }
    for (const file of files) {
      const id = newId();
      this.outgoing.set(id, {
        file,
        offset: 0,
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
      if (!this.send(t.peerId, { type: 'accept', id, offset: item.offset })) {
        this.transfer(id, { status: 'paused' });
      }
    } catch (error) {
      this.cancel(id, (error as Error).message);
      this.reportError(error);
    }
  };
  private async receiveControl(peerId: string, text: string) {
    if (text.length > 20000) {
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
      if (!this.state.texts.some((t) => t.id === msg.id)) {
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
      if (text) {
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
        } else if (item?.sink) {
          this.transfer(old.id, { status: 'receiving' });
          this.send(peerId, { type: 'accept', id: old.id, offset: item.offset });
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
      out.generation++;
      out.wake?.();
      this.transfer(msg.id, { bytes: msg.offset, status: 'sending', error: undefined });
      this.pump(msg.id).catch((error) => {
        this.transfer(msg.id, { status: 'paused', speed: 0, error: (error as Error).message });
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
    if (msg.type === 'finish') {
      const incoming = this.incoming.get(msg.id);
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
      try {
        const blob = await incoming.sink.finish();
        this.transfer(t.id, {
          status: 'completed',
          bytes: t.size,
          speed: 0,
          url: blob ? URL.createObjectURL(blob) : undefined,
          saved: !blob,
        });
        this.send(peerId, { type: 'complete', id: t.id });
        this.record({ ...t, status: 'completed' });
      } catch (error) {
        this.cancel(t.id, 'Could not finalize the received file.');
        throw error;
      }
    }
  }
  private async receiveChunk(peerId: string, buffer: ArrayBuffer) {
    const { id, offset, data } = decodeChunk(buffer);
    const incoming = this.incoming.get(id);
    const t = this.state.transfers.find((t) => t.id === id && t.peerId === peerId);
    if (!incoming?.sink || !t || !['receiving', 'paused'].includes(t.status)) {
      return;
    }
    if (offset < incoming.offset) {
      this.send(peerId, { type: 'ack', id, offset: incoming.offset });
      return;
    }
    if (offset !== incoming.offset || offset + data.byteLength > t.size || !data.byteLength) {
      this.cancel(id, 'Unexpected file chunk.');
      return;
    }
    try {
      await incoming.sink.write(data, offset);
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
      this.send(peerId, { type: 'ack', id, offset: incoming.offset });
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
    const channel = this.connections.get(t.peerId)?.channel;
    const negotiatedMax = this.connections.get(t.peerId)?.pc.sctp?.maxMessageSize;
    const chunkSize = Math.min(
      CHUNK_SIZE,
      negotiatedMax && Number.isFinite(negotiatedMax) ? negotiatedMax - 24 : CHUNK_SIZE,
    );
    if (chunkSize < 1) {
      out.running = false;
      throw new Error('This peer does not support file-sized data messages.');
    }
    const valid = () =>
      this.outgoing.get(id) === out &&
      out.generation === generation &&
      channel?.readyState === 'open' &&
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
        if (position - out.offset >= 256 * 1024 || channel!.bufferedAmount > 256 * 1024) {
          await wait();
          continue;
        }
        const data = await out.file.slice(position, position + chunkSize).arrayBuffer();
        if (!valid()) {
          return;
        }
        hash.update(new Uint8Array(data));
        channel!.send(encodeChunk(id, position, data));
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
    clearTimeout(c?.retry);
    c?.pc.close();
    this.patch({ peers: this.state.peers.filter((p) => p.device.id !== id) });
  };
  sendText = (peerId: string, text: string) => {
    if (!text.trim() || text.length > 16000) {
      return;
    }
    const id = newId();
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
    } else {
      this.reportError('Connect to this device before sending.');
    }
  };
  acceptText = (id: string) => {
    const text = this.state.texts.find((t) => t.id === id && t.direction === 'receive');
    if (!text) {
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
