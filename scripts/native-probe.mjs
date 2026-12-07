import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

if (process.platform !== 'linux') {
  throw new Error('The WebKitGTK probe currently runs on Linux only.');
}

function run(
  command,
  args,
  { capture = false, allowFailure = false, timeout, env = process.env } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
      timeout,
      env,
    });
    let output = '';
    child.stdout?.on('data', (chunk) => {
      output += chunk;
      if (output.length > 65536) {
        child.kill('SIGTERM');
        reject(new Error('The native startup report exceeded its size limit.'));
      }
    });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0 || (allowFailure && code !== null)) {
        resolve({ output, code });
      } else {
        reject(new Error(`${command} failed (${signal ?? code}). ${output}`));
      }
    });
  });
}

await run('npm', ['run', 'build'], { env: { ...process.env, VITE_NATIVE_PROBE: '1' } });
await run('cargo', [
  'build',
  '--manifest-path',
  'src-tauri/Cargo.toml',
  '--locked',
  '--features',
  'native-probe',
]);
const target = process.env.CARGO_TARGET_DIR ?? 'src-tauri/target';
await mkdir(path.join(root, 'test-results/native-probe'), { recursive: true });
for (const jsonIpc of [false, true]) {
  const profile = await mkdtemp(path.join(tmpdir(), 'dropy-native-probe-'));
  let result;
  try {
    result = await run(
      path.resolve(root, target, 'debug/dropy'),
      ['--native-probe', ...(jsonIpc ? ['--json-ipc'] : [])],
      {
        capture: true,
        allowFailure: true,
        timeout: 75000,
        env: {
          ...process.env,
          XDG_DATA_HOME: path.join(profile, 'data'),
          XDG_CONFIG_HOME: path.join(profile, 'config'),
          XDG_CACHE_HOME: path.join(profile, 'cache'),
        },
      },
    );
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
  const report = JSON.parse(result.output.trim());
  await writeFile(
    path.join(root, `test-results/native-probe/linux${jsonIpc ? '-json-ipc' : ''}.json`),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
  if (
    result.code !== 0 ||
    report.startupPassed !== true ||
    report.nativeTransferPassed !== true ||
    report.webview?.nativeTransfer?.persianTypography?.passed !== true ||
    report.webview?.nativeTransfer?.atomicExportVerified !== true ||
    report.webview?.nativeTransfer?.unselectedDestinationRejected !== true ||
    (jsonIpc && report.webview?.nativeTransfer?.jsonIpcFallback !== true)
  ) {
    throw new Error('The native application did not complete its startup and transfer checks.');
  }
}
console.log(
  'Native startup, Persian glyph rasterization, TLS reconnection, private disk staging and the 2 MiB file round-trip passed with raw and Android-compatible JSON IPC. WebRTC availability is reported separately.',
);
