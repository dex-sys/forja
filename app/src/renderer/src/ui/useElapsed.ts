import { useEffect, useState } from 'react';

/** Milliseconds since `since`, ticking once a second (text only: nothing here animates, §2.5). */
export function useElapsed(since: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now - since;
}
