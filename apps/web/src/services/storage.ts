import { openDB, type DBSchema } from 'idb';
import { MAX_MEMORY_FILE, safeName, type FileMeta } from '../../../../packages/protocol/src/index';
import { isNative } from './runtime';

export interface HistoryEntry {
  id: string;
  name: string;
  size: number;
  peer: string;
  direction: 'send' | 'receive';
  status: 'completed' | 'cancelled' | 'failed';
  date: number;
  kind: 'file' | 'text';
}
interface DropyDB extends DBSchema {
  history: { key: string; value: HistoryEntry; indexes: { date: number } };
}
const db = () =>
  openDB<DropyDB>('dropy', 1, {
    upgrade(database) {
      database.createObjectStore('history', { keyPath: 'id' }).createIndex('date', 'date');
    },
  });
export const historyStore = {
  async list() {
    return (await (await db()).getAllFromIndex('history', 'date')).reverse();
  },
  async add(entry: HistoryEntry) {
    const database = await db();
    await database.put('history', entry);
    const keys = await database.getAllKeysFromIndex('history', 'date');
    if (keys.length > 200) {
      const tx = database.transaction('history', 'readwrite');
      for (const key of keys.slice(0, keys.length - 200)) {
        tx.store.delete(key);
      }
      await tx.done;
    }
  },
  async clear() {
    await (await db()).clear('history');
  },
};

export interface Sink {
  write(data: ArrayBuffer, offset: number): Promise<void>;
  finish(): Promise<Blob | null>;
  abort(): Promise<void>;
  dispose(): Promise<void>;
  location: string;
}
let reservedMemory = 0;
export const isDesktop = isNative;
export async function makeSink(file: FileMeta): Promise<Sink> {
  if (isDesktop()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { open, SeekMode } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: safeName(file.name), title: 'Receive with Dropy' });
    if (!path) {
      throw new Error('Save cancelled.');
    }
    const handle = await open(path, { create: true, write: true, truncate: true });
    let closed = false;
    return {
      location: 'disk',
      async write(data, offset) {
        await handle.seek(offset, SeekMode.Start);
        const bytes = new Uint8Array(data);
        let written = 0;
        while (written < bytes.length) {
          const count = await handle.write(bytes.subarray(written));
          if (!count) {
            throw new Error('Could not write to disk.');
          }
          written += count;
        }
      },
      async finish() {
        await handle.close();
        closed = true;
        return null;
      },
      async abort() {
        if (!closed) {
          await handle.close();
          closed = true;
        }
      },
      async dispose() {
        /* The user owns the chosen destination, including a partial file. */
      },
    };
  }
  if (navigator.storage?.getDirectory) {
    let root: FileSystemDirectoryHandle | undefined;
    const name = `dropy-${file.id}`;
    try {
      const estimate = await navigator.storage.estimate();
      if (estimate.quota && estimate.quota - (estimate.usage ?? 0) < file.size * 1.05) {
        throw new Error('Not enough browser storage for this file. Free some space and try again.');
      }
      root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      let closed = false;
      return {
        location: 'temporary browser storage',
        async write(data, offset) {
          await writer.write({ type: 'write', position: offset, data });
        },
        async finish() {
          await writer.close();
          closed = true;
          return handle.getFile();
        },
        async abort() {
          if (!closed) {
            await writer.abort();
            closed = true;
          }
          await root!.removeEntry(name).catch(() => {});
        },
        async dispose() {
          await root!.removeEntry(name).catch(() => {});
        },
      };
    } catch (error) {
      if (root) {
        await root.removeEntry(name).catch(() => {});
      }
      if (file.size > MAX_MEMORY_FILE || (error as Error).message.includes('Not enough')) {
        throw error;
      }
    }
  }
  if (file.size > MAX_MEMORY_FILE) {
    throw new Error(
      'This browser can receive up to 128 MiB per file. Use a browser with disk storage support, or the desktop app.',
    );
  }
  if (reservedMemory + file.size > MAX_MEMORY_FILE) {
    throw new Error(
      'The 128 MiB memory budget is full. Save and dismiss received files, then try again.',
    );
  }
  reservedMemory += file.size;
  let reserved = true;
  const release = () => {
    if (reserved) {
      reservedMemory -= file.size;
      reserved = false;
    }
  };
  const parts: ArrayBuffer[] = [];
  return {
    location: 'memory (128 MiB limit)',
    async write(data) {
      parts.push(data);
    },
    async finish() {
      const blob = new Blob(parts, { type: 'application/octet-stream' });
      parts.length = 0;
      return blob;
    },
    async abort() {
      parts.length = 0;
      release();
    },
    async dispose() {
      parts.length = 0;
      release();
    },
  };
}

export async function cleanOldTemporaryFiles() {
  if (!navigator.storage?.getDirectory) {
    return;
  }
  const root = await navigator.storage.getDirectory();
  const directory = root as FileSystemDirectoryHandle & {
    entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  };
  for await (const [name, handle] of directory.entries()) {
    if (!name.startsWith('dropy-') || handle.kind !== 'file') {
      continue;
    }
    const file = await (handle as FileSystemFileHandle).getFile();
    if (Date.now() - file.lastModified > 86400000) {
      await root.removeEntry(name).catch(() => {});
    }
  }
}
