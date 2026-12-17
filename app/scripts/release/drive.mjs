// Drives the packaged app through DevTools on 127.0.0.1 (S1-12): waits for the project that the
// command line opened, opens a class from the tree's filter with the keyboard, and checks that
// its code is on screen. Saves a screenshot and the first lines of the code in <out dir>.
// Usage: node drive.mjs <DevTools port> <class id, e.g. Lcom/forja/fixtures/Calc;> <out dir>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [port, classId, out] = process.argv.slice(2);
const simpleName = classId.slice(classId.lastIndexOf('/') + 1, -1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, probe, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe().catch(() => undefined);
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(250);
  }
}

const page = await until(
  'the app window',
  async () => {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    return (await res.json()).find((t) => t.type === 'page' && t.url.startsWith('forja://app'));
  },
  60_000,
);

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = () => reject(new Error('DevTools refused the connection'));
});
let next = 0;
const pending = new Map();
socket.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  const call = pending.get(msg.id);
  if (!call) return;
  pending.delete(msg.id);
  if (msg.error) call.reject(new Error(msg.error.message));
  else call.resolve(msg.result);
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
const js = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'script error');
  return result.value;
};
const press = async (key, code, keyCode) => {
  for (const type of ['rawKeyDown', 'keyUp']) {
    await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode });
  }
};
const editor = `document.querySelector('section[aria-label=Code] div[class*=host]')?.shadowRoot`;

let failed = false;
const report = (ok, what, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
};

try {
  const classes = await until(
    'the project to open',
    () => js(`document.querySelector('[role=treegrid] [role=row]') ? document.body.innerText.match(/[\\d,]+ classes/)?.[0] ?? 'open' : null`),
    120_000,
  );
  report(true, 'the APK given on the command line opens', classes);

  await js(`document.querySelector('aside input').focus(); true`);
  await send('Input.insertText', { text: simpleName });
  const row = `document.querySelector('[role=treegrid] [role=row][data-key=${JSON.stringify(classId)}]')`;
  await until(`the row of ${classId}`, () => js(`!!${row}`), 30_000);
  await js(`${row}.focus(); true`);
  await press('Enter', 'Enter', 13);

  const code = await until(
    `the code of ${simpleName}`,
    () =>
      js(`(() => { const c = ${editor}?.querySelector('.cm-content');
        return c?.getAttribute('aria-label') === ${JSON.stringify(`${simpleName}.java`)} && c.querySelector('.cm-line') ? c.innerText : null; })()`),
    60_000,
  );
  report(new RegExp(`\\bclass ${simpleName}\\b`).test(code), `a class opens and its code shows`, `${simpleName}.java`);
  writeFileSync(join(out, 'code.txt'), `${code.split('\n').slice(0, 40).join('\n')}\n`);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, 'offline.png'), Buffer.from(shot.data, 'base64'));
} catch (error) {
  report(false, 'the packaged app', error.message);
} finally {
  socket.close();
}
process.exit(failed ? 1 : 0);
