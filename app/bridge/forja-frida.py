"""The bridge between Forja and the Frida of this computer (ADR-0008).

Forja runs it with the Python that has Frida. One JSON object per line: requests come through stdin
and answers and events go out through stdout; stderr is a log. It ends when stdin closes.

    -> {"id": 1, "method": "attach", "params": {...}}
    <- {"id": 1, "result": {...}}     or     {"id": 1, "error": {"code": "...", "message": "..."}}
    <- {"event": "message", "params": {...}}

What a script sends is hostile (RNF-18): it is cut to a size, and dropped, saying how much, when it
comes faster than Forja reads it.
"""

import base64
import collections
import contextlib
import json
import os
import queue
import re
import signal
import sys
import threading
import time
from pathlib import Path

try:
    import frida
except Exception as e:  # also a Frida that is there and does not load
    frida = None
    IMPORT_PROBLEM = f"{type(e).__name__}: {e}"

# What one message may carry (ADR-0008), its binary part, and what waits to be read by Forja.
MAX_TEXT = 1_000_000
MAX_DATA = 64 * 1024
MAX_WAITING = 20_000
MAX_WAITING_BYTES = 32 * 1024 * 1024
MAX_REQUEST = 64 * 1024 * 1024
# Names and identifiers, and how many: they come from the device.
MAX_NAME = 300
MAX_LIST = 10_000
# Of a server out of its `.xz`.
MAX_UNPACKED = 500_000_000
# How many to choose from when completing.
MAX_NAMES = 200
# Of this process. What an app says waits inside Frida until it is taken here, with no end to it: over
# this, the apps are left (#240).
MAX_MEMORY = 1024 * 1024 * 1024
# How long an app waits to be opened while the one before is opened, joined, or closed if it was
# given up. Frida may never end opening one (ADR-0008): after this it is opened all the same.
TURN_SECONDS = 3
# How often to see that the server is still there while it waits for a process to begin.
GATE_SECONDS = 2
# How long an app that was stopped goes on before it is left.
FIRST_STEPS = 0.3
# How long leaving the apps in order may take when Forja ends: it waits a little more.
LEAVE_SECONDS = 2 + FIRST_STEPS
# How long to look for a device that is connected.
FIND_SECONDS = 1.5
# How long a script may take to answer before it is taken for one in an endless loop.
PATIENCE_SECONDS = 1
# How many times what does not let an app be left is cut short.
LEAVE_TRIES = 3


class Refused(Exception):
    """An answer that is an error, with its code."""

    def __init__(self, code, message, line=None):
        super().__init__(message)
        self.code = code
        self.line = line


CODES = {
    "ServerNotRunningError": "server-not-running",
    "ExecutableNotFoundError": "app-not-found",
    "ExecutableNotSupportedError": "not-supported",
    "ProcessNotFoundError": "process-not-found",
    "ProcessNotRespondingError": "not-responding",
    "InvalidArgumentError": "invalid-argument",
    "InvalidOperationError": "invalid-operation",
    "PermissionDeniedError": "permission-denied",
    "AddressInUseError": "address-in-use",
    "TimedOutError": "timed-out",
    "NotSupportedError": "not-supported",
    "ProtocolError": "protocol",
    "TransportError": "transport",
    "OperationCancelledError": "cancelled",
}


def cut(value, limit=MAX_TEXT):
    """The text, and whether something was left out."""
    text = value if isinstance(value, str) else str(value)
    return text[:limit], len(text) > limit


def name_of(value):
    return cut(value, MAX_NAME)[0]


class Output:
    """Writes in its own thread: a script that floods never makes Frida, nor an answer, wait."""

    def __init__(self, stream):
        self._stream = stream
        self._waiting = collections.deque()
        self._bytes = 0
        self._dropped = 0
        self._ready = threading.Condition()
        threading.Thread(target=self._run, daemon=True).start()

    def answer(self, message):
        self._put(message, True)

    def event(self, name, params, may_drop=False):
        self._put({"event": name, "params": params}, not may_drop)

    def _put(self, message, always):
        # ASCII only: half a surrogate pair, which a script can send, has no UTF-8.
        line = json.dumps(message, separators=(",", ":")).encode("ascii") + b"\n"
        with self._ready:
            full = len(self._waiting) >= MAX_WAITING or self._bytes + len(line) > MAX_WAITING_BYTES
            if full and not always:
                self._dropped += 1
                return
            if self._dropped:
                line = self._said_dropped() + line  # where they are missing
            self._waiting.append(line)
            self._bytes += len(line)
            self._ready.notify()

    def _said_dropped(self):
        said = {"event": "dropped", "params": {"count": self._dropped}}
        self._dropped = 0
        return json.dumps(said, separators=(",", ":")).encode("ascii") + b"\n"

    def _run(self):
        gone = False
        while True:
            with self._ready:
                while not self._waiting:
                    self._ready.wait()
                line = self._waiting.popleft()
                self._bytes -= len(line)
                if self._dropped and not self._waiting:
                    line += self._said_dropped()  # nothing else may come to say it
            if gone:
                continue
            try:
                self._stream.write(line)
                self._stream.flush()
            except (OSError, ValueError):
                gone = True  # Forja is not there: stdin has ended too, and that leaves the apps


