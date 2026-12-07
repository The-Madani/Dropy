import { z } from 'zod';
import { localOrigin } from './connection';
import { deviceSchema, type Device } from '../../../../packages/protocol/src/index';

const runtimeSchema = z.object({
  origin: z.string().transform(localOrigin),
  networkUrls: z.array(z.string().transform(localOrigin)),
  protocolVersion: z.literal(1),
  nearby: z.array(deviceSchema.extend({ origin: z.string().transform(localOrigin) })).default([]),
  discoveryAvailable: z.boolean().default(false),
  certificate: z.array(z.number().int().min(0).max(255)).min(1).max(4096).optional(),
});

export type NativeRuntime = z.infer<typeof runtimeSchema>;

export function isNative(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function localRuntime(presence?: {
  discoverable: boolean;
  device?: Device;
}): Promise<NativeRuntime | undefined> {
  if (!isNative()) {
    return undefined;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return runtimeSchema.parse(await invoke<unknown>('local_runtime', presence));
}
