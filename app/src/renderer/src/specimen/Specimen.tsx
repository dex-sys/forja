// Design system specimen: every token, every component and every state, from the same code the
// app uses. Development only (`npm run specimen`); a build drops it. Its texts are developer
// notes, not product UI, so they stay here instead of strings.ts (RNF-09b covers the app).

import { contrastReport, resolveToken } from '@shared/design-tokens';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CircleAlert,
  FolderOpen,
  Search,
} from 'lucide-react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Button as AriaButton,
  Collection,
  Tree,
  TreeItem,
  TreeItemContent,
} from 'react-aria-components';
import tokens from 'virtual:forja/tokens';
import { Button, buttonClass, IconButton, type ButtonVariant } from '../ui/Button';
import { cx, iconProps } from '../ui/cx';
import { Shortcut } from '../ui/Kbd';
import { codeLigaturesOn, setCodeLigatures } from '../ui/ligatures';
import { PanelSplitter, splitterClass } from '../ui/PanelSplitter';
import { StatusBar, StatusDot, StatusItem, StatusSpacer } from '../ui/StatusBar';
import { Tab, TabList, TabPanel, Tabs, tabsClass } from '../ui/Tabs';
import { fieldClass, TextField } from '../ui/TextField';
import { tooltipClass } from '../ui/Tooltip';
import {
  treeClass,
  TreeRowContent,
  Twisty,
  twistyButtonClass,
  type TreeRowContentProps,
} from '../ui/TreeRow';
import styles from './Specimen.module.css';

export default function Specimen() {
  const [ligatures, setLigatures] = useState(codeLigaturesOn);
  const reducedMotion = useReducedMotion();
  const toggleLigatures = () => {
    setCodeLigatures(!ligatures);
    setLigatures(!ligatures);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>
          <span className={styles.mark} aria-hidden="true" />
          Forja design system
        </span>
        <span className={styles.meta}>
          v{tokens.meta.version ?? '?'}, specimen for development
        </span>
        <span className={styles.spacer} />
        <span className={styles.meta}>
          Reduced motion {reducedMotion ? 'on' : 'off'} (from the system)
        </span>
        <Button onPress={toggleLigatures}>
          {ligatures ? 'Turn ligatures off' : 'Turn ligatures on'}
        </Button>
      </header>

      <main className={styles.main}>
        <Section
          title="States"
          lead="Each component in each state, frozen with the same classes and data attributes React Aria sets. Below, the live ones."
        >
          <StateMatrix />
          <div className={styles.row}>
            <div className={tooltipClass}>
              Open APK
              <Shortcut keys={['Ctrl', 'O']} />
            </div>
            <span className={styles.note}>Tooltip: overlay surface, radius md, elevation.</span>
          </div>
        </Section>

        <Section
          title="Live components"
          lead="Use the mouse and the keyboard: Tab, arrows, Home, End and Enter. Tooltips show on hover after 600 ms and at once on keyboard focus."
        >
          <LiveComponents />
        </Section>

        <Section
          title="Colour"
          lead="Carbon for the chrome, steel for focus, ember for “current”, and the tempering colours of steel for the code."
        >
          <Swatches title="Surfaces, lines, text and signals" group="color" />
          <Swatches title="Syntax: tempering colours" group="syntax" />
        </Section>

        <Section
          title="Type"
          lead="IBM Plex Sans is Forja speaking; JetBrains Mono is data from the APK, and DejaVu Sans Mono sets it in the tree. Code ligatures are off by default."
        >
          <TypeScale />
          <CodeSample />
        </Section>

        <Section
          title="Space, radius and elevation"
          lead="A 4 px base; radius grows with what floats."
        >
          <SpaceScale />
        </Section>

        <Section
          title="Motion"
          lead="One intentional transition: the landing. After a jump, the target line glows ember and cools down. With reduced motion it is a static marker."
        >
          <Landing />
        </Section>

        <Section
          title="Contrast"
          lead="Checked from tokens.json on every build: the build fails if any pair falls below its minimum."
        >
          <ContrastTable />
        </Section>
      </main>
    </div>
  );
}

