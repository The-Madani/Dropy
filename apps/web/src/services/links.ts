import { isNative } from './runtime';

export function webLink(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // Ordinary message text is not a link.
  }
  return undefined;
}

export async function openWebLink(value: string): Promise<void> {
  const url = webLink(value);
  if (!url) {
    throw new Error('Only HTTP and HTTPS links can be opened.');
  }
  if (isNative()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
