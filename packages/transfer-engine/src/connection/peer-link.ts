import type { IceServerConfig, SignalPayload } from '@droply/shared';
import { Emitter } from '../utils/emitter.js';
import { classifyRoute } from './route.js';
import type { ConnectionRoute, DataChannelLike, LinkState } from './types.js';

export interface PeerLinkOptions {
  /** The sender is always the offerer; receivers answer. */
  role: 'offerer' | 'answerer';
  iceServers: IceServerConfig[];
  /** Sends a signaling payload to the remote peer (via the signaling server). */
  signal: (payload: SignalPayload) => void;
  /** Local-network mode: no STUN/TURN, host candidates only. */
  localOnly?: boolean;
  connectTimeoutMs?: number;
  /** ICE restarts / rebuilds attempted before giving up. */
  maxRecoveries?: number;
  /** How long `disconnected` may last before an ICE restart. */
  disconnectGraceMs?: number;
  /** Injectable for tests. */
  RTCPeerConnection?: typeof RTCPeerConnection;
}

type LinkEvents = {
  state: LinkState;
  channel: DataChannelLike;
  route: ConnectionRoute;
  error: string;
};

export class WebRtcUnsupportedError extends Error {
  constructor() {
    super('WebRTC is not supported in this browser');
    this.name = 'WebRtcUnsupportedError';
  }
}

export function isWebRtcSupported(): boolean {
  return (
    typeof globalThis.RTCPeerConnection === 'function' &&
    typeof globalThis.RTCPeerConnection.prototype?.createDataChannel === 'function'
  );
}

export const DATA_CHANNEL_LABEL = 'droply';

/**
 * Owns one RTCPeerConnection and its single reliable, ordered DataChannel.
 *
 * Recovery strategy:
 * 1. `disconnected` for longer than the grace period → ICE restart.
 * 2. `failed`, a closed DataChannel, or a stuck restart → full rebuild: the
 *    offerer sends `{kind:'restart'}` and a fresh offer on a new connection.
 * 3. After `maxRecoveries` attempts the link reports `failed`; `retry()`
 *    resets the budget (e.g. when the user taps "Try again").
 */
export class PeerLink extends Emitter<LinkEvents> {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private state: LinkState = 'idle';
  private recoveries = 0;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private readonly Pc: typeof RTCPeerConnection;
  private readonly connectTimeoutMs: number;
  private readonly maxRecoveries: number;
  private readonly disconnectGraceMs: number;

  constructor(private readonly options: PeerLinkOptions) {
    super();
    const Pc = options.RTCPeerConnection ?? globalThis.RTCPeerConnection;
    if (typeof Pc !== 'function') throw new WebRtcUnsupportedError();
    this.Pc = Pc;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 25_000;
    this.maxRecoveries = options.maxRecoveries ?? 4;
    this.disconnectGraceMs = options.disconnectGraceMs ?? 4_000;
  }

  get currentState(): LinkState {
    return this.state;
  }

  /** Offerer: creates the connection and sends the first offer. Answerer: waits for one. */
  async start(): Promise<void> {
    if (this.options.role === 'offerer') await this.rebuild(false);
    else this.setState('connecting');
  }

  /** Feeds a signaling payload received from the remote peer. */
  async handleSignal(payload: SignalPayload): Promise<void> {
    if (this.closed) return;
    try {
      if (payload.kind === 'restart') {
        if (this.options.role === 'offerer') await this.recover('rebuild');
        else this.teardown(); // a fresh offer follows on a new connection
        return;
      }
      if (payload.kind === 'description') {
        const { description } = payload;
        if (description.type === 'offer') {
          if (this.options.role !== 'answerer') return;
          if (!this.pc) this.createConnection();
          await this.pc!.setRemoteDescription(description);
          await this.flushCandidates();
          await this.pc!.setLocalDescription(await this.pc!.createAnswer());
          this.sendDescription();
        } else {
          if (this.options.role !== 'offerer' || !this.pc) return;
          if (this.pc.signalingState !== 'have-local-offer') return;
          await this.pc.setRemoteDescription(description);
          await this.flushCandidates();
        }
        return;
      }
      if (payload.kind === 'candidate') {
        const candidate = payload.candidate;
        if (!candidate) return;
        if (!this.pc || !this.pc.remoteDescription) {
          if (this.pendingCandidates.length < 200) this.pendingCandidates.push(candidate);
          return;
        }
        await this.pc.addIceCandidate(candidate).catch(() => undefined);
      }
    } catch (error) {
      this.emit('error', `signaling failed: ${(error as Error).message}`);
      if (this.options.role === 'offerer') void this.recover('rebuild');
      else this.options.signal({ kind: 'restart' });
    }
  }

  /** Resets the recovery budget and reconnects. */
  async retry(): Promise<void> {
    if (this.closed) return;
    this.recoveries = 0;
    if (this.options.role === 'offerer') await this.rebuild(true);
    else this.options.signal({ kind: 'restart' });
  }