function Section({
  title,
  lead,
  children,
}: {
  readonly title: string;
  readonly lead: string;
  readonly children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <div>
        <h2 className={styles.h2}>{title}</h2>
        <p className={styles.lead}>{lead}</p>
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// States

const STATES = ['Normal', 'Hover', 'Focus', 'Active', 'Disabled', 'Error'] as const;
type State = (typeof STATES)[number];
const NO_ERROR: readonly State[] = ['Normal', 'Hover', 'Focus', 'Active', 'Disabled'];

/** Present-or-absent data attribute. */
const flag = (on: boolean) => (on ? '' : undefined);

function StateMatrix() {
  const rows: readonly MatrixRowProps[] = [
    {
      name: 'Button',
      states: NO_ERROR,
      render: (s) => <FrozenButton state={s} variant="default" text="Open APK" />,
    },
    {
      name: 'Primary',
      states: NO_ERROR,
      render: (s) => <FrozenButton state={s} variant="primary" text="Restart engine" />,
    },
    {
      name: 'Ghost',
      states: NO_ERROR,
      render: (s) => <FrozenButton state={s} variant="ghost" text="Show usages" />,
    },
    {
      name: 'Icon button',
      states: NO_ERROR,
      render: (s) => <FrozenButton state={s} variant="ghost" />,
    },
    { name: 'Field', states: STATES, render: (s) => <FrozenField state={s} /> },
    { name: 'Tab', states: NO_ERROR, render: (s) => <FrozenTab state={s} /> },
    { name: 'Tree row', states: NO_ERROR, render: (s) => <FrozenRow state={s} /> },
    {
      name: 'Splitter',
      states: ['Normal', 'Hover', 'Focus', 'Active'],
      render: (s) => <FrozenSplitter state={s} />,
    },
  ];
  return (
    <div className={styles.matrix} inert>
      <span />
      {STATES.map((s) => (
        <span key={s} className={styles.colHead}>
          {s}
        </span>
      ))}
      {rows.map((row) => (
        <MatrixRow key={row.name} {...row} />
      ))}
    </div>
  );
}

interface MatrixRowProps {
  readonly name: string;
  /** States that exist for this component; the others show "n/a". */
  readonly states: readonly State[];
  readonly render: (s: State) => ReactNode;
}

function MatrixRow({ name, states, render }: MatrixRowProps) {
  return (
    <>
      <span className={styles.rowHead}>{name}</span>
      {STATES.map((s) => (
        <span key={s} className={styles.cell}>
          {states.includes(s) ? render(s) : <span className={styles.na}>n/a</span>}
        </span>
      ))}
    </>
  );
}

function FrozenButton({
  state,
  variant,
  text,
}: {
  readonly state: State;
  readonly variant: ButtonVariant;
  readonly text?: string;
}) {
  return (
    <button
      type="button"
      className={buttonClass(variant, text === undefined)}
      disabled={state === 'Disabled'}
      data-hovered={flag(state === 'Hover')}
      data-focus-visible={flag(state === 'Focus')}
      data-pressed={flag(state === 'Active')}
      data-disabled={flag(state === 'Disabled')}
    >
      {text ?? <FolderOpen {...iconProps} />}
    </button>
  );
}

function FrozenField({ state }: { readonly state: State }) {
  const typed = state === 'Active' || state === 'Error';
  return (
    <span className={cx(fieldClass.field, styles.grow)} data-invalid={flag(state === 'Error')}>
      <span
        className={fieldClass.box}
        data-hovered={flag(state === 'Hover')}
        data-focus-within={flag(state === 'Focus' || state === 'Active')}
        data-disabled={flag(state === 'Disabled')}
      >
        <Search {...iconProps} />
        <input
          className={fieldClass.input}
          placeholder="Go to class"
          value={typed ? 'notes Sync' : ''}
          disabled={state === 'Disabled'}
          data-disabled={flag(state === 'Disabled')}
          readOnly
        />
      </span>
      {state === 'Error' && (
        <span className={fieldClass.error}>
          <CircleAlert {...iconProps} />
          No spaces: use dots
        </span>
      )}
    </span>
  );
}

function FrozenTab({ state }: { readonly state: State }) {
  return (
    <span className={tabsClass.list}>
      <span
        className={tabsClass.tab}
        data-hovered={flag(state === 'Hover')}
        data-selected={flag(state === 'Focus' || state === 'Active')}
        data-focus-visible={flag(state === 'Focus')}
        data-disabled={flag(state === 'Disabled')}
      >
        <span className="ident">SyncClient</span>
      </span>
    </span>
  );
}

function FrozenRow({ state }: { readonly state: State }) {
  return (
    <span className={cx(treeClass.tree, styles.grow)} data-focus-within={flag(state === 'Focus')}>
      <span
        className={treeClass.row}
        data-hovered={flag(state === 'Hover')}
        data-selected={flag(state === 'Focus' || state === 'Active')}
        data-focus-visible={flag(state === 'Focus')}
        data-disabled={flag(state === 'Disabled')}
      >
        <TreeRowContent kind="class" label="KeyStoreHelper" level={1} hasChildren={false} />
      </span>
    </span>
  );
}

function FrozenSplitter({ state }: { readonly state: State }) {
  return (
    <span className={styles.splitPreview}>
      <span
        className={splitterClass}
        aria-orientation="vertical"
        data-hovered={flag(state === 'Hover')}
        data-focus-visible={flag(state === 'Focus')}
        data-dragging={flag(state === 'Active')}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Live components

interface SampleNode {
  readonly id: string;
  readonly kind: TreeRowContentProps['kind'];
  readonly label: string;
  readonly count?: number;
  readonly children?: readonly SampleNode[];
}

const SAMPLE_TREE: readonly SampleNode[] = [
  {
    id: 'pkg:io.lumen.notes',
    kind: 'package',
    label: 'io.lumen.notes',
    children: [
      {
        id: 'pkg:io.lumen.notes.data',
        kind: 'package',
        label: 'data',
        count: 4,
        children: [
          { id: 'Lio/lumen/notes/data/Note;', kind: 'class', label: 'Note' },
          { id: 'Lio/lumen/notes/data/NoteDao;', kind: 'interface', label: 'NoteDao' },
          { id: 'Lio/lumen/notes/data/SyncState;', kind: 'enum', label: 'SyncState' },
          { id: 'Lio/lumen/notes/data/Revision;', kind: 'record', label: 'Revision' },
        ],
      },
      {
        id: 'pkg:io.lumen.notes.sync',
        kind: 'package',
        label: 'sync',
        children: [
          { id: 'Lio/lumen/notes/sync/KeyStoreHelper;', kind: 'class', label: 'KeyStoreHelper' },
          { id: 'Lio/lumen/notes/sync/Retry;', kind: 'annotation', label: 'Retry' },
          { id: 'Lio/lumen/notes/sync/SyncClient;', kind: 'class', label: 'SyncClient' },
        ],
      },
    ],
  },
];

function LiveComponents() {
  const [goTo, setGoTo] = useState('');
  const [sidebar, setSidebar] = useState(240);
  return (
    <div className={styles.live}>
      <div className={styles.row}>
        <IconButton label="Back" shortcut={['Alt', '←']}>
          <ArrowLeft {...iconProps} />
        </IconButton>
        <IconButton label="Forward" isDisabled>
          <ArrowRight {...iconProps} />
        </IconButton>
        <IconButton label="Open APK" shortcut={['Ctrl', 'O']} variant="default">
          <FolderOpen {...iconProps} />
        </IconButton>
        <IconButton label="Bookmark">
          <Bookmark {...iconProps} />
        </IconButton>
        <span className={styles.divider} />
        <Button>Open APK</Button>
        <Button variant="ghost">Show usages</Button>
        <Button variant="primary">Restart engine</Button>
        <Button isDisabled>Export</Button>
      </div>

      <div className={styles.fieldDemo}>
        <TextField
          label="Go to class"
          placeholder="io.lumen.notes.sync.SyncClient"
          description="The full name of a class."
          value={goTo}
          onChange={setGoTo}
          validationBehavior="aria"
          validate={(value) =>
            /\s/.test(value) ? 'Class names have no spaces: separate the packages with dots.' : null
          }
          icon={<Search {...iconProps} />}
        />
        <TextField label="Filter" hideLabel placeholder="Filter (disabled)" isDisabled />
      </div>

      <div className={styles.workbench}>
        <div className={styles.sidebar} id="specimen-sidebar" style={{ width: sidebar }}>
          <Tree
            aria-label="Sample classes"
            className={treeClass.tree}
            items={SAMPLE_TREE}
            selectionMode="single"
            selectionBehavior="replace"
            defaultExpandedKeys={['pkg:io.lumen.notes', 'pkg:io.lumen.notes.sync']}
          >
            {renderSampleNode}
          </Tree>
        </div>
        <PanelSplitter
          orientation="vertical"
          size={sidebar}
          min={160}
          max={420}
          defaultSize={240}
          onSizeChange={setSidebar}
          label="Resize sidebar"
          controls="specimen-sidebar"
        />
        <div className={styles.editor}>
          <Tabs>
            <TabList aria-label="Open classes">
              <Tab id="ksh">
                <span className="ident">KeyStoreHelper</span>
              </Tab>
              <Tab id="sync" isPreview>
                <span className="ident">SyncClient</span>
              </Tab>
              <Tab id="manifest">
                <span className="ident">AndroidManifest.xml</span>
              </Tab>
              <Tab id="smali" isDisabled>
                <span className="ident">Smali</span>
              </Tab>
            </TabList>
            <TabPanel id="ksh">
              <p className={styles.panelText}>
                Sidebar is {sidebar} px. Drag the line, or focus it and use ← → Home End Enter.
              </p>
            </TabPanel>
            <TabPanel id="sync">
              <p className={styles.panelText}>A preview tab: the next single click replaces it.</p>
            </TabPanel>
            <TabPanel id="manifest">
              <div className={styles.scrollBox}>
                {Array.from({ length: 40 }, (_, i) => (
                  <div key={i} className={cx('ident', styles.scrollLine)}>
                    {`<activity android:name="io.lumen.notes.ui.Screen${i}" android:exported="false" />`}
                  </div>
                ))}
              </div>
            </TabPanel>
          </Tabs>
        </div>
      </div>
      <StatusBar>
        <StatusItem>
          <span className="ident">KeyStoreHelper.java</span>
        </StatusItem>
        <StatusItem>Ln 42, Col 7</StatusItem>
        <StatusSpacer />
        <StatusItem>
          <StatusDot tone="ok" />
          Engine 0.1.0 · Java 25
        </StatusItem>
      </StatusBar>
    </div>
  );
}

function renderSampleNode(node: SampleNode) {
  return (
    <TreeItem id={node.id} textValue={node.label} className={treeClass.row}>
      <TreeItemContent>
        {({ level, hasChildItems }) => (
          <TreeRowContent
            kind={node.kind}
            label={node.label}
            level={level}
            hasChildren={hasChildItems}
            count={node.count}
            twisty={
              <AriaButton slot="chevron" className={twistyButtonClass}>
                <Twisty />
              </AriaButton>
            }
          />
        )}
      </TreeItemContent>
      <Collection items={node.children ?? []}>{renderSampleNode}</Collection>
    </TreeItem>
  );
}

// ---------------------------------------------------------------------------------------------
// Tokens

function Swatches({
  title,
  group,
}: {
  readonly title: string;
  readonly group: 'color' | 'syntax';
}) {
  return (
    <div>
      <h3 className={styles.h3}>{title}</h3>
      <div className={styles.swatches}>
        {Object.entries(tokens.semantic[group]).map(([name, value]) => (
          <div key={name} className={styles.swatch}>
            <span className={styles.chip} style={{ background: `var(--${group}-${name})` }} />
            <span className={styles.tokenName}>{name}</span>
            <span className={styles.tokenValue}>{resolveToken(tokens, value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const TYPE_SIZES = [
  'size-2xs',
  'size-xs',
  'size-sm',
  'size-md',
  'size-lg',
  'size-xl',
  'size-display',
];

function TypeScale() {
  return (
    <div className={styles.typeScale}>
      {TYPE_SIZES.map((key) => (
        <div key={key} className={styles.typeRow}>
          <span className={styles.tokenName}>
            {key} {tokens.typography[key]}
          </span>
          <span style={{ fontSize: `var(--${key})` }} className={styles.typeSample}>
            Open an APK to start reading its code
          </span>
        </div>
      ))}
      {['font-code', 'font-tree'].map((key) => (
        <div key={key} className={styles.typeRow}>
          <span className={styles.tokenName}>{key}</span>
          <span style={{ fontFamily: `var(--${key})` }}>KeyStoreHelper.decrypt(byte[]) 0O 1lI</span>
        </div>
      ))}
      <div className={styles.typeRow}>
        <span className={styles.tokenName}>weights</span>
        <span className={styles.weights}>
          <span style={{ fontWeight: 400 }}>Regular 400</span>
          <span style={{ fontWeight: 500 }}>Medium 500</span>
          <span style={{ fontWeight: 600 }}>Semibold 600</span>
        </span>
      </div>
    </div>
  );
}

type Tok = readonly [string, string];
const t = (cls: string, text: string): Tok => [cls, text];
const CODE: readonly (readonly Tok[])[] = [
  [t('cm', '/* JADX INFO: loaded from: classes.dex */')],
  [t('kw', 'public final class '), t('ty decl', 'KeyStoreHelper'), t('pu', ' {')],
  [
    t('kw', '    private static final '),
    t('ty', 'String '),
    t('co decl', 'ALIAS'),
    t('pu', ' = '),
    t('st', '"notes_master_key"'),
    t('pu', ';'),
  ],
  [t('kw', '    private final '), t('ty', 'Context '), t('fi decl', 'context'), t('pu', ';')],
  [],
  [t('an', '    @Retry'), t('pu', '('), t('nu', '3'), t('pu', ')')],
  [
    t('kw', '    public byte'),
    t('pu', '[] '),
    t('me decl', 'decrypt'),
    t('pu', '('),
    t('kw', 'byte'),
    t('pu', '[] '),
    t('', 'data'),
    t('pu', ') {'),
  ],
  [
    t('kw', '        if '),
    t('pu', '('),
    t('', 'data '),
    t('pu', '== '),
    t('kw', 'null '),
    t('pu', '|| '),
    t('', 'data.length '),
    t('pu', '!= '),
    t('nu', '32'),
    t('pu', ') {'),
  ],
  [t('wa', '            /* JADX WARN: Code restructure failed */')],
  [
    t('', '            items.'),
    t('me', 'removeIf'),
    t('pu', '('),
    t('', 'x '),
    t('pu', '-> '),
    t('', 'x.'),
    t('me', 'size'),
    t('pu', '() >= '),
    t('nu', '0'),
    t('pu', ');'),
  ],
  [t('pu', '        }')],
  [
    t('kw', '        return '),
    t('ty', 'Cipher'),
    t('pu', '.'),
    t('me', 'getInstance'),
    t('pu', '('),
    t('st', '"AES/GCM/NoPadding"'),
    t('pu', ').'),
    t('me', 'doFinal'),
    t('pu', '('),
    t('', 'data'),
    t('pu', ');'),
  ],
  [t('pu', '    }')],
  [t('pu', '}')],
];

function CodeSample() {
  return (
    <pre className={styles.code}>
      {CODE.map((line, i) => (
        <div key={i} className={styles.codeLine}>
          <span className={styles.gutter}>{i + 1}</span>
          {line.map(([cls, text], j) => (
            <span key={j} className={cx(...cls.split(' ').map((c) => styles[c]))}>
              {text}
            </span>
          ))}
        </div>
      ))}
    </pre>
  );
}

function SpaceScale() {
  return (
    <div className={styles.spaceGrid}>
      <div className={styles.spaceScale}>
        {Object.entries(tokens.space).map(([key, value]) => (
          <div key={key} className={styles.spaceRow}>
            <span className={styles.tokenName}>space-{key}</span>
            <span className={styles.spaceBar} style={{ width: `var(--space-${key})` }} />
            <span className={styles.tokenValue}>{value}</span>
          </div>
        ))}
      </div>
      <div className={styles.radii}>
        {Object.entries(tokens.radius).map(([key, value]) => (
          <div key={key} className={styles.radius}>
            <span className={styles.radiusBox} style={{ borderRadius: `var(--radius-${key})` }} />
            <span className={styles.tokenName}>{key}</span>
            <span className={styles.tokenValue}>{value}</span>
          </div>
        ))}
        <div className={styles.radius}>
          <span className={styles.elevated} />
          <span className={styles.tokenName}>elevation-overlay</span>
          <span className={styles.tokenValue}>overlays only</span>
        </div>
      </div>
    </div>
  );
}

function Landing() {
  const [run, setRun] = useState(0);
  return (
    <div className={styles.landingDemo}>
      <pre className={styles.code}>
        <div className={styles.codeLine}>
          <span className={styles.gutter}>41</span>
          <span className={styles.kw}>    public byte</span>
          <span className={styles.pu}>[] </span>
          <span className={cx(styles.me, styles.decl)}>decrypt</span>
          <span className={styles.pu}>(…) {'{'}</span>
        </div>
        <div key={run} className={cx(styles.codeLine, run > 0 && styles.landed)}>
          <span className={styles.gutter}>42</span>
          <span className={styles.kw}>        return </span>
          <span className={styles.ty}>Cipher</span>
          <span className={styles.pu}>.</span>
          <span className={styles.me}>getInstance</span>
          <span className={styles.pu}>(</span>
          <span className={styles.st}>&quot;AES/GCM/NoPadding&quot;</span>
          <span className={styles.pu}>);</span>
        </div>
        <div className={styles.codeLine}>
          <span className={styles.gutter}>43</span>
          <span className={styles.pu}>    {'}'}</span>
        </div>
      </pre>
      <div className={styles.row}>
        <Button
          onPress={() => {
            setRun((n) => n + 1);
          }}
        >
          Land on line 42
        </Button>
        <span className={styles.note}>
          {Object.entries(tokens.motion)
            .filter(([k]) => k.startsWith('duration-'))
            .map(([k, v]) => `${k.replace('duration-', '')} ${v}`)
            .join(', ')}
        </span>
      </div>
    </div>
  );
}

function ContrastTable() {
  const report = contrastReport(tokens);
  const failing = report.filter((r) => !r.ok).length;
  const color = (name: string) => {
    const [group, key] = name.includes('.') ? name.split('.') : ['color', name];
    return `var(--${group}-${key})`;
  };
  return (
    <div>
      <p className={styles.summary}>
        {report.length - failing} of {report.length} pairs pass
        {failing > 0 && <strong className={styles.fail}>: {failing} fail</strong>}
      </p>
      <div className={styles.contrast}>
        {report.map((r) => (
          <div key={`${r.fg}|${r.bg}`} className={styles.pair}>
            <span
              className={styles.pairChip}
              style={{ background: color(r.bg), color: color(r.fg) }}
            >
              Aa
            </span>
            <span className={styles.pairText}>
              <span className={styles.tokenName}>{r.fg}</span>
              <span className={styles.tokenValue}>on {r.bg}</span>
            </span>
            <span className={cx(styles.ratio, !r.ok && styles.fail)}>
              {r.ratio.toFixed(2)}:1
              <span className={styles.tokenValue}> ≥ {r.min}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener('change', onChange);
      return () => {
        query.removeEventListener('change', onChange);
      };
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
  );
}
