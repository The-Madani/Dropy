import { test, expect, type Page, type Browser } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { open, rm } from 'node:fs/promises';

async function pair(browser: Browser, useCode = false) {
  const first = await browser.newContext({ acceptDownloads: true, colorScheme: 'light' });
  const second = await browser.newContext({ acceptDownloads: true, colorScheme: 'light' });
  const firstName = `Laptop ${randomUUID().slice(0, 8)}`;
  await first.addInitScript((name) => {
    localStorage.setItem('dropy.settings', JSON.stringify({ name }));
  }, firstName);
  const a = await first.newPage(),
    b = await second.newPage();
  await Promise.all([a.goto('/'), b.goto('/')]);
  await a.getByRole('button', { name: 'Add device', exact: true }).click();
  await a.getByRole('button', { name: 'My QR code', exact: true }).click();
  const invitation = a.getByRole('button', { name: 'Copy pairing code' });
  await expect(invitation).toHaveText(/^\d{4}\s?\d{4}$/);
  const code = (await invitation.innerText()).replace(/\s/g, '');
  expect(code).toMatch(/^\d{8}$/);
  await a.getByRole('button', { name: 'Close dialog', exact: true }).click();
  // Most scenarios use public device requests to respect the production limit of
  // five invitation attempts per minute. One real transfer still uses the code.
  if (useCode) {
    await b.getByRole('button', { name: 'Add device', exact: true }).click();
    await b.getByLabel('Pairing code or invitation link').fill(code);
    await b.getByRole('dialog').getByRole('button', { name: 'Connect', exact: true }).click();
  } else {
    await b
      .locator('.device-row')
      .filter({ hasText: firstName })
      .getByRole('button', { name: 'Connect', exact: true })
      .click();
  }
  await a.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(a.getByText('Connected · encrypted', { exact: false })).toBeVisible();
  await expect(b.getByText('Connected · encrypted', { exact: false })).toBeVisible();
  expect(await a.locator('.verification').innerText()).toEqual(
    await b.locator('.verification').innerText(),
  );
  return {
    a,
    b,
    close: async () => {
      await first.close();
      await second.close();
    },
  };
}
async function offer(a: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await a.locator('input[type=file]').setInputFiles(files);
  await a.getByRole('dialog').getByRole('button', { name: 'Send files', exact: true }).click();
}
test('starts in English with honest empty states and a responsive dark mode', async ({ page }) => {
  const securityErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Content Security Policy')) {
      securityErrors.push(message.text());
    }
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Transfer files', exact: true })).toBeVisible();
  await expect(page.getByText('Your files will appear here')).toBeVisible();
  await expect(page.locator('.transfer-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Appearance', exact: true }).selectOption('dark');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('fa');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  expect(securityErrors).toEqual([]);
});
test('explains an unavailable WebView transport without offering a broken invitation', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'RTCPeerConnection', { value: undefined, configurable: true });
    Object.defineProperty(window, 'RTCDataChannel', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('A native transport is required.');
  await expect(
    page.getByRole('button', { name: 'Transfer unavailable', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.connection-dot.online')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Send files', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Add device', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('fa');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText('لایهٔ انتقال بومی باید تکمیل شود.');
  expect(errors).toEqual([]);
});
test('transfers multiple real files, including an empty file, byte for byte', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser, true);
  try {
    const binary = Buffer.alloc(1024 * 1024 + 137);
    for (let i = 0; i < binary.length; i++) {
      binary[i] = i % 251;
    }
    const files = [
      {
        name: 'hello.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Hello from Dropy. سلام از دراپی'),
      },
      { name: 'binary.dat', mimeType: 'application/octet-stream', buffer: binary },
      { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) },
    ];
    await offer(a, files);
    await expect(b.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await b.getByRole('button', { name: 'Accept', exact: true }).first().click();
    }
    await expect(a.locator('.transfer-row.completed')).toHaveCount(3);
    await expect(b.locator('.transfer-row.completed')).toHaveCount(3);
    for (const file of files) {
      const row = b.locator('.transfer-row').filter({ hasText: file.name });
      const downloadEvent = b.waitForEvent('download');
      await row.getByRole('link', { name: 'Save file' }).click();
      const download = await downloadEvent;
      expect(download.suggestedFilename()).toBe(file.name);
      expect(await readFile((await download.path())!)).toEqual(file.buffer);
    }
    await expect(a.locator('.transfer-row')).toHaveCount(3);
    await a.getByRole('button', { name: 'Sent', exact: true }).click();
    await expect(a.locator('.transfer-row')).toHaveCount(3);
    await a.getByRole('button', { name: 'Received', exact: true }).click();
    await expect(a.getByText('No matching transfers')).toBeVisible();
    await b.getByRole('button', { name: 'Text or link', exact: true }).click();
    await b.getByLabel('Your message').fill('https://example.org/ A real Dropy message.');
    await b.getByRole('button', { name: 'Send message', exact: true }).click();
    await expect(a.getByText('Accept to view this message.')).toBeVisible();
    await a.getByRole('button', { name: 'View message' }).click();
    await expect(a.locator('.message p')).toHaveText('https://example.org/ A real Dropy message.');
    await expect(b.locator('.message p')).toHaveText('https://example.org/ A real Dropy message.');
  } finally {
    await close();
  }
});
test('declines files without transferring their contents', async ({ browser }) => {
  const { a, b, close } = await pair(browser);
  try {
    await offer(a, [
      { name: 'decline.txt', mimeType: 'text/plain', buffer: Buffer.from('Do not transfer') },
    ]);
    await b.getByRole('button', { name: 'Decline decline.txt' }).click();
    await expect(a.locator('.transfer-row.cancelled')).toHaveCount(1);
    await expect(b.locator('.transfer-row.cancelled')).toHaveCount(1);
    await expect(b.getByRole('link', { name: 'Save file' })).toHaveCount(0);
  } finally {
    await close();
  }
});
test('resumes at the receiver checkpoint after an injected send interruption', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser);
  try {
    await a.evaluate(() => {
      const original = RTCDataChannel.prototype.send;
      let sent = 0,
        interrupted = false;
      RTCDataChannel.prototype.send = new Proxy(original, {
        apply(target, channel: RTCDataChannel, args: unknown[]) {
          const [data] = args;
          if (data instanceof ArrayBuffer) {
            sent += data.byteLength;
            if (sent > 300000 && !interrupted) {
              interrupted = true;
              throw new Error('Test: temporary send interruption');
            }
          }
          return Reflect.apply(target, channel, args);
        },
      });
    });
    const buffer = Buffer.alloc(2 * 1024 * 1024, 73);
    await offer(a, [{ name: 'resume.bin', mimeType: 'application/octet-stream', buffer }]);
    await b.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(a.getByRole('button', { name: 'Resume resume.bin' })).toBeVisible();
    await a.getByRole('button', { name: 'Resume resume.bin' }).click();
    await expect(a.locator('.transfer-row.completed')).toHaveCount(1);
    const event = b.waitForEvent('download');
    await b.getByRole('link', { name: 'Save file' }).click();
    const download = await event;
    expect(await readFile((await download.path())!)).toEqual(buffer);
  } finally {
    await close();
  }
});

