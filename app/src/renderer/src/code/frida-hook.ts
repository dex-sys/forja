// "Copy as Frida hook" (S3-06, RF-44): the script for one method, from its raw signature.
import type { MethodSignatureResult } from '@shared/protocol';

/** Array items a hook logs before it says how many there are. */
const MAX_LOGGED_ITEMS = 64;

/**
 * A name of the APK as a JavaScript string literal of printable ASCII: nothing in it ends the
 * literal or the line, hides in it or reorders it. The APK is hostile: every name goes through here.
 */
function literal(text: string): string {
  return JSON.stringify(text)
    .replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .replace(/<\//g, '<\\/');
}

/** The same without its quotes, for the comment. */
const inComment = (text: string) => literal(text).slice(1, -1);

export function fridaHook(method: MethodSignatureResult): string {
  const name = method.isConstructor ? '$init' : method.name;
  const full = `${method.className}.${name}`;
  const label = literal(full);
  const args = method.params.map((_, i) => `a${String(i)}`);
  const call = `method.call(${['this', ...args].join(', ')})`;
  const returns = !method.isConstructor && method.returns !== 'void';
  const pick = method.sameParams
    ? [
        `  // Another ${inComment(name)} takes the same and returns something else: .overload cannot tell them apart.`,
        `  const method = cls[${literal(name)}].overloads.find(function (m) {`,
        '    const takes = m.argumentTypes.map(function (type) { return type.className; });',
        `    return String(takes) === ${literal(method.params.join())} && m.returnType.className === ${literal(method.returns)};`,
        '  });',
      ]
    : [`  const method = cls[${literal(name)}].overload(${method.params.map(literal).join(', ')});`];
  const body = returns
    ? [
        `    const result = ${call};`,
        `    console.log(${literal(`${full} returned`)}, show(result));`,
        '    return result;',
      ]
    : [`    ${call};`];
  return [
    `// ${inComment(full)}(${method.params.map(inComment).join(', ')}): ${inComment(method.returns)}`,
    '// Made by Forja. Use it only on apps you are allowed to test.',
    'Java.perform(function () {',
    `  const cls = Java.use(${literal(method.className)});`,
    ...pick,
    `  method.implementation = function (${args.join(', ')}) {`,
    `    console.log(${[label, ...args.map((a) => `show(${a})`)].join(', ')});`,
    ...body,
    '  };',
    '',
    '  function show(value) {',
    '    if (value === null || value === undefined) return String(value);',
    '    if (typeof value !== "object" || typeof value.length !== "number") return String(value);',
    '    const items = [];',
    `    for (let i = 0; i < value.length && i < ${String(MAX_LOGGED_ITEMS)}; i++) items.push(show(value[i]));`,
    `    const more = value.length > ${String(MAX_LOGGED_ITEMS)} ? ", ..." : "";`,
    '    return "[" + items.join(", ") + more + "] (" + value.length + " items)";',
    '  }',
    '});',
    '',
  ].join('\n');
}
