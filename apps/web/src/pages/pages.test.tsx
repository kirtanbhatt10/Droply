import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { initialReceiverState, useReceiver } from '../stores/receiver';
import { useSettings } from '../stores/settings';
import { renderAt } from '../test/render';
import { useTheme } from '../hooks/useTheme';
import { ReceivePage } from './ReceivePage';
import { SettingsPage } from './SettingsPage';

beforeEach(() => {
  // jsdom has no WebRTC; pretend so the pages render their real states.
  Object.assign(window, {
    RTCPeerConnection: class {
      createDataChannel() {}
    },
  });
  useReceiver.setState(initialReceiverState);
});

describe('ReceivePage error states', () => {
  it('explains an incomplete link (no join token)', () => {
    renderAt(<ReceivePage />, { path: '/r/AAAAAAAAAAAAAAAAAAAAAA', route: '/r/:roomId' });
    expect(screen.getByRole('heading')).toHaveTextContent('Can’t open this room');
    expect(screen.getByRole('alert')).toHaveTextContent('This link is incomplete');
  });

  it('shows the room preview with explicit accept and decline', async () => {
    renderAt(<ReceivePage />, { path: '/x', route: '/x' });
    useReceiver.setState({
      phase: 'preview',
      roomId: 'A'.repeat(22),
      senderLabel: 'MacBook',
      preview: {
        roomId: 'A'.repeat(22),
        label: '',
        senderLabel: 'MacBook',
        fileCount: 4,
        totalSize: 5 * 1024 * 1024,
        expiresAt: Date.now() + 60_000,
        participantCount: 0,
        maxParticipants: 1,
        allowGroup: false,
      },
    });
    expect(await screen.findByRole('heading', { name: '4 files' })).toBeInTheDocument();
    expect(screen.getByText('MacBook wants to send you', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('5.0 MB')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept and connect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
  });

  it('tells the receiver when the sender declined', () => {
    renderAt(<ReceivePage />, { path: '/x', route: '/x' });
    useReceiver.setState({ phase: 'ended', endedReason: 'rejected', senderLabel: 'MacBook' });
    return screen.findByText('MacBook declined this device.');
  });

  it('refuses to run without WebRTC', () => {
    Object.assign(window, { RTCPeerConnection: undefined });
    renderAt(<ReceivePage />, { path: '/r/x', route: '/r/:roomId' });
    expect(screen.getByRole('heading')).toHaveTextContent('This browser can’t receive');
  });
});

function ThemedSettings() {
  useTheme();
  return <SettingsPage />;
}

describe('SettingsPage', () => {
  it('switches and persists the theme', async () => {
    useSettings.getState().reset();
    const { user } = renderAt(<ThemedSettings />);
    await user.click(screen.getByLabelText('Dark'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(JSON.parse(localStorage.getItem('droply:settings:v1')!).theme).toBe('dark');
    await user.click(screen.getByLabelText('Light'));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('turns history off and shows group options only when enabled', async () => {
    useSettings.getState().reset();
    const { user } = renderAt(<SettingsPage />);
    await user.click(screen.getByRole('switch', { name: 'Keep a transfer history' }));
    expect(useSettings.getState().historyEnabled).toBe(false);
    expect(screen.queryByLabelText('Most devices per room')).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Send to several devices at once' }));
    expect(screen.getByLabelText('Most devices per room')).toBeInTheDocument();
  });
});
