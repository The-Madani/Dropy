import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const children = new Set();

function stop() {
  for (const child of children) {
    child.kill('SIGTERM');
  }
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

function start(command, args, options = {}) {
  const child = spawn(command, args, options);
  children.add(child);
  child.once('error', (error) => {
    console.error(error.message);
    stop();
    process.exitCode = 1;
  });
  child.once('exit', (code) => {
    children.delete(child);
    stop();
    process.exitCode = code ?? 1;
  });
  return child;
}

const core = start(
  'cargo',
  [
    'run',
    '--manifest-path',
    'packages/native-core/Cargo.toml',
    '--locked',
    '--example',
    'signaling',
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);

createInterface({ input: core.stdout }).once('line', (line) => {
  const runtime = JSON.parse(line);
  start(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--strictPort'],
    {
      stdio: 'inherit',
      env: { ...process.env, VITE_SIGNALING_ORIGIN: runtime.origin },
    },
  );
});
