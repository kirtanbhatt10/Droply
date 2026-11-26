/**
 * Optional local transfer history in IndexedDB.
 *
 * Only metadata is stored — never file contents — and it never leaves the
 * device. When IndexedDB is unavailable (some private modes) history is
 * silently disabled rather than breaking transfers.
 */

export interface HistoryEntry {
  id: string;
  name: string;
  size: number;
  date: number;
  direction: 'sent' | 'received';
  status: 'completed' | 'failed' | 'cancelled' | 'rejected';
  peerLabel: string;
}

const DB_NAME = 'droply';
const STORE = 'history';
const MAX_ENTRIES = 2000;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('date', 'date');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = run(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request ? request.result : undefined);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      }),
  );
}

export async function addHistory(entries: readonly HistoryEntry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    await tx('readwrite', (store) => {
      for (const e of entries) store.put(e);
    });
    await prune();
  } catch {
    /* history is best-effort */
  }
}

export async function listHistory(): Promise<HistoryEntry[]> {
  try {
    const all = (await tx<HistoryEntry[]>('readonly', (store) => store.getAll())) ?? [];
    return all.sort((a, b) => b.date - a.date);
  } catch {
    return [];
  }
}

export async function clearHistory(): Promise<void> {
  try {
    await tx('readwrite', (store) => store.clear());
  } catch {
    /* nothing to clear */
  }
}

async function prune(): Promise<void> {
  const all = await listHistory();
  if (all.length <= MAX_ENTRIES) return;
  const stale = all.slice(MAX_ENTRIES);
  await tx('readwrite', (store) => {
    for (const e of stale) store.delete(e.id);
  });
}

/** CSV export of the history (metadata only). */
export function historyToCsv(entries: readonly HistoryEntry[]): string {
  const escape = (v: string | number) => {
    const s = String(v);
    // Neutralize spreadsheet formula injection and quote everything.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ['date', 'direction', 'status', 'name', 'size_bytes', 'peer'];
  const rows = entries.map((e) =>
    [new Date(e.date).toISOString(), e.direction, e.status, e.name, e.size, e.peerLabel]
      .map(escape)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

/** Test hook: forget the cached connection. */
export function __resetHistoryDb(): void {
  dbPromise = null;
}
