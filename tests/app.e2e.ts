import { once } from 'node:events';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { expect, test, type Page, type Locator } from '@playwright/test';
import type { Backup } from '../src/database/schema';

const go = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click();

async function addTask(page: Page, title: string, options: { category?: string; daily?: boolean; date?: string } = {}) {
  await page.getByRole('button', { name: '添加任务', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('任务名称').fill(title);
  if (options.category) await dialog.getByLabel('所属分类').selectOption(options.category);
  if (options.date) await dialog.getByLabel('安排日期').fill(options.date);
  if (options.daily) {
    await dialog.getByText('高级设置').click();
    await dialog.getByLabel('重复规则').selectOption('daily');
  }
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('creates and toggles tasks, updates categories, persists after reload and reopening', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('img', { name: '暂无有效任务' })).toBeVisible();
  await go(page, '今日任务');
  await addTask(page, '整理笔记', { category: 'execution' });
  await addTask(page, '练习 Python', { category: 'technical' });
  await go(page, '今日任务');
  const check = page.getByRole('checkbox', { name: /整理笔记/ });
  await expect(check).toBeVisible();
  await check.check();
  await expect(page.getByRole('progressbar', { name: '今日完成率' })).toHaveAttribute('aria-valuenow', '50');
  await go(page, '总览');
  await expect(page.getByRole('img', { name: '完成率 50%' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: '执行力', exact: true })).toHaveAttribute('aria-valuenow', '100');
  await go(page, '今日任务');
  await check.uncheck();
  await expect(page.getByRole('progressbar', { name: '今日完成率' })).toHaveAttribute('aria-valuenow', '0');
  await expect(check).toBeEnabled();
  await check.check();
  await expect(check).toBeChecked();
  await expect(check).toBeEnabled();
  await page.getByRole('checkbox', { name: /练习 Python/ }).check();
  await expect(page.getByText('All tasks completed.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /练习 Python/ })).toBeEnabled();
  await page.reload();
  await expect(check).toBeChecked();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/#today');
  await expect(reopened.getByRole('checkbox', { name: /整理笔记/ })).toBeChecked();
  await expect(reopened.getByRole('progressbar', { name: '今日完成率' })).toHaveAttribute('aria-valuenow', '100');
});

test('handles midnight, edits a series, distinguishes skip and postponement, and keeps history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-06T23:59:00Z'));
  await page.goto('/#today');
  await addTask(page, '重复阅读', { daily: true });
  await page.getByRole('checkbox', { name: /重复阅读/ }).check();
  await page.getByLabel('选择日期').fill('2026-12-07');
  await expect(page.getByRole('checkbox', { name: /重复阅读/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /重复阅读/ })).not.toBeChecked();
  await page.getByRole('button', { name: '回到今天' }).click();
  await page.clock.setFixedTime(new Date('2026-12-07T00:01:00Z'));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.getByRole('checkbox', { name: /重复阅读 · 标记完成/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /重复阅读/ })).toHaveCount(1);
  await page.getByRole('button', { name: '重复阅读 的操作' }).click();
  await page.getByRole('button', { name: '编辑任务' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('任务名称').fill('重复阅读新版');
  await dialog.getByText('高级设置').click();
  await dialog.getByLabel('同时更新后续重复任务').check();
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('checkbox', { name: /重复阅读新版/ })).toBeVisible();

  await addTask(page, '今日跳过');
  await page.getByRole('button', { name: '今日跳过 的操作' }).click();
  await dialog.getByRole('button', { name: '跳过任务' }).click();
  await expect(page.getByText('已跳过', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重复阅读新版 的操作' }).click();
  await dialog.getByRole('button', { name: '延期任务' }).click();
  await dialog.getByRole('button', { name: '确认' }).click();

  await expect(page.getByText('已延期', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /延期至 2026-12-08/ }).click();
  await expect(page.getByRole('checkbox', { name: /重复阅读新版/ })).toHaveCount(2);
  await page.getByLabel('选择日期').fill('2026-12-06');
  await expect(page.getByRole('checkbox', { name: '重复阅读 · 取消完成' })).toBeChecked();
  await page.clock.setFixedTime(new Date('2026-12-08T01:00:00Z'));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await go(page, '今日任务');
  await expect(page.getByRole('checkbox', { name: /重复阅读新版/ })).toHaveCount(2);
  await page.getByRole('button', { name: '重复阅读新版 的操作' }).last().click();
  await dialog.getByRole('button', { name: '移除任务' }).click();
  await dialog.getByRole('button', { name: '仅删除当天' }).click();
  await expect(page.getByRole('checkbox', { name: /重复阅读新版/ })).toHaveCount(1);
});

test('manages categories, changes appearance, validates and restores downloaded backups', async ({ page }) => {
  await page.goto('/#settings');
  await page.getByLabel('主题模式').selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(22, 22, 33)');
  await page.getByRole('button', { name: '添加分类' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('分类名称').fill('深度写作专题');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('深度写作专题', { exact: true })).toBeVisible();

  await go(page, '今日任务');
  await addTask(page, '保留记录');
  await page.getByRole('checkbox', { name: /保留记录/ }).check();
  await go(page, '设置');
  const gettingDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON 备份' }).click();
  const download = await gettingDownload;
  const backup = await readFile(await download.path());
  expect(JSON.parse(backup.toString()).records).toHaveLength(1);

  const file = page.getByLabel('选择 JSON 备份');
  await file.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":999}') });
  await expect(page.getByRole('alert')).toContainText('无法读取备份');
  await expect(dialog).toBeHidden();
  await go(page, '今日任务');
  await addTask(page, '恢复后移除');
  await go(page, '设置');
  const payload = { name: 'backup.json', mimeType: 'application/json', buffer: backup };
  await page.getByLabel('选择 JSON 备份').setInputFiles(payload);
  await expect(dialog).toContainText('将替换当前浏览器');
  await dialog.getByRole('button', { name: '取消' }).click();
  await go(page, '今日任务');
  await expect(page.getByRole('checkbox', { name: /恢复后移除/ })).toBeVisible();
  await go(page, '设置');
  await page.getByLabel('选择 JSON 备份').setInputFiles(payload);
  await dialog.getByRole('button', { name: '确认' }).click();
  await expect(dialog).toBeHidden();
  await go(page, '今日任务');
  await expect(page.getByRole('checkbox', { name: /保留记录/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /恢复后移除/ })).toHaveCount(0);
  await go(page, '设置');
  await page.getByLabel('软件语言').selectOption('en');
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});

test('round-trips a JSON backup larger than 50 MiB without losing records', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await go(page, '今日任务');
  await addTask(page, '大备份验收任务');
  await page.getByRole('checkbox', { name: /大备份验收任务/ }).check();
  await go(page, '设置');
  async function download() {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 JSON 备份' }).click();
    return (await pending).path();
  }

  const seed = JSON.parse(await readFile(await download(), 'utf8')) as Backup;
  seed.quickNotes = Array.from({ length: 4500 }, (_, index) => ({
    id: `large-note-${String(index).padStart(4, '0')}`,
    createdAt: seed.exportedAt,
    updatedAt: seed.exportedAt,
    text: '测试随手记'.repeat(800),
  }));
  seed.countdowns = [{ id: 'backup-countdown', title: '备份倒计时', startsAt: seed.exportedAt, endsAt: '2099-01-01T00:00:00.000Z', createdAt: seed.exportedAt, updatedAt: seed.exportedAt }];
  const input = testInfo.outputPath('large-backup.json');
  await writeFile(input, JSON.stringify(seed));
  expect((await stat(input)).size).toBeGreaterThan(50 * 1024 * 1024);
  await page.getByLabel('选择 JSON 备份').setInputFiles(input);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('4500 条随手记', { timeout: 30_000 });
  await expect(dialog).toContainText('1 个倒计时');
  await dialog.getByRole('button', { name: '确认', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  const restored = await download();
  expect((await stat(restored)).size).toBeGreaterThan(50 * 1024 * 1024);
  const output = JSON.parse(await readFile(restored, 'utf8')) as Backup;
  expect({ ...output, exportedAt: seed.exportedAt }).toEqual(seed);

  const theme = page.getByLabel('主题模式');
  await theme.selectOption('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('选择 JSON 备份').setInputFiles(input);
  await expect(dialog).toContainText('4500 条随手记', { timeout: 30_000 });
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    let chunks = 0;
    Blob.prototype.arrayBuffer = function () {
      if (this.size === 256 * 1024 && ++chunks === 2) {
        document.documentElement.dataset.restorePaused = 'true';
        return new Promise<ArrayBuffer>(() => {});
      }
      return read.call(this);
    };
  });
  await dialog.getByRole('button', { name: '确认', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-restore-paused', 'true');
  const context = page.context();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/#settings');
  await expect(reopened.getByLabel('主题模式')).toHaveValue('dark');
});

test('production PWA assets are valid and a controlled app reopens and saves while offline', async ({ page, context, request, browserName }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await request.get('/' + icon.src)).ok()).toBe(true);
  const mimeTypes: Record<string, string> = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  };
  const http = createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const file = path === '/' ? '/index.html' : path;
    const mime = mimeTypes[extname(file)];
    if (!mime || !/^\/(assets\/)?[\w.-]+$/.test(file)) { res.writeHead(404).end(); return; }
    try {
      const build = process.env.PLAYWRIGHT_SYNC_PREVIEW === '1' ? 'test-results/sync-preview-dist' : 'dist';
      const body = await readFile(`${build}${file}`);
      res.writeHead(200, { 'Content-Type': mime }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const address = http.address();
  if (typeof address !== 'object' || !address) throw new Error('Preview address unavailable');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 10_000 }).toBe(true);
    http.close();
    http.closeAllConnections();
    await expect(request.get(url, { timeout: 1200 })).rejects.toThrow();
    if (browserName === 'chromium') await context.setOffline(true);
    await page.reload();
    if (browserName === 'chromium') await expect(page.locator('.topbar').getByRole('status')).toContainText('离线');
    await go(page, '今日任务');
    await addTask(page, '离线任务');
    const completion = page.getByRole('checkbox', { name: /离线任务/ });
    await completion.click();
    await expect(page.getByText('All tasks completed.')).toBeVisible();
    await expect(completion).toBeEnabled();
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(url + '/#today');
    await expect(reopened.getByRole('checkbox', { name: /离线任务/ })).toBeChecked();
    await go(reopened, '设置');
    await expect(reopened.getByRole('heading', { name: '数据与备份' })).toBeVisible();
    await reopened.close();
  } finally {
    if (http.listening) http.close();
    http.closeAllConnections();
    if (browserName === 'chromium') await context.setOffline(false);
  }
});

test('responsive dashboard, editor and settings fit Mac, iPad and iPhone sizes', async ({ page }, testInfo) => {
  const dimensions = [
    { width: 1440, height: 1000 }, { width: 1194, height: 834 }, { width: 834, height: 1194 },
    { width: 390, height: 844 }, { width: 320, height: 720 },
  ];
  await page.goto('/');
  for (const viewport of dimensions) {
    await page.setViewportSize(viewport);
    await go(page, '总览');
    const heading = page.getByRole('heading', { name: '今日进度' });
    await expect(heading).toBeVisible();
    const docked = viewport.width <= 980;
    await expect(page.locator('.sidebar')).toHaveCSS('position', 'fixed');
    await expect(page.locator('.nav')).toHaveCSS('grid-template-columns', docked ? /.+px .+px .+px .+px/ : /^(?!.* ).+px$/);
    if (viewport.width === 1440 || viewport.width === 390) await page.screenshot({ path: testInfo.outputPath(`dashboard-${viewport.width}.png`), fullPage: true });
    for (const nav of ['总览', '今日任务', '长期任务', '设置']) {
      await go(page, nav);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await go(page, '今日任务');
    await page.getByRole('button', { name: '添加任务', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
  }
});

test('drags a completed task between folders and back to Uncategorized', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#today');
  await addTask(page, '拖动分类验证');
  const check = page.getByRole('checkbox', { name: /拖动分类验证/ });
  await expect(check).toBeVisible();
  await check.check();
  await expect(check).toBeEnabled();
  const from = page.locator('details').filter({ has: page.locator('summary[aria-label="未分类"]') });
  const to = page.locator('details').filter({ has: page.locator('summary[aria-label="技术能力"]') });
  async function drag(source: Locator, destination: Locator) {
    const handle = source.locator('.task-drag-handle');
    const target = destination.locator('summary');
    await target.scrollIntoViewIfNeeded();
    await expect(handle).toBeInViewport();
    await expect(target).toBeInViewport();
    const start = await handle.boundingBox();
    const end = await target.boundingBox();
    if (!start || !end) throw new Error('Missing drag source or destination');
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 14 });
    await page.mouse.move(end.x + end.width / 2 + 1, end.y + end.height / 2);
    await page.mouse.up();
  }
  await expect(from.getByText('拖动分类验证', { exact: true })).toBeVisible();
  await drag(from, to);
  await expect(to.getByRole('checkbox', { name: /拖动分类验证/ })).toBeChecked();
  await drag(to, from);
  await expect(from.getByRole('checkbox', { name: /拖动分类验证/ })).toBeChecked();
});

test('touch menu moves a title-only task and deleting its folder keeps completion', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await page.goto('/#today');
    await addTask(page, '触摸移动验证');
    await page.getByRole('checkbox', { name: /触摸移动验证/ }).tap();
    await page.getByRole('button', { name: '添加分类', exact: true }).tap();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('分类名称').fill('手机文件夹');
    await dialog.getByRole('button', { name: '保存', exact: true }).tap();
    await page.getByRole('button', { name: '触摸移动验证 的操作' }).tap();
    await dialog.getByRole('button', { name: '移动到分类' }).tap();
    await dialog.getByLabel('目标分类').selectOption({ label: '手机文件夹' });
    await dialog.getByRole('button', { name: '移动', exact: true }).tap();
    const group = page.locator('details').filter({ has: page.locator('summary[aria-label="手机文件夹"]') });
    await expect(group.getByRole('checkbox', { name: /触摸移动验证/ })).toBeChecked();
    await page.getByRole('navigation').getByRole('link', { name: '设置', exact: true }).tap();
    await page.getByRole('button', { name: '删除分类 手机文件夹' }).tap();
    await expect(dialog).toContainText('1 项今日或未来任务');
    await dialog.getByRole('button', { name: '确认删除' }).tap();
    await page.getByRole('navigation').getByRole('link', { name: '今日任务', exact: true }).tap();
    const unfiled = page.locator('details').filter({ has: page.locator('summary[aria-label="未分类"]') });
    await expect(unfiled.getByRole('checkbox', { name: /触摸移动验证/ })).toBeChecked();
    await expect(group).toHaveCount(0);
  } finally { await context.close(); }
});

