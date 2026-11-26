import {
  ClientEvent,
  RoomState,
  ServerEvent,
  type IceServerConfig,
  type PeerLeftEvent,
  type PeerRequestEvent,
  type PeerJoinedEvent,
  type PeerSummary,
  type RoomCreatedAck,
  type RoomEndedEvent,
  type RoomStateEvent,
  type RoomStateValue,
  type SignalEvent,
} from '@droply/shared';
import { PeerLink, TransferPeer, isTransferActive, type SourceFile } from '@droply/transfer-engine';
import { roomLink } from '../config';
import type { SelectedFile } from '../features/files/collect';
import {
  initialSenderState,
  patchPeer,
  removePeer,
  upsertPeer,
  upsertTransfer,
  useSender,
} from '../stores/sender';
import { currentSettings, deviceLabel } from '../stores/settings';
import { notify } from './notifications';
import { SignalingClient, SignalingError } from './signaling';
import { TransferEvents } from './transfer-events';

interface PeerConnection {
  link: PeerLink;
  peer: TransferPeer;
  sentInitial: boolean;
}

function toSources(files: readonly SelectedFile[]): SourceFile[] {
  return files.map((f) => ({
    file: f.file,
    name: f.file.name,
    path: f.path,
    mime: f.file.type,
    lastModified: f.file.lastModified,
  }));
}

/**
 * Orchestrates the sender side: one room on the signaling server, and one
 * RTCPeerConnection + TransferPeer per approved receiver (star topology —
 * group sharing opens a separate, independently encrypted connection to each
 * receiver; no receiver ever relays data for another).
 */
export class SenderSession {
  private client: SignalingClient | null = null;
  private connections = new Map<string, PeerConnection>();
  private iceServers: IceServerConfig[] = [];
  private batch: SourceFile[] = [];
  private offs: Array<() => void> = [];
  private reported: RoomStateValue | null = null;
  private events = new TransferEvents();

  get roomId(): string | null {
    return useSender.getState().room?.roomId ?? null;
  }

  async open(files: readonly SelectedFile[]): Promise<void> {
    this.close();
    this.batch = toSources(files);
    this.events = new TransferEvents();
    useSender.setState({ ...initialSenderState, phase: 'creating' });

    const client = new SignalingClient();
    this.client = client;
    this.wire(client);

    const settings = currentSettings();
    try {
      const ack = await client.request<RoomCreatedAck>(ClientEvent.RoomCreate, {
        label: files.length === 1 ? files[0]!.file.name.slice(0, 64) : '',
        senderLabel: deviceLabel(),
        fileCount: files.length,
        totalSize: files.reduce((n, f) => n + f.file.size, 0),
        ttlSeconds: settings.roomTtlSeconds,
        allowGroup: settings.allowGroup,
        maxParticipants: settings.allowGroup ? settings.maxParticipants : 1,
      });
      if (this.client !== client) return;
      this.iceServers = ack.iceServers;
      this.reported = ack.room.state;
      useSender.setState({
        phase: 'open',
        room: ack.room,
        roomState: ack.room.state,
        shareLink: roomLink(ack.room.roomId, ack.room.joinToken),
        signaling: 'online',
      });
    } catch (error) {
      if (this.client !== client) return;
      useSender.setState({
        phase: 'error',
        error: error instanceof SignalingError ? error.message : 'Could not create a room.',
      });
      client.close();
      this.client = null;
    }
  }

  /** Approves or rejects a waiting receiver. */
  async decide(peerId: string, approve: boolean): Promise<void> {
    const roomId = this.roomId;
    if (!this.client || !roomId) return;
    try {
      const ack = await this.client.request<{ peer: PeerSummary | null }>(
        ClientEvent.PeerDecision,
        {
          roomId,
          peerId,
          approve,
        },
      );
      if (!approve || !ack.peer) {
        removePeer(peerId);
        return;
      }
      upsertPeer(ack.peer);
      this.connect(peerId);
    } catch (error) {
      notify('error', 'Could not update the request', (error as Error).message);
    }
  }