def java_bridge():
    """`Java`, which Frida no longer includes since 17: it comes with frida-tools."""
    try:
        import importlib.util

        spec = importlib.util.find_spec("frida_tools")
        if spec is None or spec.origin is None:
            return None
        return (Path(spec.origin).parent / "bridges" / "java.js").read_text(encoding="utf-8")
    except Exception as e:
        print(f"no Java bridge: {e}", file=sys.stderr)
        return None


# What goes in each script to talk to it, and the name of its door: `rpc.exports` never lists it.
TALK = (Path(__file__).parent / "forja-talk.js").read_text(encoding="utf-8")
DOOR = "$forja"
TALK_PREFIX = f"Script.evaluate('/forja-talk.js',{json.dumps(TALK)})({json.dumps(DOOR)});"
# The script of Forja's that is in every app where there is a terminal, or that uses Java.
OWN = 0

USES_JAVA = re.compile(r"\bJava\b")
# A "use strict" only counts before anything else: it has to go before what is added.
STRICT = re.compile(r"""(?:\s|//[^\n]*\n|/\*(?:[^*]|\*(?!/))*\*/)*(['"])use strict\1""")
# What frida-compile writes: a package of files, not JavaScript.
PACKAGE = "\U0001f4e6"
SYNTAX = re.compile(r"script\(line (\d+)\): (.*)", re.DOTALL)


# In an app that is opened, `Java.perform` waits for Android to have the app's classes by putting its
# own code in two methods of it. Two scripts that do so call each other for ever, and the app falls.
# So only this one, of Forja, waits: the scripts leave in `box` whom to call, and it calls them there
# and then, before the app does anything. In the box: how many, whether it is time, the class loader,
# the two folders, and the functions.
OPENING_SLOTS = 512
# What a script has to reach Java, in seconds, before the app it waits for goes on.
HEAD_START = 0.3
OPENING = (
    """
(() => {
const box = Memory.alloc(40 + 8 * SLOTS);
// The user has this script's terminal: these are kept where nothing of the user's meets them.
const kept = [box];
Object.defineProperty(globalThis, Symbol('forja'), { value: kept });
rpc.exports = {
  box() {
    delete rpc.exports.box;
    return box.toString();
  },
};
if (globalThis.Java && Java.available) Java.perform(() => {
  const { classFactory } = Java;
  // A process that is not of an app has none.
  const given = classFactory.loader === null ? [] : [
    Java.vm.getEnv().newGlobalRef(classFactory.loader.$h),
    Memory.allocUtf8String(classFactory.cacheDir),
    Memory.allocUtf8String(classFactory.codeCacheDir),
  ];
  kept.push(given);
  given.forEach((what, i) => box.add(16 + 8 * i).writePointer(what));
  box.add(8).writeU32(1);
  for (let i = 0; i < box.readU32(); i++) {
    const ready = box.add(40 + 8 * i).readPointer();
    if (!ready.isNull()) new NativeFunction(ready, 'void', [])();
  }
});
})();
"""
).replace("SLOTS", str(OPENING_SLOTS))
# What goes before each script then. It has to be one line, as all that goes there.
WAITS = " ".join(
    line.strip()
    for line in """
(function (box, slots) {
  const J = globalThis.Java;
  if (!J.available) return;
  const waiting = [];
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    if (!box.add(16).readPointer().isNull()) J.performNow(() => {
      const [loader, cache, code] = [16, 24, 32].map((at) => box.add(at).readPointer());
      J.classFactory.loader = J.cast(loader, J.use('java.lang.ClassLoader'));
      J.classFactory.cacheDir = cache.readUtf8String();
      J.classFactory.codeCacheDir = code.readUtf8String();
    });
    delete J.perform;
    waiting.splice(0).forEach((run) => J.perform(run));
  };
  if (box.add(8).readU32() === 1) return go();
  const n = box.readU32();
  if (n >= slots) return;
  const ready = new NativeCallback(go, 'void', []);
  const slot = box.add(40 + 8 * n);
  slot.writePointer(ready);
  box.writeU32(n + 1);
  Object.defineProperty(J, 'forjaReady', { value: ready });
  Script.bindWeak(J, () => { slot.writePointer(NULL); });
  J.perform = (run) => { waiting.push(run); };
  if (box.add(8).readU32() === 1) go();
})(ptr('BOX'), SLOTS);
""".strip().splitlines()
).replace("SLOTS", str(OPENING_SLOTS))


def prefix_of(source, bridge, box=None):
    """
    Goes before the script, in its first line, so that the lines of its errors do not move. `bridge`:
    Java's, if the script is to have it.
    """
    if is_package(source):
        return ""
    strict = "'use strict';" if STRICT.match(source) else ""
    return strict + TALK_PREFIX + (java_code(bridge, box) if bridge else "")


def java_code(bridge, box=None):
    """
    Gives a script its `Java`. A plain property, not one read when asked for: a script may declare
    its own, and keeps it. `box`: that of `OPENING`.
    """
    code = json.dumps("(function(){" + bridge + "\nreturn bridge;})()")
    return f"globalThis.Java||(globalThis.Java=Script.evaluate('/frida/bridges/java.js',{code}));" + (
        WAITS.replace("BOX", box) if box else ""
    )


def is_package(source):
    return source.startswith(PACKAGE)


def uses_java(source):
    return not is_package(source) and USES_JAVA.search(source) is not None


