#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const full = process.argv.includes('--full');

const checks = [
  ['bun test', 'bun', ['test']],
  ['tsc', process.execPath, [tsc, '--noEmit']],
  ['tsc -p tsconfig.test.json', process.execPath, [tsc, '-p', 'tsconfig.test.json', '--noEmit']],
  ...(full ? [['bun run build', 'bun', ['run', 'build']]] : []),
];

for (const [label, command, args] of checks) {
  console.log(`\n> ${label}`);
  const windowsShell = process.platform === 'win32' && command === 'bun';
  const result = windowsShell
    ? spawnSync(`${command} ${args.join(' ')}`, {
        cwd: root,
        stdio: 'inherit',
        shell: true,
      })
    : spawnSync(command, args, {cwd: root, stdio: 'inherit'});
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log('\nFork checks passed.');
