// Global search (S2-07, RF-20 and RF-21): the query, what to look in, how it goes and what it
// finds, in a tab of the editor. Its state is the store's; here, only the focus.
import { CaseSensitive, Check, Regex, WholeWord } from 'lucide-react';
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ToggleButton } from 'react-aria-components';
import { MAX_SEARCH_QUERY } from '@shared/code';
import type { TreeNode } from '@shared/protocol';
import type { CodeTarget } from '../code/code-model';
import { FIND_KEYS, FIND_OPTION_KEYS, Option } from '../code/FindBar';
import { strings } from '../strings';
import { Button } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { TextField } from '../ui/TextField';
import { isRunnable, type Flag, type SearchScopes } from './options';
import styles from './SearchPane.module.css';
import { SearchResults, type SearchResultsHandle } from './SearchResults';
import { progressOf, statusOf } from './status';
import type { SearchStore } from './store';

/** A request for the focus: in the query, selected, or back where it was in the pane. */
export interface SearchFocus {
  readonly n: number;
  readonly how: 'query' | 'restore';
}

/** The find bar's options, by the search's names for them. */
const FLAG: Readonly<Record<string, Flag>> = {
  caseSensitive: 'matchCase',
  wholeWord: 'wholeWord',
  regexp: 'regex',
};

const SCOPES: readonly (keyof SearchScopes)[] = ['names', 'code', 'resources'];

interface SearchPaneProps {
  readonly store: SearchStore;
  readonly focusRequest: SearchFocus;
  readonly onOpen: (node: TreeNode, target: CodeTarget | null) => void;
  /** Esc outside the results: the focus goes to the tree. */
  readonly onLeave: () => void;
}

export function SearchPane({ store, focusRequest, onOpen, onLeave }: SearchPaneProps) {
  const { query, options, run, expansion, firstCode, oldNames } = useSyncExternalStore(
    store.subscribe,
    store.snapshot,
  );
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<SearchResultsHandle>(null);
  const pane = useRef<HTMLElement>(null);
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const last = focused.current;
    if (focusRequest.how === 'restore' && last?.isConnected) {
      last.focus({ preventScroll: true });
    } else {
      input.current?.focus();
      input.current?.select();
    }
  }, [focusRequest]);

  const running = run?.phase === 'running';
  const status = statusOf(run);
  const progress = running ? progressOf(run) : null;
  const hasResults =
    run !== null &&
    (run.names.hits.length > 0 ||
      (run.code?.groups.length ?? 0) > 0 ||
      (run.resources?.groups.length ?? 0) > 0);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    const option = FIND_OPTION_KEYS[e.key.toLowerCase()];
    if (e.altKey && !e.shiftKey && option) {
      e.preventDefault();
      const flag = FLAG[option];
      if (flag) store.toggle(flag);
      return;
    }
    if (e.key !== 'Escape' || e.repeat || e.altKey || e.shiftKey) return;
    e.preventDefault();
    // From the results to the query, from the rest of the pane to the tree.
    if (e.target instanceof Node && results.current?.contains(e.target)) input.current?.focus();
    else onLeave();
  };

  const flag = (name: Flag, label: string, keys: readonly string[], icon: ReactNode) => (
    <Option
      label={label}
      keys={keys}
      isSelected={options[name]}
      onChange={() => {
        store.toggle(name);
      }}
    >
      {icon}
    </Option>
  );

  return (
    <section
      ref={pane}
      className={cx(styles.pane)}
      data-area="main"
      aria-label={strings.search.region}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        focused.current = e.target;
      }}
    >
      <div role="search" className={cx(styles.form)}>
        <div
          className={cx(styles.query)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              store.run();
            } else if (e.key === 'ArrowDown' && results.current) {
              e.preventDefault();
              results.current.focusFirst();
            }
          }}
        >
          <TextField
            label={strings.search.field}
            hideLabel
            placeholder={strings.search.placeholder}
            value={query}
            onChange={(value) => {
              store.setQuery(value);
            }}
            maxLength={MAX_SEARCH_QUERY}
            spellCheck="false"
            autoComplete="off"
            validationBehavior="aria"
            isInvalid={run?.invalid != null}
            errorMessage={run?.invalid ?? undefined}
            inputRef={input}
          />
        </div>
        <div className={cx(styles.flags)} role="group" aria-label={strings.find.options}>
          {flag(
            'matchCase',
            strings.find.matchCase,
            FIND_KEYS.caseSensitive,
            <CaseSensitive {...iconProps} />,
          )}
          {flag(
            'wholeWord',
            strings.find.wholeWord,
            FIND_KEYS.wholeWord,
            <WholeWord {...iconProps} />,
          )}
          {flag('regex', strings.find.regexp, FIND_KEYS.regexp, <Regex {...iconProps} />)}
        </div>
        {/* One button for both, so it keeps the focus as it changes. */}
        <Button
          variant={running ? 'default' : 'primary'}
          isDisabled={!running && !isRunnable(query)}
          onPress={() => {
            if (running) store.stop();
            else store.run();
          }}
        >
          {running ? strings.search.stop : strings.search.run}
        </Button>
      </div>
      <div className={cx(styles.second)}>
        <div className={cx(styles.scopes)} role="group" aria-label={strings.search.scopes}>
          <span className={cx(styles.scopesLabel)} aria-hidden="true">
            {strings.search.scopes}
          </span>
          {SCOPES.map((scope) => (
            <ToggleButton
              key={scope}
              className={cx(styles.scope)}
              isSelected={options.scopes[scope]}
              onChange={() => {
                store.toggleScope(scope);
              }}
            >
              <Check {...iconProps} size={12} className={cx(styles.check)} />
              {strings.search[scope]}
            </ToggleButton>
          ))}
        </div>
        {/* The counts change many times a second: shown, and announced only at the ends. */}
        <p className={cx(styles.status)} aria-hidden="true" data-search-status>
          {status.shown}
        </p>
        <p className="visually-hidden" role="status">
          {status.announced}
        </p>
      </div>
      <div className={cx(styles.track)} data-running={running || undefined} aria-hidden="true">
        {progress !== null && (
          <span className={cx(styles.bar)} style={{ width: `${String(progress * 100)}%` }} />
        )}
      </div>
      {running && firstCode && <p className={cx(styles.note)}>{strings.search.firstCode}</p>}
      {/* Always there: what comes into a status is read out, one that comes with its text is not. */}
      <div role="status">
        {oldNames && run !== null && !running && (
          <div className={cx(styles.note, styles.old)}>
            <span>{strings.search.oldNames}</span>
            <Button
              onPress={() => {
                // The button goes away with the notice.
                input.current?.focus();
                store.again();
              }}
            >
              {strings.search.again}
            </Button>
          </div>
        )}
      </div>
      {hasResults ? (
        <SearchResults
          ref={results}
          run={run}
          expansion={expansion}
          onExpandedChange={(open) => {
            store.setExpanded(open);
          }}
          onOpen={onOpen}
          onFocusLost={() => {
            input.current?.focus();
          }}
        />
      ) : (
        !running &&
        (run === null || run.phase === 'done') && (
          <div className={cx(styles.empty)}>
            <p className={cx(styles.emptyTitle)}>
              {run ? strings.search.none : strings.search.intro}
            </p>
            <p className={cx(styles.hint)}>
              {run ? strings.search.noneHint : strings.search.introHint}
            </p>
          </div>
        )
      )}
    </section>
  );
}