  async kick(peerId: string): Promise<void> {
    const roomId = this.roomId;
    this.disconnectPeer(peerId);
    removePeer(peerId);
    if (this.client && roomId)
      await this.client.request(ClientEvent.PeerKick, { roomId, peerId }).catch(() => undefined);
  }

  /** Sends another batch to every connected receiver ("Share another batch"). */
  sendMore(files: readonly SelectedFile[]): void {
    if (files.length === 0) return;
    this.batch = toSources(files);
    const roomId = this.roomId;
    if (this.client && roomId) {
      this.client.send(ClientEvent.RoomUpdate, {
        roomId,
        fileCount: files.length,
        totalSize: files.reduce((n, f) => n + f.file.size, 0),
      });
    }
    for (const conn of this.connections.values()) {
      if (conn.peer.isOpen) {
        conn.sentInitial = true;
        conn.peer.send(this.batch, this.sendOptions());
      }
    }
  }

  pause(peerId: string, transferId: string): void {
    this.outgoing(peerId, transferId)?.pause();
  }

  resume(peerId: string, transferId: string): void {
    this.outgoing(peerId, transferId)?.resume();
  }

  cancel(peerId: string, transferId: string): void {
    this.outgoing(peerId, transferId)?.cancel();
  }

  retry(peerId: string, transferId: string): void {
    this.connections.get(peerId)?.peer.retry(transferId);
  }

  retryConnection(peerId: string): void {
    void this.connections.get(peerId)?.link.retry();
  }

  /** Closes the room for everyone and releases every connection. */
  close(): void {
    const roomId = this.roomId;
    const client = this.client;
    this.client = null;
    for (const id of [...this.connections.keys()]) this.disconnectPeer(id);
    for (const off of this.offs) off();
    this.offs = [];
    if (client) {
      if (roomId) client.send(ClientEvent.RoomClose, { roomId });
      // Give the close request a moment to leave before dropping the socket.
      setTimeout(() => client.close(), 300);
    }
    this.reported = null;
    useSender.setState(initialSenderState);
  }

  // ------------------------------------------------------------------------

  private sendOptions() {
    return { chunkSize: currentSettings().chunkKiB * 1024, label: '' };
  }

  private outgoing(peerId: string, transferId: string) {
    const t = this.connections.get(peerId)?.peer.get(transferId);
    return t && 'failedSources' in t ? t : undefined;
  }

  private wire(client: SignalingClient): void {
    this.offs.push(
      client.onStatus((status) => useSender.setState({ signaling: status })),
      client.onReconnect(() => void this.resume_()),
      client.on<PeerRequestEvent>(ServerEvent.PeerRequest, ({ peer }) => {
        upsertPeer(peer);
        notify('info', `${peer.label} wants to connect`, peer.deviceHint);
      }),
      client.on<PeerJoinedEvent>(ServerEvent.PeerJoined, ({ peer }) => upsertPeer(peer)),
      client.on<PeerLeftEvent>(ServerEvent.PeerLeft, ({ peerId, reason }) => {
        const peer = useSender.getState().peers[peerId];
        const busy = peer?.transfers.some((t) => isTransferActive(t.status));
        if (reason === 'rejected' || reason === 'kicked') return;
        if (peer && peer.link === 'connected' && !busy && peer.transfers.length > 0) {
          // Keep finished receivers visible; they left signaling, not the results.
          patchPeer(peerId, { connected: false });
          return;
        }
        this.disconnectPeer(peerId);
        removePeer(peerId);
        if (peer && peer.status === 'approved') notify('info', `${peer.label} left`);
      }),
      client.on<RoomStateEvent>(ServerEvent.RoomState, ({ state }) => {
        this.reported = state;
        useSender.setState({ roomState: state });
      }),
      client.on<RoomEndedEvent>(ServerEvent.RoomEnded, ({ reason }) => {
        useSender.setState({ phase: 'ended', endedReason: reason });
        if (reason === 'expired')
          notify('info', 'The room expired', 'Create a new room to share more files.');
      }),
      client.on<SignalEvent>(ServerEvent.Signal, ({ from, payload }) => {
        void this.connections.get(from)?.link.handleSignal(payload);
      }),
    );
  }

