import { rmSync } from 'node:fs';
import { join } from 'node:path';

// Screenshots of an earlier run must not pass for this one's.
export default function globalSetup(): void {
  rmSync(join(__dirname, 'out', 'screens'), { recursive: true, force: true });
}
