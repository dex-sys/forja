import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { iconProps } from '../ui/cx';
import type { EngineAlert } from './engine-view';
import styles from './EngineBanner.module.css';

export function EngineBanner({ alert }: { readonly alert: EngineAlert }) {
  const [restarting, setRestarting] = useState(false);

  const restart = () => {
    setRestarting(true);
    void window.forja.engine.restart().finally(() => {
      setRestarting(false);
    });
  };

  return (
    <div className={styles.banner} role="alert">
      {/* Errors always carry an icon and a text (design system). */}
      <TriangleAlert {...iconProps} size={18} className={styles.icon} />
      <div className={styles.text}>
        <p className={styles.title}>{alert.title}</p>
        <p className={styles.detail}>{alert.detail}</p>
      </div>
      {alert.canRestart && (
        <Button variant="primary" onPress={restart} isDisabled={restarting}>
          {restarting ? strings.engine.restarting : strings.engine.restart}
        </Button>
      )}
    </div>
  );
}
