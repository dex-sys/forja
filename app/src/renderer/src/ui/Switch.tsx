import { SwitchButton, SwitchField } from 'react-aria-components';
import { cx } from './cx';
import styles from './Switch.module.css';

/** Something that is on or off, and takes effect at once. Its name is said by `label`. */
export function Switch({
  label,
  describedBy,
  isSelected,
  isDisabled = false,
  onChange,
}: {
  readonly label: string;
  /** The id of the text that explains it. */
  readonly describedBy?: string;
  readonly isSelected: boolean;
  readonly isDisabled?: boolean;
  readonly onChange: (on: boolean) => void;
}) {
  return (
    <SwitchField
      aria-label={label}
      {...(describedBy !== undefined && { 'aria-describedby': describedBy })}
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
    >
      <SwitchButton className={cx(styles.switch)}>
        <span className={cx(styles.knob)} />
      </SwitchButton>
    </SwitchField>
  );
}
