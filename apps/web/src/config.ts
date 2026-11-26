/**
 * Build-time configuration (Vite env). Everything here is public: it ends up
 * in the browser bundle, so it must never contain secrets. TURN credentials
 * are handed out by the signaling server to authorized participants only.
 */
export const config = {
  /** Signaling server URL. Empty = same origin (the default with Nginx / the Vite proxy). */
  signalingUrl: (import.meta.env.VITE_SIGNALING_URL as string | undefined) ?? '',
  /** Public base URL used in share links and QR codes. Empty = current origin. */
  publicAppUrl: (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined) ?? '',
};

export function appOrigin(): string {
  return (config.publicAppUrl || window.location.origin).replace(/\/+$/, '');
}

/** Share link for a room. The join token lives in the URL fragment, which browsers never send to servers. */
export function roomLink(roomId: string, joinToken: string): string {
  return `${appOrigin()}/r/${encodeURIComponent(roomId)}#k=${encodeURIComponent(joinToken)}`;
}
