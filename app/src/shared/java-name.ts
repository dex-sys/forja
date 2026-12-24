// Whether a text is a name Java code can use for a renamed symbol (S3-01). The window and the main
// process check it before asking; the engine (Renames, OddNamesPass) has the last word.

import { MAX_RENAME_NAME } from './protocol';

export type NameProblem = 'empty' | 'notAnIdentifier' | 'reservedWord' | 'tooLong';

/** As the engine takes them: letters and digits of any script, `_` and `$`. */
const IDENTIFIER = /^[\p{L}_$][\p{L}\p{Nd}_$]*$/u;

/**
 * What the engine refuses of those: right-to-left scripts and neutral marks that reorder the code
 * around them, characters that draw nothing, and the Hangul fillers, letters that look blank.
 */
const UNREADABLE =
  /[\p{Default_Ignorable_Code_Point}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}\p{Script=Phoenician}\p{Script=Imperial_Aramaic}\p{Script=Old_South_Arabian}\p{Script=Avestan}\p{Script=Kharoshthi}\u02b9\u02ba\u02c6-\u02cf\u02ec\u0374\u115f\u1160\u3164\uffa0]/u;

const RESERVED: ReadonlySet<string> = new Set(
  (
    '_ abstract assert boolean break byte case catch char class const continue default do double ' +
    'else enum extends false final finally float for goto if implements import instanceof int ' +
    'interface long native new null package private protected public return short static ' +
    'strictfp super switch synchronized this throw throws transient true try void volatile while'
  ).split(' '),
);
/** Java takes these as names of members and variables, but not of classes. */
const NOT_CLASS_NAMES: ReadonlySet<string> = new Set(['var', 'yield', 'record', 'sealed', 'permits']);

export function nameProblem(text: string, ofClass = false): NameProblem | null {
  if (text === '') return 'empty';
  if (text.length > MAX_RENAME_NAME) return 'tooLong';
  if (!IDENTIFIER.test(text) || UNREADABLE.test(text)) return 'notAnIdentifier';
  return RESERVED.has(text) || (ofClass && NOT_CLASS_NAMES.has(text)) ? 'reservedWord' : null;
}
