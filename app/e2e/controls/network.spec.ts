import { expect, projectOpen, test } from '../helpers';

// The control of scripts/e2e-offline.sh: the app tries to connect and to resolve a name, and the
// run must fail and name both. Run with FORJA_E2E_CONTROL=1; it is left out otherwise.
test('a fetch and a DNS lookup from the main process', async ({ launch }) => {
  const { app, page } = await launch();
  await projectOpen(page);
  const tried = await app.evaluate(async () => {
    const dns = process.getBuiltinModule('node:dns/promises');
    const code = (e: unknown) => String((e as { cause?: { code?: string } }).cause?.code ?? e);
    return [
      // TEST-NET-1 (RFC 5737): an address of nobody's.
      await fetch('http://192.0.2.7/', { signal: AbortSignal.timeout(2000) }).then(String, code),
      // Both ways: the system's resolver, which may answer over a socket that leaves no packet,
      // and Node's own, which sends it.
      await dns.lookup('control.invalid').then(String, code),
      await new dns.Resolver({ timeout: 1000, tries: 1 }).resolve4('control.invalid').then(String, code),
    ];
  });
  expect(tried).toHaveLength(3);
});
