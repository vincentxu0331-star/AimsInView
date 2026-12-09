import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { captureSchedule } from './capture-schedule.mjs';

export async function capturePostponement(page, output) {
  await captureSchedule(page, output, false);
  const today = '2026-12-08';
  const tomorrow = '2026-12-09';
  const yesterday = '2026-12-07';
  const title = '复查导出文件';
  const historical = '核对作品集页码';
  const options = { animations: 'disabled', caret: 'hide' };
  await page.setViewportSize({ width: 1360, height: 2720 });
  const size = page.viewportSize();
  const meta = { page: size };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const date = page.getByLabel('选择日期', { exact: true });
  const row = (name) => page.locator('.task-row').filter({ has: page.getByText(name, { exact: true }) });
  const progress = page.locator('.today-progress');
  const dialog = page.getByRole('dialog');

  async function measure(locator) {
    await locator.waitFor();
    const box = await locator.boundingBox();
    const x = Math.floor(box.x);
    const y = Math.floor(box.y);
    return { x, y, width: Math.ceil(box.x + box.width) - x, height: Math.ceil(box.y + box.height) - y };
  }

  async function capture(name, bounds) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ ...options, path: output + name + '.png',
      clip: bounds ?? { x: 0, y: 0, ...size } });
  }

  async function panel(name) {
    meta[name] = await measure(dialog);
    await capture(name, meta[name]);
  }

  async function checkDate(value) {
    assert.equal(await date.inputValue(), value);
    await page.getByRole('heading', { name: value === today ? '今日任务' : '日期任务', exact: true }).waitFor();
  }

  async function checkOpen(name) {
    await row(name).getByText('作品集', { exact: true }).waitFor();
    const checkbox = page.getByRole('checkbox', { name: name + ' · 标记完成', exact: true });
    assert.equal(await checkbox.isChecked(), false);
  }

  // Replace one pending background item in this isolated demo, keeping 05's 6 / 9.
  await page.evaluate(async ({ today, title }) => {
    const { db } = await import('/src/database/db.ts');
    const { saveTask } = await import('/src/database/tasks.ts');
    const category = await db.categories.orderBy('order').last();
    await db.records.delete('sample-6@' + today);
    await saveTask({ date: today, title, categoryId: category.id, priority: 'medium',
      description: '', notes: '', repeat: { kind: 'once' }, editSeries: false }, today);
  }, { today, title });

  meta.back = await measure(button('回到今天'));
  meta.date = await measure(date);
  meta.dateHeading = await measure(page.locator('.page-date'));
  meta.prev = await measure(button('前一天'));
  meta.next = await measure(button('后一天'));
  await button('回到今天').click();
  await checkDate(today);
  await progress.getByText('67%', { exact: true }).waitFor();
  await checkOpen(title);
  await capture('today');
  const actions = button(title + ' 的操作');
  meta.menu = await measure(actions);
  meta.original = await measure(row(title));
  await actions.click();
  await panel('actions');
  const postpone = button('延期任务');
  meta.postpone = await measure(postpone);
  await postpone.click();
  const destination = dialog.getByLabel('新的安排日期', { exact: true });
  assert.equal(await destination.inputValue(), tomorrow);
  await destination.blur();
  await panel('confirm');
  meta.destination = await measure(destination);
  const confirm = button('确认');
  meta.confirmButton = await measure(confirm);
  await confirm.click();
  const link = button('延期至 ' + tomorrow);
  await row(title).getByText('已延期', { exact: true }).waitFor();
  await link.waitFor();
  await progress.getByText('75%', { exact: true }).waitFor();
  await capture('deferred');
  meta.deferred = await measure(row(title));
  meta.link = await measure(link);

  await link.click();
  await checkDate(tomorrow);
  await checkOpen(title);
  await capture('tomorrow');
  meta.tomorrow = await measure(row(title));
  meta.tomorrowHeading = await measure(page.locator('.page-date'));
  await date.click({ position: { x: Math.round(meta.date.width * 0.56), y: 22 } });
  await capture('date-focused');
  await date.fill(yesterday);
  await date.blur();
  await checkDate(yesterday);
  assert.equal(await row(historical).count(), 0);
  await row('试排封面方案').waitFor();
  await capture('yesterday');
  const add = page.locator('.page-intro').getByRole('button', { name: '添加任务', exact: true });
  meta.add = await measure(add);
  await add.click();
  const field = dialog.getByLabel('任务名称', { exact: true });
  const scheduled = dialog.getByLabel('安排日期', { exact: true });
  assert.equal(await scheduled.inputValue(), yesterday);
  meta.field = await measure(field);
  await panel('history-empty');
  for (let i = 1; i <= historical.length; i++) {
    await field.fill(historical.slice(0, i));
    await panel('history-type-' + i);
  }
  const category = dialog.getByLabel(/^所属分类/);
  meta.historyCategory = await measure(category);
  await category.selectOption({ label: '作品集' });
  await panel('history-ready');
  const save = dialog.getByRole('button', { name: '添加任务', exact: true });
  meta.save = await measure(save);
  await save.click();
  await checkDate(yesterday);
  await checkOpen(historical);
  await row(historical).getByText(/^修改于/).waitFor();
  await capture('yesterday-saved');
  meta.historical = await measure(row(historical));

  await button('前一天').click();
  await checkDate('2026-12-06');
  await row('制定今日计划').waitFor();
  await capture('sunday');
  await button('后一天').click();
  await checkDate(yesterday);
  await checkOpen(historical);
  await button('回到今天').click();
  await checkDate(today);
  await progress.getByText('75%', { exact: true }).waitFor();
  await link.waitFor();
  assert.equal(await row(historical).count(), 0);
  await capture('returned');
  await writeFile(output + '../../src/postponement-layout.json', JSON.stringify(meta, null, 2));
}
