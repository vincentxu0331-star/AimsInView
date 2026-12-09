import assert from 'node:assert/strict';
import { chromium, expect, webkit } from '@playwright/test';

const baseURL = `http://127.0.0.1:${process.env.SYNC_PREVIEW_PORT ?? 4180}/`;
const browser = process.env.SYNC_PREVIEW_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const nav = (page, name) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
const settings = (page) => page.getByRole('heading', { name: '跨设备同步', exact: true }).locator('xpath=ancestor::details[1]');
const textBox = (page) => page.getByRole('textbox', { name: '写一条随手记' });
const headerSync = (page) => page.locator('.topbar').getByRole('status');
const syncButton = (page) => settings(page).getByRole('button', { name: '立即同步', exact: true });
const incremental = process.env.SYNC_PREVIEW_DELTA === '1';
const cloudRead = (url) => url.pathname === (incremental ? '/rest/v1/rpc/pull_personal_growth_delta' : '/rest/v1/personal_growth_sync');
const cloudWrite = (url) => url.pathname === (incremental ? '/rest/v1/rpc/push_personal_growth_delta' : '/rest/v1/rpc/save_personal_growth_sync_v2');

async function syncNow(page) {
  const request = page.waitForResponse((response) => cloudRead(new URL(response.url())));
  await syncButton(page).click();
  await request;
  await expect(headerSync(page)).toHaveText(/已同步 · \d{2}:\d{2}/);
}

async function connect(page) {
  await nav(page, '设置');
  const panel = settings(page);
  await panel.getByLabel('邮箱').fill('preview@example.test');
  await panel.getByLabel('密码').fill('Preview-demo-only');
  await panel.getByRole('button', { name: '登录', exact: true }).click();
  await expect(headerSync(page)).toHaveText('本机保存 · 同步未开启');
  await expect(syncButton(page)).toHaveCount(0);
  await panel.getByRole('button', { name: '预览同步', exact: true }).click();
  await expect(panel).toContainText('原文（含转换关系）');
  await panel.getByRole('button', { name: '确认并开始同步', exact: true }).click();
  await expect(headerSync(page)).toHaveText(/已同步 · \d{2}:\d{2}/);
}

async function addTask(page, title) {
  await nav(page, '今日任务');
  await page.getByRole('button', { name: '添加任务', exact: true }).first().click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('任务名称').fill(title);
  await editor.getByRole('button', { name: '添加任务', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: new RegExp(title) })).toBeVisible();
}

