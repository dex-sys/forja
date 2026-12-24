import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  Collection,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Text,
} from 'react-aria-components';
import type { LicenceComponent } from '@shared/about';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { TextField } from '../ui/TextField';
import styles from './AboutDialog.module.css';
import { licenceGroups, textBlocks } from './licence-list';

const s = strings.about;

export function LicencesPane() {
  // Undefined while asking; null in a build with no inventory.
  const [components, setComponents] = useState<readonly LicenceComponent[] | null>();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    void window.forja.about
      .licences()
      .catch(() => null)
      .then((c) => {
        if (live) setComponents(c);
      });
    return () => {
      live = false;
    };
  }, []);

  const groups = useMemo(() => licenceGroups(components ?? [], query), [components, query]);
  // The same elements while the list is the same: choosing a row does not build its 100 or so
  // rows again, which alone would take the time a text has to be shown in (RNF-01).
  const sections = useMemo(
    () =>
      groups.map(({ group, rows: inGroup }) => (
        <ListBoxSection key={group} id={group}>
          <Header className={cx(styles.group)}>{s.group(s.groups[group], inGroup.length)}</Header>
          <Collection items={inGroup}>
            {(c) => (
              <ListBoxItem id={c.id} textValue={c.name} className={cx(styles.row)}>
                <Text slot="label" className={cx('ident', styles.rowName)}>
                  {c.name}
                </Text>
                <Text slot="description" className={cx(styles.rowMeta)}>
                  {[c.version, c.licence].filter(Boolean).join(' · ')}
                </Text>
              </ListBoxItem>
            )}
          </Collection>
        </ListBoxSection>
      )),
    [groups],
  );

  if (components === undefined) return null;
  if (components === null) return <p className={cx(styles.message)}>{s.noInventory}</p>;
  const rows = groups.flatMap((g) => g.rows);
  // The one chosen while the filter keeps it, else the first that is left.
  const shown = rows.find((c) => c.id === chosen) ?? rows[0];
  const toText = () => {
    text.current?.focus();
  };

  return (
    <div className={cx(styles.licences)}>
      <div className={cx(styles.side)}>
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shown) {
              e.preventDefault();
              setChosen(shown.id);
              toText();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              list.current?.querySelector<HTMLElement>('[role=option][aria-selected=true]')?.focus();
            }
          }}
        >
          <TextField
            label={s.filter}
            hideLabel
            placeholder={s.filterPlaceholder}
            icon={<Search {...iconProps} />}
            value={query}
            onChange={setQuery}
            spellCheck="false"
            autoComplete="off"
          />
        </div>
        <ListBox
          ref={list}
          className={cx(styles.list)}
          aria-label={s.list}
          selectionMode="single"
          selectionBehavior="replace"
          escapeKeyBehavior="none"
          selectedKeys={shown ? [shown.id] : []}
          onSelectionChange={(keys) => {
            const [key] = keys === 'all' ? [] : [...keys];
            if (key !== undefined) setChosen(String(key));
          }}
          onAction={(key) => {
            setChosen(String(key));
            toText();
          }}
          renderEmptyState={() => <p className={cx(styles.message)}>{s.none(query.trim())}</p>}
        >
          {sections}
        </ListBox>
      </div>
      {shown &&
        (shown.shippedAs === undefined ? (
          <LicenceText key={shown.id} component={shown} region={text} />
        ) : (
          <div
            ref={text}
            className={cx(styles.text, styles.shipped)}
            tabIndex={0}
            role="region"
            aria-label={s.text(shown.name)}
          >
            <p>{s.shipped(shown.shippedAs)}</p>
            <Button onPress={() => void window.forja.about.showInFolder(shown.id)}>
              {s.showInFolder}
            </Button>
          </div>
        ))}
    </div>
  );
}

/** One component's text, painted as text. Mounted for it alone: a late answer goes nowhere. */
function LicenceText({
  component,
  region,
}: {
  readonly component: LicenceComponent;
  readonly region: RefObject<HTMLDivElement | null>;
}) {
  const [body, setBody] = useState<string>();
  const { id } = component;
  useEffect(() => {
    let live = true;
    void window.forja.about.licence(id).then(
      (t) => {
        if (live) setBody(t);
      },
      (e: unknown) => {
        if (live) setBody(s.failed(e instanceof Error ? e.message : String(e)));
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <div
      ref={region}
      className={cx(styles.text)}
      tabIndex={0}
      role="region"
      aria-label={s.text(component.name)}
    >
      <pre>
        {body !== undefined &&
          textBlocks(body).map((block, i) => <span key={i}>{block}</span>)}
      </pre>
    </div>
  );
}
