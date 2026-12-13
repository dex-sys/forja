import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// React Aria's usePress injects an inline <style> that the strict CSP of the renderer blocks,
// unless the document already has an element with its id. index.html carries that marker and
// base.css the rule. If an upgrade renames the id, the marker stops working: this test says so.
const STYLE_ID = 'react-aria-pressable-style';
const app = fileURLToPath(new URL('../../../', import.meta.url));

function* moduleFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* moduleFiles(path);
    else if (entry.name.endsWith('.mjs')) yield path;
  }
}

describe('inline styles under the CSP', () => {
  it('React Aria still looks for the id the index.html marker provides', () => {
    const users = [...moduleFiles(join(app, 'node_modules/react-aria/dist'))].filter((f) =>
      readFileSync(f, 'utf8').includes(`'${STYLE_ID}'`),
    );
    expect(users.length).toBeGreaterThan(0);
  });

  it('index.html has the marker and base.css the rule it replaces', () => {
    const html = readFileSync(join(app, 'src/renderer/index.html'), 'utf8');
    expect(html).toContain(`id="${STYLE_ID}"`);
    const css = readFileSync(join(app, 'src/renderer/src/styles/base.css'), 'utf8');
    expect(css).toContain('[data-react-aria-pressable]');
  });
});