  /** Re-attaches to the room after the signaling connection comes back. */
  private async resume_(): Promise<void> {
    const room = useSender.getState().room;
    if (!this.client || !room || useSender.getState().phase !== 'open') return;
    try {
      const ack = await this.client.request<RoomCreatedAck>(ClientEvent.RoomResume, {
        roomId: room.roomId,
        ownerToken: room.ownerToken,
      });
      this.iceServers = ack.iceServers;
      for (const peer of ack.peers) upsertPeer(peer);
      useSender.setState({ roomState: ack.room.state });
      this.reported = ack.room.state;
      this.reportStatus();
    } catch {
      useSender.setState({ phase: 'ended', endedReason: 'closed' });
    }
  }

  private connect(peerId: string): void {
    if (this.connections.has(peerId)) return;
    const roomId = this.roomId!;
    const client = this.client!;
    const link = new PeerLink({
      role: 'offerer',
      iceServers: this.iceServers,
      localOnly: currentSettings().localOnly,
      signal: (payload) => client.send(ClientEvent.Signal, { roomId, to: peerId, payload }),
    });
    const peer = new TransferPeer({ role: 'sender', label: deviceLabel() });
    const conn: PeerConnection = { link, peer, sentInitial: false };
    this.connections.set(peerId, conn);

    link.on('channel', (channel) => peer.attach(channel));
    link.on('state', (state) => {
      patchPeer(peerId, { link: state });
      if (state === 'failed')
        notify(
          'error',
          'Could not connect',
          'The devices could not reach each other. Try again, or set up a TURN server.',
        );
      this.reportStatus();
    });
    link.on('route', (route) => patchPeer(peerId, { route }));
    peer.on('open', () => {
      if (conn.sentInitial || this.batch.length === 0) return;
      conn.sentInitial = true;
      peer.send(this.batch, this.sendOptions());
    });
    peer.on('update', (snapshot) => {
      upsertTransfer(peerId, snapshot);
      this.events.handle(snapshot, useSender.getState().peers[peerId]?.label ?? 'device');
      this.reportStatus();
    });
    patchPeer(peerId, { link: 'connecting' });
    void link.start().catch(() => patchPeer(peerId, { link: 'failed' }));
  }

  private disconnectPeer(peerId: string): void {
    const conn = this.connections.get(peerId);
    if (!conn) return;
    this.connections.delete(peerId);
    conn.peer.dispose('The sender closed the connection');
    conn.link.close();
  }

  /** Reports the aggregate WebRTC/transfer state so the server's room state stays truthful. */
  private reportStatus(): void {
    const roomId = this.roomId;
    if (!this.client || !roomId) return;
    const peers = Object.values(useSender.getState().peers).filter((p) => p.status === 'approved');
    if (peers.length === 0) return;
    const transfers = peers.flatMap((p) => p.transfers);
    let next: RoomStateValue;
    if (
      transfers.some(
        (t) =>
          t.status === 'transferring' || t.status === 'paused' || t.status === 'awaiting-accept',
      )
    ) {
      next = RoomState.Transferring;
    } else if (peers.some((p) => p.link === 'connected')) {
      next =
        transfers.length > 0 && transfers.every((t) => !isTransferActive(t.status))
          ? RoomState.Completed
          : RoomState.Connected;
    } else if (peers.every((p) => p.link === 'failed')) {
      next = RoomState.Failed;
    } else {
      next = RoomState.Connecting;
    }
    if (next === this.reported) return;
    this.reported = next;
    void this.client.request(ClientEvent.RoomStatus, { roomId, state: next }).catch(() => {
      // The server refused (e.g. it already moved on); report again on the next change.
      this.reported = null;
    });
  }
}

export const senderSession = new SenderSession();
