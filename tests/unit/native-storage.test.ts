import { beforeEach, describe, expect, it, vi } from 'vitest';
import { save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';
import { open, remove, type FileHandle } from '@tauri-apps/plugin-fs';
import { makeNativeSink } from '../../apps/web/src/services/native-storage';

vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppCache: 16 },
  SeekMode: { Start: 0 },
  mkdir: vi.fn(),
  open: vi.fn(),
  readDir: vi.fn(),
  remove: vi.fn(),
  stat: vi.fn(),
}));

function memoryFile(capacity: number, partial = Infinity) {
  const bytes = new Uint8Array(capacity);
  let position = 0;
  const handle = {
    close: vi.fn(async () => {}),
    seek: vi.fn(async (offset: number) => (position = offset)),
    write: vi.fn(async (data: Uint8Array) => {
      const count = Math.min(data.length, partial);
      bytes.set(data.subarray(0, count), position);
      position += count;
      return count;
    }),
    read: vi.fn(async (buffer: Uint8Array) => {
      const count = Math.min(buffer.length, capacity - position, partial);
      buffer.set(bytes.subarray(position, position + count));
      position += count;
      return count || null;
    }),
  };
  return { bytes, handle };
}

const metadata = (size: number) => ({
  id: 'test-file',
  name: 'آزمایش.txt',
  size,
  mime: 'text/plain',
});

function setup(size: number, partial = Infinity) {
  const staging = memoryFile(size, partial);
  const destination = memoryFile(size, partial);
  vi.mocked(open)
    .mockResolvedValueOnce(staging.handle as unknown as FileHandle)
    .mockResolvedValueOnce(destination.handle as unknown as FileHandle);
  vi.mocked(save).mockResolvedValue('content://documents/new-file');
  return { staging, destination };
}

beforeEach(() => vi.resetAllMocks());

describe('native receive storage', () => {
  it('stages resumed chunks and exports bounded, sequential writes to a document URI', async () => {
    const bytes = Uint8Array.from({ length: 150000 }, (_, i) => i % 251);
    const { staging, destination } = setup(bytes.length, 7777);
    const sink = await makeNativeSink(metadata(bytes.length));
    await sink.write(bytes.slice(0, 40000).buffer, 0);
    await sink.write(bytes.slice(40000).buffer, 40000);
    expect(staging.handle.seek).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);

    expect(await sink.finish()).toBeNull();
    expect(destination.bytes).toEqual(bytes);
    expect(destination.handle.seek).not.toHaveBeenCalled();
    expect(
      Math.max(...staging.handle.read.mock.calls.map(([buffer]) => buffer.length)),
    ).toBeLessThanOrEqual(65536);
    expect(open).toHaveBeenLastCalledWith('content://documents/new-file', {
      read: false,
      write: true,
      create: true,
      truncate: true,
    });
    expect(staging.handle.close).toHaveBeenCalledOnce();
    expect(destination.handle.close).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    await sink.dispose();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('discards a rejected or corrupt receive without opening a user document', async () => {
    const { staging } = setup(4);
    const sink = await makeNativeSink(metadata(4));
    await sink.write(new Uint8Array([1, 2]).buffer, 0);
    await sink.abort();
    await sink.dispose();
    expect(staging.handle.close).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(1);
    await expect(sink.write(new Uint8Array([3]).buffer, 2)).rejects.toThrow('cancelled');
  });

  it('rejects incomplete files and unexpected offsets before prompting to save', async () => {
    setup(4);
    const sink = await makeNativeSink(metadata(4));
    await expect(sink.write(new Uint8Array([1]).buffer, 2)).rejects.toThrow('offset');
    await sink.write(new Uint8Array([1, 2]).buffer, 0);
    await expect(sink.finish()).rejects.toThrow('incomplete');
    expect(save).not.toHaveBeenCalled();
    await sink.abort();
  });

  it('does not open the destination if cancelled while the system picker is open', async () => {
    setup(0);
    let choose!: (path: string) => void;
    vi.mocked(save).mockReturnValue(
      new Promise((resolve) => {
        choose = resolve;
      }),
    );
    const sink = await makeNativeSink(metadata(0));
    const finished = expect(sink.finish()).rejects.toThrow('cancelled');
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    const aborted = sink.abort();
    choose('content://documents/new-file');
    await finished;
    await aborted;
    expect(open).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('exports an empty file without reading or writing chunks', async () => {
    const { staging, destination } = setup(0);
    const sink = await makeNativeSink(metadata(0));
    await sink.finish();
    expect(staging.handle.read).not.toHaveBeenCalled();
    expect(destination.handle.write).not.toHaveBeenCalled();
    expect(destination.handle.close).toHaveBeenCalledOnce();
  });

  it('closes a failing provider and leaves its document under user ownership', async () => {
    const { destination } = setup(4);
    destination.handle.write.mockRejectedValueOnce(new Error('Provider full'));
    const sink = await makeNativeSink(metadata(4));
    await sink.write(new Uint8Array([1, 2, 3, 4]).buffer, 0);
    await expect(sink.finish()).rejects.toThrow('Provider full');
    expect(destination.handle.close).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    await sink.abort();
    expect(remove).toHaveBeenCalledWith(
      expect.stringMatching(/^dropy-receive\//),
      expect.anything(),
    );
  });

  it('stops a zero-byte write instead of spinning forever', async () => {
    const { staging } = setup(1);
    staging.handle.write.mockResolvedValueOnce(0);
    const sink = await makeNativeSink(metadata(1));
    await expect(sink.write(new Uint8Array([1]).buffer, 0)).rejects.toThrow('write');
    await sink.abort();
  });

  it('queues document pickers while completed files wait to export', async () => {
    const handles = Array.from({ length: 4 }, () => memoryFile(0).handle);
    for (const handle of handles) {
      vi.mocked(open).mockResolvedValueOnce(handle as unknown as FileHandle);
    }
    let choose!: (path: string) => void;
    vi.mocked(save)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            choose = resolve;
          }),
      )
      .mockResolvedValueOnce('content://documents/second');
    const first = await makeNativeSink(metadata(0));
    const second = await makeNativeSink(metadata(0));
    const exporting = [first.finish(), second.finish()];
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(open).toHaveBeenCalledTimes(2);
    choose('content://documents/first');
    await Promise.all(exporting);
    expect(save).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledTimes(4);
  });
  it('uses atomic native export for desktop paths without truncating the destination through IPC', async () => {
    setup(0);
    vi.mocked(save).mockResolvedValue('/home/test/received.txt');
    const sink = await makeNativeSink(metadata(0));
    await sink.finish();
    expect(invoke).toHaveBeenCalledWith('native_export_receive', {
      id: expect.any(String),
      destination: '/home/test/received.txt',
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledOnce();
  });
});
