// Checks the built bundle actually starts: bundling bugs (e.g. a dependency's
// require() under ESM) don't show up in the unit tests, which run from source.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(tmpdir(), 'edge-agent-smoke-'));
const bundle = path.join(import.meta.dirname, '..', 'dist', 'agent.js');
try {
  execFileSync(process.execPath, [bundle, 'health'], { env: { ...process.env, DATA_DIR: dataDir }, encoding: 'utf8', stdio: 'pipe' });
  throw new Error('expected "health" to report unhealthy with no data');
} catch (err) {
  if (!String(err.stdout ?? '').includes('unhealthy: agent has not started')) {
    console.error(err.stderr || err.message);
    process.exit(1);
  }
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
console.log('edge-agent bundle starts');
