import { beforeEach, describe, expect, it } from 'vitest';
import { addHistory, clearHistory, historyToCsv, listHistory, type HistoryEntry } from './history';

const entry = (id: string, date: number, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  name: `${id}.txt`,
  size: 10,
  date,
  direction: 'sent',
  status: 'completed',
  peerLabel: 'Phone',
  ...extra,
});

describe('local transfer history (IndexedDB)', () => {
  beforeEach(async () => clearHistory());

  it('stores metadata and lists newest first', async () => {
    await addHistory([entry('a', 1), entry('b', 3), entry('c', 2)]);
    expect((await listHistory()).map((e) => e.id)).toEqual(['b', 'c', 'a']);
  });

  it('clears everything', async () => {
    await addHistory([entry('a', 1)]);
    await clearHistory();
    expect(await listHistory()).toEqual([]);
  });

  it('stores no file contents', async () => {
    await addHistory([entry('a', 1)]);
    const [stored] = await listHistory();
    expect(Object.keys(stored!).sort()).toEqual([
      'date',
      'direction',
      'id',
      'name',
      'peerLabel',
      'size',
      'status',
    ]);
  });
});

describe('historyToCsv', () => {
  it('quotes fields and neutralizes spreadsheet formulas', () => {
    const csv = historyToCsv([
      entry('x', 0, { name: '=HYPERLINK("http://evil")', peerLabel: 'My "Phone"' }),
    ]);
    const [, row] = csv.split('\n');
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(row).toContain('"My ""Phone"""');
  });
});
