import type { HookedMethod } from '@shared/project';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { fridaHook } from './frida-hook';

const signature = (over: Partial<HookedMethod> = {}): HookedMethod => ({
  methodId: 'Lcom/a/B$C;->decrypt(Ljava/lang/String;[B)Ljava/lang/String;',
  className: 'com.a.B$C',
  name: 'decrypt',
  params: ['java.lang.String', '[B'],
  returns: 'java.lang.String',
  isStatic: false,
  isAbstract: false,
  isNative: false,
  isConstructor: false,
  isStaticInit: false,
  isGeneric: false,
  hiddenParams: false,
  overloads: 1,
  sameParams: false,
  process: null,
  ...over,
});

/** A method as Frida says it: the types of its parameters and what it returns. */
interface Overload {
  readonly types: readonly string[];
  readonly returns: string;
}

type Implementation = (this: unknown, ...args: unknown[]) => unknown;

/**
 * The script run against a fake `Java`, in a context of its own with nothing else: what it uses,
 * which methods it hooks, and what calling the hook does. As Frida's own (class-factory.js), it keeps
 * for itself the names with a "$" in front and `class`, and `.overload` only takes the exact types.
 * The class has the methods `kept`, as Frida keeps their names: `$x` is `_$x`.
 */
function run(script: string, overloads: readonly Overload[], kept: readonly string[] = []) {
  const logs: unknown[][] = [];
  const used: string[] = [];
  const asked: string[] = [];
  const calls: { self: unknown; args: unknown[] }[] = [];
  const hooked = new Map<number, Implementation>();
  let result: unknown = 'out';
  const all = overloads.map(({ types, returns }, i) => ({
    returnType: { className: returns },
    argumentTypes: types.map((className) => ({ className })),
    call(self: unknown, ...args: unknown[]) {
      calls.push({ self, args });
      return result;
    },
    set implementation(f: Implementation) {
      hooked.set(i, f);
    },
  }));
  const dispatcher = (name: string) => {
    asked.push(name);
    return {
      overloads: all,
      overload: (...types: string[]) => {
        const found = all.find((m) => String(m.argumentTypes.map((t) => t.className)) === String(types));
        if (!found) throw new Error('specified argument types do not match any of');
        return found;
      },
    };
  };
  const own: Record<string, unknown> = {
    $find: (name: string) => (kept.includes(name) ? () => dispatcher(name) : null),
    class: 'the java.lang.Class',
    get $init() {
      return dispatcher('$init');
    },
  };
  const cls = new Proxy(own, {
    get: (target, name: string) =>
      name.startsWith('$') || name === 'class' ? target[name] : dispatcher(name),
  });
  const globals: Record<string, unknown> = {
    Java: {
      perform: (f: () => void) => {
        f();
      },
      use: (name: string) => {
        if (name === 'java.lang.Object') return name;
        used.push(name);
        return cls;
      },
      // As an Object, a wrapper has the toString() of the app: here, `text`.
      cast: (value: { text?: string }, as: unknown) =>
        as === 'java.lang.Object' && value.text !== undefined ? value.text : value,
    },
    console: { log: (...line: unknown[]) => logs.push(line) },
  };
  const before = Object.keys(globals);
  runInNewContext(script, globals);
  return {
    used,
    /** The names it asked the class for. */
    asked: [...new Set(asked)],
    /** Which overloads it hooked, by their place. */
    hooked: [...hooked.keys()],
    calls,
    logs,
    /** What the script left in the global object. */
    added: Object.keys(globals).filter((k) => !before.includes(k)),
    invoke(self: unknown, args: unknown[], returns: unknown = 'out') {
      result = returns;
      return [...hooked.values()][0]?.apply(self, args);
    },
  };
}

const DECRYPT: Overload = { types: ['java.lang.String', '[B'], returns: 'java.lang.String' };

const SHOW = `
  // Runs the toString() of the app: if it fails, the app must not notice.
  function show(value) {
    if (value === null || value === undefined) return String(value);
    try {
      if (typeof value !== "object") return String(value);
      if (typeof value.length !== "number") {
        // As an Object: what Frida has as an interface (a List) has no toString().
        return String(value.$className ? Java.cast(value, Java.use("java.lang.Object")) : value);
      }
      const items = [];
      for (let i = 0; i < value.length && i < 64; i++) items.push(show(value[i]));
      const more = value.length > 64 ? ", ..." : "";
      return "[" + items.join(", ") + more + "] (" + value.length + " items)";
    } catch (e) {
      return "<" + value.$className + ": its toString() failed>";
    }
  }
});
`;
const WARNING =
  '// Made by Forja. Use it only on apps you are allowed to test.\n' +
  '// It says nothing until the app calls it: if it did before this was loaded, load it from the start.\n';

