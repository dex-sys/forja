import { useEffect, useState } from 'react';

/** Typing pauses this long before a count is read out. */
const ANNOUNCE_MS = 600;

/** `text` once it has stayed the same for a moment: what a live region is given. */
export function useAnnounced(text: string): string {
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAnnounced(text);
    }, ANNOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text]);
  return announced;
}