test('manages an initially empty template library and preserves completed tasks', async ({ page }) => {
  await page.goto('/#settings');
  const library = page.locator('section').filter({ has: page.getByRole('heading', { name: '任务模板', exact: true }) });
  await expect(library.getByText('暂无模板。')).toBeVisible();
  const dialog = page.getByRole('dialog');
  async function addTemplate(title: string) {
    await library.getByRole('button', { name: '添加模板' }).click();
    await dialog.getByLabel('模板名称', { exact: true }).fill(title);
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await addTemplate('我的写作模板');
  await library.locator('summary').filter({ hasText: '未分类' }).click();
  await library.getByRole('button', { name: '使用', exact: true }).click();
  await expect(page).toHaveURL(/#today$/);
  await expect(dialog.getByLabel('任务名称')).toHaveValue('我的写作模板');
  await expect(dialog.getByText('从模板开始')).toHaveCount(0);
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await go(page, '今日任务');
  await page.getByRole('checkbox', { name: /我的写作模板/ }).check();
  await go(page, '设置');
  await library.locator('summary').filter({ hasText: '未分类' }).click();
  await library.getByRole('button', { name: '删除模板', exact: true }).click();
  await dialog.getByRole('button', { name: '确认' }).click();
  await expect(library.getByText('暂无模板。')).toBeVisible();
  await addTemplate('独立模板甲');
  await addTemplate('独立模板乙');
  await library.getByRole('button', { name: '清空模板' }).click();
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(library.getByRole('button', { name: '清空模板' })).toBeVisible();
  await library.getByRole('button', { name: '清空模板' }).click();
  await dialog.getByRole('button', { name: '确认' }).click();
  await expect(library.getByText('暂无模板。')).toBeVisible();
  await go(page, '今日任务');
  await expect(page.getByRole('checkbox', { name: /我的写作模板/ })).toBeChecked();
  await go(page, '总览');
  await expect(page.getByRole('button', { name: '任务模板' })).toHaveCount(0);
});

test('title-only entry works after restoring a backup with no categories', async ({ page }) => {
  await page.goto('/#settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON 备份' }).click();
  const backup = JSON.parse((await readFile(await (await download).path())).toString());
  backup.categories = [];
  await page.getByLabel('选择 JSON 备份').setInputFiles({
    name: 'empty-categories.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await go(page, '今日任务');
  await addTask(page, '没有分类也能创建');
  const unfiled = page.locator('details').filter({ has: page.locator('summary[aria-label="未分类"]') });
  await expect(unfiled.getByRole('checkbox', { name: /没有分类也能创建/ })).toBeVisible();
});

test('autosaves quick notes on a phone and converts a selected note once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const editor = page.getByRole('textbox', { name: '写一条随手记' });
  await editor.fill('读完一章\n原文的第二行');
  await expect(page.getByText('已保存在此设备', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '再记一条' }).click();
  await editor.fill('一个还不需要执行的想法');
  await expect(page.getByText('已保存在此设备', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('一个还不需要执行的想法', { exact: true })).toBeVisible();
  await expect(page.getByText('原文的第二行')).toBeVisible();

  await go(page, '今日任务');
  const notes = page.locator('section.quick-notes-today');
  await expect(notes.getByRole('checkbox')).toHaveCount(0);
  const first = notes.getByRole('listitem').filter({ hasText: '读完一章' });
  await first.getByRole('button', { name: '转为任务' }).click();
  await expect(first.getByText('已转为任务')).toBeVisible();
  await expect(first.getByText('原文的第二行')).toBeVisible();
  await expect(first.getByRole('button', { name: '转为任务' })).toHaveCount(0);
  await expect(notes.getByRole('listitem').filter({ hasText: '一个还不需要执行的想法' }).getByRole('button', { name: '转为任务' })).toBeVisible();
  const task = page.getByRole('checkbox', { name: /读完一章/ });
  await expect(task).toHaveCount(1);
  await task.check();
  await expect(task).toBeEnabled();
  await page.reload();
  await expect(task).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /一个还不需要执行的想法/ })).toHaveCount(0);

  await go(page, '总览');
  await page.getByRole('button', { name: /删除随手记：读完一章/ }).click();
  await expect(page.getByText('原文的第二行')).toHaveCount(0);
  await go(page, '今日任务');
  await expect(task).toBeChecked();
  await expect(notes.getByText('原文的第二行')).toHaveCount(0);
});