test('streams a 140 MiB file through browser disk storage and verifies its downloaded digest', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180000);
  const path = testInfo.outputPath('large-source.bin');
  const file = await open(path, 'w');
  const block = Buffer.alloc(1024 * 1024);
  for (let i = 0; i < block.length; i++) {
    block[i] = (i * 17 + 31) % 251;
  }
  const expectedHash = createHash('sha256');
  try {
    for (let i = 0; i < 140; i++) {
      await file.write(block);
      expectedHash.update(block);
    }
  } finally {
    await file.close();
  }
  const { a, b, close } = await pair(browser);
  try {
    await a.locator('input[type=file]').setInputFiles(path);
    await a.getByRole('dialog').getByRole('button', { name: 'Send files', exact: true }).click();
    await b.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(a.locator('.transfer-row.completed')).toHaveCount(1, { timeout: 140000 });
    const event = b.waitForEvent('download');
    await b.getByRole('link', { name: 'Save file' }).click();
    const download = await event;
    const actualHash = createHash('sha256');
    for await (const chunk of createReadStream((await download.path())!)) {
      actualHash.update(chunk);
    }
    expect(actualHash.digest('hex')).toBe(expectedHash.digest('hex'));
  } finally {
    await close();
    await rm(path, { force: true });
  }
});

