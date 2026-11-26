import { LIMITS } from '@droply/shared';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Segmented } from '../components/ui/Segmented';
import { Switch } from '../components/ui/Switch';
import { Button } from '../components/ui/Button';
import { requestNotificationPermission } from '../services/notifications';
import { clearHistory } from '../services/history';
import { useSettings, type Accent } from '../stores/settings';
import { toast } from '../stores/toasts';
import { defaultDeviceLabel } from '../utils/device';
import { cn } from '../utils/cn';
import { supportsNotifications } from '../utils/support';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`s-${title}`} className="border-t border-line py-6">
      <h2 id={`s-${title}`} className="mb-2 text-xl font-semibold">
        {title}
      </h2>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}

const ACCENTS: Array<{ value: Accent; label: string; swatch: string }> = [
  { value: 'ultramarine', label: 'Ultramarine', swatch: '#3a3df0' },
  { value: 'lagoon', label: 'Lagoon', swatch: '#0a7f8c' },
  { value: 'plum', label: 'Plum', swatch: '#8a2fc7' },
  { value: 'ember', label: 'Ember', swatch: '#c2410c' },
];

const TTL_OPTIONS = [5, 15, 30, 60].map((m) => ({ value: m * 60, label: `${m} min` }));

export function SettingsPage() {
  const s = useSettings();

  return (
    <div className="mx-auto max-w-2xl pt-6 sm:pt-10">
      <h1 className="display text-[clamp(2.8rem,9vw,4.25rem)]">Settings</h1>
      <p className="mt-3 text-muted">Saved on this device only.</p>

      <div className="mt-8">
        <Group title="Appearance">
          <div className="flex flex-wrap items-center justify-between gap-4 py-3">
            <span className="font-medium">Theme</span>
            <Segmented
              label="Theme"
              value={s.theme}
              onChange={(theme) => s.update({ theme })}
              options={[
                { value: 'light', label: 'Light', icon: <Sun className="size-4" /> },
                { value: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
                { value: 'system', label: 'System', icon: <Monitor className="size-4" /> },
              ]}
            />
          </div>
          <fieldset className="flex flex-wrap items-center justify-between gap-4 py-3">
            <legend className="float-left font-medium">Accent colour</legend>
            <div className="flex gap-2">
              {ACCENTS.map((a) => (
                <label key={a.value} className="cursor-pointer" title={a.label}>
                  <input
                    type="radio"
                    name="accent"
                    value={a.value}
                    checked={s.accent === a.value}
                    onChange={() => s.update({ accent: a.value })}
                    className="peer sr-only"
                  />
                  <span className="sr-only">{a.label}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'block size-9 rounded-full ring-offset-2 ring-offset-paper peer-focus-visible:ring-3 peer-focus-visible:ring-ink',
                      s.accent === a.value && 'ring-3 ring-ink',
                    )}
                    style={{ background: a.swatch }}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </Group>

        <Group title="This device">
          <div className="flex flex-col gap-2 py-3">
            <label htmlFor="device-label" className="font-medium">
              Device name
            </label>
            <input
              id="device-label"
              value={s.deviceLabel}
              maxLength={LIMITS.DEVICE_LABEL_MAX_LENGTH}
              placeholder={defaultDeviceLabel()}
              onChange={(e) => s.update({ deviceLabel: e.target.value })}
              className="h-11 rounded-xl border border-line bg-surface px-3 focus:border-accent focus:outline-none"
            />
            <p className="text-sm text-muted">Shown to the other device when you connect.</p>
          </div>
        </Group>

        <Group title="Sharing">
          <div className="flex flex-wrap items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">Room lifetime</p>
              <p className="text-sm text-muted">After this, the code stops working.</p>
            </div>
            <select
              aria-label="Room lifetime"
              value={s.roomTtlSeconds}
              onChange={(e) => s.update({ roomTtlSeconds: Number(e.target.value) })}
              className="h-10 rounded-xl border border-line bg-surface px-3"
            >
              {TTL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <Switch
            label="Send to several devices at once"
            description="Lets more than one device join a room. Each one is approved separately and gets its own encrypted connection."
            checked={s.allowGroup}
            onChange={(allowGroup) => s.update({ allowGroup })}
          />
          {s.allowGroup && (
            <div className="flex items-center justify-between gap-4 py-3">
              <label htmlFor="max-participants" className="font-medium">
                Most devices per room
              </label>
              <input
                id="max-participants"
                type="number"
                min={1}
                max={LIMITS.MAX_ROOM_PARTICIPANTS}
                value={s.maxParticipants}
                onChange={(e) => s.update({ maxParticipants: Number(e.target.value) })}
                className="h-10 w-20 rounded-xl border border-line bg-surface px-3 text-center"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">Chunk size</p>
              <p className="text-sm text-muted">
                Larger chunks can be faster between desktop browsers. 64 KB works everywhere.
              </p>
            </div>
            <select
              aria-label="Chunk size"
              value={s.chunkKiB}
              onChange={(e) => s.update({ chunkKiB: Number(e.target.value) })}
              className="h-10 rounded-xl border border-line bg-surface px-3"
            >
              {[16, 64, 128, 256].map((k) => (
                <option key={k} value={k}>
                  {k} KB
                </option>
              ))}
            </select>
          </div>
        </Group>

        <Group title="Network">
          <Switch
            label="Local network only"
            description="Don’t use STUN or TURN servers. Connections only work when both devices share a network, and no address information leaves it. The connection screen shows the route that was actually used."
            checked={s.localOnly}
            onChange={(localOnly) => s.update({ localOnly })}
          />
        </Group>

        <Group title="Privacy and history">
          <Switch
            label="Keep a transfer history"
            description="File names, sizes and dates only — never contents. Stored in this browser."
            checked={s.historyEnabled}
            onChange={(historyEnabled) => s.update({ historyEnabled })}
          />
          <div className="flex flex-wrap gap-2 py-3">
            <Link
              to="/history"
              className="inline-flex h-10 items-center rounded-full border border-line bg-surface px-4 font-medium"
            >
              View history
            </Link>
            <Button
              variant="danger"
              onClick={async () => {
                await clearHistory();
                toast.success('History cleared');
              }}
            >
              Clear history
            </Button>
          </div>
          <Switch
            label="System notifications"
            description={
              supportsNotifications()
                ? 'Notify when a device connects or a transfer finishes while Droply is in the background.'
                : 'This browser does not support notifications.'
            }
            disabled={!supportsNotifications()}
            checked={s.notificationsEnabled}
            onChange={async (on) => {
              if (on && !(await requestNotificationPermission())) {
                toast.error(
                  'Notifications are blocked',
                  'Allow them for this site in your browser settings.',
                );
                return;
              }
              s.update({ notificationsEnabled: on });
            }}
          />
        </Group>

        <div className="border-t border-line pt-6">
          <Button variant="ghost" className="-ml-4" onClick={() => s.reset()}>
            Restore defaults
          </Button>
        </div>
      </div>
    </div>
  );
}
