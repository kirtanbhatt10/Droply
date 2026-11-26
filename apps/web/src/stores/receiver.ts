import { create } from 'zustand';
import type { RoomPreview } from '@droply/shared';
import type { ConnectionRoute, LinkState, TransferSnapshot } from '@droply/transfer-engine';
import type { SignalingStatus } from '../services/signaling';

export type ReceiverPhase =
  | 'idle'
  | 'previewing'
  | 'preview'
  | 'joining'
  | 'pending'
  | 'connecting'
  | 'connected'
  | 'ended'
  | 'error';

export interface ReceiverState {
  phase: ReceiverPhase;
  roomId: string | null;
  preview: RoomPreview | null;
  link: LinkState;
  route: ConnectionRoute;
  senderLabel: string;
  ownerOnline: boolean;
  transfers: TransferSnapshot[];
  /** A batch waiting for the user to accept or decline. */
  offer: TransferSnapshot | null;
  signaling: SignalingStatus;
  endedReason: 'expired' | 'closed' | 'rejected' | 'left' | null;
  error: string | null;
  /** Where large files are buffered: OPFS (disk) or memory. */
  storage: 'opfs' | 'memory';
}

export const initialReceiverState: ReceiverState = {
  phase: 'idle',
  roomId: null,
  preview: null,
  link: 'idle',
  route: 'unknown',
  senderLabel: '',
  ownerOnline: true,
  transfers: [],
  offer: null,
  signaling: 'connecting',
  endedReason: null,
  error: null,
  storage: 'memory',
};

export const useReceiver = create<ReceiverState>(() => initialReceiverState);

export function upsertReceived(snapshot: TransferSnapshot): void {
  useReceiver.setState((s) => {
    const idx = s.transfers.findIndex((t) => t.transferId === snapshot.transferId);
    const transfers =
      idx === -1
        ? [...s.transfers, snapshot]
        : s.transfers.map((t, i) => (i === idx ? snapshot : t));
    const offer =
      s.offer?.transferId === snapshot.transferId && snapshot.status !== 'offered' ? null : s.offer;
    return { transfers, offer };
  });
}
