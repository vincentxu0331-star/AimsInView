import { chromium } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const out = fileURLToPath(new URL('./public/feature-wall/', import.meta.url));
const viewport = { width: 810, height: 1400 };
const browser = await chromium.launch({ channel: 'chrome' });
await mkdir(out, { recursive: true });

try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme: 'light', acceptDownloads: true });
  page.setDefaultTimeout(5500);
  await page.clock.setFixedTime(new Date('2026-12-11T17:42:00Z'));
  const settings = 'http://localhost:5191/#settings';
  const button = (name) => page.getByRole('button', { name, exact: true });
  const pick = (name) => page.getByRole('combobox', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const layout = {};
  async function take(key, state, anchor, { w = 330, h = 170, left = 0, top = 0, target, relativeX = .5 } = {}) {
    await anchor.waitFor();
    await anchor.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1, 1);
    const box = await anchor.boundingBox();
    const size = page.viewportSize();
    const x = Math.round(Math.min(size.width - w, Math.max(0, box.x + left)));
    const y = Math.round(Math.min(size.height - h, Math.max(0, box.y + top)));
    layout[key] ??= {};
    layout[key][state] = { w, h };
    if (target) {
      const hit = await target.boundingBox();
      layout[key][state === 'before' ? 'pointer' : 'nextPointer'] = {
        x: hit.x + hit.width * relativeX - x, y: hit.y + hit.height / 2 - y,
      };
    }
    await page.screenshot({ path: out + key + '-' + state + '.png', animations: 'disabled',
      caret: 'hide', clip: { x, y, width: w, height: h } });
  }
  await page.goto('http://localhost:5191/#today');
  await page.locator('header').getByRole('button', { name: '添加任务', exact: true }).click();
  await dialog.getByLabel('任务名称').fill('整理作品');
  await dialog.getByLabel('安排日期').fill('2026-12-14');
  await dialog.getByText('高级设置', { exact: true }).click();
  const repeat = pick('重复规则');
  const repeatBlock = page.locator('.repeat-fields');
  await take('repeat', 'before', repeatBlock, { top: -7, h: 149, target: repeat, relativeX: .43 });
  await repeat.selectOption('weekly');
  const friday = page.getByRole('checkbox', { name: '五', exact: true });
  assert(!(await friday.isChecked()));
  await take('repeat', 'middle', repeatBlock, { top: -7, h: 149, target: friday.locator('..') });
  await friday.check();
  assert(await friday.isChecked());
  await take('repeat', 'after', repeatBlock, { top: -7, h: 149 });
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.goto(settings);
  await page.getByText('整理作品', { exact: true }).waitFor();
  await button('添加模板').click();
  await dialog.getByLabel('模板名称').fill('作品检查清单');
  await dialog.getByLabel('优先级').selectOption({ label: '高' });
  await button('保存').click();
  const template = page.locator('.settings-disclosure').filter({ hasText: '作品检查清单' });
  const summary = template.locator('summary');
  await take('template', 'before', summary, { left: 2, top: -18, h: 105, target: summary, relativeX: .21 });
  await summary.click();
  const use = button('使用');
  await take('template', 'middle', use, { left: -290, top: -38, target: use });
  await use.click();
  const task = dialog.getByLabel('任务名称');
  await task.waitFor();
  assert.equal(await task.inputValue(), '作品检查清单');
  await take('template', 'after', dialog, { left: 13, top: 14, h: 145 });
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await page.getByText('作品检查清单', { exact: true }).waitFor();
  await page.goto(settings);

  const appearance = pick('主题模式');
  await appearance.selectOption('light');
  await take('dark', 'before', appearance.locator('..'), { left: -8, top: -9, w: 195, h: 87, target: appearance });
  await appearance.selectOption('dark');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await take('dark', 'after', appearance.locator('..'), { left: -8, top: -9, w: 195, h: 87 });
  await appearance.selectOption('light');

  const language = pick('软件语言');
  await take('language', 'before', language.locator('..'), { left: -8, top: -70, target: language, relativeX: .63 });
  await language.selectOption('en');
  const english = pick('Language');
  await english.waitFor();
  assert.equal(await english.inputValue(), 'en');
  await take('language', 'after', english.locator('..'), { left: -8, top: -70 });
  await english.selectOption('zh');

  const accent = page.locator('input[type=color]');
  const apply = button('应用颜色');
  await accent.fill('#16856d');
  await take('accent', 'before', apply, { left: -179, top: -49, w: 284, h: 139, target: apply });
  await apply.click();
  await page.waitForFunction(() => document.querySelector('.app-shell').style.getPropertyValue('--accent-input').toLowerCase() === '#16856d');
  await take('accent', 'after', apply, { left: -179, top: -49, w: 284, h: 139 });

  const week = pick('每周开始日期');
  await week.selectOption('1');
  await take('week', 'before', week.locator('..'), { left: -8, top: -9, w: 195, h: 94, target: week, relativeX: .63 });
  await week.selectOption('0');
  await page.waitForFunction(() => [...document.querySelectorAll('select')].some(
    (select) => select.closest('label')?.textContent.startsWith('每周开始日期') && select.value === '0'));
  await take('week', 'after', week.locator('..'), { left: -8, top: -9, w: 195, h: 94 });

  const backup = button('导出 JSON 备份');
  await take('export', 'before', backup, { left: -9, top: -23, h: 100, target: backup });
  const downloadResult = page.waitForEvent('download');
  await backup.click();
  const download = await downloadResult;
  assert.match(download.suggestedFilename(), /\.json$/);
  const toast = page.locator('.toast').filter({ hasText: '备份已导出' });
  await take('export', 'after', toast, { w: 142, h: 42 });

  const restore = button('从 JSON 恢复');
  await take('restore', 'before', restore, { left: -13, top: -24, h: 100, target: restore });
  const selector = page.waitForEvent('filechooser');
  await restore.click();
  await (await selector).setFiles({ name: download.suggestedFilename(), mimeType: 'application/json',
    buffer: await readFile(await download.path()) });
  await dialog.getByText(/备份含/).waitFor();
  await page.setViewportSize({ width: 416, height: 1000 });
  const preview = await dialog.boundingBox();
  await take('restore', 'after', dialog, { left: 14, top: 11, w: Math.floor(preview.width) - 28, h: 115 });
  await writeFile(new URL('./src/feature-wall-layout.json', import.meta.url), JSON.stringify(layout, null, 2) + '\n');
} finally {
  await browser.close();
}
