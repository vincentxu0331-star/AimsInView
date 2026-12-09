import assert from 'node:assert/strict';
import { chromium, expect, webkit } from '@playwright/test';

const baseURL = `http://127.0.0.1:${process.env.SYNC_PREVIEW_PORT ?? 4181}`;
const browser = process.env.SYNC_PREVIEW_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const writePath = '/rest/v1/rpc/push_personal_growth_delta';
const pullPath = '/rest/v1/rpc/pull_personal_growth_delta';
const preview = (page) => page.getByRole('button', { name: '预览同步', exact: true });
const confirm = (page) => page.getByRole('button', { name: '确认并开始同步', exact: true });

async function newDevice() {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  await context.route((url) => url.origin !== baseURL, (route) => route.abort());
  const page = await context.newPage();
  await page.goto('/#settings');
  await page.getByLabel('邮箱').fill('preview@example.test');
  await page.getByLabel('密码').fill('Preview-demo-only');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(preview(page)).toBeEnabled();
  return page;
}

try {
  const sender = await newDevice();
  await sender.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('PersonalGrowth');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('quickNotes', 'readwrite');
      const now = new Date().toISOString();
      for (let index = 0; index < 280; index++) tx.objectStore('quickNotes').add({
        id: `upload-fixture-${index}`, text: `${index} ${'测'.repeat(1800)}`, createdAt: now, updatedAt: now,
      });
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await preview(sender).click();
  await expect(sender.getByText(/本次会同步本机 280 条随手记原文/)).toBeVisible();
  const sent = [];
  let intercepted = false;
  await sender.route((url) => url.pathname === writePath, async (route) => {
    const body = route.request().postDataJSON();
    sent.push(body);
    if (body.page_index === 1 && !intercepted) {
      intercepted = true;
      await route.fulfill({ status: 400, json: { message: 'Synthetic interruption between upload pages' } });
    } else await route.continue();
  });
  await confirm(sender).click();
  await expect(sender.locator('.topbar').getByRole('status')).toHaveText('同步失败');
  assert(intercepted && sent[0].page_total > 1);

  const receiver = await newDevice();
  const firstRead = receiver.waitForResponse((response) => new URL(response.url()).pathname === pullPath && response.ok());
  await preview(receiver).click();
  assert.equal((await (await firstRead).json()).revision, 0);
  await expect(confirm(receiver)).toBeVisible();
  await receiver.getByRole('button', { name: '关闭预览' }).click();

  await confirm(sender).click();
  await expect(sender.locator('.topbar').getByRole('status')).toContainText('已同步', { timeout: 20_000 });
  const retried = sent.filter((packet) => packet.page_index === 0);
  assert.equal(retried.length, 2);
  assert.deepEqual(retried[0], retried[1]);

  const pages = [];
  receiver.on('response', (response) => {
    if (new URL(response.url()).pathname === pullPath && response.ok()) pages.push(response.json());
  });
  await preview(receiver).click();
  await confirm(receiver).click();
  await expect(receiver.locator('.topbar').getByRole('status')).toContainText('已同步', { timeout: 20_000 });
  const received = (await Promise.all(pages)).flatMap(({ changes }) => changes)
    .filter(({ collection }) => collection === 'quickNotes').map(({ id }) => id);
  assert.equal(new Set(received).size, 280);
  assert.equal(received.length, 280);
  const localCount = await receiver.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('PersonalGrowth');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('quickNotes', 'readonly');
      const count = tx.objectStore('quickNotes').count();
      tx.oncomplete = () => { open.result.close(); resolve(count.result); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  assert.equal(localCount, 280);
  console.log(`Initial upload retried ${retried[0].page_total} pages atomically; the receiver stored all 280 notes from the paginated pull.`);
} finally {
  await browser.close();
}
