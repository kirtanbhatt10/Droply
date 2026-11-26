import { useEffect, useState } from 'react';

interface Entry {
  blob: Blob;
  type: string | undefined;
  url: string;
}

/**
 * Creates an object URL for a Blob and revokes it on change/unmount, so
 * previews never leak memory. `type` overrides the Blob's MIME type.
 */
export function useObjectUrl(blob: Blob | null | undefined, type?: string): string | null {
  const [entry, setEntry] = useState<Entry | null>(null);
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(type ? blob.slice(0, blob.size, type) : blob);
    // The URL is an external resource with its own lifecycle; state mirrors it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEntry({ blob, type, url });
    return () => URL.revokeObjectURL(url);
  }, [blob, type]);
  return entry && blob && entry.blob === blob && entry.type === type ? entry.url : null;
}
