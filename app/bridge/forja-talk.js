// What Forja puts in each script to talk to it (S5-10): it runs what the user writes in the terminal,
// calls what the script exports, completes names, and says values as text. It goes in the first line
// of the script, given the name of its door: no key of `rpc.exports`, so it is never listed.
(function (door) {
  const MAX_TEXT = 200000;
  const MAX_DEPTH = 4;
  const MAX_ITEMS = 100;
  const MAX_NAMES = 200;
  const WIDE = 76;
  const NAME = /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u;

  // The script may change any of these for itself.
  const { evaluate } = Script;
  const { getOwnPropertyNames, getOwnPropertyDescriptor, getPrototypeOf, defineProperty } = Object;
  const quote = JSON.stringify;

  /** Something of a value that may refuse to be looked at. */
  const attempt = (look, otherwise) => {
    try {
      return look();
    } catch {
      return otherwise;
    }
  };

  /** How a value reads. `room`: what is left of the text in all. */
  function shown(value, depth, above, room) {
    if (room.left <= 0) return '…';
    const text = whatIs(value, depth, above, room);
    if (typeof text !== 'string') return '…';
    room.left -= text.length;
    return text;
  }

  function whatIs(value, depth, above, room) {
    if (typeof value === 'string') {
      return quote(value.length > room.left ? `${value.slice(0, room.left)}…` : value);
    }
    if (typeof value === 'bigint') return `${value}n`;
    if (Object.is(value, -0)) return '-0';
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return String(value);
    if (value instanceof NativePointer) return `ptr("${value}")`;
    // Of Java's bridge: a method, and a class or one of its objects, that say it themselves.
    if (typeof value === 'function' && attempt(() => Array.isArray(value.overloads), false)) {
      return attempt(() => value.overloads.map(signature).join('\n'), '[Java method]');
    }
    if (attempt(() => value.$className !== undefined, false)) return attempt(() => String(value), '[Java]');
    if (typeof value === 'function') return `[Function: ${attempt(() => String(value.name), '') || 'anonymous'}]`;
    if (value instanceof Error) return attempt(() => String(value.stack || value).trimEnd(), '[Error]');
    if (value instanceof ArrayBuffer) return attempt(() => bytes(value), '[ArrayBuffer]');
    if (value instanceof Date || value instanceof RegExp) return attempt(() => String(value), '[Object]');
    if (above.includes(value)) return '[Circular]';
    const inside = [...above, value];
    const next = (v) => shown(v, depth + 1, inside, room);
    const items = attempt(() => parts(value, next, depth, room), null);
    const { constructor } = attempt(() => getPrototypeOf(value) || {}, {});
    const name = attempt(() => (constructor && constructor !== Object && constructor !== Array ? String(constructor.name) : ''), '');
    // That of Java's arrays is of the inside of Frida.
    const plain = isIndexed(value) && !ArrayBuffer.isView(value);
    const before = name && !plain ? `${name} ` : '';
    const [open, close] = isIndexed(value) || value instanceof Set ? '[]' : '{}';
    if (items === null) return `${before}${open}…${close}`;
    if (items.length === 0) return `${before}${open}${close}`;
    const gap = open === '[' ? '' : ' ';
    const line = `${before}${open}${gap}${items.join(', ')}${gap}${close}`;
    if (line.length <= WIDE && !line.includes('\n')) return line;
    const more = '  '.repeat(depth + 1);
    if (open === '[' && items.every((i) => i.length <= 20 && !i.includes('\n'))) {
      return `${before}[\n${rows(items, WIDE - more.length).map((r) => more + r).join('\n')}\n${'  '.repeat(depth)}]`;
    }
    return `${before}${open}\n${items.map((i) => more + i).join(',\n')}\n${'  '.repeat(depth)}${close}`;
  }

  const typeName = (type) => type.className ?? type.name;
  const signature = (method) =>
    `${method.methodName}(${method.argumentTypes.map(typeName).join(', ')}): ${typeName(method.returnType)}`;

  /** Those that are gone through by their number, as the arrays of Java also are. */
  const isIndexed = (value) =>
    Array.isArray(value) ||
    ArrayBuffer.isView(value) ||
    attempt(() => {
      const names = getOwnPropertyNames(value);
      return names.length === value.length + 1 && names.at(-1) === 'length' && names[0] === '0';
    }, false);

  /** Short ones, as many as fit in each line. */
  function rows(items, wide) {
    const lines = [''];
    items.forEach((item, i) => {
      const piece = i < items.length - 1 ? `${item},` : item;
      const last = lines[lines.length - 1];
      if (last !== '' && last.length + piece.length >= wide) lines.push(piece);
      else lines[lines.length - 1] = last === '' ? piece : `${last} ${piece}`;
    });
    return lines;
  }

  const keysOf = (value) => getOwnPropertyNames(value).filter((key) => key !== door);

  function parts(given, next, depth, room) {
    const out = [];
    // Frida's own, as a module: all they have is worked out, and this is how they say it.
    const own = typeof given.toJSON === 'function' && getOwnPropertyNames(given).length === 0;
    const value = own ? Object(given.toJSON()) : given;
    const isList = isIndexed(value) || value instanceof Set || value instanceof Map;
    const all = isList ? value.length ?? value.size ?? value.byteLength : keysOf(value).length;
    if (depth >= MAX_DEPTH && all > 0) return ['…'];
    const full = () => out.length >= MAX_ITEMS || room.left <= 0;
    if (value instanceof Map) {
      for (const [k, v] of value) {
        if (full()) break;
        out.push(`${next(k)} => ${next(v)}`);
      }
    } else if (value instanceof Set) {
      for (const v of value) {
        if (full()) break;
        out.push(next(v));
      }
    } else if (isList) {
      for (let i = 0; i < all && !full(); i++) out.push(next(value[i]));
    } else {
      for (const key of keysOf(value)) {
        if (full()) break;
        const what = getOwnPropertyDescriptor(value, key);
        // To read one that is worked out is to run it.
        const said = !what || 'value' in what ? next(what ? what.value : value[key]) : '[Getter]';
        out.push(`${NAME.test(key) ? key : quote(key)}: ${said}`);
      }
    }
    if (out.length < all) out.push(`… ${all - out.length} more`);
    return out;
  }

  function bytes(buffer) {
    const { byteLength } = buffer;
    if (byteLength === 0) return '[0 bytes]';
    const some = hexdump(buffer, { length: Math.min(byteLength, 512), header: true });
    return `[${byteLength} bytes]\n${some}${byteLength > 512 ? '\n…' : ''}`;
  }

  /** What the terminal shows: its kind, for the colour, and its text. */
  function answer(value) {
    const text = shown(value, 0, [], { left: MAX_TEXT });
    return [value === null ? 'null' : typeof value, text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text];
  }

  /** Only read, not run. */
  const reads = (source, before = '') =>
    attempt(() => {
      new Function(`${before}${source}\n${before ? '}' : ''}`);
      return true;
    }, false);
  const inAsync = (source) => reads(source, 'return async () => {');

  /**
   * Whether it waits outside of any function, where JavaScript only lets a module do it. After
   * `await void` nothing can be read as a call to something named `await`.
   */
  function waits(source) {
    if (!/\bawait\b/.test(source)) return false;
    const marked = source.replace(/\bawait\b/g, 'await void');
    return !reads(marked) && inAsync(marked);
  }

  const DECLARATION = /^\s*(const|let|var)\s+([\p{ID_Start}$_][\p{ID_Continue}$]*)\s*=([^]*?);?\s*$/u;
  const run = (source) => evaluate('/forja-terminal.js', source);

  /** What the user writes. `{ a: 1 }` is a block for JavaScript, and an object for who writes it. */
  async function written(source) {
    if (!waits(source)) {
      const object = `(${source}\n)`;
      return run(/^\s*\{/.test(source) && reads(`return ${object}`) ? object : source);
    }
    const [, kind, name, given] = DECLARATION.exec(source) || [];
    const whole = kind ? given : source;
    if (!inAsync(`return (${whole}\n)`)) {
      throw new SyntaxError('await has to be in one expression, or in const x = await …');
    }
    const value = await run(`(async () => (${whole}\n))()`);
    if (!kind) return value;
    // The only way to declare it for the lines that follow is from the outside.
    defineProperty(globalThis, door, { value, configurable: true });
    try {
      return run(`${kind} ${name} = globalThis[${quote(door)}]`);
    } finally {
      delete globalThis[door];
    }
  }

  /** What went wrong, down to where the user's part ends. */
  function problem(e) {
    if (!attempt(() => e instanceof Error, false)) return `Thrown: ${answer(e)[1]}`;
    const text = attempt(() => String(e.message), '');
    const read = /^could not parse '\/forja-terminal\.js' line (\d+): ([^]*)$/.exec(text);
    if (read) return `SyntaxError: ${read[2]}${read[1] === '1' ? '' : ` (line ${read[1]})`}`;
    const said = `${attempt(() => String(e.name), 'Error')}: ${text}`;
    const frames = attempt(() => String(e.stack), '').split('\n').filter((l) => /^\s+at /.test(l));
    const end = frames.findIndex((l) => l.includes('/forja-talk.js') || l.includes('at evaluate (native)'));
    const theirs = (end < 0 ? frames : frames.slice(0, end)).filter(
      (l) => !l.includes('at <eval> (/forja-terminal.js') && !l.includes('(/frida/bridges/java.js'),
    );
    return [said, ...theirs].join('\n').slice(0, MAX_TEXT);
  }

  /** Always an answer: Frida never gives one for `throw null`. */
  async function tried(run) {
    try {
      return answer(await run());
    } catch (e) {
      return ['error', problem(e)];
    }
  }

  /**
   * The names that may go on: those of what is before the last dot, or all there are. Only names are
   * followed: nothing is called.
   */
  function names(path, start) {
    let from = globalThis;
    if (path.length > 0) {
      if (!path.every((name) => NAME.test(name))) return [];
      // By its name, as it may be a `const`, which is not in `globalThis`.
      from = attempt(() => evaluate('/forja-name.js', `(${path[0]})`), undefined);
      for (const name of path.slice(1)) {
        if (from === undefined || from === null) return [];
        const of = from;
        from = attempt(() => of[name], undefined);
      }
    }
    if (from === undefined || from === null) return [];
    const found = new Set();
    const add = (all) => {
      for (const name of all) {
        if (typeof name !== 'string' || !name.startsWith(start) || !NAME.test(name) || name === door) continue;
        // Not what is for the inside, until it is asked for.
        if (start !== '' || !(name.startsWith('_') || name === 'constructor')) found.add(name);
      }
    };
    // A class of Java, or an object of one: what it says it has.
    attempt(() => add(from.$ownMembers || []));
    for (let o = Object(from), n = 0; o && n < 50; o = attempt(() => getPrototypeOf(o), null), n++) {
      const all = o;
      // What everything has only gets in the way, until it is asked for.
      if (all === Object.prototype && start === '') break;
      attempt(() => add(getOwnPropertyNames(all)));
    }
    return [...found].sort().slice(0, MAX_NAMES);
  }

  const does = {
    run: (source) => tried(() => written(source)),
    call: (name, args) =>
      tried(() => {
        const { exports } = rpc;
        if (!Object.keys(exports).includes(name)) throw new Error(`There is no function ${name} now`);
        return exports[name](...args);
      }),
    names,
  };

  const open = (exports) => {
    defineProperty(exports, door, { value: (what, ...args) => does[what](...args), configurable: true });
    return exports;
  };
  let exports = open(rpc.exports);
  defineProperty(rpc, 'exports', {
    enumerable: true,
    get: () => exports,
    set: (given) => {
      // One that cannot be added to is copied.
      exports = attempt(() => open(given), null) || open({ ...given });
    },
  });
});
