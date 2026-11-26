import { create } from 'zustand';
import type { OwnerRoomInfo, PeerSummary, RoomStateValue } from '@droply/shared';
import type { ConnectionRoute, LinkState, TransferSnapshot } from '@droply/transfer-engine';
import type { SignalingStatus } from '../services/signaling';

export interface PeerView extends PeerSummary {
  link: LinkState;
  route: ConnectionRoute;
  transfers: TransferSnapshot[];
}

export interface SenderState {
  phase: 'idle' | 'creating' | 'open' | 'ended' | 'error';
  room: OwnerRoomInfo | null;
  roomState: RoomStateValue | null;
  shareLink: string | null;
  peers: Record<string, PeerView>;
  peerOrder: string[];
  signaling: SignalingStatus;
  endedReason: 'expired' | 'closed' | null;
  error: string | null;
}

export const initialSenderState: SenderState = {
  phase: 'idle',
  room: null,
  roomState: null,
  shareLink: null,
  peers: {},
  peerOrder: [],
  signaling: 'connecting',
  endedReason: null,
  error: null,
};

export const useSender = create<SenderState>(() => initialSenderState);

export function patchPeer(peerId: string, patch: Partial<PeerView>): void {
  useSender.setState((s) => {
    const current = s.peers[peerId];
    if (!current) return s;
    return { peers: { ...s.peers, [peerId]: { ...current, ...patch } } };
  });
}

export function upsertPeer(summary: PeerSummary): void {
  useSender.setState((s) => {
    const current = s.peers[summary.peerId];
    const next: PeerView = current
      ? { ...current, ...summary }
      : { ...summary, link: 'idle', route: 'unknown', transfers: [] };
    return {
      peers: { ...s.peers, [summary.peerId]: next },
      peerOrder: s.peerOrder.includes(summary.peerId)
        ? s.peerOrder
        : [...s.peerOrder, summary.peerId],
    };
  });
}

export function removePeer(peerId: string): void {
  useSender.setState((s) => {
    const { [peerId]: _gone, ...rest } = s.peers;
    return { peers: rest, peerOrder: s.peerOrder.filter((id) => id !== peerId) };
  });
}

export function upsertTransfer(peerId: string, snapshot: TransferSnapshot): void {
  useSender.setState((s) => {
    const peer = s.peers[peerId];
    if (!peer) return s;
    const idx = peer.transfers.findIndex((t) => t.transferId === snapshot.transferId);
    const transfers =
      idx === -1
        ? [...peer.transfers, snapshot]
        : peer.transfers.map((t, i) => (i === idx ? snapshot : t));
    return { peers: { ...s.peers, [peerId]: { ...peer, transfers } } };
  });
}
