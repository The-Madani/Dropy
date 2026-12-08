import { save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import {
  BaseDirectory,
  mkdir,
  open,
  readDir,
  remove,
  SeekMode,
  stat,
  type FileHandle,
} from '@tauri-apps/plugin-fs';
import { safeName, type FileMeta } from '../../../../packages/protocol/src/index';
import type { Sink } from './storage';

const directory = 'dropy-receive';
const options = { baseDir: BaseDirectory.AppCache };
let pendingExport: Promise<unknown> = Promise.resolve();

function exportInOrder<T>(operation: () => Promise<T>): Promise<T> {
  // Android can present only one document picker at a time. Receiving continues
  // independently while completed files wait their turn to be exported.
  const result = pendingExport.then(operation);
  pendingExport = result.catch(() => {});
  return result;
}

async function writeAll(handle: FileHandle, bytes: Uint8Array) {
  let written = 0;
  while (written < bytes.length) {
    const count = await handle.write(bytes.subarray(written));
    if (!count) {
      throw new Error('Could not write to disk.');
    }
    written += count;
  }
}

export async function makeNativeSink(file: FileMeta, pickDestination = save): Promise<Sink> {
  await mkdir(directory, { ...options, recursive: true });
  const id = crypto.randomUUID();
  const path = `${directory}/${id}.part`;
  const staging = await open(path, { ...options, createNew: true, read: true, write: true });
  let closed = false;
  let removed = false;
  let cancelled = false;
  let received = 0;
  let exporting = false;
  let pending: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  };
  const checkActive = () => {
    if (cancelled || closed) {
      throw new Error('Receive cancelled.');
    }
  };
  const cleanup = async () => {
    if (!closed) {
      await staging.close();
      closed = true;
    }
    if (!removed) {
      await remove(path, options);
      removed = true;
    }
  };
  const abort = () => {
    cancelled = true;
    if (exporting) {
      void invoke('native_export_cancel', { id }).catch(() => {});
    }
    return enqueue(cleanup);
  };
  return {
    location: 'temporary app storage',
    write(data, offset) {
      return enqueue(async () => {
        checkActive();
        if (offset !== received || offset + data.byteLength > file.size) {
          throw new Error('Unexpected file offset.');
        }
        // Writes are required to be contiguous; keep the file cursor moving forward
        // instead of paying for a separate filesystem IPC seek on every chunk.
        await writeAll(staging, new Uint8Array(data));
        received += data.byteLength;
      });
    },
    finish() {
      return enqueue(() =>
        exportInOrder(async () => {
          checkActive();
          if (received !== file.size) {
            throw new Error('The file is incomplete.');
          }
          // The engine checks SHA-256 before calling finish. Do not touch the user's
          // document until then; Android providers need not support seeking.
          const destination = await pickDestination({
            defaultPath: safeName(file.name),
            title: 'Save received file',
          });
          checkActive();
          if (!destination) {
            throw new Error('Save cancelled.');
          }
          if (!destination.startsWith('content://')) {
            exporting = true;
            try {
              await invoke('native_export_receive', { id, destination });
            } finally {
              exporting = false;
            }
            await cleanup();
            return null;
          }
          const output = await open(destination, {
            read: false,
            write: true,
            create: true,
            truncate: true,
          });
          try {
            await staging.seek(0, SeekMode.Start);
            const buffer = new Uint8Array(64 * 1024);
            let remaining = file.size;
            while (remaining > 0) {
              checkActive();
              const chunk = buffer.subarray(0, Math.min(remaining, buffer.length));
              const count = await staging.read(chunk);
              if (!count) {
                throw new Error('The temporary file is incomplete.');
              }
              await writeAll(output, chunk.subarray(0, count));
              remaining -= count;
            }
            checkActive();
          } finally {
            await output.close();
          }
          await cleanup();
          return null;
        }),
      );
    },
    abort,
    dispose: abort,
  };
}

export async function cleanNativeTemporaryFiles() {
  await mkdir(directory, { ...options, recursive: true });
  for (const entry of await readDir(directory, options)) {
    if (!entry.isFile || !/^[\da-f-]{36}\.part$/.test(entry.name)) {
      continue;
    }
    const path = `${directory}/${entry.name}`;
    const info = await stat(path, options);
    if (info.mtime && Date.now() - info.mtime.getTime() > 86400000) {
      await remove(path, options);
    }
  }
}
