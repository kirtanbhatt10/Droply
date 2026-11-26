import {
  ClientEvent,
  ServerEvent,
  SIZE,
  type JoinAck,
  type JoinApprovedEvent,
  type OwnerPresenceEvent,
  type PreviewAck,
  type RejoinAck,
  type RoomEndedEvent,
  type SignalEvent,
} from '@droply/shared';
import {
  PeerLink,
  TransferPeer,
  adaptiveSinkFactory,
  clearOpfsIncoming,
  opfsAvailable,
  type IncomingTransfer,
  type TransferSnapshot,
} from '@droply/transfer-engine';
import { initialReceiverState, upsertReceived, useReceiver } from '../stores/receiver';
import { currentSettings, deviceLabel } from '../stores/settings';
import { notify } from './notifications';
import { SignalingClient, SignalingError } from './signaling';
import { TransferEvents } from './transfer-events';

/** Without OPFS everything is buffered in memory; stay well below typical tab limits. */
const MEMORY_ONLY_LIMIT = 2 * SIZE.GiB;

export type RoomLocator = { roomId: string; joinToken: string } | { pairingCode: string };

/**
 * Orchestrates the receiver side: preview → explicit accept → wait for the
 * sender's approval → WebRTC (answerer) → receive and verify.
 */
export class ReceiverSession {
  private client: SignalingClient | null = null;
  private link: PeerLink | null = null;
  private peer: TransferPeer | null = null;
  private offs: Array<() => void> = [];
  private joinToken: string | null = null;
  private credentials: { peerId: string; peerToken: string } | null = null;
  private ownerPeerId: string | null = null;
  private consumedPreviewOffer = false;
  private events = new TransferEvents();

  /** Looks a room up by link credentials or pairing code. */
  async preview(locator: RoomLocator): Promise<{ roomId: string; joinToken: string } | null> {
    this.leave();
    useReceiver.setState({ ...initialReceiverState, phase: 'previewing' });
    const client = new SignalingClient();
    this.client = client;
    this.wire(client);
    try {
      const ack = await client.request<PreviewAck>(ClientEvent.RoomPreview, locator);
      if (this.client !== client) return null;
      this.joinToken = 'joinToken' in locator ? locator.joinToken : (ack.joinToken ?? null);
      useReceiver.setState({
        phase: 'preview',
        roomId: ack.preview.roomId,
        preview: ack.preview,
        senderLabel: ack.preview.senderLabel,
        signaling: 'online',
      });
      return this.joinToken ? { roomId: ack.preview.roomId, joinToken: this.joinToken } : null;
    } catch (error) {
      if (this.client === client) {
        useReceiver.setState({
          phase: 'error',
          error: error instanceof SignalingError ? error.message : 'Could not open this room.',
        });
      }
      return null;
    }
  }

  /** The user accepted the connection request on the join screen. */
  async join(): Promise<void> {
    const { roomId } = useReceiver.getState();
    if (!this.client || !roomId || !this.joinToken) return;
    useReceiver.setState({ phase: 'joining' });
    try {
      const ack = await this.client.request<JoinAck>(ClientEvent.RoomJoin, {
        roomId,
        joinToken: this.joinToken,
        label: deviceLabel(),
      });
      this.credentials = { peerId: ack.peerId, peerToken: ack.peerToken };
      useReceiver.setState({ phase: 'pending' });
    } catch (error) {
      useReceiver.setState({ phase: 'error', error: (error as Error).message });
    }
  }

  /** Declines on the join screen: nothing is sent to the sender except leaving. */
  decline(): void {
    this.leave();
    useReceiver.setState({ ...initialReceiverState, phase: 'ended', endedReason: 'left' });
  }

  acceptOffer(): void {
    const offer = useReceiver.getState().offer;
    if (offer) this.incoming(offer.transferId)?.accept();
  }

  rejectOffer(): void {
    const offer = useReceiver.getState().offer;
    if (offer) this.incoming(offer.transferId)?.reject();
  }

  pause(transferId: string): void {
    this.incoming(transferId)?.pause();
  }

  resume(transferId: string): void {
    this.incoming(transferId)?.resume();
  }

  cancel(transferId: string): void {
    this.incoming(transferId)?.cancel();
  }

  retryConnection(): void {
    void this.link?.retry();
  }

  /** Leaves the room and drops every connection (received files stay in the store). */
  leave(): void {
    const roomId = useReceiver.getState().roomId;
    const client = this.client;
    this.client = null;
    for (const off of this.offs) off();
    this.offs = [];
    this.peer?.dispose('The receiver left');
    this.peer = null;
    this.link?.close();
    this.link = null;
    if (client) {
      if (roomId && this.credentials) client.send(ClientEvent.RoomLeave, { roomId });
      setTimeout(() => client.close(), 300);
    }
    this.credentials = null;
    this.ownerPeerId = null;
    this.consumedPreviewOffer = false;
    this.events = new TransferEvents();
  }

