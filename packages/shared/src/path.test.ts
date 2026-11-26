import { describe, expect, it } from 'vitest';
import { checkRelativePath, dedupePaths, extensionOf, sanitizeFileName } from './path.js';

describe('checkRelativePath', () => {
  it('accepts ordinary nested paths', () => {
    expect(checkRelativePath('photos/2024/beach.jpg')).toEqual({
      ok: true,
      path: 'photos/2024/beach.jpg',
      segments: ['photos', '2024', 'beach.jpg'],
    });
  });

  it('normalizes Windows separators and redundant segments', () => {
    const result = checkRelativePath('docs\\.\\notes//todo.md');
    expect(result).toMatchObject({ ok: true, path: 'docs/notes/todo.md' });
  });

  it.each([
    ['../etc/passwd'],
    ['a/../../b'],
    ['a/..'],
    ['..\\windows\\system32'],
    ['a/\u200b../b'],
    ['a/ .. /b'],
  ])('rejects traversal in %j', (input) => {
    expect(checkRelativePath(input)).toEqual({ ok: false, reason: 'traversal' });
  });

  it.each([['/etc/passwd'], ['C:/Windows/win.ini'], ['c:evil'], ['//server/share/x']])(
    'rejects absolute path %j',
    (input) => {
      expect(checkRelativePath(input)).toEqual({ ok: false, reason: 'absolute' });
    },
  );

  it('rejects empty, oversize and overly deep paths', () => {
    expect(checkRelativePath('')).toEqual({ ok: false, reason: 'empty' });
    expect(checkRelativePath('a'.repeat(2000))).toEqual({ ok: false, reason: 'too_long' });
    expect(checkRelativePath(Array(40).fill('d').join('/'))).toEqual({
      ok: false,
      reason: 'too_deep',
    });
    expect(checkRelativePath('././/')).toEqual({ ok: false, reason: 'invalid_segment' });
  });

  it('sanitizes awkward characters inside segments', () => {
    const result = checkRelativePath('my:folder/what?.txt');
    expect(result).toMatchObject({ ok: true, path: 'my_folder/what_.txt' });
  });
});

describe('sanitizeFileName', () => {
  it('strips control and bidi override characters used for extension spoofing', () => {
    expect(sanitizeFileName('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
    expect(sanitizeFileName('a\u0000b\nc.txt')).toBe('abc.txt');
  });

  it('never returns dot names or empty strings', () => {
    expect(sanitizeFileName('..')).toBe('file');
    expect(sanitizeFileName('   ')).toBe('file');
    expect(sanitizeFileName('...', 'unnamed')).toBe('unnamed');
  });

  it('prefixes Windows reserved device names', () => {
    expect(sanitizeFileName('CON')).toBe('_CON');
    expect(sanitizeFileName('lpt1.txt')).toBe('_lpt1.txt');
  });

  it('truncates long names but keeps a short extension', () => {
    const name = sanitizeFileName(`${'x'.repeat(400)}.tar.gz`);
    expect(name.length).toBe(255);
    expect(name.endsWith('.gz')).toBe(true);
  });

  it('removes trailing dots and spaces', () => {
    expect(sanitizeFileName('report. . ')).toBe('report');
  });
});

describe('dedupePaths', () => {
  it('suffixes case-insensitive duplicates before the extension', () => {
    expect(dedupePaths(['a.txt', 'A.txt', 'a.txt', 'dir/b', 'dir/B'])).toEqual([
      'a.txt',
      'A (2).txt',
      'a (3).txt',
      'dir/b',
      'dir/B (2)',
    ]);
  });
});

describe('extensionOf', () => {
  it('returns lower-case extensions and ignores dotfiles', () => {
    expect(extensionOf('Photo.JPG')).toBe('jpg');
    expect(extensionOf('dir/.bashrc')).toBe('');
    expect(extensionOf('archive.tar.gz')).toBe('gz');
  });
});
