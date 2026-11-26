import { describe, expect, it } from 'vitest';
import { categoryFor, normalizeMime, previewKindFor, safePreviewMime } from './mime.js';

describe('normalizeMime', () => {
  it('keeps valid essences and strips parameters', () => {
    expect(normalizeMime('Text/Plain; charset=utf-8')).toBe('text/plain');
    expect(normalizeMime('image/svg+xml')).toBe('image/svg+xml');
  });

  it.each([[''], ['text'], ['<script>/x'], ['a/b c'], [42], [null], ['x/'.padEnd(300, 'y')]])(
    'falls back to octet-stream for %j',
    (input) => {
      expect(normalizeMime(input)).toBe('application/octet-stream');
    },
  );
});

describe('previewKindFor', () => {
  it('requires extension and MIME family to agree', () => {
    expect(previewKindFor('cat.png', 'image/png')).toBe('image');
    expect(previewKindFor('cat.png', 'text/html')).toBe('none');
    expect(previewKindFor('clip.mp4', 'video/mp4')).toBe('video');
    expect(previewKindFor('doc.pdf', 'application/pdf')).toBe('pdf');
  });

  it('never previews HTML as a document — only as plain text', () => {
    expect(previewKindFor('page.html', 'text/html')).toBe('text');
    expect(safePreviewMime('page.html', 'text')).toBe('text/plain;charset=utf-8');
  });

  it('refuses unknown or executable types', () => {
    expect(previewKindFor('setup.exe', 'application/x-msdownload')).toBe('none');
    expect(previewKindFor('noext', 'image/png')).toBe('none');
  });

  it('derives preview MIME from the extension, not the peer hint', () => {
    expect(safePreviewMime('a.jpg', 'image')).toBe('image/jpeg');
    expect(safePreviewMime('a.weird', 'none')).toBe('application/octet-stream');
  });
});

describe('categoryFor', () => {
  it('classifies common files', () => {
    expect(categoryFor('a.heic')).toBe('image');
    expect(categoryFor('a.zip')).toBe('archive');
    expect(categoryFor('a.docx')).toBe('document');
    expect(categoryFor('main.rs')).toBe('code');
    expect(categoryFor('blob', 'video/x-unknown')).toBe('video');
    expect(categoryFor('blob')).toBe('other');
  });
});