try {
  const contexts = await Promise.all([
    browser.newContext({ baseURL, viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' }),
    browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' }),
    browser.newContext({ baseURL, viewport: { width: 1194, height: 834 }, hasTouch: true, serviceWorkers: 'block' }),
  ]);
  const [mac, phone, tablet] = await Promise.all(contexts.map(async (context) => {
    await context.route((url) => url.origin !== new URL(baseURL).origin, (route) => route.abort());
    const page = await context.newPage();
    await page.goto('/');
    return page;
  }));
  await expect(headerSync(mac)).toHaveText('本地自动保存');

  await textBox(mac).fill('本地模拟同步任务\n随手记第二行');
  await expect(mac.getByText('已保存在此设备')).toBeVisible();
  await mac.getByRole('button', { name: '添加倒计时', exact: true }).click();
  const editor = mac.getByRole('dialog');
  await editor.getByLabel('事件名称').fill('模拟倒计时');
  await editor.getByLabel('截止日期和时间').fill('2099-01-01T12:00');
  await editor.getByRole('button', { name: '保存', exact: true }).click();
  await expect(editor).toBeHidden();
  await nav(mac, '设置');
  await mac.getByLabel('主题模式').selectOption('dark');
  await expect(mac.locator('html')).toHaveAttribute('data-theme', 'dark');
  await connect(mac);
  await connect(phone);
  await connect(tablet);

  const tab = await contexts[0].newPage();
  await tab.goto('/');
  await expect(headerSync(tab)).toHaveText(/已同步/);
  await addTask(tab, '同源标签页新任务');
  await expect(headerSync(mac)).toHaveText('已保存，等待同步');
  await nav(mac, '设置');

  let releaseUpload;
  const uploadHold = new Promise((resolve) => { releaseUpload = resolve; });
  const started = mac.waitForRequest((request) => cloudWrite(new URL(request.url())));
  await mac.route(cloudWrite, async (route) => { await uploadHold; await route.continue(); }, { times: 1 });
  await syncButton(mac).click();
  try {
    await expect(headerSync(mac)).toHaveText('正在同步…');
    await started;
    await expect(syncButton(mac)).toBeDisabled();
    const secondTabTask = tab.getByRole('checkbox', { name: /同源标签页新任务/ });
    await secondTabTask.check();
    await expect(secondTabTask).toBeEnabled();
  } finally {
    releaseUpload();
  }
  await expect(headerSync(mac)).toHaveText('已保存，等待同步');

  await syncNow(phone);
  await nav(phone, '今日任务');
  const phoneTask = phone.getByRole('checkbox', { name: /同源标签页新任务/ });
  await expect(phoneTask).toBeVisible();
  await expect(phoneTask).not.toBeChecked();

  await mac.route(cloudRead, (route) => route.fulfill({ status: 400, json: { message: 'Synthetic server failure' } }));
  await syncButton(mac).click();
  await expect(headerSync(mac)).toHaveText('同步失败');
  await expect(settings(mac).getByRole('alert')).toContainText('请检查网络后重试');
  await mac.unroute(cloudRead);
  await tab.close();
  await syncNow(mac);
  await nav(phone, '设置');
  await syncNow(phone);
  await nav(phone, '今日任务');
  await expect(phoneTask).toBeChecked();
  console.log('Header distinguishes unconnected, saved, syncing and failed states; a same-origin edit during upload stays pending and syncs to a second device.');

  if (incremental) {
    await addTask(mac, '丢失响应后重试');
    await nav(mac, '设置');
    await mac.route(cloudWrite, async (route) => {
      const committed = await route.fetch();
      assert(committed.ok());
      await route.fulfill({ status: 400, json: { message: 'Simulated lost success response' } });
    }, { times: 1 });
    await syncButton(mac).click();
    await expect(headerSync(mac)).toHaveText('同步失败');
    await mac.reload();
    await expect(headerSync(mac)).toHaveText(/已同步/);
    await nav(phone, '设置');
    await syncNow(phone);
    await nav(phone, '今日任务');
    await expect(phone.getByRole('checkbox', { name: /丢失响应后重试/ })).toHaveCount(1);

    await nav(mac, '今日任务');
    await contexts[0].setOffline(true);
    const completion = mac.getByRole('checkbox', { name: /同源标签页新任务/ });
    await completion.uncheck();
    await expect(headerSync(mac)).toHaveText('离线 · 改动已保存');
    await mac.route(cloudWrite, async (route) => {
      const { entries } = route.request().postDataJSON();
      assert.deepEqual(entries.map(({ collection, value }) => [collection, value.status]), [['records', 'pending']]);
      assert((await route.fetch()).ok());
      await route.fulfill({ status: 400, json: { message: 'Simulated lost completion acknowledgement' } });
    }, { times: 1 });
    await nav(mac, '设置');
    await contexts[0].setOffline(false);
    await expect(headerSync(mac)).toHaveText('同步失败');
    await mac.reload();
    await expect(headerSync(mac)).toHaveText(/已同步/);
    await nav(phone, '设置');
    await syncNow(phone);
    await nav(phone, '今日任务');
    await expect(phoneTask).not.toBeChecked();

    await contexts[2].setOffline(true);
    await tablet.clock.setFixedTime(new Date(Date.now() + 45 * 86400_000));
    await tablet.evaluate(() => dispatchEvent(new Event('focus')));
    await addTask(tablet, '离线四十五天后新增');
    await expect(headerSync(tablet)).toHaveText('离线 · 改动已保存');
    await contexts[2].setOffline(false);
    await expect(headerSync(tablet)).toHaveText(/已同步/);
    await nav(phone, '设置');
    await syncNow(phone);
    await nav(phone, '长期任务');
    await expect(phone.getByText('离线四十五天后新增', { exact: true })).toBeVisible();
    await tablet.clock.setFixedTime(new Date());
    await tablet.evaluate(() => dispatchEvent(new Event('focus')));
    console.log('New tasks and single offline completions reconcile after lost acknowledgements, and offline changes survive a simulated 45-day gap.');
  }
  for (const device of [phone, tablet]) {
    await expect(device.locator('html')).toHaveAttribute('data-theme', 'dark');
    await nav(device, '总览');
    await expect(device.getByText('随手记第二行')).toBeVisible();
    await expect(device.getByRole('heading', { name: '模拟倒计时' })).toBeVisible();
  }

  await contexts[1].setOffline(true);
  await expect(headerSync(phone)).toHaveText('离线');
  await nav(phone, '今日任务');
  await phone.getByRole('button', { name: '转为任务' }).click();
  await expect(phone.getByText('已转为任务')).toBeVisible();
  await nav(phone, '总览');
  await phone.getByRole('button', { name: /编辑随手记：本地模拟同步任务/ }).click();
  await phone.getByRole('dialog').getByLabel('笔记原文').fill('本地模拟同步任务\n离线编辑原文');
  await phone.getByRole('dialog').getByRole('button', { name: '保存', exact: true }).click();
  await expect(phone.getByText('离线编辑原文')).toBeVisible();
  await nav(phone, '设置');
  await expect(headerSync(phone)).toHaveText('离线 · 改动已保存');
  await expect(syncButton(phone)).toBeDisabled();
  await phone.getByLabel('显示完成动画').click();
  await expect(phone.getByLabel('显示完成动画')).not.toBeChecked();

  await nav(tablet, '设置');
  await tablet.getByLabel('播放完成提示音').click();
  await expect(tablet.getByLabel('播放完成提示音')).toBeChecked();
  await syncNow(tablet);
  await expect(tablet.getByLabel('播放完成提示音')).toBeChecked();

  const reconnected = phone.waitForResponse((response) => cloudWrite(new URL(response.url())) && response.ok());
  await contexts[1].setOffline(false);
  await reconnected;
  await expect(phone.getByLabel('播放完成提示音')).toBeChecked({ timeout: 12_000 });
  await expect(headerSync(phone)).toHaveText(/已同步/);

  await syncNow(mac);
  await expect(mac.getByLabel('显示完成动画')).not.toBeChecked({ timeout: 12_000 });
  await nav(mac, '今日任务');
  await expect(mac.getByText('离线编辑原文')).toBeVisible();
  await expect(mac.getByText('已转为任务')).toBeVisible();
  await expect(mac.getByRole('checkbox', { name: /本地模拟同步任务/ })).toBeVisible();
  await nav(mac, '总览');
  await mac.getByRole('button', { name: /删除随手记：本地模拟同步任务/ }).click();
  await expect(mac.getByText('离线编辑原文')).toHaveCount(0);
  await mac.getByRole('button', { name: '删除倒计时：模拟倒计时' }).click();
  await mac.getByRole('dialog').getByRole('button', { name: '确认删除' }).click();
  await expect(mac.getByRole('heading', { name: '模拟倒计时' })).toHaveCount(0);
  await nav(mac, '设置');
  await syncNow(mac);
  await syncNow(tablet);
  await nav(tablet, '今日任务');
  await expect(tablet.getByRole('checkbox', { name: /本地模拟同步任务/ })).toBeVisible();
  await expect(tablet.getByText('离线编辑原文')).toHaveCount(0);
  await nav(tablet, '总览');
  await expect(tablet.getByRole('heading', { name: '模拟倒计时' })).toHaveCount(0);
  console.log('Three independent browser contexts synced via loopback PostgreSQL, including offline editing, conversion, preferences and deletions.');

  const postponed = ['离线延期甲', '离线延期乙'];
  for (const title of postponed) await addTask(mac, title);
  const today = await mac.getByLabel('选择日期').inputValue();
  const offsetDate = (days) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
  const [macDate, phoneDate] = [offsetDate(2), offsetDate(3)];
  await nav(mac, '设置');
  await syncNow(mac);
  await nav(phone, '设置');
  await syncNow(phone);

  await Promise.all([contexts[0].setOffline(true), contexts[1].setOffline(true)]);
  for (const [device, destination] of [[mac, macDate], [phone, phoneDate]]) {
    await nav(device, '今日任务');
    for (const title of postponed) {
      await device.getByRole('button', { name: title + ' 的操作' }).click();
      const dialog = device.getByRole('dialog');
      await dialog.getByRole('button', { name: '延期任务' }).click();
      await dialog.getByLabel('新的安排日期').fill(destination);
      await dialog.getByRole('button', { name: '确认' }).click();
      await expect(dialog).toBeHidden();
    }
    await addTask(device, device === mac ? '电脑待同步任务' : '手机待同步任务');
    await nav(device, '设置');
    await expect(headerSync(device)).toHaveText('离线 · 改动已保存');
  }

  await contexts[0].setOffline(false);
  await expect(headerSync(mac)).toHaveText(/已同步/);
  await contexts[1].setOffline(false);
  await expect(headerSync(phone)).toHaveText('需要选择版本');
  await phone.locator('.topbar').getByRole('link').click();
  const dates = settings(phone).getByRole('region', { name: '选择要保留的延期日期' });
  const confirmDates = settings(phone).getByRole('button', { name: '确认并开始同步' });
  await expect(confirmDates).toBeDisabled();
  const first = dates.getByRole('combobox', { name: postponed[0] });
  const second = dates.getByRole('combobox', { name: postponed[1] });
  await expect(first.locator('option')).toHaveText(['选择要保留的日期', phoneDate + '（本机）', macDate + '（云端）']);
  await first.selectOption('device');
  await expect(confirmDates).toBeDisabled();
  await second.selectOption('cloud');
  await expect(confirmDates).toBeEnabled();
  await confirmDates.click();
  await expect(headerSync(phone)).toHaveText(/已同步/);
  await syncNow(mac);
  for (const device of [mac, phone]) {
    await nav(device, '今日任务');
    await expect(device.getByRole('checkbox', { name: /电脑待同步任务/ })).toBeVisible();
    await expect(device.getByRole('checkbox', { name: /手机待同步任务/ })).toBeVisible();
    for (const [index, destination] of [phoneDate, macDate].entries()) {
      await device.getByLabel('选择日期').fill(destination);
      await expect(device.getByRole('checkbox', { name: new RegExp(postponed[index]) })).toBeVisible();
      await expect(device.getByRole('checkbox', { name: new RegExp(postponed[1 - index]) })).toHaveCount(0);
    }
  }
  console.log('Two offline devices resolved two postponements independently and both received the selected dates and unrelated tasks.');

  await nav(phone, '设置');
  await contexts[1].setOffline(true);
  await phone.getByLabel('主题模式').selectOption('light');
  await expect(phone.locator('html')).toHaveAttribute('data-theme', 'light');
  await nav(tablet, '设置');
  await tablet.getByLabel('主题模式').selectOption('system');
  await expect(tablet.locator('html')).toHaveAttribute('data-theme', 'system');
  await syncNow(tablet);
  await contexts[1].setOffline(false);

  const panel = settings(phone);
  await panel.locator('summary').click();
  await expect(panel).not.toHaveAttribute('open', '');
  await expect(headerSync(phone)).toHaveText('需要选择版本');
  await phone.locator('.topbar').getByRole('link').click();
  await expect(panel).toHaveAttribute('open', '');
  const conflict = panel.getByRole('region', { name: '有 1 条记录需要你选择' });
  await expect(conflict.getByRole('listitem')).toHaveText('主题模式');
  await expect(conflict).toContainText('以下记录会使用同一个选择');
  const version = conflict.getByLabel('保留哪个版本？');
  const startSync = panel.getByRole('button', { name: '确认并开始同步', exact: true });
  const close = panel.getByRole('button', { name: '关闭预览', exact: true });
  await expect(version.locator('option')).toHaveText(['选择要保留的版本', '保留这台设备上的版本', '保留账号里的版本']);
  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }, { width: 1194, height: 834 }]) {
    await phone.setViewportSize(viewport);
    await expect(startSync).toBeDisabled();
    await expect(version).toHaveAccessibleDescription('选好后即可继续同步');
    const layout = await panel.locator('.sync-preview').evaluate((preview) => {
      const area = preview.getBoundingClientRect();
      const choice = preview.querySelector('.sync-conflicts').getBoundingClientRect();
      const actions = preview.querySelector('.sync-preview-actions');
      const buttons = [...actions.children].map((button) => button.getBoundingClientRect());
      return { gap: actions.getBoundingClientRect().top - choice.bottom,
        actionGap: buttons[0].top === buttons[1].top ? buttons[1].left - buttons[0].right : buttons[1].top - buttons[0].bottom,
        within: buttons.every((button) => button.left >= area.left && button.right <= area.right + 1),
        overflows: document.documentElement.scrollWidth > innerWidth };
    });
    assert(layout.gap >= 16 && layout.actionGap >= 10 && layout.within && !layout.overflows, JSON.stringify(layout));
    await version.selectOption('device');
    await expect(startSync).toBeEnabled();
    await version.selectOption('cloud');
    await expect(startSync).toBeEnabled();
    await version.selectOption('');
  }
  await close.click();
  await expect(conflict).toHaveCount(0);
  await expect(headerSync(phone)).toHaveText('需要选择版本');
  await syncButton(phone).click();
  await expect(conflict).toBeVisible();
  await version.selectOption('cloud');
  await startSync.click();
  await expect(headerSync(phone)).toHaveText(/已同步/);
  await expect(phone.locator('html')).toHaveAttribute('data-theme', 'system');
  await phone.setViewportSize({ width: 320, height: 720 });
  await phone.getByLabel('软件语言').selectOption('en');
  await expect(headerSync(phone)).toHaveText('Saved · Waiting to sync');
  const headerFits = await phone.locator('.topbar').evaluate((bar) => {
    const brand = bar.querySelector('.mobile-brand').getBoundingClientRect();
    const state = bar.querySelector('.sync-indicator').getBoundingClientRect();
    return brand.right <= state.left && state.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  });
  assert(headerFits);
  console.log('Conflict labels, shared choice, button enablement and spacing verified at 320, 390 and 1194 CSS px.');

  // Simulate the locally stored consent from before full-content syncing existed.
  await mac.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('PersonalGrowth');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(['syncState', 'syncLocal'], 'readwrite');
      tx.objectStore('syncLocal').clear();
      const store = tx.objectStore('syncState');
      const request = store.get('connection');
      request.onsuccess = () => {
        const binding = request.result;
        delete binding.base.contentV2;
        store.put(binding);
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  let upgradeWrites = 0;
  mac.on('request', (request) => { if (cloudWrite(new URL(request.url()))) upgradeWrites++; });
  await mac.goto('/#settings?section=sync');
  await mac.reload();
  await expect(headerSync(mac)).toHaveText('需确认同步升级');
  await expect(settings(mac)).toContainText('原文（含转换关系）');
  await expect(syncButton(mac)).toHaveCount(0);
  assert.equal(upgradeWrites, 0);
  console.log('The legacy device reaches the content consent preview without writing to the cloud.');
} finally {
  await browser.close();
}
