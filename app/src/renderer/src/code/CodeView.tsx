import { EditorView } from '@codemirror/view';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { cx } from '../ui/cx';
import { useHandOffFocus } from '../ui/useHandOffFocus';
import { codeState, type CodeActions, type CodeDocument } from './code-editor';
import { declarationOf, type Definition, type UsageTarget } from './code-model';
import { CodeMenu, type CodeMenuState } from './CodeMenu';
import styles from './CodeView.module.css';

export interface CodeViewHandle {
  focus(): void;
}

interface CodeViewProps {
  readonly doc: CodeDocument;
  /** Where to put the caret and scroll to (a declaration); the top if null. */
  readonly reveal: { readonly from: number } | null;
  /** Go to a definition that is not in this code: its class has to open (S2-02). */
  readonly onDefinition: (definition: Definition) => void;
  /** Find the usages of a symbol (S2-04). */
  readonly onFindUsages: (target: UsageTarget) => void;
  readonly ref?: Ref<CodeViewHandle>;
}

/**
 * The read-only Java view (CodeMirror 6). This is the one frontier between React and the
 * editor (ADR-0002): React hands it a document, the editor owns everything inside.
 */
export function CodeView({ doc, reveal, onDefinition, onFindUsages, ref }: CodeViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [menu, setMenu] = useState<
    | (CodeMenuState & {
        readonly definition: Definition | null;
        readonly usages: UsageTarget | null;
      })
    | null
  >(null);

  useEffect(() => {
    if (!host.current) return;
    // In a shadow root, CodeMirror's styles go in constructed style sheets, which the CSP
    // (style-src 'self') allows; on the document it would add <style> elements, which it blocks.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const created = new EditorView({ parent: root, root });
    // A click on the line numbers focuses CodeMirror's scroller, where its keys do not run (Esc
    // would skip the search and the selection): the focus goes on to the text.
    created.scrollDOM.addEventListener('focus', () => {
      created.focus();
    });
    view.current = created;
    return () => {
      created.destroy();
      view.current = null;
    };
  }, []);

  useHandOffFocus(host);

  // The editor's state lives as long as its document; what it calls must be the latest.
  const latest = useRef({ doc, onDefinition, onFindUsages });
  useLayoutEffect(() => {
    latest.current = { doc, onDefinition, onFindUsages };
  });
  const actions = useRef<CodeActions>({
    goToDefinition: (definition) => {
      // Declared in this code (a local, a member of this class or of one inside it): the caret
      // goes there at once. Anything else opens its class.
      const current = view.current;
      const decl = declarationOf(latest.current.doc.annotations, definition.nodeId);
      if (current && decl) {
        current.dispatch({
          selection: { anchor: decl.from },
          effects: EditorView.scrollIntoView(decl.from, { y: 'center' }),
        });
        current.focus();
      } else if (definition.classId !== null) {
        latest.current.onDefinition(definition);
      }
    },
    findUsages: (target) => {
      latest.current.onFindUsages(target);
    },
    openMenu: ({ definition, usages, canCopy, x, y }) => {
      const box = frame.current?.getBoundingClientRect();
      if (!box) return;
      setMenu({
        x: x - box.left,
        y: y - box.top,
        definition,
        usages,
        canGoToDefinition: definition !== null,
        canFindUsages: usages !== null,
        canCopy,
      });
    },
  });

  useEffect(() => {
    const current = view.current;
    if (!current) return;
    // A panel the new state closes (the search, say) would take the focus with it.
    const hadFocus = host.current?.contains(document.activeElement) === true;
    setMenu(null);
    current.setState(codeState(doc, actions.current));
    const at = reveal?.from ?? 0;
    current.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: reveal ? 'center' : 'start' }),
    });
    if (hadFocus && !current.hasFocus) current.focus();
  }, [doc, reveal]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        view.current?.focus();
      },
    }),
    [],
  );

  return (
    <div ref={frame} className={cx(styles.frame)}>
      <div ref={host} className={cx(styles.host)} />
      {menu && (
        <CodeMenu
          menu={menu}
          onClose={() => {
            setMenu(null);
            // React Aria gives the focus back to what had it, but the editor is in a shadow
            // root, out of its reach: Esc would leave it nowhere. Unless a click outside put
            // it somewhere on purpose, it goes back to the code.
            setTimeout(() => {
              const at = document.activeElement;
              if (!at || at === document.body || at === host.current) view.current?.focus();
            }, 0);
          }}
          onGoToDefinition={() => {
            setMenu(null);
            // Once the menu, which holds the focus while it is open, has gone: a jump within
            // this code focuses the editor, and the menu going away must not take it back.
            const { definition } = menu;
            if (definition) {
              setTimeout(() => {
                actions.current.goToDefinition(definition);
              }, 0);
            }
          }}
          onFindUsages={() => {
            setMenu(null);
            const { usages } = menu;
            if (usages) {
              setTimeout(() => {
                actions.current.findUsages(usages);
              }, 0);
            }
          }}
          onCopy={() => {
            setMenu(null);
            // The editor copies its own selection (its copy handler), so it has to hold the
            // focus when the browser copies: once the menu, which keeps the focus while it is
            // open, has gone. The Clipboard API is no way round: the session denies every
            // permission (S1-07), clipboard writes included.
            setTimeout(() => {
              view.current?.focus();
              // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
              document.execCommand('copy');
            }, 0);
          }}
        />
      )}
    </div>
  );
}
