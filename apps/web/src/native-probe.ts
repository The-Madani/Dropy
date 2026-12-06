import { sha256 } from '@noble/hashes/sha2.js';
import { decodeChunk, encodeChunk } from '../../../packages/protocol/src';
import { NativeTransport } from './services/native-transport';
import { makeNativeSink } from './services/native-storage';
import { BaseDirectory, open, readDir } from '@tauri-apps/plugin-fs';
import type { TransportEvents } from './services/transport';

declare global {
  interface Window {
    __DROPY_RUN_NATIVE_PROBE__?: typeof runNativeTransportProbe;
  }
}

/** Included only in the opt-in probe build; the native probe explicitly starts it. */
export async function runNativeTransportProbe() {
  let resolveOpen!: () => void;
  let resolveReconnected!: () => void;
  let resolveInterrupted!: () => void;
  let resolveCheckpoint!: () => void;
  let reject!: (reason: unknown) => void;
  let resolveFile!: () => void;
  let opened = 0;
  let received = 0;
  let chunks = 0;
  const codes: string[] = [];
  const bytes = Uint8Array.from({ length: 2 * 1024 * 1024 }, (_, index) => index % 251);
  const file = new File([bytes], 'dropy-native-probe.bin');
  const reconnectOffset = file.size / 2;
  let expectedInterruption = false;
  const id = crypto.randomUUID();
  const sink = await makeNativeSink({ id, name: file.name, size: file.size, mime: file.type });
  const digest = sha256.create();
  const connection = new Promise<void>((resolve) => {
    resolveOpen = resolve;
  });
  const reconnection = new Promise<void>((resolve) => {
    resolveReconnected = resolve;
  });
  const interruption = new Promise<void>((resolve) => {
    resolveInterrupted = resolve;
  });
  const checkpoint = new Promise<void>((resolve) => {
    resolveCheckpoint = resolve;
  });
  const failure = new Promise<never>((_, rejectFailure) => {
    reject = rejectFailure;
  });
  const completed = new Promise<void>((resolve) => {
    resolveFile = resolve;
  });
  const events = (): TransportEvents => ({
    signal: () => undefined,
    state: () => undefined,
    open: (code) => {
      codes.push(code);
      if (++opened === 2) {
        resolveOpen();
      } else if (opened === 4) {
        resolveReconnected();
      }
    },
    message: () => undefined,
    drain: () => undefined,
    error: (error) => reject(error),
  });
  const firstEvents = events();
  const secondEvents = events();
  const first = new NativeTransport(true, firstEvents);
  let second = new NativeTransport(false, secondEvents);
  firstEvents.error = (error) => {
    if (expectedInterruption) {
      expectedInterruption = false;
      resolveInterrupted();
    } else {
      reject(error);
    }
  };
  firstEvents.signal = (signal) => {
    void second.handleSignal(signal).catch(reject);
  };
  secondEvents.signal = (signal) => {
    void first.handleSignal(signal).catch(reject);
  };
  secondEvents.message = async (data) => {
    if (typeof data !== 'string') {
      await second.send(data);
    }
  };
  firstEvents.message = async (data) => {
    if (typeof data === 'string') {
      throw new Error('The probe expected a binary file chunk.');
    }
    const chunk = decodeChunk(data);
    if (chunk.id !== id || chunk.offset !== received) {
      throw new Error('The native probe received an out-of-order chunk.');
    }
    await sink.write(chunk.data, chunk.offset);
    received += chunk.data.byteLength;
    chunks++;
    digest.update(new Uint8Array(chunk.data));
    if (received === reconnectOffset) {
      resolveCheckpoint();
    }
    if (received === file.size) {
      resolveFile();
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const operation = (async () => {
      await Promise.all([first.start(), second.start()]);
      await connection;
      if (codes[0] !== codes[1]) {
        throw new Error('The native verification codes did not match.');
      }
      const sendRange = async (start: number, end: number) => {
        for (let offset = start; offset < end; offset += 16_384) {
          await first.send(
            encodeChunk(id, offset, await file.slice(offset, offset + 16_384).arrayBuffer()),
          );
        }
      };
      await sendRange(0, reconnectOffset);
      await checkpoint;
      // Close the actual native TLS socket after a received checkpoint, then replace
      // the responder. The initiator must reconnect through the ordinary IPC adapter.
      expectedInterruption = true;
      second.close();
      await interruption;
      second = new NativeTransport(false, secondEvents);
      await second.start();
      await reconnection;
      if (codes.length !== 4 || codes.some((code) => code !== codes[0])) {
        throw new Error('The native verification code changed during reconnection.');
      }
      await sendRange(reconnectOffset, file.size);
      await completed;
      const actual = Array.from(digest.digest(), (value) =>
        value.toString(16).padStart(2, '0'),
      ).join('');
      const expectedDigest = sha256(bytes);
      const expected = Array.from(expectedDigest, (value) =>
        value.toString(16).padStart(2, '0'),
      ).join('');
      if (actual !== expected) {
        throw new Error('The native file checksum did not match.');
      }
      const options = { baseDir: BaseDirectory.AppCache };
      const entries = (await readDir('dropy-receive', options)).filter((entry) => entry.isFile);
      if (entries.length !== 1) {
        throw new Error('The probe expected one private staging file.');
      }
      const staged = await open(`dropy-receive/${entries[0].name}`, { ...options, read: true });
      const storedHash = sha256.create();
      const buffer = new Uint8Array(64 * 1024);
      let storedBytes = 0;
      try {
        let count;
        while ((count = await staged.read(buffer))) {
          storedHash.update(buffer.subarray(0, count));
          storedBytes += count;
        }
      } finally {
        await staged.close();
      }
      if (
        storedBytes !== file.size ||
        storedHash.digest().some((value, i) => value !== expectedDigest[i])
      ) {
        throw new Error('The private staging file checksum did not match.');
      }
      await sink.abort();
      if ((await readDir('dropy-receive', options)).length) {
        throw new Error('The cancelled staging file was not removed.');
      }
      return {
        passed: true,
        fileBytes: file.size,
        chunks,
        sha256: actual,
        verificationMatched: true,
        binaryIpc: true,
        reconnected: true,
        reconnectOffset,
        privateStorageVerified: true,
      };
    })();
    return await Promise.race([
      operation,
      failure,
      new Promise<never>((_, rejectTimeout) => {
        timer = setTimeout(
          () => rejectTimeout(new Error('The native file probe timed out.')),
          45_000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
    first.close();
    second.close();
    await sink.abort();
  }
}
