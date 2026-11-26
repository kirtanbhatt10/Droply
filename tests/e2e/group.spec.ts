import { createHash, randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

/**
 * Group sharing: one sender, two receivers, each with its own approval and
 * its own RTCPeerConnection. Both must receive identical, verified bytes.
 */
test('sends one batch to two approved devices', async ({ browser }) => {
  const senderCtx = await browser.newContext();
  await senderCtx.addInitScript(() => {
    localStorage.setItem(
      'droply:settings:v1',
      JSON.stringify({ allowGroup: true, maxParticipants: 3 }),
    );
  });
  const sender = await senderCtx.newPage();
  const receivers = await Promise.all([browser.newContext(), browser.newContext()]).then((ctxs) =>
    Promise.all(ctxs.map((c) => c.newPage())),
  );

  const payload = randomBytes(2 * 1024 * 1024 + 5);
  const expected = createHash('sha256').update(payload).digest('hex');

  await sender.goto('/');
  await sender
    .getByTestId('file-input')
    .setInputFiles([{ name: 'shared.bin', mimeType: 'application/octet-stream', buffer: payload }]);
  await sender.getByTestId('create-room').click();
  const link = (await sender.locator('[data-share-link]').getAttribute('data-share-link'))!;

  for (const receiver of receivers) {
    await receiver.goto(link);
    await receiver.getByTestId('accept-join').click();
    await sender.getByRole('button', { name: 'Approve and send' }).first().click();
  }

  // The QR stays visible in group rooms so more devices can join.
  await expect(sender.locator('[data-share-link]')).toBeVisible();
  await expect(sender.locator('[data-testid=transfer-card][data-status=completed]')).toHaveCount(
    2,
    { timeout: 60_000 },
  );

  for (const receiver of receivers) {
    await expect(receiver.getByTestId('transfer-card')).toHaveAttribute('data-status', 'completed');
    const [download] = await Promise.all([
      receiver.waitForEvent('download'),
      receiver.getByRole('button', { name: 'Download shared.bin' }).click(),
    ]);
    const hash = createHash('sha256');
    for await (const chunk of await download.createReadStream()) hash.update(chunk as Buffer);
    expect(hash.digest('hex')).toBe(expected);
  }
  await senderCtx.close();
});
