import { writeFile } from 'node:fs/promises';
import { captureOrganize } from './capture-organize.mjs';

export async function captureExecution(page, output, save = true) {
  await captureOrganize(page, output, false);
  const { width, height } = page.viewportSize();
  const meta = {};
  const main = '整理作品集素材';
  const attempt = '试排封面方案';
  const reminder = '过期草稿提醒';
  const row = (name) => page.locator('.task-row').filter({ has: page.getByText(name, { exact: true }) });
  const actions = (name) => button(`${name} 的操作`);
  const button = (name) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const todayProgress = page.locator('.today-progress');
  const dashboard = page.locator('.dashboard');
  const options = { animations: 'disabled', caret: 'hide' };

  const rect = async (locator) => {
    await locator.waitFor();
    const box = await locator.boundingBox();
    const x = Math.floor(box.x);
    const y = Math.floor(box.y);
    return { x, y, width: Math.ceil(box.x + box.width) - x, height: Math.ceil(box.y + box.height) - y };
  };
  const plate = async (name) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => scrollTo(0, 0));
    if (save) await page.screenshot({ ...options, path: output + name + '.png',
      clip: { x: 0, y: 0, width, height } });
  };
  const panel = async (name, control, key) => {
    meta[name] = await rect(dialog);
    meta[key] = await rect(control);
    if (save) await page.screenshot({ ...options, path: output + name + '.png', clip: meta[name] });
  };
  const check = (name, checked) => page.getByRole('checkbox', {
    name: `${name} · ${checked ? '取消完成' : '标记完成'}`, exact: true,
  });
  const percent = (value) => todayProgress.getByText(value, { exact: true }).waitFor();

  await page.evaluate(async ({ attempt, reminder }) => {
    const { saveTask, changeStatus } = await import('/src/database/tasks.ts');
    const { db } = await import('/src/database/db.ts');
    const portfolio = await db.categories.orderBy('order').last();
    const today = '2026-12-08';
    const date = '2026-12-07';
    const fields = { date, categoryId: portfolio.id, priority: 'medium', description: '', notes: '',
      repeat: { kind: 'once' }, editSeries: false };
    const id = await saveTask({ ...fields, title: attempt }, today);
    await changeStatus(`${id}@${date}`, 'active');
    await saveTask({ ...fields, title: reminder }, today);
  }, { attempt, reminder });

  await percent('56%');
  await plate('today-before');
  meta.mainRow = await rect(row(main));
  meta.mainMenu = await rect(actions(main));
  meta.beforeCheck = await rect(check(main, false));
  meta.prev = await rect(button('前一天'));
  meta.overview = await rect(page.getByRole('link', { name: '总览', exact: true }));
  await actions(main).click();
  await panel('main-actions', button('标记为进行中'), 'activate');
  await button('标记为进行中').click();
  await row(main).getByText('进行中', { exact: true }).waitFor();
  await plate('today-active');

  await check(main, false).check();
  await percent('67%');
  await plate('today-completed');
  meta.completedCheck = await rect(check(main, true));
  await check(main, true).uncheck();
  await percent('56%');
  await plate('today-undo');
  await check(main, false).check();
  await percent('67%');

  await button('前一天').click();
  await row(attempt).getByText('进行中', { exact: true }).waitFor();
  await plate('yesterday-active');
  meta.back = await rect(button('回到今天'));
  meta.attemptMenu = await rect(actions(attempt));
  await actions(attempt).click();
  await panel('reset-actions', button('设为未开始'), 'reset');
  await button('设为未开始').click();
  await row(attempt).locator('.status-label').waitFor({ state: 'detached' });
  await plate('yesterday-reset');
  await actions(attempt).click();
  await panel('skip-actions', button('跳过任务'), 'skip');
  await button('跳过任务').click();
  await row(attempt).getByText('已跳过', { exact: true }).waitFor();
  await plate('yesterday-skipped');
  meta.removeMenu = await rect(actions(reminder));
  await actions(reminder).click();
  await panel('remove-actions', button('移除任务'), 'remove');
  await button('移除任务').click();
  await panel('remove-confirm', button('确认'), 'confirm');
  await button('确认').click();
  const removed = page.locator('.removed-tasks');
  await removed.waitFor();
  await plate('yesterday-removed');
  meta.removedSummary = await rect(removed.locator('summary'));
  await removed.locator('summary').click();
  await removed.getByText(reminder, { exact: true }).waitFor();
  await removed.getByText('已移除', { exact: true }).waitFor();
  await plate('yesterday-open');

  await button('回到今天').click();
  await percent('67%');
  await dashboard.waitFor({ state: 'detached' });
  await plate('today-final');
  meta.completeDot = await rect(todayProgress.locator('.count-dot.complete'));
  await page.getByRole('link', { name: '总览', exact: true }).click();
  await dashboard.getByRole('img', { name: '完成率 67%', exact: true }).waitFor();
  const cell = dashboard.locator('button[data-date="2026-12-08"]');
  await cell.filter({ visible: true }).waitFor();
  if (!(await cell.getAttribute('aria-label')).endsWith('完成率 67%')) throw Error('Heatmap total did not update');
  meta.ring = await rect(dashboard.locator('.ring'));
  meta.heatCell = await rect(cell);
  meta.category = await rect(dashboard.locator('.category-summary').filter({ hasText: '作品集' }));
  meta.heatmap = await rect(dashboard.locator('.week-card'));
  await plate('dashboard');
  const withoutRing = await page.addStyleTag({ content: '.hero-card .ring { visibility: hidden !important; }' });
  await plate('dashboard-ring-base');
  await withoutRing.evaluate((element) => element.remove());
  meta.page = { width, height };

  if (save) await writeFile(output + '../../src/execution-layout.json', JSON.stringify(meta, null, 2));
}
