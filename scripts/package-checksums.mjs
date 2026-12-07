import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

const directory = resolve(process.argv[2] ?? 'src-tauri/target/release/bundle');
const packages = [];
for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(deb|rpm|AppImage|exe|msi|dmg|apk)$/.test(entry.name)) {
    continue;
  }
  const path = resolve(entry.parentPath, entry.name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
  }
  packages.push({
    file: relative(directory, path).replaceAll('\\', '/'),
    bytes: (await stat(path)).size,
    sha256: hash.digest('hex'),
  });
}
if (!packages.length) {
  throw new Error(`No installable Dropy packages found in ${directory}`);
}
packages.sort((a, b) => a.file.localeCompare(b.file));
await writeFile(
  resolve(directory, 'SHA256SUMS'),
  packages.map((entry) => `${entry.sha256}  ${entry.file}\n`).join(''),
);
await writeFile(
  resolve(directory, 'packages.json'),
  `${JSON.stringify({ physicalDeviceTesting: 'pending', packages }, null, 2)}\n`,
);
console.log(JSON.stringify(packages, null, 2));
