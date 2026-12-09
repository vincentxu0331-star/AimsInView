import { writeFile } from 'node:fs/promises';
import { captureExecution } from './capture-execution.mjs';

export async function captureSchedule(page, output, save = true) {
  await captureExecution(page, output, false);
  const { width, height } = page.viewportSize();
  const meta = { page: { width, height } };
  const title = '周五提交作品集';
  const friday = '2026-12-11';
  const dialog = page.getByRole('dialog');
  const button = (name) => page.getByRole('button', { name, exact: true });
  const link = (name) => page.getByRole('link', { name, exact: true });
  const options = { animations: 'disabled', caret: 'hide' };
  const deadline = `截止 ${friday} 18:00`;

  const box = async (locator) => {
    await locator.waitFor();
    const r = await locator.boundingBox();
    const x = Math.floor(r.x);
    const y = Math.floor(r.y);
    return { x, y, width: Math.ceil(r.x + r.width) - x, height: Math.ceil(r.y + r.height) - y };
  };

  const plate = async (name) => {
    if (!save) return;
    await page.mouse.move(1, 1);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ ...options, path: output + name + '.png', clip: { x: 0, y: 0, width, height } });
  };

  const panel = async (name) => {
    const clip = await box(dialog);
    meta[name] = clip;
    if (save) await page.screenshot({ ...options, path: output + name + '.png', clip });
  };

  await page.evaluate(async () => {
    const { db } = await import('/src/database/db.ts');
    const { saveTask } = await import('/src/database/tasks.ts');
    const group = await db.categories.orderBy('order').last();
    for (const [date, title] of [
      ['2026-12-09', '梳理项目叙事'],
      ['2026-12-10', '预览导出效果'],
    ]) {
      await saveTask({ date, title, categoryId: group.id, priority: 'medium', notes: '', description: '',
        repeat: { kind: 'once' }, editSeries: false }, '2026-12-08');
    }
  });

  await plate('overview');
  meta.todayLink = await box(link('今日任务'));
  await link('今日任务').click();
  const progress = page.locator('.today-progress').getByText('67%', { exact: true });
  await progress.waitFor();
  await plate('today');
  meta.add = await box(button('添加任务'));
  meta.longTerm = await box(link('长期任务'));
  await button('添加任务').click();
  const titleField = dialog.getByLabel('任务名称', { exact: true });
  meta.titleField = await box(titleField);
  for (let i = 0; i <= title.length; i++) {
    await titleField.fill(title.slice(0, i));
    await panel(`type-${i}`);
  }

  const category = dialog.getByLabel(/^所属分类/);
  meta.categoryField = await box(category);
  await category.selectOption({ label: '作品集' });
  await panel('category');

  const date = dialog.getByLabel('安排日期', { exact: true });
  meta.dateField = await box(date);
  await date.fill(friday);
  await date.blur();
  await panel('friday');
  const details = dialog.getByText('高级设置', { exact: true });
  meta.details = await box(details);
  await details.click();
  await panel('advanced');
  const dueDate = dialog.getByLabel('截止日期', { exact: true });
  const dueTime = dialog.getByLabel('截止时间', { exact: true });
  meta.dueDate = await box(dueDate);
  meta.dueTime = await box(dueTime);
  await dueDate.fill(friday);
  await panel('due-day');
  await dueTime.fill('18:00');
  await dueTime.blur();
  if (await dialog.getByLabel(/^重复规则/).inputValue() !== 'once') throw Error('Friday task unexpectedly repeats');
  await panel('ready');
  meta.save = await box(dialog.getByRole('button', { name: '添加任务', exact: true }));
  await dialog.getByRole('button', { name: '添加任务', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await progress.waitFor();
  if (await page.locator('.task-row').getByText(title, { exact: true }).count()) {
    throw Error('Future task appeared in today');
  }
  await plate('today-saved');
  await link('长期任务').click();
  const dateTag = page.locator(`time[datetime="${friday}"]`);
  const group = page.locator('.long-term-day').filter({ has: dateTag });
  const row = group.locator('.long-term-task').filter({ has: page.getByText(title, { exact: true }) });
  await row.getByText(deadline, { exact: true }).waitFor();
  await row.getByText('作品集', { exact: true }).waitFor();
  await row.getByText('未开始', { exact: true }).waitFor();
  const longDates = page.locator('.long-term-day h2 time');
  meta.dates = [];
  for (let i = 0; i < await longDates.count(); i++) {
    meta.dates.push(await box(longDates.nth(i).locator('..')));
  }
  meta.fridayButton = await box(dateTag.locator('..'));
  meta.fridayTask = await box(row);
  await plate('long-term');

  await dateTag.locator('..').click();
  await page.getByRole('heading', { name: '日期任务', exact: true }).waitFor();
  const dateInput = page.getByLabel('选择日期', { exact: true });
  if (await dateInput.inputValue() !== friday) throw Error('Friday link routed to the wrong date');
  const check = page.getByRole('checkbox', { name: `${title} · 标记完成`, exact: true });
  await check.waitFor();
  if (await check.isChecked()) throw Error('The future task was marked completed');
  const dayRow = page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
  await dayRow.getByText(deadline, { exact: true }).waitFor();
  await dayRow.getByText('作品集', { exact: true }).waitFor();
  meta.destination = await box(dayRow);
  meta.dayInput = await box(dateInput);
  await plate('friday-page');
  if (save) await writeFile(output + '../../src/schedule-layout.json', JSON.stringify(meta, null, 2));
}
