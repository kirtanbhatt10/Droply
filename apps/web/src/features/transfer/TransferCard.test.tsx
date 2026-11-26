import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TransferSnapshot } from '@droply/transfer-engine';
import { describe, expect, it, vi } from 'vitest';
import { TransferCard } from './TransferCard';

function snapshot(patch: Partial<TransferSnapshot> = {}): TransferSnapshot {
  return {
    transferId: 'abcdefghijklmnop',
    direction: 'send',
    status: 'transferring',
    label: '',
    files: [
      {
        id: 0,
        name: 'a.jpg',
        path: 'a.jpg',
        size: 1000,
        mime: 'image/jpeg',
        lastModified: 0,
        bytes: 1000,
        status: 'verified',
      },
      {
        id: 1,
        name: 'b.mov',
        path: 'clips/b.mov',
        size: 3000,
        mime: 'video/quicktime',
        lastModified: 0,
        bytes: 500,
        status: 'transferring',
      },
    ],
    totalBytes: 4000,
    transferredBytes: 1500,
    bytesPerSecond: 2 * 1024 * 1024,
    etaSeconds: 12,
    startedAt: Date.now(),
    completedAt: null,
    pausedBy: null,
    verifiedFiles: 1,
    failedFiles: 0,
    retryOf: null,
    error: null,
    ...patch,
  };
}

describe('TransferCard', () => {
  it('derives progress from transferred bytes and shows speed and ETA', () => {
    render(<TransferCard transfer={snapshot()} peerLabel="Pixel" />);
    expect(screen.getByRole('heading')).toHaveTextContent('Sending to Pixel');
    expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toHaveAttribute(
      'aria-valuenow',
      '38',
    );
    expect(screen.getByText(/2\.0 MB\/s/)).toBeInTheDocument();
    expect(screen.getByText(/about 12s left/)).toBeInTheDocument();
    const rows = screen.getAllByTestId('file-row');
    expect(within(rows[0]!).getByText('Verified')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '17');
    expect(within(rows[1]!).getByText('clips/b.mov')).toBeInTheDocument();
  });

  it('wires pause and cancel', async () => {
    const user = userEvent.setup();
    const onPause = vi.fn();
    const onCancel = vi.fn();
    render(
      <TransferCard
        transfer={snapshot()}
        peerLabel="Pixel"
        onPause={onPause}
        onCancel={onCancel}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onPause).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('offers resume only for a local pause', () => {
    const onResume = vi.fn();
    const { rerender } = render(
      <TransferCard
        transfer={snapshot({ status: 'paused', pausedBy: 'local' })}
        peerLabel="Pixel"
        onResume={onResume}
      />,
    );
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    rerender(
      <TransferCard
        transfer={snapshot({ status: 'paused', pausedBy: 'remote' })}
        peerLabel="Pixel"
        onResume={onResume}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent('Paused by Pixel');
  });

  it('shows failures, errors and a retry action', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(
      <TransferCard
        transfer={snapshot({
          status: 'completed',
          failedFiles: 1,
          verifiedFiles: 1,
          error: 'Some files failed verification.',
        })}
        peerLabel="Pixel"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('heading')).toHaveTextContent('Finished with 1 failed file(s)');
    expect(screen.getByText('Some files failed verification.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send failed files again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('describes cancelled and rejected transfers without action buttons', () => {
    const { rerender } = render(
      <TransferCard
        transfer={snapshot({ status: 'cancelled' })}
        peerLabel="Pixel"
        onCancel={() => undefined}
      />,
    );
    expect(screen.getByRole('heading')).toHaveTextContent('Transfer cancelled');
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    rerender(<TransferCard transfer={snapshot({ status: 'rejected' })} peerLabel="Pixel" />);
    expect(screen.getByRole('heading')).toHaveTextContent('Pixel declined');
  });
});
