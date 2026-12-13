import { useEffect, useState } from 'react';
import type { EngineStatus } from '@shared/engine-status';

/** Current engine status, kept up to date through the preload API. */
export function useEngineStatus(): EngineStatus {
  const [status, setStatus] = useState<EngineStatus>({ state: 'starting' });
  useEffect(() => {
    let live = true;
    let pushed = false;
    const off = window.forja.engine.onStatus((s) => {
      pushed = true;
      setStatus(s);
    });
    // The initial query must not overwrite a newer pushed status.
    void window.forja.engine.status().then((s) => {
      if (live && !pushed) setStatus(s);
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return status;
}
