import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const out = fileURLToPath(new URL('./public/film/opening/', import.meta.url));
const browser = await chromium.launch({ channel: 'chrome' });

try {
  await mkdir(out, { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 430, height: 1250 }, deviceScaleFactor: 2,
    colorScheme: 'light', timezoneId: 'Europe/London',
  });
  await page.clock.setFixedTime(new Date('2026-11-11T15:40:00Z'));
  await page.goto('http://localhost:5191/#dashboard');
  const card = page.locator('.quick-notes');
  const field = page.getByRole('textbox', { name: '写一条随手记' });
  const status = card.getByRole('status');
  await card.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const shot = (name) => card.screenshot({ path: out + name + '.png', animations: 'disabled', caret: 'hide' });
  const idle = await card.boundingBox();
  const input = await field.boundingBox();
  const statusBox = await status.boundingBox();
  await shot('idle');
  await field.click();
  await page.mouse.move(1, 1);
  await shot('focus');

  const chunks = ['整理', '作品集', '要求', '\n12 月', ' 11 日', '周五', ' 18:00', ' 前提交'];
  let draft = '';
  for (const [i, chunk] of chunks.entries()) {
    draft += chunk;
    await page.keyboard.insertText(chunk);
    await status.getByText('已保存在此设备', { exact: true }).waitFor();
    await card.locator('.quick-note-item p').filter({ hasText: draft.replace(/\s+/g, ' ') }).waitFor();
    await shot(`type-${i + 1}`);
  }
  await field.blur();
  await shot('saved');
  const saved = await card.boundingBox();
  await page.reload();
  assert.equal(await card.locator('.quick-note-item p').textContent(), draft);
  await writeFile(new URL('./src/film-opening-layout.json', import.meta.url), JSON.stringify({
    width: idle.width,
    idleHeight: idle.height,
    savedHeight: saved.height,
    typingHeight: statusBox.y - idle.y - 5,
    click: { x: input.x - idle.x + 46, y: input.y - idle.y + 19 },
  }, null, 2) + '\n');
} finally {
  await browser.close();
}
