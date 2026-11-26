import { describe, expect, it } from 'vitest';
import { fromDataTransfer, fromFileList, totalSize } from './collect';

function file(name: string, content = 'x', relativePath?: string): File {
  const f = new File([content], name, { type: 'text/plain' });
  if (relativePath) Object.defineProperty(f, 'webkitRelativePath', { value: relativePath });
  return f;
}

describe('collecting selected files', () => {
  it('keeps relative folder paths from folder pickers', () => {
    const selected = fromFileList([file('a.txt', 'abc', 'Trip/day1/a.txt'), file('b.txt')]);
    expect(selected.map((s) => s.path)).toEqual(['Trip/day1/a.txt', 'b.txt']);
    expect(totalSize(selected)).toBe(4);
    expect(new Set(selected.map((s) => s.id)).size).toBe(2);
  });

  it('never keeps a traversal path from the local browser either', () => {
    const [entry] = fromFileList([file('passwd', 'x', '../../etc/passwd')]);
    expect(entry!.path).toBe('passwd');
  });

  it('walks dropped folders through webkitGetAsEntry, reading all batches', async () => {
    const leaf = (name: string, fullPath: string) => ({
      isFile: true,
      isDirectory: false,
      name,
      fullPath,
      file: (ok: (f: File) => void) => ok(file(name)),
    });
    const batches = [[leaf('1.jpg', '/Photos/1.jpg')], [leaf('2.jpg', '/Photos/2.jpg')], []];
    const dir = {
      isFile: false,
      isDirectory: true,
      name: 'Photos',
      fullPath: '/Photos',
      createReader: () => ({
        readEntries: (ok: (e: unknown[]) => void) => ok(batches.shift() ?? []),
      }),
    };
    const transfer = {
      items: [{ kind: 'file', webkitGetAsEntry: () => dir }],
      files: [],
    } as unknown as DataTransfer;
    const selected = await fromDataTransfer(transfer);
    expect(selected.map((s) => s.path)).toEqual(['Photos/1.jpg', 'Photos/2.jpg']);
  });

  it('falls back to the flat file list without entry support', async () => {
    const transfer = { items: [], files: [file('solo.txt')] } as unknown as DataTransfer;
    expect((await fromDataTransfer(transfer)).map((s) => s.path)).toEqual(['solo.txt']);
  });
});
