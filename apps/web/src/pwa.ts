/**
 * Registers the service worker in production builds. It caches the app shell
 * so Droply opens offline — but transfers still need both devices online and
 * a reachable signaling server; the offline page says so.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      /* the app works without it */
    });
  });
}