  // ------------------------------------------------------------------------

  private incoming(transferId: string): IncomingTransfer | undefined {
    const t = this.peer?.get(transferId);
    return t && 'addManifest' in t ? t : undefined;
  }

  private wire(client: SignalingClient): void {
    this.offs.push(
      client.onStatus((status) => useReceiver.setState({ signaling: status })),
      client.onReconnect(() => void this.rejoin()),
      client.on<JoinApprovedEvent>(ServerEvent.JoinApproved, (event) => {
        void this.connect(event.ownerPeerId, event.iceServers);
      }),
      client.on(ServerEvent.JoinRejected, () => {
        this.leave();
        useReceiver.setState({ phase: 'ended', endedReason: 'rejected' });
      }),
      client.on<OwnerPresenceEvent>(ServerEvent.OwnerPresence, ({ online }) =>
        useReceiver.setState({ ownerOnline: online }),
      ),
      client.on<RoomEndedEvent>(ServerEvent.RoomEnded, ({ reason }) => {
        const busy = useReceiver
          .getState()
          .transfers.some((t) => t.status === 'transferring' || t.status === 'paused');
        // A live DataChannel can finish even after the room closes on the server.
        if (busy && this.peer?.isOpen) return;
        useReceiver.setState({ phase: 'ended', endedReason: reason });
      }),
      client.on<SignalEvent>(ServerEvent.Signal, ({ from, payload }) => {
        if (from !== this.ownerPeerId) return;
        void this.link?.handleSignal(payload);
      }),
    );
  }

  private async rejoin(): Promise<void> {
    const { roomId } = useReceiver.getState();
    if (!this.client || !roomId || !this.credentials) return;
    try {
      const ack = await this.client.request<RejoinAck>(ClientEvent.RoomRejoin, {
        roomId,
        ...this.credentials,
      });
      if (ack.status === 'approved' && !this.link)
        await this.connect(ack.ownerPeerId, ack.iceServers);
    } catch {
      if (!this.peer?.isOpen) useReceiver.setState({ phase: 'ended', endedReason: 'closed' });
    }
  }

  private async connect(
    ownerPeerId: string,
    iceServers: JoinApprovedEvent['iceServers'],
  ): Promise<void> {
    if (this.link || !this.client) return;
    const client = this.client;
    const roomId = useReceiver.getState().roomId!;
    this.ownerPeerId = ownerPeerId;

    const useOpfs = await opfsAvailable();
    let maxTotal = MEMORY_ONLY_LIMIT;
    if (useOpfs) {
      await clearOpfsIncoming();
      try {
        const { quota = 0, usage = 0 } = await navigator.storage.estimate();
        maxTotal = Math.max(MEMORY_ONLY_LIMIT, quota - usage - 256 * SIZE.MiB);
      } catch {
        /* keep the memory limit */
      }
    }
    if (this.client !== client) return;
    useReceiver.setState({ phase: 'connecting', storage: useOpfs ? 'opfs' : 'memory' });

    const link = new PeerLink({
      role: 'answerer',
      iceServers,
      localOnly: currentSettings().localOnly,
      signal: (payload) => client.send(ClientEvent.Signal, { roomId, to: ownerPeerId, payload }),
    });
    const peer = new TransferPeer({
      role: 'receiver',
      label: deviceLabel(),
      sinkFactory: adaptiveSinkFactory(useOpfs),
      limits: { maxTotalBytes: maxTotal },
      autoAccept: (offer) => this.matchesPreview(offer),
    });
    this.link = link;
    this.peer = peer;

    link.on('channel', (channel) => peer.attach(channel));
    link.on('state', (state) => {
      useReceiver.setState({
        link: state,
        ...(state === 'connected' ? { phase: 'connected' } : {}),
      });
      if (state === 'failed')
        notify('error', 'Could not connect to the sender', 'Ask the sender to try again.');
    });
    link.on('route', (route) => useReceiver.setState({ route }));
    peer.on('hello', ({ label }) => useReceiver.setState({ senderLabel: label }));
    peer.on('offer', (transfer) => {
      useReceiver.setState({ offer: transfer.snapshot() });
      notify('info', 'Files waiting for you', `${transfer.snapshot().files.length} file(s)`);
    });
    peer.on('update', (snapshot: TransferSnapshot) => {
      upsertReceived(snapshot);
      this.events.handle(snapshot, useReceiver.getState().senderLabel || 'sender');
    });
    await link.start();
  }

  /**
   * The first batch is accepted automatically when it matches what the user
   * already saw and accepted on the join screen. Anything else asks again.
   */
  private matchesPreview(offer: TransferSnapshot): boolean {
    const preview = useReceiver.getState().preview;
    if (this.consumedPreviewOffer || !preview) return false;
    const matches =
      offer.files.length === preview.fileCount && offer.totalBytes === preview.totalSize;
    if (matches) this.consumedPreviewOffer = true;
    return matches;
  }
}

export const receiverSession = new ReceiverSession();
