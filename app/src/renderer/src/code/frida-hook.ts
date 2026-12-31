// "Copy as Frida hook" (S3-06, RF-44): the script for one method, from its raw signature.
import type { HookedMethod } from '@shared/project';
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

/**
 * How the script gets to the methods of that name. Frida keeps the properties with a "$" in front, and
 * `class`, for itself: a method called so is asked for by its other door, where Frida 17 has `$x` as
 * `_$x` and others may have it as it is.
 */
function namesake(method: MethodSignatureResult): string {
  if (method.isConstructor) return 'cls["$init"]';
  const find = (name: string) => `cls.$find(${literal(name)})`;
  if (method.name.startsWith('$')) return `(${find(`_${method.name}`)} || ${find(method.name)})(cls)`;
  return method.name === 'class' ? `${find('class')}(cls)` : `cls[${literal(method.name)}]`;
}

/** What Frida may call a type the dex file has erased: of `T extends View` it says Object. */
function generic(type: string): string | null {
  if (type.startsWith('[')) return /^\[[L[]/.test(type) ? '[Ljava.lang.Object;' : null;
  return PRIMITIVES.has(type) ? null : 'java.lang.Object';
}

const PRIMITIVES: ReadonlySet<string> = new Set([
  'boolean', 'byte', 'char', 'short', 'int', 'long', 'float', 'double', 'void',
]);

/** Each type with the names Frida may give it, the right one first. */
const typesOf = (types: readonly string[]) =>
  types.map((type) => `[${[...new Set([type, generic(type) ?? type])].map(literal).join(', ')}]`).join(', ');

export function fridaHook(method: HookedMethod): string {
  const name = method.isConstructor ? '$init' : method.name;
  const full = `${method.className}.${name}`;
  const label = literal(full);
  const args = method.params.map((_, i) => `a${String(i)}`);
  const call = `method.call(${['this', ...args].join(', ')})`;
  const returns = !method.isConstructor && method.returns !== 'void';
  // `.overload` compares the parameters by name: not enough when another method takes the same, nor in
  // a constructor whose types Frida may name otherwise.
  const search = method.isConstructor ? method.isGeneric : method.sameParams;
  const types = typesOf(method.isConstructor ? method.params : [...method.params, method.returns]);
  const pick = search
    ? [
        '  // .overload is not enough for this one: found by its types, the names Frida may give them after.',
        `  const types = [${types}];`,
        `  const all = ${namesake(method)}.overloads;`,
        '  const fits = function (names) {',
        '    return all.filter(function (m) {',
        `      const own = m.argumentTypes${method.isConstructor ? '' : '.concat([m.returnType])'};`,
        '      return own.length === types.length && own.every(function (type, i) {',
        '        return types[i].slice(0, names).includes(type.className);',
        '      });',
        '    });',
        '  };',
        '  const methods = fits(1).length > 0 ? fits(1) : fits(2);',
        `  if (methods.length === 0) throw new Error(${label} + ": Frida finds no method with these types");`,
        `  if (methods.length > 1) console.log(${label} + ": Frida cannot tell " + methods.length + " of them apart, all are hooked");`,
        '  methods.forEach(hook);',
      ]
    : [`  hook(${namesake(method)}.overload(${method.params.map(literal).join(', ')}));`];
  const body = returns
    ? [
        `      const result = ${call};`,
        `      console.log(${literal(`${full} returned`)}, show(result));`,
        '      return result;',
      ]
    : [`      ${call};`];
  return [
    `// ${inComment(full)}(${method.params.map(inComment).join(', ')}): ${inComment(method.returns)}`,
    '// Made by Forja. Use it only on apps you are allowed to test.',
    ...(method.process === null
      ? []
      : [
          `// It runs in another process of the app, ${inComment(method.process)}: attach to that one.`,
          '// In a patched APK it only works if it was patched with "Keep the app in one process".',
        ]),
    '// It says nothing until the app calls it: if it did before this was loaded, load it from the start.',
    'Java.perform(function () {',
    `  const cls = Java.use(${literal(method.className)});`,
    ...pick,
    '',
    '  function hook(method) {',
    `    method.implementation = function (${args.join(', ')}) {`,
    `      console.log(${[label, ...args.map((a) => `show(${a})`)].join(', ')});`,
    ...body,
    '    };',
    '  }',
    '',
    '  // Runs the toString() of the app: if it fails, the app must not notice.',
    '  function show(value) {',
    '    if (value === null || value === undefined) return String(value);',
    '    try {',
    '      if (typeof value !== "object") return String(value);',
    '      if (typeof value.length !== "number") {',
    '        // As an Object: what Frida has as an interface (a List) has no toString().',
    '        return String(value.$className ? Java.cast(value, Java.use("java.lang.Object")) : value);',
    '      }',
    '      const items = [];',
    `      for (let i = 0; i < value.length && i < ${String(MAX_LOGGED_ITEMS)}; i++) items.push(show(value[i]));`,
    `      const more = value.length > ${String(MAX_LOGGED_ITEMS)} ? ", ..." : "";`,
    '      return "[" + items.join(", ") + more + "] (" + value.length + " items)";',
    '    } catch (e) {',
    '      return "<" + value.$className + ": its toString() failed>";',
    '    }',
    '  }',
    '});',
    '',
  ].join('\n');
}
