import { access, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const brand = path.join(root, 'assets/brand');
const source = await readFile(path.join(brand, 'dropy.svg'), 'utf8');
const symbol = source.match(/<g[\s\S]*<\/g>/)?.[0];

if (!symbol) {
  throw new Error('The approved SVG must contain its document shapes in a group.');
}

const canvas = (contents) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">${contents}</svg>\n`;
const background = '<path fill="#f2f6f3" d="M0 0h1024v1024H0z"/>';

await mkdir(brand, { recursive: true });
await writeFile(path.join(brand, 'dropy-dark.svg'), source.replaceAll('#087f6d', '#69c7ac'));
await writeFile(path.join(brand, 'app-icon.svg'), canvas(background + symbol));
await writeFile(path.join(brand, 'android-foreground.svg'), canvas(symbol));
await writeFile(path.join(brand, 'android-background.svg'), canvas(background));

const cli = path.join(root, 'node_modules/@tauri-apps/cli/tauri.js');
const result = spawnSync(process.execPath, [cli, 'icon', 'assets/brand/icons.json'], {
  cwd: root,
  stdio: 'inherit',
});

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
} else {
  const androidResources = path.join(root, 'src-tauri/gen/android/app/src/main/res');
  const androidExists = await access(androidResources).then(
    () => true,
    () => false,
  );
  if (androidExists) {
    await cp(path.join(root, 'src-tauri/icons/android'), androidResources, { recursive: true });
  }
}
