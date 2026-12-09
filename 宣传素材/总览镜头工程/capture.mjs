import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { captureSchedule } from './capture-schedule.mjs';
import { capturePostponement } from './capture-postponement.mjs';
import { captureExecution } from './capture-execution.mjs';
import { captureOrganize } from './capture-organize.mjs';
import { captureTask } from './capture-task.mjs';

const tablet = process.argv.includes('--tablet');
const opening = process.argv.includes('--opening');
const task = process.argv.includes('--task');
const organize = process.argv.includes('--organize');
const execution = process.argv.includes('--execution');
const schedule = process.argv.includes('--schedule');
const postponement = process.argv.includes('--postponement');
const portfolio = opening || task || organize || execution || schedule || postponement;
const output = fileURLToPath(new URL(tablet ? './public/tablet/' : opening ? './public/opening/' : task ? './public/task/' : organize ? './public/organize/' : execution ? './public/execution/' : schedule ? './public/schedule/' : postponement ? './public/postponement/' : './public/dashboard/', import.meta.url));
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: tablet ? 986 : 1600 },
    deviceScaleFactor: portfolio ? 3 : 2,
    colorScheme: 'light',
  });
  await page.clock.install({ time: new Date('2026-12-08T09:00:00Z') });
  await page.goto('http://localhost:5191/#dashboard');
  await page.locator('.category-card').waitFor();
  await page.evaluate(async (opening) => {
    const { db } = await import('/src/database/db.ts');
    const at = (offset, hour = 9) => new Date(Date.UTC(2026, 11, 8 + offset, hour)).toISOString();
    const fields = { createdAt: at(-80), updatedAt: at(0) };
    const categories = await db.categories.orderBy('order').toArray();
    const records = Array.from({ length: 80 }, (_, index) => {
      const offset = index - 79;
      const date = at(offset).slice(0, 10);
      const count = offset === 0 ? 8 : index % 6 === 2 ? 0 : 4;
      const done = offset === 0 ? 5 : offset >= -2 ? 4 : (index * 13 + Math.floor(index / 8)) % 5;
      return Array.from({ length: count }, (_, task) => {
        const category = categories[task % categories.length];
        return {
          ...fields, id: `sample-${task}@${date}`, taskId: `sample-${task}`, date,
          categoryId: category.id, categoryName: category.name, categoryEnglishName: category.englishName,
          categoryColor: category.color, title: ['制定今日计划', '英语精读', '复习课堂笔记', '练习编程',
            '联系朋友', '傍晚散步', '睡前阅读', '整理明日安排'][task],
          description: '', notes: '', priority: 'medium', order: task,
          status: task < done ? 'completed' : 'pending',
          completedAt: task < done ? at(offset, 8) : undefined,
        };
      });
    }).flat();
    await db.transaction('rw', [db.records, db.quickNotes, db.countdowns, db.settings], async () => {
      await db.settings.update('preferences', { theme: 'light', animation: false });
      if (opening) {
        const featured = records.find((record) => record.id === 'sample-0@2026-12-08');
        featured.title = '确定作品集结构';
      }
      await db.records.bulkPut(records);
      await db.quickNotes.bulkPut([
        { ...fields, id: 'sample-note-1', createdAt: at(-1), text: opening ? '留一页写作品集的项目说明。' : '把项目拆成三个小步骤，从第一步开始。' },
        { ...fields, id: 'sample-note-2', text: '今晚留半小时复盘这周的学习计划。' },
      ]);
      await db.countdowns.bulkPut([
        { ...fields, id: 'sample-countdown-1', title: opening ? '作品集提交' : '读书分享会', startsAt: at(-4), endsAt: opening ? at(3, 18) : at(5, 19) },
        { ...fields, id: 'sample-countdown-2', title: '项目提交', startsAt: at(-7), endsAt: at(12, 17) },
      ]);
    });
  }, portfolio);
  await page.getByText(portfolio ? '作品集提交' : '读书分享会', { exact: true }).waitFor();
  await page.locator('.hero-card').getByText('63%', { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);

  const height = tablet ? 986 : await page.locator('.page.dashboard').evaluate((element) =>
    Math.ceil(element.getBoundingClientRect().bottom - 19));
  if (!tablet) await page.setViewportSize({ width: 1360, height });
  const target = tablet ? [
    '.sidebar', '.hero-card', '.quick-notes', '.week-card', '.topbar',
  ] : [
    '.brand', '.nav a:nth-child(1)', '.nav a:nth-child(2)', '.nav a:nth-child(3)',
    '.nav a:nth-child(4)', '.sidebar-footer', '.breadcrumb', '.save-indicator',
    '.page-intro', '.week-card', '.hero-card', '.quick-notes', '.countdown-card', '.category-card',
  ];
  const options = { animations: 'disabled', caret: 'hide', clip: { x: 0, y: 0, width: 1360, height } };
  if (!task && !organize && !execution && !schedule && !postponement) await page.screenshot({ ...options, path: output + 'full.png' });
  if (postponement) {
    await capturePostponement(page, output);
  } else if (schedule) {
    await captureSchedule(page, output);
  } else if (execution) {
    await captureExecution(page, output);
  } else if (organize) {
    await captureOrganize(page, output);
  } else if (task) {
    await captureTask(page, output);
  } else if (opening) {
    const boxes = {};
    for (const [key, selector] of Object.entries({
      navigation: '.sidebar', header: '.page-intro', heatmap: '.week-card', progress: '.hero-card',
      notes: '.quick-notes', countdown: '.countdown-card', categories: '.category-card',
      button: '.hero-footer button',
    })) boxes[key] = await page.locator(selector).boundingBox();
    await page.locator('.hero-footer button').click();
    const task = page.locator('.task-row').filter({ hasText: '确定作品集结构' });
    await task.waitFor();
    await page.getByRole('heading', { name: '今日任务', exact: true }).waitFor();
    await page.mouse.move(0, 0);
    await task.screenshot({ animations: 'disabled', caret: 'hide', path: output + 'task.png' });
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ ...options, path: output + 'today.png' });
    await writeFile(output + '../../src/opening-layout.json', JSON.stringify({ width: 1360, height, boxes }, null, 2));
  } else {

    const parts = [];
    for (const [index, selector] of target.entries()) {
      const rect = await page.locator(selector).boundingBox();
      const x = Math.max(0, Math.floor(rect.x) - 7);
      const y = Math.max(0, Math.floor(rect.y) - 7);
      const width = Math.min(1360 - x, Math.ceil(rect.x + rect.width) + 7 - x);
      const heightOfPart = Math.min(height - y, Math.ceil(rect.y + rect.height) + 7 - y);
      const file = `part-${index}.png`;
      const style = await page.addStyleTag({ content: `
        html, body, .app-shell { background: transparent !important; }
        ${tablet ? '' : '.sidebar, .topbar { background: transparent !important; }'}
        body * { visibility: hidden !important; }
        ${selector}, ${selector} * { visibility: visible !important; }
      ` });
      await page.screenshot({ ...options, omitBackground: true, path: output + file,
        clip: { x, y, width, height: heightOfPart } });
      await style.evaluate((element) => element.remove());
      parts.push({ file, x, y, width, height: heightOfPart });
    }

    await page.addStyleTag({ content: `${target.join(', ')} { visibility: hidden !important; }` });
    await page.screenshot({ ...options, path: output + 'base.png' });
    await writeFile(output + (tablet ? '../../src/tablet-layout.json' : '../../src/layout.json'), JSON.stringify({ width: 1360, height, parts }, null, 2));
  }
} finally {
  await browser.close();
}