test('scrolls all dashboard notes and supports deleting and undoing on a phone', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto('/');
    const editor = page.getByRole('textbox', { name: '写一条随手记' });
    const list = page.getByRole('list', { name: '随手记列表' });
    const rows = list.getByRole('listitem');
    const another = page.getByRole('button', { name: '再记一条' });
    const undo = page.getByRole('button', { name: '撤销删除' });
    const noteText = (number: number) => `测试笔记 ${number}`;
    const remove = (number: number) => list.getByRole('button', { name: `删除随手记：${noteText(number)}` });
    for (let number = 1; number <= 6; number++) {
      await editor.fill(noteText(number));
      await expect(rows.first()).toHaveText(noteText(number));
      if (number < 6) await another.tap();
    }
    await expect(rows).toHaveText([6, 5, 4, 3, 2, 1].map(noteText));
    const heights = await list.evaluate((node) => ({ visible: node.clientHeight, total: node.scrollHeight }));
    expect(heights.visible).toBe(156);
    expect(heights.total).toBeGreaterThan(heights.visible);
    expect((await editor.boundingBox())!.y).toBeLessThan((await list.boundingBox())!.y);

    await remove(6).tap();
    await expect(editor).toHaveValue('');
    await expect(rows).toHaveCount(5);
    await undo.tap();
    await expect(rows.first()).toHaveText(noteText(6));
    await expect(editor).toHaveValue('');

    await list.hover();
    await page.mouse.wheel(0, 220);
    await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect(remove(1)).toBeInViewport();
    const row = await rows.last().boundingBox();
    const button = await remove(1).boundingBox();
    expect(button!.width).toBeGreaterThanOrEqual(44);
    expect(button!.x + button!.width).toBeGreaterThan(row!.x + row!.width - 10);
    await remove(1).tap();
    await expect(rows).toHaveText([6, 5, 4, 3, 2].map(noteText));
    await editor.fill('刷新后继续可见');
    await expect(rows.first()).toHaveText('刷新后继续可见');
    await page.reload();
    await expect(rows).toHaveText(['刷新后继续可见', ...[6, 5, 4, 3, 2].map(noteText)]);
    await expect(undo).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('uses one day view for editing past and future tasks and jumps from the long-term list', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '随手记', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /添加.*任务/ })).toHaveCount(0);
    await expect(page.locator('.category-card').getByRole('button')).toHaveCount(0);
    await page.getByRole('textbox', { name: '写一条随手记' }).fill('跨日期保留的笔记');
    await expect(page.getByText('已保存在此设备')).toBeVisible();
    await go(page, '长期任务');
    await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '添加任务', exact: true })).toHaveCount(0);

    await go(page, '今日任务');
    const dialog = page.getByRole('dialog');
    const date = page.getByLabel('选择日期');
    await expect(date).toHaveValue('2026-12-06');
    await page.getByRole('button', { name: '前一天' }).tap();
    await expect(date).toHaveValue('2026-12-05');
    await page.getByRole('button', { name: '添加任务', exact: true }).first().tap();
    await expect(dialog.getByLabel('安排日期')).toHaveValue('2026-12-05');
    await dialog.getByLabel('任务名称').fill('补记任务');
    await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
    await expect(dialog).toBeHidden();
    const check = page.getByRole('checkbox', { name: /补记任务/ });
    await check.check();
    await expect(check).toBeChecked();
    await expect(page.getByText('跨日期保留的笔记')).toHaveCount(1);
    await page.getByRole('button', { name: '后一天' }).tap();
    await expect(date).toHaveValue('2026-12-06');

    await page.getByRole('button', { name: '添加任务', exact: true }).first().tap();
    await expect(dialog.getByLabel('安排日期')).toHaveValue('2026-12-06');
    await dialog.getByLabel('任务名称').fill('提前安排任务');
    await dialog.getByLabel('安排日期').fill('2026-12-12');
    await dialog.getByText('高级设置').click();
    await dialog.getByLabel('截止日期').fill('2026-12-15');
    await dialog.getByLabel('截止时间').fill('16:00');
    await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
    await expect(dialog).toBeHidden();
    const future = page.getByRole('checkbox', { name: /提前安排任务/ });
    await expect(future).toHaveCount(0);
    await date.fill('2026-12-15');
    await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
    await expect(future).toHaveCount(0);
    await date.fill('2026-12-12');
    await expect(future).toBeVisible();
    await expect(page.getByRole('progressbar', { name: '所选日期完成率' })).toHaveAttribute('aria-valuenow', '0');
    await page.getByRole('button', { name: '提前安排任务 的操作' }).click();
    await dialog.getByRole('button', { name: '移动到分类' }).click();
    await dialog.getByLabel('目标分类').selectOption('technical');
    await dialog.getByRole('button', { name: '移动', exact: true }).click();
    await page.getByRole('button', { name: '提前安排任务 的操作' }).click();
    await dialog.getByRole('button', { name: '编辑任务' }).click();
    await expect(dialog.getByLabel('安排日期')).toHaveValue('2026-12-12');
    await dialog.getByText('高级设置').click();
    await expect(dialog.getByLabel('截止日期')).toHaveValue('2026-12-15');
    await dialog.getByLabel('任务名称').fill('提前安排任务新版');
    await dialog.getByRole('button', { name: '保存修改' }).click();
    await future.check();
    await page.locator('.segmented').getByRole('button', { name: '已完成', exact: true }).click();
    await expect(future).toBeChecked();
    await expect(page.getByRole('progressbar', { name: '所选日期完成率' })).toHaveAttribute('aria-valuenow', '100');
    await expect(page.getByText('跨日期保留的笔记')).toHaveCount(1);
    await addTask(page, '更早安排的任务', { date: '2026-12-10' });
    await go(page, '长期任务');
    await expect(page.locator('.long-term-day time')).toHaveCount(2);
    expect(await page.locator('.long-term-day time').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('datetime')))).toEqual(['2026-12-10', '2026-12-12']);
    const group = page.locator('.long-term-day').filter({ has: page.locator('time[datetime="2026-12-12"]') });
    await expect(group).toContainText('提前安排任务新版');
    await expect(group).toContainText('技术能力');
    await expect(group).toContainText('已完成');
    await expect(group).toContainText('截止 2026-12-15 16:00');
    await expect(page.getByRole('button', { name: '添加任务', exact: true })).toHaveCount(0);
    await group.getByRole('button').tap();
    await expect(date).toHaveValue('2026-12-12');
    await future.uncheck();
    await expect(future).not.toBeChecked();
    await page.getByRole('button', { name: '转为任务' }).tap();
    await expect(page.getByText('已转为任务', { exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /跨日期保留的笔记/ })).toHaveCount(0);
    await page.getByRole('button', { name: '回到今天' }).tap();
    await expect(date).toHaveValue('2026-12-06');
    await expect(page.getByRole('checkbox', { name: /跨日期保留的笔记/ })).toBeVisible();
    await page.goto('/#history?date=2026-12-05');
    await expect(date).toHaveValue('2026-12-05');
    await expect(check).toBeChecked();
    await expect(page.getByText('跨日期保留的笔记', { exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await context.close(); }
});

