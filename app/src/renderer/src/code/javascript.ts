// JavaScript for the scripts of Frida (S5-05): Lezer's grammar, and how its lines are indented.
import {
  continuedIndent,
  delimitedIndent,
  flatIndent,
  indentNodeProp,
  LanguageSupport,
  LRLanguage,
  syntaxHighlighting,
} from '@codemirror/language';
import { tags as t, tagHighlighter } from '@lezer/highlight';
import { parser } from '@lezer/javascript';
import { grammar } from './grammar';

/** What `grammar`, made for Java, has no colour for. Exported for its test. */
export const scriptGrammar = tagHighlighter([
  { tag: t.function(t.propertyName), class: 'tok-method' },
  { tag: t.propertyName, class: 'tok-field' },
  { tag: t.className, class: 'tok-type' },
  { tag: t.number, class: 'tok-number' },
  { tag: [t.regexp, t.special(t.string)], class: 'tok-string' },
]);

const language = LRLanguage.define({
  name: 'javascript',
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        IfStatement: continuedIndent({ except: /^\s*({|else\b)/ }),
        TryStatement: continuedIndent({ except: /^\s*({|catch\b|finally\b)/ }),
        SwitchBody: (cx) => {
          const closed = /^\s*\}/.test(cx.textAfter);
          const isCase = /^\s*(case|default)\b/.test(cx.textAfter);
          return cx.baseIndent + (closed ? 0 : isCase ? 1 : 2) * cx.unit;
        },
        Block: delimitedIndent({ closing: '}' }),
        'TemplateString BlockComment': () => null,
        'Statement Property': continuedIndent({ except: /^\s*{/ }),
        'ObjectExpression ArrayExpression ArgList ParamList ClassBody ObjectPattern': (cx) =>
          cx.baseIndent + (/^\s*[\])}]/.test(cx.textAfter) ? 0 : cx.unit),
        Script: flatIndent,
      }),
    ],
  }),
  languageData: {
    closeBrackets: { brackets: ['(', '[', '{', "'", '"', '`'] },
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
    indentOnInput: /^\s*(?:case |default:|\{|\}|\]|\))$/,
  },
});

export const javascript = () =>
  new LanguageSupport(language, [
    syntaxHighlighting(grammar),
    syntaxHighlighting(scriptGrammar),
  ]);
