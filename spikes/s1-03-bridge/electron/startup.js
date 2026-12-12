// SPIKE S1-03: mide spawn→initialize N veces, con y sin caché AOT (sin Electron).
'use strict';
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const fs = require('node:fs'); const path = require('node:path');
const rpc = require('vscode-jsonrpc/node');
const LIB = path.resolve(__dirname, '../engine/build/install/forja-spike-engine/lib');
const cp = fs.readdirSync(LIB).filter((f) => f.endsWith('.jar')).map((f) => path.join(LIB, f)).join(':');
async function once(aot) {
  const args = ['-Xmx3g', ...(aot ? [`-XX:AOTCache=${path.resolve(__dirname, '../engine/build/engine.aot')}`] : []), '-cp', cp, 'forja.spike.Main'];
  const t0 = performance.now();
  const child = spawn('java', args, { stdio: ['pipe', 'pipe', 'ignore'] });
  const c = rpc.createMessageConnection(new rpc.StreamMessageReader(child.stdout), new rpc.StreamMessageWriter(child.stdin));
  c.listen();
  const r = await c.sendRequest('initialize');
  const t = performance.now() - t0;
  child.stdin.end(); await new Promise((res) => child.once('exit', res)); c.dispose();
  return [t, r.jvmUptimeMs];
}
(async () => {
  const out = {};
  for (const aot of [false, true, false, true]) { // intercalado para no sesgar por caché de disco
    const k = aot ? 'aot' : 'base'; out[k] = out[k] || [];
    for (let i = 0; i < 5; i++) out[k].push(await once(aot));
  }
  for (const [k, v] of Object.entries(out)) {
    const w = v.map((x) => x[0]).sort((a, b) => a - b), u = v.map((x) => x[1]).sort((a, b) => a - b);
    console.log(`${k}: spawn→initialize mediana ${w[5].toFixed(0)} ms (min ${w[0].toFixed(0)}, max ${w[9].toFixed(0)}); uptime JVM mediana ${u[5]} ms`);
  }
})();