class Loaded:
    """A script in an app, and what is needed to say where its errors are."""

    def __init__(self, name, source, prefix, java):
        self.name = name
        self.source = source
        # Whether it has Java, from its start or since the terminal asked for it; and whether it may
        # have, that is what its place among the others depends on.
        self.has_java = java
        self.java = java
        self.file = f"/{name}.js"
        self.prefix = prefix
        self.script = None
        self._first_line = re.compile(re.escape(self.file) + r":1:(\d{1,9})")
        # The first versions of Frida 17 do not say the column there.
        # Only what it says of where it was: before that goes the message, that is of the app.
        self._place = re.compile(r"^[ \t]+at [^\n]*\(" + re.escape(self.file) + r":([1-9]\d{0,8})(?::([1-9]\d{0,8}))?\)$", re.MULTILINE)

    def column(self, line, column):
        return max(1, column - len(self.prefix)) if line == 1 else column

    def place(self, message):
        """
        The line and column in the script. An error of Java is thrown inside its bridge: what called
        it is further down the stack.
        """
        line, column = message.get("lineNumber"), message.get("columnNumber")
        if message.get("fileName") != self.file or not (isinstance(line, int) and isinstance(column, int)):
            stack, said = str(message.get("stack", "")), str(message.get("description", ""))
            found = self._place.search(stack[len(said) :] if stack.startswith(said) else stack)
            if found is None:
                return None, None
            line, column = int(found[1]), int(found[2] or 1)
        return line, self.column(line, column)

    def stack(self, stack):
        def moved(match):
            return f"{self.file}:1:{self.column(1, int(match[1]))}"

        return self._first_line.sub(moved, stack) if self.prefix else stack


class Attached:
    def __init__(self, session, device, pid, paused):
        self.session = session
        self.device = device
        self.pid = pid
        self.paused = paused
        self.scripts = {}
        # Forja's own, that is before any that uses Java, and where the others say who they are
        # while it waits for the app to have its classes.
        self.first = None
        self.box = None
        self.went_on = float("-inf")  # when, if it was opened here
        self.late = False  # it went on before its scripts were all there
        self.lock = threading.Lock()  # one load or unload at a time
        self.leaving = False  # nothing else goes in
        self.asked = {}  # what the terminal waits for, and in which script
        self.gate = None  # what caught it as it began: open until it goes on

    def go_on(self):
        try:
            self.device.resume(self.pid)
            self.went_on = time.monotonic()
        finally:
            self.close_gate()

    def close_gate(self):
        gate, self.gate = self.gate, None
        if gate is not None:
            gate.close()


class Gate:
    """
    Stops what begins in a device to catch one process by its name (#260). It is for the whole
    device, and only a server can: the rest goes on at once. Any app may call one of its own the
    same: each one is held, with nothing in it, until Forja says whether it is the one.
    """

    def __init__(self, aside, device, name):
        self._aside, self._device, self._name = aside, device, name
        self._begun = queue.SimpleQueue()
        self._said = queue.SimpleQueue()
        self.over = threading.Event()  # nothing is waited for any more
        device.on("spawn-added", self._began)

    def open(self):
        self._device.enable_spawn_gating()

    def _began(self, spawn):
        # In Frida's own thread: asking it for anything from here would wait for itself.
        if spawn.identifier == self._name:
            self._begun.put(spawn.pid)
        else:
            self._aside(self.let_go, spawn.pid)

    def let_go(self, pid):
        quietly(self._device.resume, pid)

    def next(self, seconds):
        """The pid of one that is held, or None."""
        return taken(self._begun, seconds)

    def say(self, pid, ours):
        self._said.put((pid, ours))

    def said(self, pid, seconds):
        """Whether that one is of the app; None while Forja has not said it."""
        of, ours = taken(self._said, seconds) or (None, None)
        return ours if of == pid else None

    def close(self):
        # What it had stopped goes on with this.
        quietly(self._device.disable_spawn_gating)
        quietly(self._device.off, "spawn-added", self._began)


def taken(waiting, seconds):
    try:
        return waiting.get(timeout=seconds)
    except queue.Empty:
        return None


def text_of(params, key):
    value = params.get(key)
    if not isinstance(value, str):
        raise Refused("bad-request", f"'{key}' has to be a text")
    return value


def number_of(params, key):
    value = params.get(key)
    if not isinstance(value, int) or isinstance(value, bool):
        raise Refused("bad-request", f"'{key}' has to be a number")
    return value


def new_manager():
    if hasattr(frida, "DeviceManager"):
        return frida.DeviceManager()
    # The first versions of Frida 17 only give everybody the same one.
    return frida.core.DeviceManager(frida.core._frida.DeviceManager())


def is_offered(device):
    """Never this computer: a script of somebody else's project would run in it (ADR-0008)."""
    return device.type == "usb"


