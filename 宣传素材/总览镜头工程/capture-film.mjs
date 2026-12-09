import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('./public/film/', import.meta.url));
await mkdir(out, { recursive: true });
const W = 840;
const H = 1550;
const deadline = '2026-12-11';
const note = '整理作品集要求';
const group = '作品集';
const delivery = '提交作品集';
const steps = [
  { title: '挑选 3 个代表项目', day: '2026-12-07' },
  { title: '核对配图并导出', day: '2026-12-09' },
  { title: delivery, day: deadline },
];
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2,
    colorScheme: 'light', timezoneId: 'Europe/London' });
  page.setDefaultTimeout(9000);
  const meta = { page: { width: W, height: H } };
  const options = { animations: 'disabled', caret: 'hide' };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const nav = (name) => page.getByRole('link', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const row = (title) => page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
  const project = page.locator('details.category-row').filter({ has: page.locator('summary[aria-label="作品集"]') });
  const field = (label) => dialog.getByLabel(label, { exact: true });
  const check = (title, done = false) => page.getByRole('checkbox', {
    name: `${title} · ${done ? '取消完成' : '标记完成'}`, exact: true,
  });
  const day = async (iso, route) => {
    await page.clock.setFixedTime(new Date(iso));
    await page.goto(`http://localhost:5191/#${route}`);
    await page.reload();
    await page.locator(route === 'dashboard' ? '.week-card' : '.today-progress').waitFor();
  };
  const rect = async (locator) => {
    await locator.waitFor();
    const r = await locator.boundingBox();
    const x = Math.floor(r.x);
    const y = Math.floor(r.y);
    return { x, y, width: Math.ceil(r.x + r.width) - x, height: Math.ceil(r.y + r.height) - y };
  };
  const pageShot = async (name, refs = {}) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => scrollTo(0, 0));
    await page.evaluate(() => document.fonts.ready);
    meta[name] = {};
    for (const [key, ref] of Object.entries(refs)) meta[name][key] = await rect(ref);
    await page.screenshot({ ...options, path: out + name + '.png', clip: { x: 0, y: 0, width: W, height: H } });
  };
  const dialogShot = async (name, refs = {}) => {
    meta[name] = { box: await rect(dialog) };
    for (const [key, ref] of Object.entries(refs)) meta[name][key] = await rect(ref);
    await page.screenshot({ ...options, path: out + name + '.png', clip: meta[name].box });
  };

  await day('2026-11-11T15:40:00Z', 'dashboard');
  await page.evaluate(async () => {
    const { db } = await import('/src/database/db.ts');
    const { saveCategory } = await import('/src/database/tasks.ts');
    await db.settings.update('preferences', { theme: 'light', animation: false });
    await db.categories.toCollection().modify({ archived: true });
    await saveCategory({ name: '作品集', englishName: '作品集', icon: 'book', color: '#7562df' });
  });
  const textarea = page.getByRole('textbox', { name: '写一条随手记' });
  const noteCard = page.locator('.quick-notes');
  await pageShot('note-start', { card: noteCard, field: textarea });
  await textarea.fill(note);
  await page.locator('.quick-note-item').getByText(note, { exact: true }).waitFor();
  await pageShot('note-first', { card: noteCard, field: textarea });
  await textarea.fill(`${note}\n12 月 11 日周五 18:00 前提交`);
  await page.locator('.quick-note-item').getByText(/18:00 前提交/).waitFor();
  await pageShot('note-saved', { card: noteCard, field: textarea });

  await day('2026-12-06T18:00:00Z', 'dashboard');
  await button('添加倒计时').click();
  await field('事件名称').fill('作品集提交');
  await field('开始日期和时间').fill('2026-11-11T15:40');
  await field('截止日期和时间').fill(`${deadline}T18:00`);
  await button('保存').click();
  await page.getByText(/还剩 5 天/).waitFor();
  await pageShot('five-days', { countdown: page.locator('.countdown-card'), today: nav('今日任务') });

  await nav('今日任务').click();
  await page.getByText(/18:00 前提交/).waitFor();
  await pageShot('old-note', { card: noteCard, convert: button('转为任务') });
  await button('转为任务').click();
  await check(note).waitFor();
  await pageShot('converted', { card: noteCard, row: row(note), menu: button(`${note} 的操作`) });
  await button(`${note} 的操作`).click();
  await dialogShot('note-actions', { move: button('移动到分类') });
  await button('移动到分类').click();
  const categoryPicker = dialog.getByLabel(/^目标分类/);
  await dialogShot('note-move-open', { category: categoryPicker });
  await categoryPicker.selectOption({ label: group });
  await dialogShot('note-move', { move: button('移动') });
  await button('移动').click();
  await project.getByText(note, { exact: true }).waitFor();
  await pageShot('organized', { row: row(note), folder: project.locator('summary'), add: button('添加任务') });

  for (const step of steps) {
    await button('添加任务').click();
    const taskName = field('任务名称');
    if (step.title === steps[0].title) await dialogShot('add-empty', { title: taskName });
    await taskName.fill(step.title);
    if (step.title === steps[0].title) await dialogShot('add-named', { title: taskName });
    await dialog.getByLabel(/^所属分类/).selectOption({ label: group });
    await field('安排日期').fill(step.day);
    if (step.title === delivery) {
      const advanced = dialog.getByText('高级设置', { exact: true });
      await taskName.blur();
      await dialogShot('delivery-basic', { advanced });
      await advanced.click();
      await dialogShot('delivery-deadline-open');
      await field('截止日期').fill(deadline);
      await field('截止时间').fill('18:00');
      await field('截止时间').blur();
      if (await dialog.getByLabel(/^重复规则/).inputValue() !== 'once') throw Error('Delivery must be once only');
      await dialogShot('add-delivery', { save: dialog.getByRole('button', { name: '添加任务', exact: true }) });
    }
    if (step.title === steps[0].title) await dialogShot('add-detail', { save: dialog.getByRole('button', { name: '添加任务', exact: true }) });
    await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    if (step.title === steps[0].title) await pageShot('today-planned', { add: button('添加任务') });
  }

  await pageShot('today-saved', { long: nav('长期任务') });
  await nav('长期任务').click();
  const friday = page.locator(`time[datetime="${deadline}"]`).locator('..');
  const fridayRow = page.locator('.long-term-task').filter({ has: page.getByText(delivery, { exact: true }) });
  await fridayRow.getByText(`截止 ${deadline} 18:00`, { exact: true }).waitFor();
  await pageShot('planned', { friday, row: fridayRow, dates: page.locator('.long-term-day').first() });
  await friday.click();
  if (await page.getByLabel('选择日期', { exact: true }).inputValue() !== deadline) throw Error('Friday group did not open Friday');

  const work = [
    { title: note, at: '2026-12-06T19:00:00Z' },
    { title: steps[0].title, at: '2026-12-07T17:10:00Z' },
    { title: steps[1].title, at: '2026-12-09T17:40:00Z' },
  ];
  for (const [i, step] of work.entries()) {
    await day(step.at, 'today');
    await pageShot(`work-${i}-open`, { row: row(step.title), check: check(step.title) });
    await check(step.title).check();
    await check(step.title, true).waitFor();
    await pageShot(`work-${i}-done`, { row: row(step.title) });
  }

  await day('2026-12-11T17:42:00Z', 'dashboard');
  await page.getByText(/还剩 18 分钟/).waitFor();
  if (!(await page.locator('.countdown-card').innerText()).includes('已过去 30 天')) throw Error('Countdown must start on assignment day');
  await pageShot('eighteen', { countdown: page.locator('.countdown-card'), today: nav('今日任务') });
  await nav('今日任务').click();
  await row(delivery).getByText(`截止 ${deadline} 18:00`, { exact: true }).waitFor();
  await pageShot('delivery-open', { row: row(delivery), check: check(delivery), overview: nav('总览') });
  await check(delivery).check();
  await check(delivery, true).waitFor();
  await page.locator('.today-progress').getByText('100%', { exact: true }).waitFor();
  await pageShot('delivery-done', { row: row(delivery), overview: nav('总览') });
  await nav('总览').click();
  await page.getByRole('img', { name: '完成率 100%', exact: true }).waitFor();
  const dates = ['2026-12-06', '2026-12-07', '2026-12-09', deadline];
  const cells = Object.fromEntries(dates.map((date) => [date, page.locator(`button[data-date="${date}"]`)]));
  for (const [date, cell] of Object.entries(cells)) {
    if (!(await cell.getAttribute('aria-label')).endsWith('完成率 100%')) throw new Error(`Missing real completion for ${date}`);
  }
  await pageShot('final', { heatmap: page.locator('.week-card'), ring: page.locator('.ring'), ...cells });
  await writeFile(out + '../../src/film-layout.json', JSON.stringify(meta, null, 2));
} finally {
  await browser.close();
}
