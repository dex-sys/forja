// Fake engine for the EngineProcess tests: speaks the engine's JSON-RPC over stdio.
// Flags: --protocol=X.Y, --mismatch, --hang-on-shutdown, --die-on-start, --old-java, --silent, --odd-log
import rpc from 'vscode-jsonrpc/node';

const flags = new Set(process.argv.slice(2));
const protocol =
  process.argv.find((a) => a.startsWith('--protocol='))?.slice('--protocol='.length) ?? '0.1';

process.stderr.write('fake engine booting\n');
if (flags.has('--die-on-start')) process.exit(7);
if (flags.has('--old-java')) {
  process.stderr.write(
    'Error: LinkageError occurred while loading main class forja.server.Main\n' +
      '\tjava.lang.UnsupportedClassVersionError: forja/server/Main has been compiled by a more ' +
      'recent version of the Java Runtime (class file version 69.0), this version of the Java ' +
      'Runtime only recognizes class file versions up to 65.0\n',
  );
  process.exit(1);
}

const connection = rpc.createMessageConnection(
  new rpc.StreamMessageReader(process.stdin),
  new rpc.StreamMessageWriter(process.stdout),
);
let shutdownRequested = false;

connection.onRequest('initialize', (params) => {
  if (flags.has('--silent')) return new Promise(() => {});
  if (flags.has('--mismatch')) {
    throw new rpc.ResponseError(
      -32010,
      `Incompatible protocol: the app speaks ${params.protocolVersion} and the engine speaks 9.0.`,
    );
  }
  return { protocolVersion: protocol, engine: { version: 'fake', javaVersion: 'none', pid: process.pid } };
});
connection.onRequest('shutdown', () => {
  if (flags.has('--hang-on-shutdown')) return new Promise(() => {});
  shutdownRequested = true;
  return null;
});
connection.onNotification('exit', () => process.exit(shutdownRequested ? 0 : 1));
connection.onRequest('test/crash', () => {
  if (flags.has('--odd-log')) process.stderr.write('entry \u001b]0;pwn\u0007\u001b[2J\u202e\tend\n');
  process.stderr.write('about to crash\n');
  setTimeout(() => process.exit(3), 10);
  return null;
});
connection.onRequest(
  'test/wait',
  (_params, token) =>
    new Promise((_resolve, reject) => {
      const cancelled = () => reject(new rpc.ResponseError(-32800, 'cancelled'));
      // If $/cancelRequest arrived before the request was dispatched, the token is born
      // cancelled and onCancellationRequested never fires: check it first.
      if (token.isCancellationRequested) cancelled();
      else token.onCancellationRequested(cancelled);
    }),
);
connection.onRequest('test/progress', async ({ token }) => {
  for (const percentage of [50, 100]) {
    await connection.sendNotification('$/progress', { token, value: { kind: 'report', percentage } });
  }
  return 'done';
});
connection.listen();
process.stdin.on('end', () => process.exit(shutdownRequested ? 0 : 1));
