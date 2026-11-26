import { create } from 'zustand';
import { LIMITS } from '@droply/shared';
import { defaultDeviceLabel } from '../utils/device';

export type ThemePreference = 'system' | 'light' | 'dark';
export type Accent = 'ultramarine' | 'lagoon' | 'plum' | 'ember';

export interface Settings {
  theme: ThemePreference;
  accent: Accent;
  deviceLabel: string;
  /** Room lifetime in seconds. */
  roomTtlSeconds: number;
  /** Allow more than one receiver per room. */
  allowGroup: boolean;
  maxParticipants: number;
  chunkKiB: number;
  /** Local-network mode: no STUN/TURN servers, host candidates only. */
  localOnly: boolean;
  historyEnabled: boolean;
  notificationsEnabled: boolean;
}

const STORAGE_KEY = 'droply:settings:v1';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  accent: 'ultramarine',
  deviceLabel: '',
  roomTtlSeconds: LIMITS.DEFAULT_ROOM_TTL_SECONDS,
  allowGroup: false,
  maxParticipants: 3,
  chunkKiB: LIMITS.DEFAULT_CHUNK_BYTES / 1024,
  localOnly: false,
  historyEnabled: true,
  notificationsEnabled: false,
};

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, Math.round(v)))
    : fallback;

/** Parses stored settings defensively; anything unexpected falls back to defaults. */
export function parseSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const d = DEFAULT_SETTINGS;
  return {
    theme: s.theme === 'light' || s.theme === 'dark' || s.theme === 'system' ? s.theme : d.theme,
    accent: ['ultramarine', 'lagoon', 'plum', 'ember'].includes(s.accent as string)
      ? (s.accent as Accent)
      : d.accent,
    deviceLabel:
      typeof s.deviceLabel === 'string'
        ? s.deviceLabel.slice(0, LIMITS.DEVICE_LABEL_MAX_LENGTH)
        : '',
    roomTtlSeconds: clamp(
      s.roomTtlSeconds,
      LIMITS.MIN_ROOM_TTL_SECONDS,
      LIMITS.MAX_ROOM_TTL_SECONDS,
      d.roomTtlSeconds,
    ),
    allowGroup: typeof s.allowGroup === 'boolean' ? s.allowGroup : d.allowGroup,
    maxParticipants: clamp(s.maxParticipants, 1, LIMITS.MAX_ROOM_PARTICIPANTS, d.maxParticipants),
    chunkKiB: clamp(
      s.chunkKiB,
      LIMITS.MIN_CHUNK_BYTES / 1024,
      LIMITS.MAX_CHUNK_BYTES / 1024,
      d.chunkKiB,
    ),
    localOnly: typeof s.localOnly === 'boolean' ? s.localOnly : d.localOnly,
    historyEnabled: typeof s.historyEnabled === 'boolean' ? s.historyEnabled : d.historyEnabled,
    notificationsEnabled:
      typeof s.notificationsEnabled === 'boolean' ? s.notificationsEnabled : d.notificationsEnabled,
  };
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function save(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable (private mode, quota): settings last for this session */
  }
}

interface SettingsStore extends Settings {
  update(patch: Partial<Settings>): void;
  reset(): void;
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  update(patch) {
    const next = parseSettings({ ...pick(get()), ...patch });
    save(next);
    set(next);
  },
  reset() {
    save(DEFAULT_SETTINGS);
    set(DEFAULT_SETTINGS);
  },
}));

function pick(store: SettingsStore): Settings {
  const { update: _u, reset: _r, ...settings } = store;
  return settings;
}

export function currentSettings(): Settings {
  return pick(useSettings.getState());
}

/** The label this device presents to others. */
export function deviceLabel(): string {
  return useSettings.getState().deviceLabel.trim() || defaultDeviceLabel();
}

export const SETTINGS_STORAGE_KEY = STORAGE_KEY;
