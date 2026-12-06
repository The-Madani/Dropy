import { z } from 'zod';
import { localOrigin } from './connection';

const runtimeSchema = z.object({
  origin: z.string().transform(localOrigin),
  networkUrls: z.array(z.string().transform(localOrigin)),
  protocolVersion: z.literal(1),
});

export type NativeRuntime = z.infer<typeof runtimeSchema>;

export function isNative(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function localRuntime(): Promise<NativeRuntime | undefined> {
  if (!isNative()) {
    return undefined;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return runtimeSchema.parse(await invoke<unknown>('local_runtime'));
}
