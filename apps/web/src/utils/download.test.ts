import { afterEach, describe, expect, it, vi } from 'vitest';
import { canOpenInTab, downloadBlob, openInTab } from './download';

afterEach(() => vi.restoreAllMocks());

describe('opening received files', () => {
  it('only opens allowlisted, non-scriptable types in a tab', () => {
    expect(canOpenInTab('photo.jpg', 'image/jpeg')).toBe(true);
    expect(canOpenInTab('doc.pdf', 'application/pdf')).toBe(true);
    expect(canOpenInTab('clip.mp4', 'video/mp4')).toBe(true);
    expect(canOpenInTab('drawing.svg', 'image/svg+xml')).toBe(false);
    expect(canOpenInTab('page.html', 'text/html')).toBe(false);
    expect(canOpenInTab('fake.jpg', 'text/html')).toBe(false);
    expect(canOpenInTab('run.exe', 'application/octet-stream')).toBe(false);
  });

  it('opens with an extension-derived MIME type and noopener', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      created.push(b as Blob);
      return 'blob:x';
    });
    expect(openInTab(new Blob(['x'], { type: 'text/html' }), 'photo.png', 'image/png')).toBe(true);
    expect(created[0]!.type).toBe('image/png');
    expect(open).toHaveBeenCalledWith('blob:x', '_blank', 'noopener,noreferrer');
    expect(openInTab(new Blob(['<svg/>']), 'a.svg', 'image/svg+xml')).toBe(false);
  });

  it('downloads as octet-stream with a sanitized file name', () => {
    const created: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      created.push(b as Blob);
      return 'blob:y';
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    downloadBlob(new Blob(['<script>'], { type: 'text/html' }), '../evil\u202egnp.html');
    expect(created[0]!.type).toBe('application/octet-stream');
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('.._evilgnp.html');
  });
});
