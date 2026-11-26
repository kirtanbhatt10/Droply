import { useSettings } from '../stores/settings';
import { toast, type ToastTone } from '../stores/toasts';
import { supportsNotifications } from '../utils/support';

/**
 * In-app toast for every event; a system notification as well when the user
 * opted in, granted permission, and the tab is in the background.
 */
export function notify(
  tone: ToastTone,
  title: string,
  description?: string,
  options: { toast?: boolean } = {},
): void {
  if (options.toast !== false) toast[tone](title, description);
  if (!useSettings.getState().notificationsEnabled || !supportsNotifications()) return;
  if (Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    new Notification(title, { body: description, icon: '/icons/icon-192.png', tag: 'droply' });
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
  }
}

/** Asks for notification permission. Must be called from a user gesture. */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!supportsNotifications()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}
