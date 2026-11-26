/**
 * Feature detection. Droply never assumes an API exists: each capability is
 * checked at runtime and the UI offers a fallback when it is missing.
 */

export function supportsWebRtc(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.RTCPeerConnection === 'function' &&
    typeof window.RTCPeerConnection.prototype.createDataChannel === 'function'
  );
}

/** `<input webkitdirectory>` folder picking. Not available on iOS Safari. */
export function supportsFolderPicker(): boolean {
  if (typeof document === 'undefined') return false;
  const input = document.createElement('input');
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  return 'webkitdirectory' in input && !iOS;
}

export function supportsDirectorySave(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window && window.isSecureContext;
}

export function supportsBarcodeDetector(): boolean {
  return (
    typeof window !== 'undefined' &&
    'BarcodeDetector' in window &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

export function supportsNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function supportsIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

export function isTouchDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
}