describe('the Frida hook of a method', () => {
  it('says that the class runs in another process, and nothing of it if it does not', () => {
    expect(fridaHook(signature())).not.toContain('process');
    const made = fridaHook(signature({ process: 'com.a:x\nalert(1)//\u202e' }));
    expect(made.split('\n')[2]).toBe(
      '// It runs in another process of the app, com.a:x\\nalert(1)//\\u202e: attach to that one.',
    );
  });

  it('writes a method, a constructor and a void one as expected', () => {
    expect(fridaHook(signature())).toBe(
      `// com.a.B$C.decrypt(java.lang.String, [B): java.lang.String
${WARNING}Java.perform(function () {
  const cls = Java.use("com.a.B$C");
  hook(cls["decrypt"].overload("java.lang.String", "[B"));

  function hook(method) {
    method.implementation = function (a0, a1) {
      console.log("com.a.B$C.decrypt", show(a0), show(a1));
      const result = method.call(this, a0, a1);
      console.log("com.a.B$C.decrypt returned", show(result));
      return result;
    };
  }
${SHOW}`,
    );
    expect(
      fridaHook(signature({ name: '<init>', isConstructor: true, params: ['int'], returns: 'void' })),
    ).toBe(
      `// com.a.B$C.$init(int): void
${WARNING}Java.perform(function () {
  const cls = Java.use("com.a.B$C");
  hook(cls["$init"].overload("int"));

  function hook(method) {
    method.implementation = function (a0) {
      console.log("com.a.B$C.$init", show(a0));
      method.call(this, a0);
    };
  }
${SHOW}`,
    );
    expect(fridaHook(signature({ name: 'wipe', params: [], returns: 'void', isStatic: true }))).toBe(
      `// com.a.B$C.wipe(): void
${WARNING}Java.perform(function () {
  const cls = Java.use("com.a.B$C");
  hook(cls["wipe"].overload());

  function hook(method) {
    method.implementation = function () {
      console.log("com.a.B$C.wipe");
      method.call(this);
    };
  }
${SHOW}`,
    );
  });

  it('hooks the overload asked for, forwards the arguments, returns the result and logs', () => {
    const hook = run(fridaHook(signature()), [{ types: ['int'], returns: 'void' }, DECRYPT]);
    expect(hook.used).toEqual(['com.a.B$C']);
    expect(hook.asked).toEqual(['decrypt']);
    expect(hook.hooked).toEqual([1]);
    const self = {};
    expect(hook.invoke(self, ['key', [1, 2]], 'plain')).toBe('plain');
    expect(hook.calls).toEqual([{ self, args: ['key', [1, 2]] }]);
    expect(hook.logs).toEqual([
      ['com.a.B$C.decrypt', 'key', '[1, 2] (2 items)'],
      ['com.a.B$C.decrypt returned', 'plain'],
    ]);
  });

  it('logs null and no more than 64 items of an array', () => {
    const hook = run(fridaHook(signature()), [DECRYPT]);
    hook.invoke(null, [null, Array.from({ length: 70 }, (_, i) => i)], null);
    expect(hook.logs[0]?.[1]).toBe('null');
    expect(hook.logs[0]?.[2]).toMatch(/^\[0, 1, .*, 63, \.\.\.\] \(70 items\)$/);
    expect(hook.logs[1]?.[1]).toBe('null');
  });

  it('logs no result of a constructor or a void method', () => {
    for (const over of [{ name: '<init>', isConstructor: true }, { returns: 'void' }]) {
      const hook = run(fridaHook(signature({ params: [], ...over })), [{ types: [], returns: 'void' }]);
      hook.invoke({}, []);
      expect(hook.calls).toHaveLength(1);
      expect(hook.logs).toHaveLength(1);
    }
  });

  it('picks by the return type when the parameters do not tell two apart', () => {
    const script = fridaHook(signature({ sameParams: true, overloads: 2 }));
    const hook = run(script, [{ ...DECRYPT, returns: 'java.lang.Object' }, DECRYPT]);
    expect(hook.hooked).toEqual([1]);
    expect(hook.invoke({}, ['k', []], 'r')).toBe('r');
    expect(hook.logs).toHaveLength(2);
  });

  it('hooks each one it may be when Frida cannot tell a generic one from its bridge', () => {
    // <T extends View> T find(int), and the bridge Object find(int): Frida says Object of both.
    const find = { types: ['int'], returns: 'java.lang.Object' };
    for (const returns of ['android.view.View', 'java.lang.Object']) {
      const script = fridaHook(signature({ name: 'find', params: ['int'], returns, sameParams: true }));
      const hook = run(script, [find, { types: ['long'], returns: 'java.lang.Object' }, find]);
      expect(hook.hooked).toEqual([0, 2]);
      expect(hook.logs).toEqual([
        ['com.a.B$C.find: Frida cannot tell 2 of them apart, all are hooked'],
      ]);
    }
    expect(() =>
      run(fridaHook(signature({ sameParams: true })), [{ types: ['int'], returns: 'void' }]),
    ).toThrow('com.a.B$C.decrypt: Frida finds no method with these types');
  });

  it('finds a constructor whose types Frida names otherwise', () => {
    // <T extends Number> Box(T), Box(T[]) and Box(Integer).
    const all = [['java.lang.Object'], ['[Ljava.lang.Object;'], ['java.lang.Integer']].map(
      (types) => ({ types, returns: 'void' }),
    );
    const box = (type: string) =>
      run(
        fridaHook(
          signature({ name: '<init>', isConstructor: true, isGeneric: true, params: [type], returns: 'void' }),
        ),
        all,
      ).hooked;
    expect(box('java.lang.Number')).toEqual([0]);
    expect(box('[Ljava.lang.Number;')).toEqual([1]);
    expect(box('java.lang.Integer')).toEqual([2]);
    expect(() => box('int')).toThrow('Frida finds no method');
    expect(() => box('[I')).toThrow('Frida finds no method');
  });

  it.each([
    ['$values', '_$values'],
    ['$r8$lambda$x', '_$r8$lambda$x'],
    ['$init', '_$init'],
    ['class', 'class'],
    // A Frida that keeps it as it is.
    ['$values', '$values'],
  ])('reaches a method called %s, which Frida keeps as %s', (name, kept) => {
    for (const sameParams of [false, true]) {
      const hook = run(fridaHook(signature({ name, sameParams })), [DECRYPT], [kept]);
      expect(hook.asked).toEqual([kept]);
      expect(hook.hooked).toEqual([0]);
    }
  });

  it('logs what the app says of an argument Frida has as an interface', () => {
    const hook = run(fridaHook(signature()), [DECRYPT]);
    hook.invoke({}, [{ $className: 'java.util.List', text: '[a, b]' }, { valueOf: 1, toString: () => '7' }]);
    expect(hook.logs[0]).toEqual(['com.a.B$C.decrypt', '[a, b]', '7']);
  });

  it('calls the method though the toString() of an argument fails', () => {
    const hook = run(fridaHook(signature()), [DECRYPT]);
    const broken = {
      $className: 'com.a.Half',
      toString() {
        throw new Error('java.lang.NullPointerException');
      },
    };
    expect(hook.invoke({}, [broken, [broken, 1]], broken)).toBe(broken);
    expect(hook.calls).toHaveLength(1);
    expect(hook.logs).toEqual([
      [
        'com.a.B$C.decrypt',
        '<com.a.Half: its toString() failed>',
        '[<com.a.Half: its toString() failed>, 1] (2 items)',
      ],
      ['com.a.B$C.decrypt returned', '<com.a.Half: its toString() failed>'],
    ]);
  });

  it.each([
    ['a quote', 'a"); Java.use("x'],
    ['a backslash', 'a\\'],
    ['a line break', 'a\nJava.use("x");'],
    ['a carriage return', 'a\rJava.use("x");'],
    ['U+2028', 'a\u2028Java.use("x");'],
    ['the end of a comment', 'a*/Java.use("x");/*'],
    ['a template', 'a${Java.use("x")}`'],
    ['the end of a script tag', 'a</script>'],
    ['bidi and look-alikes', 'a\u202egnp.\u0430'],
    ['a surrogate pair and a lone one', 'a\u{1d44e}\udc00'],
    ['__proto__', '__proto__'],
  ])('is only that method for a name with %s', (_, odd) => {
    const given = { className: odd, name: odd, params: [odd], returns: odd };
    const searched = fridaHook(signature({ ...given, sameParams: true }));
    expect(run(searched, [{ types: [odd], returns: odd }]).hooked).toEqual([0]);
    const script = fridaHook(signature(given));
    for (const text of [script, searched]) {
      expect(text).toMatch(/^[\n\x20-\x7e]*$/);
      expect(text).not.toContain('</');
    }
    // Comments aside, the names are only inside strings: the header is still one line.
    expect(`${script.split('\n').slice(1, 3).join('\n')}\n`).toBe(WARNING);
    const hook = run(script, [{ types: [odd], returns: odd }]);
    expect(hook.used).toEqual([odd]);
    expect(hook.asked).toEqual([odd]);
    expect(hook.hooked).toEqual([0]);
    expect(hook.added).toEqual([]);
    hook.invoke({}, ['v']);
    expect(hook.used).toEqual([odd]);
    expect(hook.logs[0]).toEqual([`${odd}.${odd}`, 'v']);
  });
});