test('shows newly scheduled tasks on their selected dates after browsing completed tasks', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, timezoneId: 'America/Los_Angeles' });
  const now = new Date('2026-12-12T00:15:00Z');
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(now);
    await page.goto('/#today');
    const date = page.getByLabel('选择日期');
    const row = (title: string) => page.getByRole('checkbox', { name: new RegExp(title) });
    const filter = page.locator('.segmented');
    await expect(date).toHaveValue('2026-12-12');
    await addTask(page, '原有任务');
    await row('原有任务').check();
    await filter.getByRole('button', { name: '已完成', exact: true }).click();

    await addTask(page, '明日任务', { date: '2026-12-13' });
    await expect(date).toHaveValue('2026-12-12');
    await expect(row('原有任务')).toBeChecked();
    await filter.getByRole('button', { name: '全部', exact: true }).click();
    await expect(row('明日任务')).toHaveCount(0);
    await filter.getByRole('button', { name: '已完成', exact: true }).click();
    await page.getByRole('button', { name: '后一天' }).click();
    await expect(date).toHaveValue('2026-12-13');
    await expect(row('明日任务')).toBeVisible();
    await expect(row('明日任务')).not.toBeChecked();

    await addTask(page, '跨年任务', { date: '2027-01-01' });
    await date.fill('2027-01-01');
    await expect(row('跨年任务')).toBeVisible();
    await addTask(page, '跨月任务', { date: '2027-02-01' });
    await date.fill('2027-02-01');
    await expect(row('跨月任务')).toBeVisible();
    await addTask(page, '远期任务', { date: '2030-07-04' });
    await date.fill('2030-07-04');
    await expect(row('远期任务')).toBeVisible();
    await page.reload();
    await expect(row('远期任务')).toBeVisible();
    await page.close();

    const reopened = await context.newPage();
    await reopened.clock.setFixedTime(now);
    await reopened.goto('/#today?date=2026-12-13');
    await expect(reopened.getByRole('checkbox', { name: /明日任务/ })).toBeVisible();
    await reopened.getByRole('button', { name: '回到今天' }).click();
    await expect(reopened.getByRole('checkbox', { name: /原有任务/ })).toBeChecked();
    await expect(reopened.getByRole('checkbox', { name: /明日任务/ })).toHaveCount(0);
  } finally { await context.close(); }
});

