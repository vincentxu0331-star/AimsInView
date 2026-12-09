import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { chromium, expect } from '@playwright/test';

const baseURL = `http://127.0.0.1:${process.env.SYNC_PREVIEW_PORT ?? 4183}`;
const count = Number(process.env.SYNC_PREVIEW_SEED_RECORDS);
assert([10_000, 50_000].includes(count));
const browser = await chromium.launch({ channel: 'chrome' });
const options = { baseURL, serviceWorkers: 'block' };
const header = (page) => page.locator('.topbar').getByRole('status');
const settings = (page) => page.getByRole('navigation').getByRole('link', { name: '设置', exact: true }).click();
const sync = (page) => page.getByRole('button', { name: '立即同步', exact: true });
const task = (page) => page.getByRole('checkbox', { name: /增量流量验收/ });
const today = (page) => page.getByRole('navigation').getByRole('link', { name: '今日任务', exact: true }).click();
const path = (request) => new URL(request.url()).pathname;
const push = '/rest/v1/rpc/push_personal_growth_delta';
const pull = '/rest/v1/rpc/pull_personal_growth_delta';
try {
  const pages = [];
  const bootTimes = [];
  for (let index = 0; index < 2; index++) {
    const context = await browser.newContext(options);
    await context.route((url) => url.origin !== baseURL, (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(180_000);
    await page.addInitScript(() => {
      // Measure manual sync without the 20-second background poll consuming the change first.
      const setInterval = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) => setInterval(callback, delay === 20_000 ? 3_600_000 : delay, ...args);
      window.snapshotReads = 0;
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function (key) {
        if (this.name === 'syncState' && key === 'connection') window.snapshotReads++;
        return get.call(this, key);
      };
    });
    pages.push(page);
    await page.goto('/#settings');
    await page.getByLabel('邮箱').fill('preview@example.test');
    await page.getByLabel('密码').fill('Preview-demo-only');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    const started = performance.now();
    await page.getByRole('button', { name: '预览同步', exact: true }).click();
    await expect(page.getByText(new RegExp(`云端 ${count} 条`))).toBeVisible({ timeout: 180_000 });
    await page.getByRole('button', { name: '确认并开始同步', exact: true }).click();
    await expect(header(page)).toHaveText(/已同步/, { timeout: 180_000 });
    bootTimes.push(Math.round(performance.now() - started));
  }
  const [sender, receiver] = pages;
  async function measure(page) {
    const traffic = [];
    const onResponse = (response) => {
      const request = response.request();
      if (![pull, push].includes(path(request))) return;
      traffic.push((async () => ({
        method: path(request) === push ? 'push' : 'pull',
        request: request.postDataBuffer().length,
        response: (await response.body()).length,
        body: request.postDataJSON(),
        reply: await response.json(),
      }))());
    };
    page.on('response', onResponse);
    const snapshotReads = await page.evaluate(() => window.snapshotReads);
    const started = performance.now();
    const checkedCloud = page.waitForResponse((response) => path(response.request()) === pull && response.ok());
    await sync(page).click();
    await checkedCloud;
    await expect(header(page)).toHaveText(/已同步/, { timeout: 120_000 });
    page.off('response', onResponse);
    const elapsedMs = Math.round(performance.now() - started);
    const fullSnapshotReads = (await page.evaluate(() => window.snapshotReads)) - snapshotReads;
    return { elapsedMs, fullSnapshotReads, traffic: await Promise.all(traffic) };
  }

  const idle = await measure(sender);
  assert(idle.traffic.length > 0 && idle.traffic.every((item) => item.method === 'pull' && item.reply.changes.length === 0));

  await today(sender);
  await task(sender).check();
  await expect(header(sender)).toHaveText('已保存，等待同步', { timeout: 120_000 });
  await settings(sender);
  const upload = await measure(sender);
  const download = await measure(receiver);
  for (const run of [idle, upload, download]) {
    assert.equal(run.fullSnapshotReads, 0);
    assert.equal(run.traffic.filter((call) => call.method === 'pull').length, 1);
  }
  await today(receiver);
  await expect(task(receiver)).toBeChecked({ timeout: 120_000 });

  const writes = upload.traffic.filter((item) => item.method === 'push');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body.entries.map(({ collection, id, value }) => [collection, id.split('@')[0], value.status]),
    [['records', 'synthetic-00000', 'completed']]);
  assert(download.traffic.every((item) => item.method === 'pull'));
  const incoming = download.traffic.flatMap((item) => item.reply.changes);
  assert.deepEqual(incoming.map(({ collection, id, value }) => [collection, id.split('@')[0], value.status]),
    [['records', 'synthetic-00000', 'completed']]);
  function summary(run) {
    return { elapsedMs: run.elapsedMs, fullSnapshotReads: run.fullSnapshotReads,
      calls: run.traffic.map(({ method, request, response }) => ({ method, request, response })),
      requestBytes: run.traffic.reduce((total, call) => total + call.request, 0),
      responseBytes: run.traffic.reduce((total, call) => total + call.response, 0) };
  }
  console.log(JSON.stringify({ count, bootTimesMs: bootTimes, idle: summary(idle), sender: summary(upload), receiver: summary(download) }, null, 2));
} finally {
  await browser.close();
}
