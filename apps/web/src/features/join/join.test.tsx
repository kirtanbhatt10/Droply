import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CodeEntry } from './CodeEntry';
import { normalizeCodeInput, parseRoomUrl } from './codes';

describe('pairing code entry', () => {
  it('normalizes typing to the code alphabet', () => {
    expect(normalizeCodeInput('k7px-m2qd')).toBe('K7PXM2QD');
    expect(normalizeCodeInput('k7 px m2 qd extra')).toBe('K7PXM2QD');
    expect(normalizeCodeInput('0O1IL')).toBe('');
  });

  it('enables lookup only for a complete code and submits it', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<CodeEntry onSubmit={onSubmit} />);
    const input = screen.getByLabelText('Pairing code');
    const button = screen.getByRole('button', { name: 'Find room' });
    await user.type(input, 'k7pxm2q');
    expect(button).toBeDisabled();
    await user.type(input, 'd');
    expect(input).toHaveValue('K7PX-M2QD');
    expect(button).toBeEnabled();
    await user.click(button);
    expect(onSubmit).toHaveBeenCalledWith('K7PXM2QD');
  });

  it('shows errors accessibly', () => {
    render(<CodeEntry onSubmit={() => undefined} error="That code did not match an open room." />);
    expect(screen.getByRole('alert')).toHaveTextContent('did not match');
    expect(screen.getByLabelText('Pairing code')).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('scanned QR codes', () => {
  const origin = 'https://droply.example';
  const good = `${origin}/r/${'A'.repeat(22)}#k=${'b'.repeat(43)}`;

  it('accepts Droply room links from this origin', () => {
    expect(parseRoomUrl(good, origin)).toEqual({
      roomId: 'A'.repeat(22),
      joinToken: 'b'.repeat(43),
    });
  });

  it.each([
    [`https://evil.example/r/${'A'.repeat(22)}#k=${'b'.repeat(43)}`],
    [`${origin}/r/short#k=${'b'.repeat(43)}`],
    [`${origin}/r/${'A'.repeat(22)}#k=short`],
    [`${origin}/r/${'A'.repeat(22)}`],
    ['javascript:alert(1)'],
    ['not a url'],
  ])('rejects %s', (text) => {
    expect(parseRoomUrl(text, origin)).toBeNull();
  });
});
