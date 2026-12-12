// SPIKE S1-03: mide solo load() con distintas opciones (sin Electron). Uso: node load.js apk skipRes(0|1) threads
'use strict';
const { spawn } = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path');
const rpc = require('vscode-jsonrpc/node');
const LIB = path.resolve(__dirname, '../engine/build/install/forja-spike-engine/lib');
const cp = fs.readdirSync(LIB).filter((f) => f.endsWith('.jar')).map((f) => path.join(LIB, f)).join(':');
(async () => {
  const [apk, skip, threads] = process.argv.slice(2);
  const child = spawn('java', ['-Xmx3g', '-cp', cp, 'forja.spike.Main'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const c = rpc.createMessageConnection(new rpc.StreamMessageReader(child.stdout), new rpc.StreamMessageWriter(child.stdin));
  c.listen(); await c.sendRequest('initialize');
  const r = await c.sendRequest('open', { path: path.resolve(apk), threads: +threads, skipResources: skip === '1' });
  console.log(`skipResources=${skip} threads=${threads}: load ${r.loadMs} ms, ${r.classes} clases, ${r.resources} recursos, heap ${r.heapUsedMb} MB`);
  child.stdin.end(); await new Promise((res) => child.once('exit', res)); c.dispose();
})();
