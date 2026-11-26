import { create } from 'zustand';
import { LIMITS } from '@droply/shared';
import type { SelectedFile } from '../features/files/collect';

interface SelectionStore {
  files: SelectedFile[];
  /** Adds files, skipping exact duplicates (same path, size and modification time). */
  add(files: readonly SelectedFile[]): { added: number; skipped: number };
  remove(id: string): void;
  clear(): void;
}

const key = (f: SelectedFile) => `${f.path}\u0000${f.file.size}\u0000${f.file.lastModified}`;

export const useSelection = create<SelectionStore>((set, get) => ({
  files: [],
  add(incoming) {
    const existing = new Set(get().files.map(key));
    const fresh: SelectedFile[] = [];
    for (const f of incoming) {
      const k = key(f);
      if (existing.has(k)) continue;
      existing.add(k);
      fresh.push(f);
    }
    const room = LIMITS.MAX_FILES_PER_TRANSFER - get().files.length;
    const accepted = fresh.slice(0, Math.max(0, room));
    set({ files: [...get().files, ...accepted] });
    return { added: accepted.length, skipped: incoming.length - accepted.length };
  },
  remove(id) {
    set({ files: get().files.filter((f) => f.id !== id) });
  },
  clear() {
    set({ files: [] });
  },
}));