test('cancels an in-progress file on both peers', async ({ browser }) => {
  const { a, b, close } = await pair(browser);
  try {
    await offer(a, [
      {
        name: 'cancel.bin',
        mimeType: 'application/octet-stream',
        buffer: Buffer.alloc(16 * 1024 * 1024, 47),
      },
    ]);
    await b.getByRole('button', { name: 'Accept', exact: true }).click();
    await a.getByRole('button', { name: 'Cancel cancel.bin' }).click();
    await expect(a.locator('.transfer-row.cancelled')).toHaveCount(1);
    await expect(b.locator('.transfer-row.cancelled')).toHaveCount(1);
    await expect(b.getByRole('link', { name: 'Save file' })).toHaveCount(0);
  } finally {
    await close();
  }
});

test('fits mobile, tablet and desktop without horizontal overflow or runtime errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('heading', { name: 'Transfer files', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expect(page.getByRole('button', { name: 'Send files', exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('keeps the closed mobile navigation out of keyboard focus and opens it on request', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.sidebar')).toBeHidden();
  const menu = page.getByRole('button', { name: 'Open navigation', exact: true });
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
});

test('keeps file approval above the workspace, including from Settings on a phone', async ({
  browser,
}) => {
  const { a, b, close } = await pair(browser);
  try {
    await b.getByRole('button', { name: 'Settings', exact: true }).click();
    await b.setViewportSize({ width: 390, height: 844 });
    await offer(a, [
      { name: 'approval.txt', mimeType: 'text/plain', buffer: Buffer.from('A visible decision') },
    ]);
    const attention = b.getByRole('region', { name: 'Waiting for you', exact: true });
    await expect(attention.getByText('approval.txt', { exact: true })).toBeVisible();
    const accept = attention.getByRole('button', { name: 'Accept', exact: true });
    const box = await accept.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThan(600);
    await accept.click();
    await expect(b.getByRole('heading', { name: 'Transfer files', exact: true })).toBeVisible();
    await expect(b.locator('.transfer-row.completed')).toHaveCount(1);
    await expect(b.locator('.attention-section')).toHaveCount(0);
    await expect(b.locator('.transfer-row')).toHaveCount(1);
    await b
      .getByRole('button', { name: 'Discard temporary copy of approval.txt', exact: true })
      .click();
    await expect(b.locator('.transfer-row')).toHaveCount(1);
    await expect(b.getByRole('link', { name: 'Save file' })).toHaveCount(0);
    await b.reload();
    await expect(b.locator('.transfer-row')).toHaveCount(1);
  } finally {
    await close();
  }
});

test('routes back through the dialog, menu and screen before asking to exit (simulated native adapter)', async ({
  page,
}) => {
  test.skip(
    !process.env.DROPY_E2E_BASE_URL,
    'The adapter simulation uses the unbundled development module. Real native back events require a device.',
  );
  await page.route('**/src/services/navigation.ts*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `export async function observeNativeNavigation(handlers) {
      const back = () => handlers.back();
      const close = () => handlers.close();
      window.addEventListener('dropy-test-back', back);
      window.addEventListener('dropy-test-close', close);
      return () => {
        window.removeEventListener('dropy-test-back', back);
        window.removeEventListener('dropy-test-close', close);
      };
    }
    export async function exitNativeApp() { document.documentElement.dataset.testExit = 'confirmed'; }`,
    }),
  );
  const back = () => page.evaluate(() => window.dispatchEvent(new Event('dropy-test-back')));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add device', exact: true }).click();
  await back();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await back();
  await expect(page.locator('.sidebar')).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await back();
  await expect(page.getByRole('heading', { name: 'Transfer files', exact: true })).toBeVisible();
  await back();
  await expect(page.getByRole('dialog', { name: 'Exit Dropy?', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stay in Dropy' })).toBeFocused();
  await expect(page.locator('html')).not.toHaveAttribute('data-test-exit');
  await back();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('dropy-test-close')));
  await page.getByRole('button', { name: 'Stay in Dropy' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await back();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-test-exit', 'confirmed');
});
