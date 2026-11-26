export type TransferDirection = 'send' | 'receive';

export type TransferStatus =
  /** Receiver: manifest arriving. */
  | 'collecting'
  /** Receiver: waiting for the user to accept or reject. */
  | 'offered'
  /** Sender: request sent, waiting for the receiver's decision. */
  | 'awaiting-accept'
  | 'transferring'
  | 'paused'
  /** The DataChannel dropped; waiting for the connection to come back. */
  | 'interrupted'
  | 'completed'
  | 'cancelled'
  | 'rejected'
  | 'failed';

export type FileStatus =
  'queued' | 'transferring' | 'verifying' | 'verified' | 'failed' | 'cancelled';

export interface FileProgress {
  id: number;
  name: string;
  /** Validated relative path (folder structure preserved). */
  path: string;
  size: number;
  /** Normalized MIME *hint*; never used alone to decide rendering. */
  mime: string;
  lastModified: number;
  bytes: number;
  status: FileStatus;
  /** Receiver only: the verified bytes, once available. */
  blob?: Blob;
  /** Receiver only: SHA-256 of the received bytes (hex), once verified. */
  sha256?: string;
}

export interface TransferSnapshot {
  transferId: string;
  direction: TransferDirection;
  status: TransferStatus;
  label: string;
  files: FileProgress[];
  totalBytes: number;
  transferredBytes: number;
  bytesPerSecond: number;
  etaSeconds: number | null;
  startedAt: number | null;
  completedAt: number | null;
  pausedBy: 'local' | 'remote' | null;
  verifiedFiles: number;
  failedFiles: number;
  retryOf: string | null;
  error: string | null;
}

export const TERMINAL_TRANSFER_STATUSES: ReadonlySet<TransferStatus> = new Set([
  'completed',
  'cancelled',
  'rejected',
  'failed',
]);

export function isTransferActive(status: TransferStatus): boolean {
  return !TERMINAL_TRANSFER_STATUSES.has(status);
}

export class TransferAbortedError extends Error {
  constructor(reason = 'aborted') {
    super(reason);
    this.name = 'TransferAbortedError';
  }
}

export class ProtocolViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolViolationError';
  }
}
