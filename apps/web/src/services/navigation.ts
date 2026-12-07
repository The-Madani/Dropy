import { isNative } from './runtime';

/** Use Tauri's Android back dispatcher; never use web history as an exit guard. */
export async function observeNativeNavigation(handlers: { back(): void; close(): void }) {
  if (!isNative()) {
    return () => {};
  }
  if (/Android/i.test(navigator.userAgent)) {
    const { onBackButtonPress } = await import('@tauri-apps/api/app');
    const listener = await onBackButtonPress(handlers.back);
    return () => {
      void listener.unregister();
    };
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    handlers.close();
  });
}

/** Called only by the explicit confirmation action. Android finishes its activity gracefully. */
export async function exitNativeApp() {
  if (isNative()) {
    const { exit } = await import('@tauri-apps/api/app');
    await exit(0);
  }
}