class Bridge:
    def __init__(self, output, offered=is_offered):
        self._output = output
        self._offered = offered
        self._sessions = {}
        self._requests = {}
        self._working = []
        self._lock = threading.Lock()
        self._current = threading.local()
        self._closing = False
        self._watched = False
        self._java = None
        self._manager = None
        self._retired = []
        self._opening = collections.defaultdict(threading.Lock)  # by device
        self._gates = {}  # by session, while it waits
        self._methods = {
            "hello": self._hello,
            "devices": self._devices,
            "device": self._device_info,
            "unpack": self._unpack,
            "apps": self._apps,
            "processes": self._processes,
            "attach": self._attach,
            "spawn": self._spawn,
            "catch": self._catch,
            "began": self._said_of,
            "resume": self._resume,
            "detach": self._detach,
            "load": self._load,
            "unload": self._unload,
            "functions": self._functions,
            "run": self._run,
            "call": self._call,
            "names": self._names,
            "post": self._post,
        }

    # Requests

    def handle(self, line):
        """Reads a request and answers it from its own thread: some take as long as the app wants."""
        request = None
        try:
            message = json.loads(line)
            if not isinstance(message, dict):
                raise ValueError("not an object")
            request = message.get("id")
            if not isinstance(request, int) or isinstance(request, bool):
                request = None
                raise ValueError("no id")
            method, params = message.get("method"), message.get("params", {})
            if not isinstance(method, str) or not isinstance(params, dict):
                raise ValueError("no method, or its params are not an object")
        except (ValueError, RecursionError) as e:
            self._fail(request, "bad-request", f"Not a request: {e}")
            return
        if method == "cancel":
            with self._lock:
                running = self._requests.get(params.get("request"))
            if running is not None:
                running.cancel()
            self._output.answer({"id": request, "result": {}})
            return
        run = self._methods.get(method)
        if run is None:
            self._fail(request, "bad-request", f"Unknown method: {name_of(method)}")
            return
        if frida is None:
            self._fail(request, "no-frida", IMPORT_PROBLEM)
            return
        cancellable = frida.Cancellable()
        with self._lock:
            self._requests[request] = cancellable
        self._aside(self._answer, request, run, params, cancellable)

    def _aside(self, run, *args):
        """In a thread that the end waits for, and that cancelling the request does not reach."""

        def whole():
            try:
                run(*args)
            finally:
                with self._lock:
                    self._working.remove(threading.current_thread())
                self._tidy()

        thread = threading.Thread(target=whole, daemon=True)
        with self._lock:
            thread.start()
            self._working.append(thread)

    def _given_up(self):
        return self._closing or self._current.cancellable.is_cancelled

    def _answer(self, request, run, params, cancellable):
        self._current.cancellable = cancellable
        try:
            with cancellable:
                result = run(params)
            self._output.answer({"id": request, "result": result})
        except Refused as e:
            self._fail(request, e.code, str(e), e.line)
        except Exception as e:
            self._fail(request, CODES.get(type(e).__name__, "failed"), str(e) or type(e).__name__)
        finally:
            with self._lock:
                self._requests.pop(request, None)

    def _fail(self, request, code, message, line=None):
        error = {"code": code, "message": cut(message, 10_000)[0]}
        if line is not None:
            error["line"] = line
        self._output.answer({"id": request, "error": error})

    # Devices

    def _hello(self, _params):
        self._java = java_bridge()
        return {
            "frida": frida.__version__,
            "python": ".".join(map(str, sys.version_info[:3])),
            "java": self._java is not None,
        }

    def _devices(self, _params):
        return [
            {"id": name_of(d.id), "name": name_of(d.name)}
            for d in self._devices_now().enumerate_devices()
            if self._offered(d)
        ][:MAX_LIST]

    def _devices_now(self):
        with self._lock:
            if self._manager is None:
                self._manager = new_manager()
            return self._manager

    def _device(self, params):
        wanted, manager = text_of(params, "device"), self._devices_now()
        end = time.monotonic() + FIND_SECONDS
        while True:
            for device in manager.enumerate_devices():
                if device.id == wanted:
                    if self._offered(device):
                        return device
                    raise Refused("no-device", "That device is not offered")
            # One just made takes a moment to see them.
            if time.monotonic() > end or self._given_up():
                raise Refused("no-device", "That device is not connected")
            time.sleep(0.02)

    def _look_again(self):
        """
        Frida remembers how a device answered first: a server started, or stopped, after that is
        never seen. Only somebody new sees it. The one before stays while a session is from it.
        """
        with self._lock:
            if self._manager is not None:
                self._retired.append(self._manager)
            self._manager = new_manager()

    def _tidy(self):
        """Once nobody can be using them, nor closing what was given up, the managers from before go."""
        with self._lock:
            if self._sessions or self._working:
                return
            unused, self._retired = self._retired, []
        for manager in unused:
            # Not in the first versions of Frida 17: there they go by themselves.
            quietly(getattr(manager, "close", lambda: None))

    def _device_info(self, params):
        self._look_again()
        said = self._device(params).query_system_parameters()
        system = said.get("os") if isinstance(said.get("os"), dict) else {}
        level = said.get("api-level")
        return {
            "access": name_of(said.get("access", "")),
            "arch": name_of(said.get("arch", "")),
            "system": name_of(system.get("name", "")),
            "version": name_of(system.get("version", "")),
            "apiLevel": level if isinstance(level, int) else None,
        }

    def _unpack(self, params):
        """Takes a file out of its `.xz`: Node cannot, and the Python of Frida can."""
        try:
            import lzma
        except ImportError as e:
            raise Refused("no-lzma", "The Python of Frida cannot open .xz files: unpack it first") from e
        size = 0
        try:
            with lzma.open(text_of(params, "from")) as packed, open(text_of(params, "to"), "wb") as whole:
                while piece := packed.read(1024 * 1024):
                    size += len(piece)
                    if size > MAX_UNPACKED:
                        raise Refused("too-big", "What is inside is too big")
                    if self._given_up():
                        raise Refused("cancelled", "Cancelled")
                    whole.write(piece)
        except (lzma.LZMAError, EOFError) as e:
            raise Refused("damaged", "The .xz file is damaged") from e
        return {}

    def _apps(self, params):
        return [
            {"id": name_of(a.identifier), "name": name_of(a.name), "pid": a.pid}
            for a in self._device(params).enumerate_applications()[:MAX_LIST]
        ]

    def _processes(self, params):
        return [
            {"pid": p.pid, "name": name_of(p.name)}
            for p in self._device(params).enumerate_processes()[:MAX_LIST]
        ]

    # Sessions

    def _free(self, params):
        """The number Forja gives the session: its events may come before the answer does."""
        number = number_of(params, "session")
        with self._lock:
            if number in self._sessions:
                raise Refused("bad-request", "That session exists")
        return number

    def _attach(self, params):
        number, pid = self._free(params), number_of(params, "pid")
        return self._join(number, self._device(params), pid, False)

    def _spawn(self, params):
        number, app = self._free(params), text_of(params, "app")
        device = self._device(params)
        pid, done = self._open(device, app)
        try:
            joined = self._join(number, device, pid, True)
        except BaseException:
            # Nobody would ever let it go on. The next one waits until it is closed.
            def close():
                quietly(device.kill, pid)
                done()

            self._aside(close)
            raise
        done()
        return joined

    def _catch(self, params):
        """
        Waits for a process of an app to begin, for as long as it takes, and joins it stopped. `close`
        is the pid of the one that is running, to close it first: Frida does not know them by their
        names. Of each one that is called the same Forja is asked, with `began`, whether it is it.
        """
        number, name = self._free(params), text_of(params, "process")
        close = None if params.get("close") is None else number_of(params, "close")
        device = self._device(params)
        gate = Gate(self._aside, device, name)
        with self._lock:
            self._gates[number] = gate
        try:
            gate.open()
            # After it is open: Android may begin it again at once.
            if close is not None:
                device.kill(close)
            joined = None
            while joined is None:
                pid = self._next(gate, device)
                if self._is_it(number, gate, pid):
                    try:
                        joined = self._join(number, device, pid, True, gate)
                    except frida.ProcessNotFoundError:
                        pass  # it ended meanwhile
                else:
                    gate.let_go(pid)
        except BaseException:

            def close():
                gate.close()
                self._gate_over(number, gate)

            self._aside(close)
            raise
        self._gate_over(number, gate)
        return joined

    def _next(self, gate, device):
        asked = time.monotonic()
        while (pid := gate.next(0.05)) is None:
            if self._given_up():
                raise Refused("cancelled", "Cancelled")
            if time.monotonic() - asked >= GATE_SECONDS:
                # Fails if the server, or the device, is not there any more.
                device.enumerate_pending_spawn()
                asked = time.monotonic()
        return pid

    def _is_it(self, number, gate, pid):
        self._output.event("began", {"session": number, "pid": pid})
        while (ours := gate.said(pid, 0.05)) is None:
            if self._given_up():
                raise Refused("cancelled", "Cancelled")
        return ours

    def _said_of(self, params):
        """What Forja says of one that began."""
        with self._lock:
            gate = self._gates.get(number_of(params, "session"))
        if gate is None:
            raise Refused("no-session", "Nothing is waited for there")
        gate.say(number_of(params, "pid"), params.get("ours") is True)
        return {}

    def _gate_over(self, number, gate):
        with self._lock:
            self._gates.pop(number, None)
        gate.over.set()

    def _turn(self, device):
        with self._lock:
            return self._opening[device.id]

    def _open(self, device, app):
        """
        Opens an app, stopped. Not cancelled half way: the first versions of Frida 17 may leave it
        there without saying which it is. Given up, it is closed as soon as it is open.

        Gives its pid and what ends its turn, for once it is joined or closed: in those versions, an
        app crashes if another is closed while it is being joined.
        """
        opened, ended, given_up = [], threading.Event(), []
        turn, mine = self._turn(device), []

        def done():
            if mine:
                mine.clear()
                turn.release()

        def run():
            # After one that was given up has been closed: they would get in each other's way.
            if turn.acquire(timeout=TURN_SECONDS):
                mine.append(True)
            if given_up:
                done()
                return
            try:
                opened.append(device.spawn(app))
            except Exception as e:
                opened.append(e)
            with self._lock:
                ended.set()
                unwanted = bool(given_up)
            if unwanted:
                if not isinstance(opened[0], Exception):
                    quietly(device.kill, opened[0])
                done()

        self._aside(run)
        while not ended.wait(0.02):
            if self._given_up():
                with self._lock:
                    if not ended.is_set():
                        given_up.append(True)
                        raise Refused("cancelled", "Cancelled")
        if isinstance(opened[0], Exception):
            done()
            raise opened[0]
        return opened[0], done

    def _join(self, number, device, pid, paused, gate=None):
        session = device.attach(pid)
        attached = Attached(session, device, pid, paused)
        attached.gate = gate
        with self._lock:
            self._sessions[number] = attached
            if not self._watched:
                self._watched = True
                threading.Thread(target=self._watch, daemon=True).start()
        session.on("detached", lambda *why: self._lost(number, attached, *why))
        if session.is_detached:
            self._lost(number, attached, "process-terminated")
        # Given up just as it joined: whoever asked has already been told that it did not.
        if self._given_up() and self._forget(number, attached):
            self._aside(quietly, session.detach)
            raise Refused("cancelled", "Cancelled")
        return {"pid": pid}

    def _watch(self):
        """Leaves the apps when what they say fills the memory."""
        while not self._closing:
            time.sleep(1)
            if memory_used() < MAX_MEMORY:
                continue
            with self._lock:
                sessions = list(self._sessions.items())
            for number, attached in sessions:
                self._lost(number, attached, "flooded")
                self._aside(leave, attached)
            self._output.event("full", {})

    def _lost(self, number, attached, reason="unknown", crash=None, *_more):
        if not self._forget(number, attached):
            return  # already said, or Forja asked for it
        self._aside(attached.close_gate)
        report = getattr(crash, "report", None)
        self._output.event(
            "detached",
            {
                "session": number,
                "reason": name_of(reason),
                "crash": cut(report)[0] if report else None,
            },
        )

    def _forget(self, number, attached):
        with self._lock:
            if self._sessions.get(number) is not attached:
                return False
            del self._sessions[number]
            return True

    def _session(self, params):
        number = number_of(params, "session")
        with self._lock:
            attached = self._sessions.get(number)
        if attached is None:
            raise Refused("no-session", "That session has ended")
        return number, attached

    def _resume(self, params):
        _, attached = self._session(params)
        if attached.paused:
            attached.go_on()
            attached.paused = False
        return {"late": attached.late}

    def _detach(self, params):
        with self._lock:
            gate = self._gates.get(number_of(params, "session"))
        # Given up as it waited: answered once nothing is stopped in the device.
        if gate is not None:
            gate.over.wait(GATE_SECONDS)
        number, attached = self._session(params)
        if self._forget(number, attached):
            with self._lock:
                last = not self._sessions
            # Now, and not when `_watch` looks: the next app would pay for what this one said.
            if last and memory_used() >= MAX_MEMORY:
                self._output.event("full", {})
            leave(attached)
        return {}

    # Scripts

    def _load(self, params):
        """
        Loads a script, or puts a new version in the place of the one with its number. Says which
        others had to be loaded again.
        """
        number, attached = self._session(params)
        which, source = number_of(params, "script"), text_of(params, "source")
        name = re.sub(r"[^\w.-]", "_", re.sub(r"\.js$", "", text_of(params, "name")))[:80] or "script"
        with attached.lock:
            if self._java is not None and uses_java(source):
                self._first(number, attached)
            above = self._above(attached, which)
            # Not even its syntax can be looked at while another is stuck.
            self._unstick(number, attached, [which, *above] if which in attached.scripts else [])
            try:
                loaded = self._create(number, attached, which, name, source)
            except frida.InvalidArgumentError as e:
                # The version that was running stays.
                wrong = SYNTAX.fullmatch(str(e))
                if wrong is None:
                    raise
                raise Refused("script", wrong[2], int(wrong[1])) from e
            try:
                self._take_out(number, attached, which, above)
            except BaseException:
                self._aside(quietly, give_up, loaded)
                raise
            self._put_in(attached, which, loaded)
            return {"again": [n for n in above if n in attached.scripts]}

    def _create(self, number, attached, which, name, source):
        java = self._java is not None and uses_java(source)
        prefix = prefix_of(source, self._java if java else None, attached.box)
        loaded = Loaded(name, source, prefix, java)
        loaded.script = attached.session.create_script(loaded.prefix + source, name=name)
        self._listen(number, which, loaded)
        return loaded

    def _listen(self, number, which, loaded):
        loaded.script.set_log_handler(lambda level, text: self._log(number, which, level, text))
        loaded.script.on(
            "message", lambda message, data: self._message(number, which, loaded, message, data)
        )

    def _put_in(self, attached, which, loaded):
        attached.scripts[which] = loaded
        try:
            if attached.leaving:
                raise Refused("cancelled", "Cancelled")
            loaded.script.load()
        except BaseException:
            attached.scripts.pop(which, None)
            self._aside(quietly, give_up, loaded)
            raise

    def _above(self, attached, which):
        """
        The scripts that use Java and went in after this one, if it uses it too. Each changes the
        insides of Android over what the one before left, and puts back what it found: taken out in
        any other order, the app falls.
        """
        numbers = list(attached.scripts)
        if which not in attached.scripts or not attached.scripts[which].java:
            return []
        after = numbers[numbers.index(which) + 1 :]
        return [n for n in after if attached.scripts[n].java]

    def _take_out(self, number, attached, which, above):
        """
        Takes a script out, with those `above` it, which go in again. A new one is the last then. One
        that does not come back is said: nobody asked for it.
        """
        if which not in attached.scripts:
            return
        out = {n: attached.scripts.pop(n) for n in [which, *above]}
        for n in reversed(out):
            try:
                out[n].script.unload()
            except Exception as e:
                print(f"{type(e).__name__}: {e}", file=sys.stderr)
                self._aside(quietly, give_up, out[n])  # its request may have been given up
        for n in above:
            try:
                self._put_in(attached, n, self._create(number, attached, n, out[n].name, out[n].source))
            except Exception as e:
                self._output.event(
                    "lost", {"session": number, "script": n, "why": cut(str(e) or type(e).__name__)[0]}
                )

    def _unstick(self, number, attached, which):
        """
        Also those where the terminal waits: one in a loop holds up all that goes in. It may only be
        busy, so it is said.
        """
        with self._lock:
            looked = {**{n: attached.scripts[n] for n in which}, **dict(attached.asked.values())}
        stuck = unstick(list(looked.values()))
        for n, loaded in looked.items():
            if loaded in stuck:
                self._output.event("interrupted", {"session": number, "script": n})

    def _first(self, number, attached):
        """
        Before any script that uses Java, one of Forja's, that stays until the end: the first in is
        whom Frida has Java's own things by, and if it goes before the others the app falls. It is
        also the one that waits for the classes of an app that is beginning, and the place of the
        terminal when no script of the user is chosen: nothing takes it away.
        """
        if attached.first is not None:
            return attached.first
        loaded = Loaded("forja-first", OPENING, prefix_of(OPENING, self._java), self._java is not None)
        loaded.script = attached.session.create_script(loaded.prefix + OPENING, name="forja-first")
        self._listen(number, OWN, loaded)
        try:
            with self._going_on(attached):
                loaded.script.load()
            attached.box = loaded.script.exports_sync.box()
        except BaseException:
            self._aside(quietly, loaded.script.unload)
            raise
        attached.first = loaded
        return loaded

    @contextlib.contextmanager
    def _going_on(self, attached):
        """
        Without a server, Frida stops the app as a debugger does: nothing of Java answers until it
        goes on, and what is loaded waits for ever. There it is let go while the first script that
        uses Java goes in. That one waits at the door, so it is there almost from the start.
        """
        if not attached.paused or attached.device.query_system_parameters().get("access") != "jailed":
            yield
            return
        attached.paused = False
        attached.late = True
        attached.went_on = time.monotonic() + HEAD_START
        timer = threading.Timer(HEAD_START, quietly, (attached.go_on,))
        timer.start()
        try:
            yield
        finally:
            timer.join()

    def _unload(self, params):
        number, attached = self._session(params)
        which = number_of(params, "script")
        with attached.lock:
            above = self._above(attached, which)
            if which in attached.scripts:
                unstick([attached.scripts[which]])  # that one is going: nothing to say
                self._unstick(number, attached, above)
            self._take_out(number, attached, which, above)
            return {"again": [n for n in above if n in attached.scripts]}

    # Talking to a script

    def _target(self, params):
        """The script of the user, or Forja's own, which is put there the first time."""
        number, attached = self._session(params)
        which = number_of(params, "script")
        if which == OWN:
            with attached.lock:
                if attached.leaving:
                    raise Refused("no-session", "That session has ended")
                return number, attached, which, self._first(number, attached)
        loaded = attached.scripts.get(which)
        if loaded is None:
            raise Refused("no-script", "That script is not in the app")
        return number, attached, which, loaded

    def _ask(self, loaded, *what, name=DOOR):
        """
        Asks the script, for as long as it takes. Frida goes on waiting even if it is given up, so
        that is done aside.
        """
        said, ended = [], threading.Event()

        def run():
            try:
                # Not by `exports_sync`, that changes the names that have a `_`.
                said.append(loaded.script._rpc_request(["call", name, list(what)]))
            except Exception as e:
                said.append(e)
            ended.set()

        threading.Thread(target=run, daemon=True).start()
        while not ended.wait(0.02):
            if self._given_up():
                raise Refused("cancelled", "Cancelled")
        if isinstance(said[0], Exception):
            raise said[0]
        return said[0]

    def _wait_for(self, number, attached, which, loaded, *what):
        """What the user asks of a script. One that is given up may be in an endless loop: it is cut."""
        package = is_package(loaded.source)
        if package and what[0] != "call":
            raise Refused("package", "It is a package of frida-compile: the terminal cannot get into it")
        request = object()
        with self._lock:
            attached.asked[request] = (which, loaded)
        try:
            if package:
                # It has no door: as Frida does it, and what it gives as JSON.
                given = self._ask(loaded, *what[2], name=what[1])
                kind, text = "object", json.dumps(given, ensure_ascii=False, default=repr)
            else:
                kind, text = self._ask(loaded, *what)
        except Refused:
            self._aside(self._cut_short, number, which, loaded)
            raise
        finally:
            with self._lock:
                del attached.asked[request]
        said, was_cut = cut(text)
        return {"kind": name_of(kind), "text": loaded.stack(said), "cut": was_cut}

    def _cut_short(self, number, which, loaded):
        if unstick([loaded]):
            self._output.event("interrupted", {"session": number, "script": which})

    def _run(self, params):
        """Runs what the user has written in the terminal."""
        number, attached, which, loaded = self._target(params)
        source = text_of(params, "source")
        if self._java is not None and not loaded.has_java and uses_java(source) and not is_package(loaded.source):
            self._give_java(number, attached, which, loaded)
        return self._wait_for(number, attached, which, loaded, "run", source)

    def _give_java(self, number, attached, which, loaded):
        """To a script that did not use it. From now on it is the last of those that do."""
        with attached.lock:
            self._first(number, attached)
            if attached.scripts.get(which) is not loaded or loaded.has_java:
                return
            if not loaded.java:
                attached.scripts[which] = attached.scripts.pop(which)
                loaded.java = True
        kind, text = self._ask(loaded, "run", java_code(self._java, attached.box) + "undefined")
        if kind == "error":
            loaded.java = False
            raise Refused("failed", f"Java did not go in: {cut(text, 1000)[0]}")
        loaded.has_java = True

    def _functions(self, params):
        *_, loaded = self._target(params)
        names = loaded.script.list_exports_sync()
        return [name_of(n) for n in names[:MAX_LIST] if isinstance(n, str)]

    def _call(self, params):
        number, attached, which, loaded = self._target(params)
        name, args = text_of(params, "name"), params.get("args")
        if not isinstance(args, list):
            raise Refused("bad-request", "'args' has to be a list")
        return self._wait_for(number, attached, which, loaded, "call", name, args)

    def _names(self, params):
        *_, loaded = self._target(params)
        path, start = params.get("path"), text_of(params, "start")
        if not isinstance(path, list) or not all(isinstance(p, str) for p in path):
            raise Refused("bad-request", "'path' has to be a list of names")
        if is_package(loaded.source):
            return []
        names = self._ask(loaded, "names", path, start)
        return [n[:MAX_NAME] for n in names if isinstance(n, str)][:MAX_NAMES]

    def _post(self, params):
        *_, loaded = self._target(params)
        if "message" not in params:
            raise Refused("bad-request", "There is no message")
        loaded.script.post(params["message"])
        return {}

    def _log(self, session, script, level, text):
        said, was_cut = cut(text)
        self._say(session, script, kind="log", level=name_of(level), text=said, cut=was_cut)

    def _message(self, session, script, loaded, message, data):
        if message.get("type") == "error":
            line, column = loaded.place(message)
            text, was_cut = cut(message.get("description", "Error"))
            self._say(
                session,
                script,
                kind="error",
                text=text,
                stack=loaded.stack(cut(message.get("stack", ""))[0]),
                line=line,
                column=column,
                cut=was_cut,
            )
            return
        try:
            # As text: Forja shows it, and never has to go into whatever its shape is.
            sent = json.dumps(message["payload"], ensure_ascii=False) if "payload" in message else ""
        except RecursionError:
            sent = ""
        text, was_cut = cut(sent)
        self._say(
            session,
            script,
            kind="send",
            json=text,
            data=None if data is None else base64.b64encode(data[:MAX_DATA]).decode("ascii"),
            dataSize=0 if data is None else len(data),
            cut=was_cut,
        )

    def _say(self, session, script, **what):
        self._output.event("message", {"session": session, "script": script, **what}, may_drop=True)

    # The end

    def close(self):
        """Leaves the apps as they would be without Forja, in a limited time."""
        self._closing = True
        with self._lock:
            attached, self._sessions = list(self._sessions.values()), {}
            running = list(self._requests.values())
        for a in attached:
            self._aside(leave, a)
        for cancellable in running:
            cancellable.cancel()
        # Also what is started meanwhile: an app that was being opened is closed by its request.
        end = time.monotonic() + LEAVE_SECONDS
        while time.monotonic() < end:
            with self._lock:
                working = [t for t in self._working if t.is_alive()]
            if not working:
                break
            working[0].join(end - time.monotonic())