test('previews daily repeats across dates and persists each completion independently', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
  await page.goto('/#today');
  await addTask(page, '阅读30分钟', { daily: true });
  const date = page.getByLabel('选择日期');
  const task = page.getByRole('checkbox', { name: /阅读30分钟/ });
  await task.check();
  await expect(task).toBeChecked();
  await date.fill('2026-12-01');
  await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(task).toHaveCount(0);
  await date.fill('2026-12-03');
  await expect(task).toBeVisible();
  await expect(task).not.toBeChecked();
  await task.check();
  await expect(task).toBeEnabled();
  await date.fill('2027-01-01');
  await expect(task).toBeVisible();
  await expect(task).not.toBeChecked();
  await date.fill('2026-12-04');
  await expect(task).toBeVisible();
  await expect(task).not.toBeChecked();
  await page.close();

  const reopened = await context.newPage();
  await reopened.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await reopened.goto('/#today?date=2026-12-03');
  const saved = reopened.getByRole('checkbox', { name: /阅读30分钟/ });
  await expect(saved).toBeChecked();
  await reopened.getByLabel('选择日期').fill('2026-12-04');
  await expect(saved).toBeVisible();
  await expect(saved).not.toBeChecked();
  await reopened.getByLabel('选择日期').fill('2026-12-02');
  await expect(saved).toBeChecked();
  await addTask(reopened, '补录每日任务', { daily: true, date: '2026-12-03' });
  await reopened.getByLabel('选择日期').fill('2026-12-04');
  await expect(reopened.getByRole('checkbox', { name: /补录每日任务/ })).toBeVisible();
});

test('previews existing interval and weekday rules across month and year boundaries', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T12:00:00Z'));
  await page.goto('/#today');
  const date = page.getByLabel('选择日期');
  const addRule = async (title: string, option: 'interval' | 'weekly', start: string) => {
    await page.getByRole('button', { name: '添加任务', exact: true }).first().click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('任务名称').fill(title);
    await editor.getByLabel('安排日期').fill(start);
    await editor.getByText('高级设置').click();
    await editor.getByLabel('重复规则').selectOption(option);
    if (option === 'interval') await editor.getByLabel('间隔天数').fill('2');
    await editor.getByRole('button', { name: '添加任务', exact: true }).click();
    await expect(editor).toBeHidden();
  };
  await addRule('隔天练习', 'interval', '2026-12-30');
  await addRule('每周复盘', 'weekly', '2026-12-30');
  const interval = page.getByRole('checkbox', { name: /隔天练习/ });
  const weekly = page.getByRole('checkbox', { name: /每周复盘/ });
  await date.fill('2026-12-30');
  await expect(interval).toBeVisible();
  await expect(weekly).toBeVisible();
  await date.fill('2026-12-31');
  await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(interval).toHaveCount(0);
  await expect(weekly).toHaveCount(0);
  await date.fill('2027-01-01');
  await expect(interval).toBeVisible();
  await interval.check();
  await expect(interval).toBeEnabled();
  await expect(weekly).toHaveCount(0);
  await date.fill('2027-01-03');
  await expect(interval).toBeVisible();
  await expect(interval).not.toBeChecked();
  await date.fill('2027-01-06');
  await expect(weekly).toBeVisible();
  await expect(interval).toHaveCount(0);
  await page.reload();
  await expect(weekly).toBeVisible();
});

