import type { Key } from 'react-aria-components';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { cx } from './cx';
import { Shortcut } from './Kbd';
import styles from './Segmented.module.css';
import { Tooltip, TooltipTrigger } from './Tooltip';

export interface SegmentedOption<K extends string> {
  readonly id: K;
  readonly label: string;
  /** What the tooltip says it does: `Show smali`. None where the label says it all. */
  readonly hint?: string;
}

interface SegmentedProps<K extends string> {
  /** Accessible name of the group. */
  readonly label: string;
  readonly options: readonly SegmentedOption<K>[];
  readonly selected: K;
  readonly onChange: (id: K) => void;
  /** The shortcut that moves to the other option, shown in the tooltips. */
  readonly shortcut?: readonly string[];
}

/**
 * A choice between a few options, one always on (the code's Java or smali view, S2-09). The
 * arrows move between them, as in any toolbar; each says what it does, with its shortcut.
 */
export function Segmented<K extends string>({
  label,
  options,
  selected,
  onChange,
  shortcut,
}: SegmentedProps<K>) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[selected]}
      onSelectionChange={(keys: Set<Key>) => {
        const [id] = [...keys];
        const option = options.find((o) => o.id === id);
        if (option && option.id !== selected) onChange(option.id);
      }}
      className={cx(styles.group)}
    >
      {options.map((o) => {
        const button = (
          <ToggleButton key={o.id} id={o.id} className={cx(styles.option)}>
            {o.label}
          </ToggleButton>
        );
        if (o.hint === undefined) return button;
        return (
          <TooltipTrigger key={o.id}>
            {button}
            <Tooltip>
              {o.hint}
              {shortcut && <Shortcut keys={shortcut} />}
            </Tooltip>
          </TooltipTrigger>
        );
      })}
    </ToggleButtonGroup>
  );
}
