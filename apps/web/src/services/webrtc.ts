import { sha256 } from '@noble/hashes/sha2.js';
import type { PeerTransport, TransportEvents } from './transport';

export function verificationCode(localSdp: string, remoteSdp: string): string {
  const fingerprints = [localSdp, remoteSdp].map((sdp) => {
    const fingerprint = sdp.match(
      /^a=fingerprint:sha-256 ((?:[a-f\d]{2}:){31}[a-f\d]{2})\r?$/im,
    )?.[1];
    if (!fingerprint) {
      throw new Error('The direct connection did not provide a SHA-256 certificate fingerprint.');
    }
    return fingerprint.toUpperCase();
  });
  const digest = sha256(new TextEncoder().encode(fingerprints.sort().join('|')));
  const code = (new DataView(digest.buffer).getUint32(0) % 1000000).toString().padStart(6, '0');
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

export class WebRtcTransport implements PeerTransport {
  private readonly pc: RTCPeerConnection;
  private channel?: RTCDataChannel;
  private readonly candidates: RTCIceCandidateInit[] = [];
  private retry?: ReturnType<typeof setTimeout>;
  private timeout?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private closed = false;

  constructor(
    private readonly initiator: boolean,
    private readonly events: TransportEvents,
  ) {
    // Signaling only exchanges connection metadata; file bytes stay on the direct channel.
    this.pc = new RTCPeerConnection({ iceServers: [] });
    this.pc.onicecandidate = (event) => {
      if (!this.closed && event.candidate) {
        events.signal({ candidate: event.candidate.toJSON() });
      }
    };
    this.pc.ondatachannel = (event) => this.attachChannel(event.channel);
    this.pc.onconnectionstatechange = () => {
      if (this.closed) {
        return;
      }
      if (this.pc.connectionState === 'connected') {
        clearTimeout(this.retry);
        this.retry = undefined;
        this.attempts = 0;
      } else if (['disconnected', 'failed'].includes(this.pc.connectionState)) {
        events.state('reconnecting');
        this.reconnect();
      }
    };
  }

  get isOpen() {
    return !this.closed && this.channel?.readyState === 'open';
  }

  get bufferedAmount() {
    return this.channel?.bufferedAmount ?? 0;
  }

  get maxMessageSize() {
    return this.pc.sctp?.maxMessageSize;
  }

  async start() {
    this.timeout = setTimeout(() => {
      if (!this.isOpen && !this.closed) {
        this.events.state('failed');
        this.events.error(
          new Error(
            'Could not connect directly. Check that both devices are on the same network and client isolation is disabled.',
          ),
        );
      }
    }, 20000);
    if (this.initiator) {
      this.attachChannel(this.pc.createDataChannel('dropy-v1', { ordered: true }));
      await this.offer();
    }
  }

  private async offer(iceRestart = false) {
    const offer = await this.pc.createOffer({ iceRestart });
    if (this.closed) {
      return;
    }
    await this.pc.setLocalDescription(offer);
    if (!this.closed) {
      this.events.signal({ description: this.pc.localDescription });
    }
  }

  async handleSignal(value: unknown) {
    if (this.closed || !value || typeof value !== 'object') {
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
      await this.pc.setRemoteDescription(signal.description);
      for (const candidate of this.candidates.splice(0)) {
        await this.pc.addIceCandidate(candidate);
      }
      if (signal.description.type === 'offer' && !this.closed) {
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        if (!this.closed) {
          this.events.signal({ description: this.pc.localDescription });
        }
      }
    } else if (signal.candidate) {
      if (this.pc.remoteDescription) {
        await this.pc.addIceCandidate(signal.candidate);
      } else if (this.candidates.length < 128) {
        this.candidates.push(signal.candidate);
      }
    }
  }

  private attachChannel(channel: RTCDataChannel) {
    if (this.closed || (this.channel && this.channel !== channel)) {
      channel.close();
      return;
    }
    this.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = 65536;
    channel.onopen = () => {
      if (this.closed) {
        return;
      }
      try {
        const code = verificationCode(
          this.pc.localDescription?.sdp ?? '',
          this.pc.remoteDescription?.sdp ?? '',
        );
        clearTimeout(this.timeout);
        this.events.open(code);
      } catch (error) {
        this.close();
        this.events.state('failed');
        this.events.error(error);
      }
    };
    channel.onmessage = (event) => {
      if (!this.closed) {
        this.events.message(event.data);
      }
    };
    channel.onbufferedamountlow = () => {
      if (!this.closed) {
        this.events.drain();
      }
    };
    channel.onclose = () => {
      if (!this.closed) {
        this.events.state('failed');
      }
    };
    channel.onerror = () => {
      if (!this.closed) {
        this.events.error(
          new Error('The direct connection was interrupted. Transfers have been paused.'),
        );
      }
    };
  }

  async send(data: string | ArrayBuffer) {
    if (!this.isOpen || !this.channel) {
      throw new Error('The direct connection is not open.');
    }
    if (typeof data === 'string') {
      this.channel.send(data);
    } else {
      this.channel.send(data);
    }
  }

  reconnect() {
    if (this.closed || !this.initiator || this.retry) {
      return;
    }
    this.retry = setTimeout(async () => {
      this.retry = undefined;
      if (this.closed) {
        return;
      }
      if (++this.attempts > 4) {
        this.events.state('failed');
        return;
      }
      try {
        await this.offer(true);
      } catch {
        // The bounded restart loop also handles an interrupted signaling exchange.
      }
      if (this.pc.connectionState !== 'connected') {
        this.reconnect();
      }
    }, 3000);
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    clearTimeout(this.timeout);
    this.pc.close();
  }
}
