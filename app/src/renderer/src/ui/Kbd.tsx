import styles from './Kbd.module.css';

/** A key cap: `<Kbd>Ctrl</Kbd>`. */
export function Kbd({ children }: { readonly children: string }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}

/** A key combination: `<Shortcut keys={['Ctrl', 'O']} />`. */
export function Shortcut({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className={styles.shortcut}>
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </span>
  );
}
