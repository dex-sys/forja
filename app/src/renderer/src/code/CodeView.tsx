import { EditorView } from '@codemirror/view';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { cx } from '../ui/cx';
import { codeState, type CodeDocument } from './code-editor';
import styles from './CodeView.module.css';

export interface CodeViewHandle {
  focus(): void;
}

interface CodeViewProps {
  readonly doc: CodeDocument;
  /** Where to put the caret and scroll to (an inner class's declaration); the top if null. */
  readonly reveal: { readonly from: number } | null;
  readonly ref?: Ref<CodeViewHandle>;
}

/**
 * The read-only Java view (CodeMirror 6). This is the one frontier between React and the
 * editor (ADR-0002): React hands it a document, the editor owns everything inside.
 */
export function CodeView({ doc, reveal, ref }: CodeViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);

  useEffect(() => {
    if (!host.current) return;
    // In a shadow root, CodeMirror's styles go in constructed style sheets, which the CSP
    // (style-src 'self') allows; on the document it would add <style> elements, which it blocks.
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    const created = new EditorView({ parent: root, root });
    view.current = created;
    return () => {
      created.destroy();
      view.current = null;
    };
  }, []);

  // Going away with the focus, the editor hands it to the closest focusable container (the code
  // pane) instead of dropping it to <body>. A layout cleanup runs before React removes the DOM.
  useLayoutEffect(() => {
    const element = host.current;
    return () => {
      if (element?.contains(document.activeElement)) {
        element.parentElement?.closest<HTMLElement>('[tabindex]')?.focus();
      }
    };
  }, []);

  useEffect(() => {
    const current = view.current;
    if (!current) return;
    // A panel the new state closes (the search, say) would take the focus with it.
    const hadFocus = host.current?.contains(document.activeElement) === true;
    current.setState(codeState(doc));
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

  return <div ref={host} className={cx(styles.host)} />;
}
