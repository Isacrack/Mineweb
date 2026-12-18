import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ROOT_DIR } from '../src/config.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'network', 'public/client']);
let failed = 0;
let checked = 0;

function walk(dir, rel = '') {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const childRel = rel ? `${rel}/${entry}` : entry;
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(childRel) && !SKIP_DIRS.has(entry)) walk(full, childRel);
      continue;
    }
    if (!entry.endsWith('.js') && !entry.endsWith('.mjs')) continue;
    checked++;
    const result = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
    if (result.status !== 0) {
      failed++;
      console.error(`✗ ${childRel}\n${result.stderr ?? result.stdout ?? ''}`);
    }
  }
}

walk(resolve(ROOT_DIR));
console.log(failed === 0 ? `check: ${checked} archivos OK` : `check: ${failed} archivos con errores (${checked} revisados)`);
process.exit(failed === 0 ? 0 : 1);
