import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exit, onBackButtonPress } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isNative } from '../../apps/web/src/services/runtime';
import { exitNativeApp, observeNativeNavigation } from '../../apps/web/src/services/navigation';

vi.mock('@tauri-apps/api/app', () => ({ exit: vi.fn(), onBackButtonPress: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }));
vi.mock('../../apps/web/src/services/runtime', () => ({ isNative: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isNative).mockReturnValue(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('native exit guard', () => {
  it('takes over Android back and never exits from the back event itself', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Android 12' });
    const unregister = vi.fn();
    vi.mocked(onBackButtonPress).mockResolvedValue({ unregister } as never);
    const back = vi.fn();
    const stop = await observeNativeNavigation({ back, close: vi.fn() });
    vi.mocked(onBackButtonPress).mock.calls[0][0]({ canGoBack: false });
    expect(back).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    stop();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('prevents desktop window closure before requesting confirmation', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Linux' });
    const onCloseRequested = vi.fn().mockResolvedValue(vi.fn());
    vi.mocked(getCurrentWindow).mockReturnValue({ onCloseRequested } as never);
    const close = vi.fn();
    await observeNativeNavigation({ back: vi.fn(), close });
    const preventDefault = vi.fn();
    onCloseRequested.mock.calls[0][0]({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
    await exitNativeApp();
    expect(exit).toHaveBeenCalledWith(0);
  });

  it('leaves ordinary browser navigation alone', async () => {
    vi.mocked(isNative).mockReturnValue(false);
    await observeNativeNavigation({ back: vi.fn(), close: vi.fn() });
    await exitNativeApp();
    expect(onBackButtonPress).not.toHaveBeenCalled();
    expect(getCurrentWindow).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });
});