  /** Reads the active candidate pair and reports the route. */
  async detectRoute(): Promise<ConnectionRoute> {
    if (!this.pc) return 'unknown';
    try {
      const stats = await this.pc.getStats();
      const route = classifyRoute(stats as unknown as Parameters<typeof classifyRoute>[0]);
      this.emit('route', route);
      return route;
    } catch {
      return 'unknown';
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.teardown();
    this.setState('closed');
    this.removeAllListeners();
  }

  // ------------------------------------------------------------------------

  private iceServers(): RTCIceServer[] {
    return this.options.localOnly ? [] : (this.options.iceServers as RTCIceServer[]);
  }

  private createConnection(): RTCPeerConnection {
    this.teardown();
    const pc = new this.Pc({ iceServers: this.iceServers(), iceCandidatePoolSize: 0 });
    this.pc = pc;

    pc.onicecandidate = (event) => {
      if (pc !== this.pc) return;
      this.options.signal({
        kind: 'candidate',
        candidate: event.candidate
          ? {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
              usernameFragment: event.candidate.usernameFragment,
            }
          : null,
      });
    };
    pc.onconnectionstatechange = () => {
      if (pc === this.pc) this.onConnectionState(pc.connectionState);
    };
    if (this.options.role === 'answerer') {
      pc.ondatachannel = (event) => {
        if (pc === this.pc && event.channel.label === DATA_CHANNEL_LABEL)
          this.bindChannel(event.channel);
      };
    }
    this.armConnectTimer();
    if (this.state !== 'reconnecting') this.setState('connecting');
    return pc;
  }

  private async rebuild(announce: boolean): Promise<void> {
    if (this.closed) return;
    if (announce) this.options.signal({ kind: 'restart' });
    const pc = this.createConnection();
    // Reliable + ordered: SCTP retransmits and preserves chunk order for us.
    const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
    this.bindChannel(dc);
    await pc.setLocalDescription(await pc.createOffer());
    this.sendDescription();
  }

  private async iceRestart(): Promise<void> {
    if (!this.pc || this.options.role !== 'offerer') return;
    this.armConnectTimer();
    await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart: true }));
    this.sendDescription();
  }

  private async recover(kind: 'ice' | 'rebuild'): Promise<void> {
    if (this.closed) return;
    if (this.recoveries >= this.maxRecoveries) {
      this.clearTimers();
      this.setState('failed');
      return;
    }
    this.recoveries += 1;
    this.setState('reconnecting');
    try {
      if (kind === 'ice' && this.pc && this.pc.connectionState !== 'closed')
        await this.iceRestart();
      else await this.rebuild(true);
    } catch (error) {
      this.emit('error', `recovery failed: ${(error as Error).message}`);
      this.setState('failed');
    }
  }

  private bindChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.addEventListener('open', () => {
      if (dc !== this.dc) return;
      this.clearTimers();
      this.recoveries = 0;
      this.setState('connected');
      void this.detectRoute();
    });
    dc.addEventListener('close', () => {
      if (dc !== this.dc || this.closed) return;
      // The channel died while the connection may still look alive: rebuild.
      if (this.options.role === 'offerer') void this.recover('rebuild');
      else this.setState('reconnecting');
    });
    this.emit('channel', dc as unknown as DataChannelLike);
  }

  private onConnectionState(state: RTCPeerConnectionState): void {
    if (this.closed) return;
    if (state === 'connected') {
      if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
      if (this.dc?.readyState === 'open') {
        this.clearTimers();
        this.setState('connected');
        void this.detectRoute();
      }
      return;
    }
    if (state === 'disconnected') {
      this.setState('reconnecting');
      if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
      this.disconnectTimer = setTimeout(() => {
        if (this.pc?.connectionState === 'disconnected' && this.options.role === 'offerer')
          void this.recover('ice');
      }, this.disconnectGraceMs);
      return;
    }
    if (state === 'failed') {
      if (this.options.role === 'offerer')
        void this.recover(this.recoveries === 0 ? 'ice' : 'rebuild');
      else this.setState('reconnecting');
    }
  }

  private armConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.closed || this.state === 'connected') return;
      if (this.options.role === 'offerer') void this.recover('rebuild');
      else this.setState('failed');
    }, this.connectTimeoutMs);
  }

  private clearTimers(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.connectTimer = null;
    this.disconnectTimer = null;
  }

  private async flushCandidates(): Promise<void> {
    const pending = this.pendingCandidates;
    this.pendingCandidates = [];
    for (const c of pending) await this.pc?.addIceCandidate(c).catch(() => undefined);
  }

  private sendDescription(): void {
    const d = this.pc?.localDescription;
    if (!d || (d.type !== 'offer' && d.type !== 'answer')) return;
    this.options.signal({ kind: 'description', description: { type: d.type, sdp: d.sdp } });
  }

  private teardown(): void {
    this.clearTimers();
    this.pendingCandidates = [];
    const pc = this.pc;
    const dc = this.dc;
    this.pc = null;
    this.dc = null;
    try {
      dc?.close();
    } catch {
      /* ignore */
    }
    try {
      pc?.close();
    } catch {
      /* ignore */
    }
  }

  private setState(state: LinkState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }
}
