import { render, screen } from '@testing-library/react';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { QrCode } from './QrCode';

const link = 'https://droply.example/r/AAAAAAAAAAAAAAAAAAAAAA#k=' + 'b'.repeat(43);

describe('QrCode', () => {
  it('renders an accessible SVG with one square per dark module', () => {
    render(<QrCode value={link} label="Room QR code" />);
    const svg = screen.getByRole('img', { name: 'Room QR code' });
    const expected = QRCode.create(link, { errorCorrectionLevel: 'M' }).modules;
    expect(svg).toHaveAttribute('data-modules', String(expected.size));
    const dark = Array.from(expected.data).filter(Boolean).length;
    const d = svg.querySelector('path')!.getAttribute('d')!;
    expect(d.match(/M/g)).toHaveLength(dark);
  });

  it('keeps a light quiet zone and dark modules in every theme', () => {
    render(<QrCode value="x" label="code" />);
    const svg = screen.getByRole('img');
    expect(svg.querySelector('rect')).toHaveAttribute('fill', '#ffffff');
    expect(svg.querySelector('path')).toHaveAttribute('fill', '#121a3a');
  });

  it('changes when the value changes', () => {
    const { rerender } = render(<QrCode value="a" label="code" />);
    const first = screen.getByRole('img').querySelector('path')!.getAttribute('d');
    rerender(<QrCode value="b" label="code" />);
    expect(screen.getByRole('img').querySelector('path')!.getAttribute('d')).not.toBe(first);
  });
});
