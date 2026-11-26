import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSelection } from '../stores/selection';
import { renderAt } from '../test/render';
import { HomePage } from './HomePage';

const file = (name: string, size = 3) => new File(['x'.repeat(size)], name, { type: 'text/plain' });

describe('HomePage', () => {
  beforeEach(() => {
    useSelection.getState().clear();
    // jsdom has no WebRTC; the create button is disabled without it.
    Object.assign(window, {
      RTCPeerConnection: class {
        createDataChannel() {}
      },
    });
  });

  it('shows the product promise and the primary actions', () => {
    renderAt(<HomePage />, { route: '/' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Drop it.Scan it.Send it.');
    expect(screen.getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Receive files on this device' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('create-room')).not.toBeInTheDocument();
  });

  it('adds picked files, shows totals, and removes or clears them', async () => {
    const { user } = renderAt(<HomePage />, { route: '/' });
    await user.upload(screen.getByTestId('file-input'), [file('a.txt', 1024), file('b.txt', 2048)]);
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('2 files, 3.0 KB');

    await user.click(screen.getByRole('button', { name: 'Remove a.txt' }));
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('1 file, 2.0 KB');

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByTestId('selection-summary')).not.toBeInTheDocument();
  });

  it('skips exact duplicates', async () => {
    const { user } = renderAt(<HomePage />, { route: '/' });
    const a = file('a.txt');
    await user.upload(screen.getByTestId('file-input'), [a]);
    await user.upload(screen.getByTestId('file-input'), [a]);
    expect(useSelection.getState().files).toHaveLength(1);
  });

  it('accepts files dropped onto the well and highlights while dragging', async () => {
    renderAt(<HomePage />, { route: '/' });
    const well = screen.getByRole('region', { name: 'Choose files to send' });
    const dataTransfer = { types: ['Files'], items: [], files: [file('dropped.png')] };
    fireEvent.dragEnter(well, { dataTransfer });
    expect(well).toHaveAttribute('data-dragging', 'true');
    expect(screen.getByText('Let go to add them')).toBeInTheDocument();
    fireEvent.drop(well, { dataTransfer });
    await waitFor(() =>
      expect(screen.getByTestId('selection-summary')).toHaveTextContent('1 file'),
    );
    expect(well).not.toHaveAttribute('data-dragging');
  });

  it('creates a room once files are selected', async () => {
    const { user } = renderAt(<HomePage />, { route: '/' });
    await user.upload(screen.getByTestId('file-input'), [file('a.txt')]);
    await user.click(screen.getByTestId('create-room'));
    expect(screen.getByText('send page')).toBeInTheDocument();
  });
});
