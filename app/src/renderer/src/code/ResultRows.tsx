// The rows the usages (S2-04) and the search (S2-07) share.
import type { CSSProperties, ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import type { UsagePlace } from '@shared/protocol';
import { formatCount } from '../format';
import { strings } from '../strings';
import { cx } from '../ui/cx';
import { OddName } from '../ui/OddName';
import { Twisty, twistyButtonClass } from '../ui/TreeRow';
import styles from './ResultRows.module.css';

const ROW_HEIGHT = 24;
/** For the virtualized tree of results. */
export const RESULT_LAYOUT = { rowHeight: ROW_HEIGHT, loaderHeight: ROW_HEIGHT, padding: 4 };

/** A row of results, indented by its depth. */
export function ResultRow({
  level,
  children,
}: {
  readonly level: number;
  readonly children: ReactNode;
}) {
  return (
    <div className={cx(styles.row)} style={{ '--level': level } as CSSProperties}>
      {children}
    </div>
  );
}

/** The expand control of a row that holds others. */
export function RowTwisty() {
  return (
    <AriaButton slot="chevron" className={twistyButtonClass}>
      <Twisty />
    </AriaButton>
  );
}

/** A class or a file with results: its name, where it is and how many. */
export function GroupContent({
  level,
  twisty = <RowTwisty />,
  glyph,
  name,
  where,
  count,
  plain = false,
}: {
  readonly level: number;
  /** The expand control; by default the one of a React Aria tree. */
  readonly twisty?: ReactNode;
  readonly glyph: ReactNode;
  readonly name: string;
  readonly where: string;
  readonly count: string;
  /** `name` and `where` are words, not names of the code. */
  readonly plain?: boolean;
}) {
  return (
    <ResultRow level={level}>
      {twisty}
      {glyph}
      <span className={cx(styles.className, !plain && 'ident')}>
        <OddName text={name} />
      </span>
      {where && (
        <span className={cx(styles.package, !plain && 'ident')}>
          <OddName text={where} />
        </span>
      )}
      <span className={cx(styles.count)}>{count}</span>
    </ResultRow>
  );
}

/** Where a result is: its line, or its row in a table of a Hermes file. */
export const rowName = ({ table, line }: UsagePlace) =>
  table ? strings.hermes.row[table](formatCount(line)) : strings.usages.line(line);

/** A result in a line: its number, then the line with the match marked. */
export function PlaceContent({
  level,
  place,
}: {
  readonly level: number;
  readonly place: UsagePlace;
}) {
  return (
    <ResultRow level={level}>
      <span className={cx(styles.line, place.table && styles.tableRow)}>
        {place.table ? rowName(place) : place.line}
      </span>
      <span className={cx(styles.text)}>
        <OddName
          text={place.text}
          matches={[[place.from, place.to]]}
          matchClass={cx(styles.match)}
          names={place.oddNames?.map((r) => [r.start, r.end] as const) ?? []}
        />
      </span>
    </ResultRow>
  );
}
