import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Browser, type Download, type Page } from '@playwright/test';

/**
 * Real browser-to-browser transfers. Each test opens two isolated browser
 * contexts (separate storage, separate RTCPeerConnections), pairs them via
 * the real signaling server and moves real bytes over a WebRTC DataChannel.
 */

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

async function downloadedHash(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  const hash = createHash('sha256');
  for await (const chunk of stream) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function twoDevices(
  browser: Browser,
): Promise<{ sender: Page; receiver: Page; close: () => Promise<void> }> {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const sender = await a.newPage();
  const receiver = await b.newPage();
  return {
    sender,
    receiver,
    close: async () => Promise.all([a.close(), b.close()]).then(() => undefined),
  };
}

async function openRoom(sender: Page): Promise<string> {
  await sender.getByTestId('create-room').click();
  const panel = sender.locator('[data-share-link]');
  await expect(panel).toBeVisible();
  await expect(sender.getByTestId('qr-code')).toBeVisible();
  return (await panel.getAttribute('data-share-link'))!;
}

test('sends several files via the QR link and verifies them byte for byte', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const big = randomBytes(6 * 1024 * 1024 + 321);
  const small = Buffer.from('hello from droply\n');
  const empty = Buffer.alloc(0);

  await sender.goto('/');
  await sender.getByTestId('file-input').setInputFiles([
    { name: 'big.bin', mimeType: 'application/octet-stream', buffer: big },
    { name: 'note.txt', mimeType: 'text/plain', buffer: small },
    { name: 'empty.dat', mimeType: 'application/octet-stream', buffer: empty },
  ]);
  await expect(sender.getByTestId('selection-summary')).toContainText('3 files');
  const link = await openRoom(sender);
  expect(link).toMatch(/\/r\/[A-Za-z0-9_-]{22}#k=[A-Za-z0-9_-]{43}$/);

  // Receiver: sees the offer, accepts explicitly.
  await receiver.goto(link);
  await expect(receiver.getByRole('heading', { name: '3 files' })).toBeVisible();
  await expect(receiver).not.toHaveURL(/#k=/); // secret removed from the address bar
  await receiver.getByTestId('accept-join').click();
  await expect(receiver.getByText('Waiting for approval')).toBeVisible();

  // Sender: approves the device; nothing is sent before that.
  await sender.getByRole('button', { name: 'Approve and send' }).click();

  await expect(receiver.getByTestId('transfer-card')).toHaveAttribute('data-status', 'completed', {
    timeout: 60_000,
  });
  await expect(sender.getByTestId('transfer-card')).toHaveAttribute('data-status', 'completed');
  await expect(receiver.locator('[data-testid=file-row][data-status=verified]')).toHaveCount(3);
  await expect(receiver.getByText(/Direct|Through a relay/)).toBeVisible();

  const [bigDownload] = await Promise.all([
    receiver.waitForEvent('download'),
    receiver.getByRole('button', { name: 'Download big.bin' }).click(),
  ]);
  expect(bigDownload.suggestedFilename()).toBe('big.bin');
  expect(await downloadedHash(bigDownload)).toBe(sha256(big));

  const [noteDownload] = await Promise.all([
    receiver.waitForEvent('download'),
    receiver.getByRole('button', { name: 'Download note.txt' }).click(),
  ]);
  expect(await downloadedHash(noteDownload)).toBe(sha256(small));

  // Closing the room ends it for the receiver, who keeps the finished files.
  await sender.getByRole('button', { name: 'Done' }).click();
  await expect(receiver.getByText('The room is closed.', { exact: false })).toBeVisible();
  await expect(receiver.locator('[data-testid=file-row][data-status=verified]')).toHaveCount(3);
  await close();
});

test('joins with the typed pairing code and keeps folder structure', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const dir = mkdtempSync(path.join(tmpdir(), 'droply-e2e-'));
  const root = path.join(dir, 'Trip');
  mkdirSync(path.join(root, 'day1'), { recursive: true });
  const photo = randomBytes(300_000);
  writeFileSync(path.join(root, 'day1', 'photo.jpg'), photo);
  writeFileSync(path.join(root, 'notes.md'), '# Trip\n');

  await sender.goto('/');
  await sender.getByTestId('folder-input').setInputFiles(root);
  await expect(sender.getByTestId('selection-summary')).toContainText('2 files');
  await openRoom(sender);
  const code = (await sender.getByTestId('pairing-code').textContent())!.trim();

  await receiver.goto('/join');
  await receiver.getByLabel('Pairing code').fill(code.toLowerCase());
  await receiver.getByRole('button', { name: 'Find room' }).click();
  await expect(receiver.getByRole('heading', { name: '2 files' })).toBeVisible();
  await receiver.getByTestId('accept-join').click();
  await sender.getByRole('button', { name: 'Approve and send' }).click();

  await expect(receiver.getByTestId('transfer-card')).toHaveAttribute('data-status', 'completed', {
    timeout: 60_000,
  });
  await expect(receiver.getByText('Trip/day1/photo.jpg')).toBeVisible();
  await expect(receiver.getByText('Trip/notes.md')).toBeVisible();

  const [download] = await Promise.all([
    receiver.waitForEvent('download'),
    receiver.getByRole('button', { name: 'Download photo.jpg' }).click(),
  ]);
  expect(await downloadedHash(download)).toBe(sha256(photo));
  await close();
});

test('the sender can decline a device, and nothing is transferred', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await sender.goto('/');
  await sender
    .getByTestId('file-input')
    .setInputFiles([{ name: 'secret.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
  const link = await openRoom(sender);

  await receiver.goto(link);
  await receiver.getByTestId('accept-join').click();
  await sender.getByRole('button', { name: 'Decline' }).click();
  await expect(receiver.getByText('declined this device')).toBeVisible();
  await expect(receiver.getByTestId('transfer-card')).toHaveCount(0);
  await close();
});

test('rejects an invalid or tampered room link', async ({ page }) => {
  await page.goto('/r/AAAAAAAAAAAAAAAAAAAAAA#k=' + 'b'.repeat(43));
  await expect(page.getByRole('heading', { name: 'Can’t open this room' })).toBeVisible();
  await page.goto('/r/AAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByText('This link is incomplete')).toBeVisible();
});

test('cancels a transfer in progress from the receiver', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await sender.goto('/');
  await sender.getByTestId('file-input').setInputFiles([
    {
      name: 'huge.bin',
      mimeType: 'application/octet-stream',
      buffer: randomBytes(40 * 1024 * 1024),
    },
  ]);
  const link = await openRoom(sender);
  await receiver.goto(link);
  await receiver.getByTestId('accept-join').click();
  await sender.getByRole('button', { name: 'Approve and send' }).click();

  const card = receiver.getByTestId('transfer-card');
  await expect(card).toHaveAttribute('data-status', /transferring|paused/);
  await receiver.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toHaveAttribute('data-status', 'cancelled');
  await expect(sender.getByTestId('transfer-card')).toHaveAttribute('data-status', 'cancelled');
  await close();
});

test('streams a large file with bounded buffering and verifies it', async ({ browser }) => {
  test.setTimeout(180_000);
  const { sender, receiver, close } = await twoDevices(browser);
  // Playwright caps in-memory uploads at 50 MB, so write the fixture to disk.
  const dir = mkdtempSync(path.join(tmpdir(), 'droply-large-'));
  const file = path.join(dir, 'large.bin');
  const block = randomBytes(1024 * 1024);
  const hash = createHash('sha256');
  const parts: Buffer[] = [];
  for (let i = 0; i < 160; i++) {
    const part = Buffer.from(block);
    part.writeUInt32BE(i, 0); // make every MiB distinct so reordering would be caught
    parts.push(part);
    hash.update(part);
  }
  writeFileSync(file, Buffer.concat(parts));
  const expected = hash.digest('hex');

  await sender.goto('/');
  await sender.getByTestId('file-input').setInputFiles(file);
  const link = await openRoom(sender);
  await receiver.goto(link);
  await receiver.getByTestId('accept-join').click();
  await sender.getByRole('button', { name: 'Approve and send' }).click();

  await expect(receiver.getByTestId('transfer-card')).toHaveAttribute('data-status', 'completed', {
    timeout: 150_000,
  });
  const [download] = await Promise.all([
    receiver.waitForEvent('download'),
    receiver.getByRole('button', { name: 'Download large.bin' }).click(),
  ]);
  expect(await downloadedHash(download)).toBe(expected);
  await close();
});