test('cancels, deletes one date, and permanently deletes a repeat series', async ({ page, context }) => {
  const clock = new Date('2026-12-12T12:00:00Z');
  await page.clock.setFixedTime(clock);
  await page.goto('/#today');
  await addTask(page, '每日阅读', { daily: true });
  await addTask(page, '普通任务');
  const date = page.getByLabel('选择日期');
  const repeated = page.getByRole('checkbox', { name: /每日阅读/ });
  const ordinary = page.getByRole('checkbox', { name: /普通任务/ });
  await repeated.check();
  await expect(repeated).toBeEnabled();

  const dialog = page.getByRole('dialog');
  const remove = async (title: string) => {
    await page.getByRole('button', { name: `${title} 的操作` }).click();
    await dialog.getByRole('button', { name: '移除任务' }).click();
  };
  await date.fill('2026-12-13');
  await remove('每日阅读');
  await expect(dialog.getByText(/2026-12-13/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: '仅删除当天', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '删除全部', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(repeated).toBeVisible();
  await remove('每日阅读');
  await dialog.getByRole('button', { name: '仅删除当天', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(repeated).toHaveCount(0);
  await page.reload();
  await expect(date).toHaveValue('2026-12-13');
  await expect(repeated).toHaveCount(0);
  await date.fill('2026-12-12');
  await expect(repeated).toBeChecked();
  await date.fill('2026-12-14');
  await expect(repeated).toBeVisible();

  await remove('每日阅读');
  await expect(dialog.getByText(/永久删除.*已完成/)).toBeVisible();
  await dialog.getByRole('button', { name: '删除全部', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(repeated).toHaveCount(0);
  await date.fill('2026-12-12');
  await expect(ordinary).toBeVisible();
  await expect(repeated).toHaveCount(0);

  await remove('普通任务');
  await expect(dialog.getByRole('button', { name: '删除全部', exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: '确认', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(ordinary).toHaveCount(0);
  await page.close();
  const reopened = await context.newPage();
  await reopened.clock.setFixedTime(clock);
  await reopened.goto('/#today?date=2030-01-01');
  await expect(reopened.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(reopened.getByRole('checkbox', { name: /每日阅读/ })).toHaveCount(0);
});

test('edits one-off and repeating tasks using the same advanced options without losing history', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
  await page.goto('/#today');
  const title = '编辑重复验证';
  const date = page.getByLabel('选择日期');
  const task = page.getByRole('checkbox', { name: new RegExp(title) });
  const editor = page.getByRole('dialog');
  const rule = editor.getByLabel('重复规则');
  const edit = async () => {
    await page.getByRole('button', { name: `${title} 的操作` }).click();
    await editor.getByRole('button', { name: '编辑任务', exact: true }).click();
    await editor.getByText('高级设置').click();
  };
  const save = async () => {
    await editor.getByRole('button', { name: '保存修改' }).click();
    await expect(editor).toBeHidden();
  };
  await addTask(page, title);
  await edit();
  await expect(rule).toHaveValue('once');
  await editor.getByLabel('安排日期').fill('2026-12-13');
  await save();
  await expect(task).toHaveCount(0);
  await date.fill('2026-12-13');
  await expect(task).toBeVisible();
  await edit();
  await rule.selectOption('daily');
  await save();
  await task.check();
  await expect(task).toBeEnabled();
  await date.fill('2026-12-14');
  await edit();
  await expect(rule).toHaveValue('daily');
  await rule.selectOption('weekly');
  await save();
  await date.fill('2026-12-15');
  await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(task).toHaveCount(0);
  await date.fill('2026-12-21');
  await expect(task).toBeVisible();
  await edit();
  await expect(rule).toHaveValue('weekly');
  await rule.selectOption('once');
  await save();
  await expect(task).toHaveCount(1);
  await edit();
  await expect(rule).toHaveValue('once');
  await editor.getByRole('button', { name: '取消', exact: true }).click();
  await date.fill('2026-12-28');
  await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(task).toHaveCount(0);
  await date.fill('2026-12-14');
  await expect(task).toBeVisible();
  await date.fill('2026-12-13');
  await page.reload();
  await expect(task).toBeChecked();
});

test('changing a rule from a past task keeps its old plan and starts the new rule today', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
  await page.goto('/#today');
  await addTask(page, '历史重复验证', { daily: true, date: '2026-12-10' });
  const date = page.getByLabel('选择日期');
  const task = page.getByRole('checkbox', { name: /历史重复验证/ });
  const dialog = page.getByRole('dialog');
  await date.fill('2026-12-10');
  await task.check();
  await expect(task).toBeEnabled();
  await page.getByRole('button', { name: '历史重复验证 的操作' }).click();
  await dialog.getByRole('button', { name: '编辑任务', exact: true }).click();
  await dialog.getByText('高级设置').click();
  await dialog.getByLabel('重复规则').selectOption('weekly');
  await expect(dialog.getByLabel('新规则生效日期')).toHaveValue('2026-12-12');
  await expect(dialog.getByLabel('新规则生效日期')).toHaveAttribute('min', '2026-12-12');
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(dialog).toBeHidden();
  await expect(task).toBeChecked();
  await date.fill('2026-12-11');
  await expect(task).toBeVisible();
  await date.fill('2026-12-13');
  await expect(page.getByText('暂无任务', { exact: true })).toBeVisible();
  await expect(task).toHaveCount(0);
  await date.fill('2026-12-19');
  await expect(task).toBeVisible();
});

test('settings sections fold independently and retain their controls', async ({ page }) => {
  await page.goto('/#settings');
  const titles = ['跨设备同步', '外观与偏好', '数据与备份', '分类管理', '任务模板', '重复任务'];
  const sections = page.locator('.settings-card > details');
  await expect(sections).toHaveCount(titles.length);
  for (const title of titles) {
    const section = sections.filter({ has: page.locator('summary h2').filter({ hasText: new RegExp('^' + title + '$') }) });
    await section.locator('summary').first().click();
    await expect(section.locator('.settings-content')).toBeHidden();
    await expect(section.locator('summary').first()).toBeVisible();
  }
  await expect(page.locator('.settings-card > details[open]')).toHaveCount(0);
  for (const index of [0, 2, 4]) await sections.nth(index).locator('summary').first().click();
  await expect(page.locator('.settings-card > details[open]')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '导出 JSON 备份' })).toBeVisible();
  await expect(page.getByRole('button', { name: '添加模板' })).toBeVisible();
  await expect(page.getByLabel('主题模式')).toBeHidden();
  const login = page.getByRole('button', { name: '登录', exact: true });
  if (await login.count()) await expect(login).toBeVisible();
});

test('filters task states after restoring legacy priority metadata', async ({ page }) => {
  await page.goto('/#today');
  const dialog = page.getByRole('dialog');
  for (const title of ['旧已完成', '旧进行中', '待处理事项', '跳过事项', '延期事项', '移除事项']) await addTask(page, title);
  await page.getByRole('checkbox', { name: /旧已完成/ }).check();
  for (const [title, action] of [['旧进行中', '标记为进行中'], ['跳过事项', '跳过任务'], ['延期事项', '延期任务'], ['移除事项', '移除任务']]) {
    await page.getByRole('button', { name: `${title} 的操作` }).click();
    await dialog.getByRole('button', { name: action, exact: true }).click();
    if (title === '延期事项' || title === '移除事项') await dialog.getByRole('button', { name: '确认', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await go(page, '设置');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 JSON 备份' }).click();
  const backup = JSON.parse(await readFile(await (await downloadPromise).path(), 'utf8')) as Backup;
  backup.settings.home = 'history';
  for (const record of backup.records) {
    if (record.title === '旧已完成') record.topOrder = 1;
    if (record.title === '旧进行中') record.topOrder = 2;
  }
  await page.getByLabel('选择 JSON 备份').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await dialog.getByRole('button', { name: '确认', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.goto('/');
  await page.reload();
  await expect(page.getByRole('heading', { name: '今日任务' })).toBeVisible();
  const filters = page.locator('.segmented').getByRole('button');
  await expect(filters).toHaveText(['全部', '已完成', '未完成']);
  const items = page.locator('.task-row:visible');
  await expect(items).toHaveCount(5);
  await expect(items.filter({ hasText: '跳过事项' })).toContainText('已跳过');
  await expect(items.filter({ hasText: '延期事项' })).toContainText('已延期');
  await page.getByText('已移除任务 (1)', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /移除事项/ })).toBeDisabled();
  await filters.nth(1).click();
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('旧已完成');
  await expect(items.first()).not.toContainText('核心');
  await page.getByRole('button', { name: '旧已完成 的操作' }).click();
  await dialog.getByRole('button', { name: '编辑任务' }).click();
  await expect(dialog.getByLabel(/核心/)).toHaveCount(0);
  await dialog.getByLabel('任务名称').fill('改名后仍完成');
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByRole('checkbox', { name: /改名后仍完成/ })).toBeChecked();
  await filters.nth(2).click();
  await expect(items).toHaveCount(2);
  await expect(items.filter({ hasText: '旧进行中' })).toContainText('进行中');
  await expect(items.filter({ hasText: '待处理事项' })).toBeVisible();
});

test('shows real heatmap rates and adapts from 26 weeks on iPad to 13 on phones', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
  await page.goto('/#today');
  await addTask(page, '旧日记录', { date: '2026-07-10' });
  await addTask(page, '昨日未完成', { date: '2026-12-01' });
  await addTask(page, '今日完成');
  await page.getByRole('checkbox', { name: /今日完成/ }).check();
  await expect(page.getByRole('checkbox', { name: /今日完成/ })).toBeEnabled();
  await go(page, '总览');

  const card = page.locator('.week-card');
  const cell = (date: string) => card.locator(`[data-date="${date}"]`);
  await expect(card.getByRole('heading', { name: '任务完成热力图' })).toBeVisible();
  await expect(card.getByText('最近 26 周')).toBeVisible();
  await expect(card.locator('.activity-cell')).toHaveCount(182);
  await expect(cell('2026-07-10')).toHaveAttribute('data-level', 'zero');
  await expect(cell('2026-11-30')).toHaveAttribute('data-level', 'empty');
  await expect(cell('2026-12-01')).toHaveAttribute('data-level', 'zero');
  await expect(cell('2026-12-02')).toHaveAttribute('data-level', '4');
  await expect(cell('2026-12-02')).toHaveCSS('background-color', 'rgb(98, 83, 216)');
  await expect(card.locator('.activity-cell[data-level="future"]')).toHaveCount(4);
  await expect(card.locator('.activity-months').getByText('12月')).toBeVisible();
  await expect(card.locator('.week-stats dd')).toHaveText(['50%', '1', '1 天']);
  const width = await card.evaluate((node) => [node.clientWidth, node.parentElement!.clientWidth]);
  expect(width[1] - width[0]).toBeLessThanOrEqual(2);
  await cell('2026-12-02').focus();
  await page.keyboard.press('ArrowUp');
  await expect(cell('2026-12-01')).toBeFocused();
  await expect(card.getByRole('status')).toContainText('完成率 0%');
  await cell('2026-11-30').click();
  await expect(card.getByRole('status')).toContainText('无有效任务');

  await go(page, '设置');
  await page.getByLabel('每周开始日期').selectOption('0');
  await page.getByLabel('自定义颜色').fill('#c95739');
  await page.getByRole('button', { name: '应用颜色' }).click();
  await go(page, '总览');
  await expect(cell('2026-12-02')).toHaveCSS('background-color', 'rgb(201, 87, 57)');
  await expect(card.locator('.activity-legend [data-level="4"]')).toHaveCSS('background-color', 'rgb(201, 87, 57)');
  await expect(card.locator('.activity-cell[data-level="future"]')).toHaveCount(3);
  await expect(card.locator('.activity-weekdays span').first()).toHaveText('日');

  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 720 }]) {
    await page.setViewportSize(viewport);
    await expect(card.getByText('最近 13 周')).toBeVisible();
    await expect(card.locator('.activity-cell')).toHaveCount(91);
    await expect(cell('2026-07-10')).toHaveCount(0);
    await expect(cell('2026-12-02')).toHaveAttribute('data-level', '4');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('edits and sorts regular tasks by manual order, priority and due time', async ({ page }) => {
  await page.goto('/#today');
  await addTask(page, '第一项');
  await addTask(page, '第二项');
  const sort = page.getByLabel('排序方式');
  const items = page.locator('.task-row');
  await sort.selectOption('manual');
  await expect(items.first()).toContainText('第一项');
  await page.getByRole('button', { name: '第二项 的操作' }).click();
  await page.getByRole('button', { name: '上移任务' }).click();
  await expect(items.first()).toContainText('第二项');

  await page.getByRole('button', { name: '第一项 的操作' }).click();
  await page.getByRole('button', { name: '编辑任务' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('任务名称').fill('更新后的第一项');
  await editor.getByText('高级设置').click();
  await editor.getByLabel('优先级').selectOption('high');
  await editor.getByLabel('截止时间').fill('09:00');
  await editor.getByRole('button', { name: '保存修改' }).click();
  await expect(editor).toBeHidden();
  for (const order of ['priority', 'time']) {
    await sort.selectOption(order);
    await expect(items.first()).toContainText('更新后的第一项');
  }
  await page.getByRole('checkbox', { name: /更新后的第一项/ }).check();
  await page.getByRole('button', { name: '未完成', exact: true }).click();
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('第二项');
});

test('remembers appearance and workflow preferences after reopening', async ({ page }) => {
  await page.goto('/#settings');
  await page.getByLabel('默认首页').selectOption('today');
  await page.getByLabel('每周开始日期').selectOption('0');
  await page.getByLabel('时区').fill('Asia/Shanghai');
  await page.getByRole('button', { name: '应用', exact: true }).click();
  await page.getByRole('button', { name: '#267C68' }).click();
  const animation = page.getByLabel('显示完成动画');
  const sound = page.getByLabel('播放完成提示音');
  const completedLast = page.getByLabel('已完成任务移至底部');
  await animation.click();
  await expect(animation).not.toBeChecked();
  await sound.click();
  await expect(sound).toBeChecked();
  await completedLast.click();
  await expect(completedLast).not.toBeChecked();
  await expect(page.locator('.app-shell')).toHaveAttribute('data-animate', 'no');
  await expect(page.locator('.app-shell')).toHaveCSS('--accent-input', '#267C68');

  await page.goto('/');
  await page.reload();
  await expect(page.getByRole('heading', { name: '今日任务', exact: true })).toBeVisible();
  await go(page, '设置');
  await expect(page.getByLabel('每周开始日期')).toHaveValue('0');
  await expect(page.getByLabel('时区')).toHaveValue('Asia/Shanghai');
  await expect(page.getByRole('button', { name: '#267C68' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('显示完成动画')).not.toBeChecked();
  await expect(page.getByLabel('播放完成提示音')).toBeChecked();
  await expect(page.getByLabel('已完成任务移至底部')).not.toBeChecked();
});

test('edits legacy notes and deadlines without dropping hidden duration fields', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  await page.goto('/#today');
  await addTask(page, '旧版每日任务', { daily: true });
  await go(page, '设置');
  const dialog = page.getByRole('dialog');
  async function downloadBackup() {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 JSON 备份' }).click();
    return JSON.parse(await readFile(await (await download).path(), 'utf8')) as Backup;
  }
  const backup = await downloadBackup();
  const [series] = backup.tasks;
  const [record] = backup.records;
  const oldFields = { description: '甲'.repeat(4000), notes: '乙'.repeat(4000), plannedMinutes: 40, dueTime: '09:30' };
  Object.assign(series, oldFields);
  Object.assign(record, oldFields, { plannedMinutes: 30, actualMinutes: 25 });
  backup.templates.push({ ...oldFields, id: 'my-legacy-template', title: '旧版模板', categoryId: record.categoryId,
    priority: 'medium', order: 0, archived: false, createdAt: series.createdAt, updatedAt: series.updatedAt });
  await page.getByLabel('选择 JSON 备份').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await dialog.getByRole('button', { name: '确认', exact: true }).click();
  await expect(dialog).toBeHidden();

  const oldText = `${oldFields.description}\n\n${oldFields.notes}`;
  const revisedDescription = `新${oldFields.description.slice(1)}`;
  const revisedNotes = `${oldFields.notes.slice(1)}末`;
  const revisedText = `${revisedDescription}\n\n${revisedNotes}`;
  const notes = dialog.getByRole('textbox', { name: '备注', exact: true });
  const deadline = dialog.getByRole('group', { name: '截止（可选）' });
  async function expectUnifiedEditor(value: string) {
    await expect(dialog.locator('textarea')).toHaveCount(1);
    await expect(notes).toHaveValue(value);
    await expect(dialog.getByLabel(/预计耗时|实际耗时|任务描述/)).toHaveCount(0);
  }
  const templateRow = page.locator('.template-row').filter({ hasText: '旧版模板' });
  await page.locator('.settings-disclosure > summary').filter({ hasText: '未分类' }).click();
  await templateRow.getByRole('button', { name: '编辑模板' }).click();
  await expectUnifiedEditor(oldText);
  await notes.fill(revisedText);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).toBeHidden();
  await templateRow.getByRole('button', { name: '使用', exact: true }).click();
  await dialog.getByText('高级设置').click();
  await expectUnifiedEditor(revisedText);
  await expect(deadline.getByLabel('截止时间')).toHaveValue('09:30');
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await expect(dialog).toBeHidden();

  const taskRow = page.locator('.task-row').filter({ hasText: '旧版每日任务' });
  await expect(taskRow.locator('.task-description')).toHaveCount(1);
  await expect(taskRow).not.toContainText(/30 分钟|实耗/);
  await taskRow.getByRole('button', { name: '旧版每日任务 的操作' }).click();
  await dialog.getByRole('button', { name: '编辑任务', exact: true }).click();
  await expect(dialog.getByLabel('安排日期')).toHaveValue('2026-12-06');
  await dialog.getByText('高级设置').click();
  await expectUnifiedEditor(oldText);
  await expect(deadline.getByLabel('截止日期')).toHaveValue('');
  await expect(deadline.getByLabel('截止时间')).toHaveValue('09:30');
  await deadline.getByLabel('截止日期').fill('2026-12-12');
  await deadline.getByLabel('截止时间').fill('');
  await notes.fill(`${oldText}超出`);
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(dialog.getByRole('alert')).toContainText('备注太长');
  await expect(notes).toHaveValue(`${oldText}超出`);
  await notes.fill(revisedText);
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(taskRow).toContainText('截止 2026-12-12');
  await expect(taskRow).not.toContainText('09:30');

  await go(page, '设置');
  await page.getByRole('button', { name: '编辑 旧版每日任务', exact: true }).click();
  await expectUnifiedEditor(oldText);
  await expect(dialog.getByLabel('重复规则')).toHaveValue('daily');
  await deadline.getByLabel('截止日期').fill('2026-12-13');
  await deadline.getByLabel('截止时间').fill('16:45');
  await dialog.getByLabel('优先级').selectOption('high');
  await notes.fill(revisedText);
  await dialog.getByRole('button', { name: '保存修改' }).click();
  await expect(dialog).toBeHidden();

  const saved = await downloadBackup();
  expect(saved.records.find(({ id }) => id === record.id)).toMatchObject({ description: revisedDescription,
    notes: revisedNotes, plannedMinutes: 30, actualMinutes: 25, date: '2026-12-06', dueDate: '2026-12-12' });
  expect(saved.records.find(({ id }) => id === record.id)?.dueTime).toBeUndefined();
  expect(saved.tasks.find(({ id }) => id === series.id)).toMatchObject({ description: revisedDescription,
    notes: revisedNotes, plannedMinutes: 40, dueDate: '2026-12-13', dueTime: '16:45', priority: 'high', repeat: { kind: 'daily' } });
  expect(saved.templates[0]).toMatchObject({ description: revisedDescription, notes: revisedNotes, plannedMinutes: 40 });
  expect(saved.records.find(({ title }) => title === '旧版模板')).toMatchObject({ description: revisedDescription, notes: revisedNotes, plannedMinutes: 40 });
});

test('manages dashboard countdowns on a phone, with exact thresholds and expiry after focus', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  await page.goto('/');
  const card = page.getByRole('region', { name: '截止倒计时' });
  const dialog = page.getByRole('dialog');
  const start = dialog.getByLabel('开始日期和时间');
  const end = dialog.getByLabel('截止日期和时间');
  const confirm = dialog.getByRole('button', { name: '保存', exact: true });
  const row = (name: string) => card.locator('.countdown-row').filter({ has: page.getByRole('heading', { name, exact: true }) });
  async function add(name: string, startTime: string, endTime: string) {
    await card.getByRole('button', { name: '添加倒计时', exact: true }).click();
    await expect(start).toHaveValue('2026-12-06T12:00');
    await dialog.getByLabel('事件名称').fill(name);
    await start.fill(`2026-12-06T${startTime}`);
    await end.fill(`2026-12-06T${endTime}`);
    await confirm.click();
    await expect(dialog).toBeHidden();
  }
  await add('六成边界', '08:00', '18:00');
  await expect(row('六成边界').locator('[data-tone]')).toHaveAttribute('data-tone', 'yellow');
  await expect(row('六成边界').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
  await expect(row('六成边界')).toContainText('注意时间 · 剩余 60%');
  await add('半程边界', '10:00', '14:00');
  await expect(row('半程边界').locator('[data-tone]')).toHaveAttribute('data-tone', 'red');
  await add('以后开始', '13:00', '15:00');
  await expect(row('以后开始')).toContainText('还剩 3 小时');
  await expect(row('以后开始')).toContainText('未开始');
  await expect(row('以后开始').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  await add('时间充足项', '11:00', '16:00');
  await expect(row('时间充足项').locator('[data-tone]')).toHaveAttribute('data-tone', 'green');
  await add('过去事项', '09:00', '11:00');

  const headings = () => card.locator('.countdown-row:visible h3');
  const more = card.getByText('更多倒计时（1）', { exact: true });
  const expired = card.getByText('已截止（1）', { exact: true });
  await expect(headings()).toHaveText(['半程边界', '以后开始', '时间充足项']);
  await more.click();
  await expect(headings()).toHaveText(['半程边界', '以后开始', '时间充足项', '六成边界']);
  await more.click();
  await expect(row('六成边界')).toBeHidden();
  await expired.click();
  await expect(row('过去事项')).toContainText('已截止');
  await expect(row('过去事项').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  await expired.click();

  await row('半程边界').getByRole('button', { name: '编辑倒计时：半程边界' }).click();
  await end.fill('2026-12-06T10:00');
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText('截止时间必须晚于开始时间。');
  await end.fill('2026-12-06T12:30');
  await dialog.getByLabel('事件名称').fill('最早截止');
  await confirm.click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(headings()).toHaveText(['最早截止', '以后开始', '时间充足项']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.clock.setFixedTime(new Date('2026-12-06T12:30:00Z'));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(headings()).toHaveText(['以后开始', '时间充足项', '六成边界']);
  await card.getByText('已截止（2）', { exact: true }).click();
  const remove = row('最早截止').getByRole('button', { name: '删除倒计时：最早截止' });
  expect((await remove.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await remove.click();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(row('最早截止')).toBeVisible();
  await remove.click();
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(row('最早截止')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /撤销/ })).toHaveCount(0);
  await page.reload();
  await card.getByText('已截止（1）', { exact: true }).click();
  await expect(row('过去事项')).toBeVisible();
  await expect(row('最早截止')).toHaveCount(0);
});