def memory_used():
    """Bytes of memory that this process has now; 0 if the system does not say."""
    try:
        with open("/proc/self/statm", encoding="ascii") as f:
            return int(f.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")
    except (OSError, ValueError, IndexError):
        return 0


def leave(attached):
    attached.leaving = True
    if attached.paused:
        quietly(attached.go_on)
    # One left in its very first steps may crash, or never end, in Frida's own code (#234).
    time.sleep(max(0, attached.went_on + FIRST_STEPS - time.monotonic()))
    # Not while some are out, to go in again: it waits for them, and the one that holds it is cut.
    for _ in range(LEAVE_TRIES):
        unstick([*attached.scripts.values(), *([attached.first] if attached.first else [])])
        if attached.lock.acquire(timeout=0.5):
            break
    scripts = list(attached.scripts.values())
    if attached.first is not None:
        for loaded in reversed(scripts):
            quietly(loaded.script.unload)
        quietly(attached.first.script.unload)
    quietly(attached.session.detach)


def unstick(scripts):
    """
    Interrupts the scripts that do not answer. One in an endless loop never lets anybody unload it,
    detach, nor create another, and once that is asked there is no way back: this goes before. Gives
    those there were.
    """
    stuck = []
    asked = [(s, threading.Thread(target=quietly, args=(answers, s), daemon=True)) for s in scripts]
    for _, thread in asked:
        thread.start()
    end = time.monotonic() + PATIENCE_SECONDS
    for loaded, thread in asked:
        thread.join(max(0, end - time.monotonic()))
        if thread.is_alive():
            quietly(interrupt, loaded)
            stuck.append(loaded)
    return stuck


def answers(loaded):
    """Returns when the script can answer: Frida does it by itself, whatever the script is."""
    loaded.script.list_exports_sync()


def interrupt(loaded):
    # Not in the first versions of Frida 17.
    getattr(loaded.script, "interrupt", lambda: None)()


def give_up(loaded):
    interrupt(loaded)
    loaded.script.unload()


def quietly(run, *args):
    try:
        run(*args)
    except Exception as e:
        print(f"{type(e).__name__}: {e}", file=sys.stderr)


def main(offered=is_offered):
    # Ctrl+C in Forja's terminal reaches this too: it is Forja that ends it, closing stdin.
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    # Only the bridge writes to stdout: what anybody else prints goes to the log.
    stdout = os.fdopen(os.dup(1), "wb")
    os.dup2(2, 1)
    # And nobody else reads the requests: an app started in a test inherits stdin.
    stdin = os.fdopen(os.dup(0), "rb")
    nothing = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nothing, 0)
    bridge = Bridge(Output(stdout), offered)
    for line in iter(lambda: stdin.readline(MAX_REQUEST), b""):
        if not line.endswith(b"\n"):
            break  # cut by the end of Forja, or no request at all
        if line.strip():
            bridge.handle(line)
    bridge.close()
    sys.stderr.flush()
    os._exit(0)  # without waiting for the threads of Frida


if __name__ == "__main__":
    main()
