// SPIKE S1-03: código desechable. Mide el puente Electron (main) ↔ JVM por stdio con JSON-RPC.
// Uso: electron . --apks=a.apk,b.apk [--aot=engine.aot] [--xmx=3g] [--out=results.json] [--shot=code.png]
'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('node:child_process');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const fs = require('node:fs');
const path = require('node:path');
const rpc = require('vscode-jsonrpc/node');

const arg = (name, def) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
const ENGINE_LIB = path.resolve(__dirname, '../engine/build/install/forja-spike-engine/lib');
const APKS = arg('apks', '').split(',').filter(Boolean).map((p) => path.resolve(p));
const AOT = arg('aot', '');
const XMX = arg('xmx', '3g');
const OUT = path.resolve(arg('out', 'results.json'));
const SHOT = arg('shot', '');

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(2);
};
const ms = (t0) => +(performance.now() - t0).toFixed(1);

async function main() {
  const results = { electron: process.versions.electron, node: process.versions.node, aot: !!AOT, xmx: XMX };
  const eld = monitorEventLoopDelay({ resolution: 5 });
  eld.enable();

  // 1. Arranque del motor: spawn → respuesta de initialize
  const cp = fs.readdirSync(ENGINE_LIB).filter((f) => f.endsWith('.jar')).map((f) => path.join(ENGINE_LIB, f)).join(':');
  const jvmArgs = [`-Xmx${XMX}`, '-XX:+ExitOnOutOfMemoryError', '-Djava.awt.headless=true'];
  if (AOT) jvmArgs.push(`-XX:AOTCache=${path.resolve(AOT)}`);
  const t0 = performance.now();
  const child = spawn('java', [...jvmArgs, '-cp', cp, 'forja.spike.Main'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const stderr = fs.createWriteStream(OUT.replace(/\.json$/, '.engine.log'));
  child.stderr.pipe(stderr);
  child.on('exit', (code, sig) => { results.engineExit = { code, sig }; });
  const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(child.stdout), new rpc.StreamMessageWriter(child.stdin));
  conn.listen();
  const init = await conn.sendRequest('initialize');
  results.startup = { spawnToInitializeMs: ms(t0), jvmUptimeAtInitMs: init.jvmUptimeMs, java: init.javaVersion, jadx: init.jadxVersion };

  // 2. Latencia de ida y vuelta (petición trivial)
  for (let i = 0; i < 50; i++) await conn.sendRequest('ping'); // calentamiento
  const rtts = [];
  for (let i = 0; i < 500; i++) {
    const t = performance.now();
    await conn.sendRequest('ping');
    rtts.push(performance.now() - t);
  }
  results.pingRttMs = { p50: pct(rtts, 50), p95: pct(rtts, 95), p99: pct(rtts, 99), max: pct(rtts, 100) };

  // 3. Payload de 2 MB: coste en el main y reenvío al renderer por IPC
  const win = new BrowserWindow({ show: false, width: 1100, height: 760, webPreferences: { offscreen: true, preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true } });
  await win.loadFile(path.join(__dirname, 'index.html'));
  const payload = { rpc: [], ipc: [], eldMaxMs: 0 };
  for (const size of [2 * 1024 * 1024]) {
    for (let i = 0; i < 10; i++) {
      eld.reset();
      let t = performance.now();
      const s = await conn.sendRequest('echo', { size });
      payload.rpc.push(performance.now() - t);
      t = performance.now();
      const ack = new Promise((res) => ipcMain.once('ack', (_e, n) => res(n)));
      win.webContents.send('payload', s);
      const n = await ack;
      if (n !== size) throw new Error('IPC payload mismatch');
      payload.ipc.push(performance.now() - t);
      payload.eldMaxMs = Math.max(payload.eldMaxMs, eld.max / 1e6);
    }
  }
  results.payload2MB = {
    rpcMs: { p50: pct(payload.rpc, 50), max: pct(payload.rpc, 100) },
    ipcToRendererMs: { p50: pct(payload.ipc, 50), max: pct(payload.ipc, 100) },
    mainEventLoopDelayMaxMs: +payload.eldMaxMs.toFixed(1),
  };

  // 4. Corpus: load() y decompilación de clases (primera vez y desde caché)
  results.corpus = [];
  let shown = null;
  for (const apk of APKS) {
    eld.reset();
    const t = performance.now();
    const o = await conn.sendRequest('open', { path: apk, threads: 0 });
    const entry = { apk: path.basename(apk), sizeMb: +(fs.statSync(apk).size / 1048576).toFixed(1), wallMs: ms(t), ...o, mainEventLoopDelayMaxMs: +(eld.max / 1e6).toFixed(1), classesTimes: [] };
    delete entry.sample;
    for (const name of o.sample) {
      let tc = performance.now();
      const c1 = await conn.sendRequest('classCode', { name });
      const firstWall = ms(tc);
      tc = performance.now();
      const c2 = await conn.sendRequest('classCode', { name });
      entry.classesTimes.push({ name, length: c1.length, annotations: c1.annotations, firstEngineMs: c1.ms, firstWallMs: firstWall, cachedEngineMs: c2.ms, cachedWallMs: ms(tc) });
      if (!shown && c1.length > 1500) shown = { name, code: c1.code };
    }
    results.corpus.push(entry);
  }

  // 5. Evidencia visual: el código de una clase pintado en el renderer
  if (SHOT && shown) {
    win.webContents.send('show', shown);
    await new Promise((r) => setTimeout(r, 800));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.resolve(SHOT), img.toPNG());
  }

  // 6. Cierre: al cerrar stdin el motor debe terminar solo
  const tExit = performance.now();
  const exited = new Promise((r) => child.once('exit', r));
  child.stdin.end();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
  results.shutdownOnStdinCloseMs = child.exitCode !== null || child.signalCode !== null ? ms(tExit) : 'NO TERMINÓ en 5 s';
  if (child.exitCode === null) child.kill('SIGKILL');

  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

app.whenReady().then(main).then(() => app.quit(), (e) => { console.error(e); app.exit(1); });
