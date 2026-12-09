import { chromium, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('./public/feature-wall/', import.meta.url));
const metaFile = new URL('./src/feature-extra-layout.json', import.meta.url);
const day = '2026-12-11';
const tomorrow = '2026-12-12';
const yesterday = '2026-12-10';
const seed = new Date('2026-12-11T17:42:00Z');
const solo = 'http://localhost:5191';
const sync = 'http://127.0.0.1:4180';
const browser = await chromium.launch({ channel: 'chrome' });
const includesSync = !process.argv.includes('--local');
const includesLocal = !process.argv.includes('--sync');
const layout = {};

const button = (page, name) => page.getByRole('button', { name, exact: true });
const nav = (page, name) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
const modal = (page) => page.getByRole('dialog');
const row = (page, title) => page.locator('.task-row').filter({ has: page.getByText(title, { exact: true }) });
const check = (page, title, done = false) => page.getByRole('checkbox', {
  name: `${title} · ${done ? '取消完成' : '标记完成'}`, exact: true,
});
const home = (page) => nav(page, '总览');
const status = (page) => page.locator('.topbar [role=status]');
const nameBox = (page) => modal(page).getByLabel('任务名称');
const save = (page) => modal(page).getByRole('button', { name: '保存', exact: true });
const openTask = (page) => page.locator('header').getByRole('button', { name: '添加任务', exact: true }).click();
const add = (page) => modal(page).getByRole('button', { name: '添加任务', exact: true });
const actions = (page, name) => button(page, `${name} 的操作`).click();
const option = (page, label) => modal(page).getByLabel(label);
const chooseDate = (page, date) => page.getByLabel('选择日期').fill(date);

async function take(page, key, state, anchor, options = {}) {
  const { w = 380, h = 148, left = -8, top = -9, target, dx = .5, end } = options;
  await anchor.waitFor();
  await anchor.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(1, 1);
  const box = await anchor.boundingBox();
  const { width, height } = page.viewportSize();
  const x = Math.round(Math.max(0, Math.min(width - w, box.x + left)));
  const y = Math.round(Math.max(0, Math.min(height - h, box.y + top)));
  layout[key] ??= {};
  layout[key][state] = { w, h };
  async function point(locator, fraction) {
    const hit = await locator.boundingBox();
    return { x: hit.x + hit.width * fraction - x, y: hit.y + hit.height / 2 - y };
  }
  for (const [locator, label, fraction] of [
    [target, state === 'before' ? 'pointer' : 'nextPointer', dx],
    [end, 'dragTo', .18],
  ]) {
    if (!locator) continue;
    const hit = await point(locator, fraction);
    if (hit.x >= 2 && hit.x <= w - 3 && hit.y >= 2 && hit.y <= h - 3) layout[key][label] = hit;
  }
  await page.screenshot({ path: out + key + '-' + state + '.png', animations: 'disabled',
    caret: 'hide', style: '.sidebar { visibility: hidden }', clip: { x, y, width: w, height: h } });
}
async function createTask(page, title, { group, date, priority } = {}) {
  await openTask(page);
  await nameBox(page).fill(title);
  if (date) await option(page, '安排日期').fill(date);
  if (group) await option(page, '所属分类').selectOption({ label: group });
  if (priority) {
    await modal(page).getByText('高级设置', { exact: true }).click();
    await option(page, '优先级').selectOption(priority);
  }
  await add(page).click();
  await modal(page).waitFor({ state: 'hidden' });
}
async function createCategory(page, title) {
  await button(page, '添加分类').click();
  await option(page, '分类名称').fill(title);
  await save(page).click();
  await modal(page).waitFor({ state: 'hidden' });
}
async function saveCountdown(page, title, end, start) {
  await button(page, '添加倒计时').click();
  await option(page, '事件名称').fill(title);
  if (start) await option(page, '开始日期和时间').fill(start);
  await option(page, '截止日期和时间').fill(end);
  await save(page).click();
  await modal(page).waitFor({ state: 'hidden' });
}
const cropForm = { left: 15, top: 10, w: 390, h: 176 };
const cropRow = { left: 0, top: -12, w: 395, h: 99 };
const listHead = (page, key) => page.locator('summary').filter({ hasText: key });
const categoryHeader = (page, title) => page.locator(`summary[aria-label="${title}"]`);
const dateText = (page) => page.locator('.history-controls');

async function localFeatures() {
  const page = await browser.newPage({ viewport: { width: 705, height: 1120 },
    deviceScaleFactor: 2, colorScheme: 'light', timezoneId: 'Europe/London', acceptDownloads: true });
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(seed);
  await page.goto(solo + '/#today');
  await page.locator('.today-progress').waitFor();
  await page.evaluate(async () => {
    const { db } = await import('/src/database/db.ts');
    await db.categories.toCollection().modify({ archived: true });
  });
  await createCategory(page, '作品集');
  await createCategory(page, '课堂');
  await createTask(page, '核对封面', { group: '作品集' });
  await actions(page, '核对封面');
  const defer = button(page, '延期任务');
  await take(page, 'postpone', 'before', defer, { top: -14, h: 100, target: defer, dx: .18 });
  await defer.click();
  await option(page, '新的安排日期').fill(tomorrow);
  const confirm = button(page, '确认');
  await take(page, 'postpone', 'middle', confirm, { left: -376, top: -93, w: 447, h: 147, target: confirm });
  await confirm.click();
  const moved = row(page, '核对封面');
  await expect(moved).toContainText('已延期');
  await expect(moved).toContainText('延期至 ' + tomorrow);
  await take(page, 'postpone', 'after', moved, { ...cropRow, h: 122 });

  await take(page, 'backfill', 'before', dateText(page), { w: 370, h: 135, target: page.getByLabel('选择日期') });
  await chooseDate(page, yesterday);
  await createTask(page, '补记课堂草稿', { group: '课堂' });
  await expect(row(page, '补记课堂草稿')).toContainText('修改于');
  await take(page, 'backfill', 'after', row(page, '补记课堂草稿'), { ...cropRow, h: 125 });
  await chooseDate(page, day);

  await createTask(page, '挑选封面', { group: '作品集' });
  await actions(page, '挑选封面');
  const active = button(page, '标记为进行中');
  await take(page, 'states', 'before', active, { top: -10, h: 95, target: active, dx: .17 });
  await active.click();
  const working = row(page, '挑选封面');
  await expect(working).toContainText('进行中');
  const taskMenu = button(page, '挑选封面 的操作');
  await take(page, 'states', 'middle', working, { ...cropRow });
  await taskMenu.click();
  await button(page, '跳过任务').click();
  await expect(working).toContainText('已跳过');
  await take(page, 'states', 'after', working, cropRow);

  await createTask(page, '整理参考图', { group: '作品集' });
  await check(page, '整理参考图').check();
  const undo = check(page, '整理参考图', true);
  await expect(undo).toBeChecked();
  const undoRow = row(page, '整理参考图');
  await take(page, 'undo', 'before', undoRow, { ...cropRow, target: undo });
  await undo.uncheck();
  await expect(check(page, '整理参考图')).not.toBeChecked();
  await take(page, 'undo', 'after', undoRow, cropRow);

  await createTask(page, '旧版草稿', { group: '课堂' });
  await actions(page, '旧版草稿');
  const remove = button(page, '移除任务');
  await take(page, 'removed', 'before', remove, { top: -12, h: 94, target: remove, dx: .17 });
  await remove.click();
  await button(page, '确认').click();
  const removed = listHead(page, '已移除任务');
  await removed.click();
  await expect(row(page, '旧版草稿')).toContainText('已移除');
  await take(page, 'removed', 'after', removed, { w: 395, h: 159 });

  await createTask(page, '确认提交格式', { group: '作品集', priority: 'high' });
  await check(page, '确认提交格式').check();
  const filters = page.locator('.segmented');
  const completed = button(page, '已完成');
  await take(page, 'filter', 'before', filters, { w: 330, h: 137, target: completed });
  await completed.click();
  await expect(row(page, '整理参考图')).toHaveCount(0);
  await take(page, 'filter', 'after', filters, { w: 330, h: 137 });
  await button(page, '全部').click();

  const sort = page.getByLabel('排序方式');
  const sorting = { left: -280, w: 425, h: 135 };
  await sort.selectOption('priority');
  await expect(sort).toHaveValue('priority');
  await take(page, 'sort', 'before', sort, { ...sorting, target: sort });
  await sort.selectOption('time');
  await expect(sort).toHaveValue('time');
  await take(page, 'sort', 'middle', sort, { ...sorting, target: sort });
  await sort.selectOption('manual');
  await actions(page, '整理参考图');
  await modal(page).getByRole('button', { name: /^(上移|下移)任务$/ }).first().click();
  await modal(page).waitFor({ state: 'hidden' });
  await expect(sort).toHaveValue('manual');
  await take(page, 'sort', 'after', sort, sorting);
  await sort.selectOption('category');

  const dragPage = await browser.newPage({ viewport: { width: 705, height: 1120 },
    deviceScaleFactor: 2, colorScheme: 'light', timezoneId: 'Europe/London' });
  await dragPage.clock.setFixedTime(seed);
  await dragPage.goto(solo + '/#today');
  await dragPage.locator('.today-progress').waitFor();
  await dragPage.evaluate(async () => {
    const { db } = await import('/src/database/db.ts');
    await db.categories.toCollection().modify({ archived: true });
  });
  await createCategory(dragPage, '课堂');
  await createTask(dragPage, '归档参考图');
  const drag = row(dragPage, '归档参考图').locator('.task-drag-handle');
  const destination = categoryHeader(dragPage, '课堂');
  await take(dragPage, 'drag', 'before', drag, { left: -18, top: -21, w: 395, h: 180, target: drag, end: destination });
  const transfer = await dragPage.evaluateHandle(() => new DataTransfer());
  await drag.dispatchEvent('dragstart', { dataTransfer: transfer });
  await destination.dispatchEvent('dragover', { dataTransfer: transfer });
  await destination.dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  await expect(row(dragPage, '归档参考图')).toContainText('课堂');
  await take(dragPage, 'drag', 'after', row(dragPage, '归档参考图'), cropRow);
  await dragPage.close();

  await button(page, '添加分类').click();
  await option(page, '分类名称').fill('阅读计划');
  const newCategory = modal(page);
  await take(page, 'new-category', 'before', newCategory, cropForm);
  await save(page).click();
  await modal(page).waitFor({ state: 'hidden' });
  await take(page, 'new-category', 'after', categoryHeader(page, '阅读计划'), { ...cropRow, h: 90 });

  await actions(page, '整理参考图');
  await button(page, '编辑任务').click();
  await modal(page).getByText('高级设置', { exact: true }).click();
  const note = option(page, '备注');
  const priority = option(page, '优先级');
  await take(page, 'edit-task', 'before', note, { w: 389, h: 163, top: -28, target: note, dx: .22 });
  await note.fill('先对照老师给的示例');
  await priority.selectOption('high');
  await modal(page).getByRole('button', { name: '保存修改', exact: true }).click();
  const editedTask = row(page, '整理参考图');
  await expect(editedTask).toContainText('先对照老师给的示例');
  await take(page, 'edit-task', 'after', editedTask, { ...cropRow, h: 131 });

  await nav(page, '设置');
  const editCategory = button(page, '编辑 阅读计划');
  await editCategory.click();
  await take(page, 'edit-category', 'before', option(page, '分类名称').locator('..'), { h: 170, target: option(page, '分类名称'), dx: .22 });
  await option(page, '分类名称').fill('阅读与摘记');
  await option(page, '分类颜色').fill('#167867');
  await save(page).click();
  const updated = page.locator('.management-row').filter({ hasText: '阅读与摘记' });
  const moveUp = button(page, '上移 阅读与摘记');
  await take(page, 'edit-category', 'middle', moveUp, { w: 390, h: 114, left: -250, top: -12, target: moveUp });
  await moveUp.click();
  await expect(updated).toBeVisible();
  await take(page, 'edit-category', 'after', updated, cropRow);

  await home(page);
  const activity = page.locator('.activity-chart');
  const cell = page.locator(`button[data-date="${yesterday}"]`);
  await take(page, 'history', 'before', activity, { w: 395, h: 175, left: 270, top: 81, target: cell });
  await cell.click();
  await expect(page.locator('.activity-date')).toContainText('12月10日');
  await take(page, 'history', 'middle', page.locator('.activity-date'), { w: 360, h: 115, top: -65 });
  await button(page, '查看历史记录').click();
  await expect(page.getByLabel('选择日期')).toBeVisible();
  await take(page, 'history', 'after', dateText(page), { w: 390, h: 132 });

  await home(page);
  await page.setViewportSize({ width: 471, height: 1120 });
  await take(page, 'weekly', 'before', page.locator('.activity-footer'), { w: 404, h: 140, top: -70 });
  await take(page, 'weekly', 'after', page.locator('.week-stats'), { w: 425, h: 124, top: -7 });
  const groupSummary = page.locator('.category-summary').filter({ hasText: '作品集' });
  await take(page, 'progress', 'before', page.getByRole('heading', { name: '分类进度' }), { w: 420, h: 130 });
  await take(page, 'progress', 'after', groupSummary, { w: 421, h: 105, top: -9 });
  await page.setViewportSize({ width: 705, height: 1120 });

  await button(page, '添加倒计时').click();
  await option(page, '事件名称').fill('作品集提交');
  await option(page, '截止日期和时间').fill('2026-12-12T18:00');
  await take(page, 'timer-edit', 'before', option(page, '截止日期和时间').locator('..'),
    { w: 435, h: 139, target: save(page), dx: .45 });
  await save(page).click();
  const editTimer = page.locator('.countdown-row').filter({ hasText: '作品集提交' });
  await editTimer.getByRole('button', { name: /编辑/ }).click();
  await option(page, '截止日期和时间').fill('2026-12-11T18:00');
  await take(page, 'timer-edit', 'middle', option(page, '截止日期和时间').locator('..'),
    { w: 407, h: 135, target: save(page), dx: .48 });
  await save(page).click();
  await expect(editTimer).toContainText('还剩 18 分钟');
  await take(page, 'timer-edit', 'after', editTimer, { w: 380, h: 125 });

  await saveCountdown(page, '下周小组汇报', '2026-12-15T14:00');
  await saveCountdown(page, '已经结束的彩排', '2026-12-10T13:00', '2026-12-08T13:00');
  const ended = listHead(page, '已截止（1）');
  await take(page, 'timer-list', 'before', editTimer, { w: 370, h: 176 });
  await ended.click();
  await expect(page.getByRole('heading', { name: '已经结束的彩排' })).toBeVisible();
  await take(page, 'timer-list', 'after', ended, { w: 365, h: 151 });

  await nav(page, '今日任务');
  await openTask(page);
  await nameBox(page).fill('定期检查进度');
  await modal(page).getByText('高级设置', { exact: true }).click();
  const repeat = option(page, '重复规则');
  const rule = page.locator('.repeat-fields');
  const repeatCrop = { w: 380, h: 169, top: -7, target: repeat, dx: .31 };
  await repeat.selectOption('daily');
  await take(page, 'more-repeat', 'before', rule, repeatCrop);
  await repeat.selectOption('monthly');
  await take(page, 'more-repeat', 'middle', rule, repeatCrop);
  await repeat.selectOption('interval');
  await option(page, '间隔天数').fill('3');
  await take(page, 'more-repeat', 'after', rule, { w: 380, h: 169, top: -7 });
  await add(page).click();
  await nav(page, '设置');
  const series = page.locator('.management-row').filter({ hasText: '定期检查进度' });
  const archive = series.getByRole('button', { name: '归档', exact: true });
  await take(page, 'archive', 'before', archive, { left: -270, top: -10, w: 340, h: 93, target: archive });
  await archive.click();
  await expect(series).toContainText('已归档');
  await take(page, 'archive', 'after', series, cropRow);

  await button(page, '添加模板').click();
  await option(page, '模板名称').fill('每周回顾');
  await take(page, 'template-edit', 'before', modal(page), cropForm);
  await save(page).click();
  const templates = page.locator('.settings-disclosure').filter({ hasText: '每周回顾' });
  await templates.locator('summary').click();
  await templates.getByRole('button', { name: '编辑模板', exact: true }).click();
  await option(page, '模板名称').fill('每周作品回顾');
  await save(page).click();
  const updatedTemplate = page.locator('.template-row').filter({ hasText: '每周作品回顾' });
  await expect(updatedTemplate).toBeVisible();
  await take(page, 'template-edit', 'after', updatedTemplate, cropRow);

  const downloaded = page.waitForEvent('download');
  await button(page, '导出 JSON 备份').click();
  const backup = await downloaded;
  const isolated = await browser.newPage({ viewport: { width: 550, height: 1100 },
    deviceScaleFactor: 2, colorScheme: 'light', timezoneId: 'Europe/London' });
  await isolated.clock.setFixedTime(seed);
  await isolated.goto(solo + '/#settings');
  await isolated.getByLabel('选择 JSON 备份').setInputFiles({
    name: backup.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await backup.path()),
  });
  await expect(modal(isolated)).toContainText('备份含');
  const restoreConfirm = modal(isolated).getByRole('button', { name: '确认', exact: true });
  await take(isolated, 'restore-all', 'before', restoreConfirm,
    { w: 445, h: 150, left: -369, top: -91, target: restoreConfirm });
  await restoreConfirm.click();
  await modal(isolated).waitFor({ state: 'hidden' });
  await nav(isolated, '今日任务');
  await expect(row(isolated, '整理参考图')).toContainText('先对照老师给的示例');
  await take(isolated, 'restore-all', 'after', row(isolated, '整理参考图'), { ...cropRow, h: 140 });
  await isolated.close();
  await page.close();
}

async function cloudFeatures() {
  const connection = async (width) => {
    const context = await browser.newContext({
      viewport: { width, height: 1040 }, deviceScaleFactor: 2, timezoneId: 'Europe/London',
      colorScheme: 'light', baseURL: sync,
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(seed);
    await page.goto('/');
    return { context, page };
  };
  const [mac, phone, tablet] = await Promise.all([connection(900), connection(414), connection(820)]);
  const panel = (page) => page.getByRole('heading', { name: '跨设备同步' }).locator('xpath=ancestor::details[1]');
  const connect = async (page) => {
    await nav(page, '设置');
    await panel(page).getByLabel('邮箱').fill('preview@example.test');
    await panel(page).getByLabel('密码').fill('Preview-demo-only');
    await button(page, '登录').click();
    await expect(status(page)).toHaveText('本机保存 · 同步未开启');
    await button(page, '预览同步').click();
    await expect(panel(page)).toContainText('同步预览');
    await button(page, '确认并开始同步').click();
    await expect(status(page)).toHaveText(/已同步/);
  };
  const syncNow = async (page) => {
    const requested = page.waitForResponse((response) => new URL(response.url()).pathname === '/rest/v1/personal_growth_sync');
    await button(page, '立即同步').click();
    await requested;
    await expect(status(page)).toHaveText(/已同步/);
  };
  const settings = (page) => nav(page, '设置');
  const noteField = (page) => page.getByRole('textbox', { name: '写一条随手记' });
  const example = '核对作品集的最终版本';
  await noteField(mac.page).fill(example);
  await expect(mac.page.locator('.quick-note-item')).toContainText(example);
  await take(mac.page, 'devices', 'before', mac.page.locator('.quick-note-item'),
    { w: 285, h: 96, top: -30 });
  await connect(mac.page);
  await connect(tablet.page);
  await home(tablet.page);
  await expect(tablet.page.locator('.quick-note-item')).toContainText(example);
  await take(tablet.page, 'devices', 'middle', tablet.page.locator('.quick-note-item'),
    { w: 285, h: 96, top: -30 });
  await connect(phone.page);
  await home(phone.page);
  await expect(phone.page.locator('.quick-note-item')).toContainText(example);
  await take(phone.page, 'devices', 'after', phone.page.locator('.quick-note-item'),
    { w: 348, h: 104, top: -24 });

  await phone.page.evaluate(() => navigator.serviceWorker.ready);
  await phone.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await take(phone.page, 'offline-open', 'before', status(phone.page),
    { w: 305, h: 105, left: -140, top: -5 });
  await phone.context.setOffline(true);
  await expect(status(phone.page)).toHaveText('离线');
  await phone.page.reload();
  await expect(phone.page.locator('.quick-note-item')).toContainText(example);
  await expect(status(phone.page)).toHaveText('离线');
  await take(phone.page, 'offline-open', 'after', status(phone.page),
    { w: 295, h: 125, left: -193, top: -8 });
  await nav(phone.page, '今日任务');
  await createTask(phone.page, '离线整理插图');
  await expect(status(phone.page)).toHaveText('离线 · 改动已保存');
  await take(phone.page, 'offline-sync', 'before', status(phone.page),
    { w: 310, h: 114, left: -150, top: -6 });
  await phone.context.setOffline(false);
  await expect(status(phone.page)).toHaveText(/已同步/);
  await settings(tablet.page);
  await syncNow(tablet.page);
  await nav(tablet.page, '今日任务');
  await expect(row(tablet.page, '离线整理插图')).toBeVisible();
  await take(tablet.page, 'offline-sync', 'after', row(tablet.page, '离线整理插图'), cropRow);

  await settings(phone.page);
  await settings(mac.page);
  await phone.context.setOffline(true);
  await phone.page.getByLabel('主题模式').selectOption('dark');
  await expect(phone.page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await mac.page.getByLabel('主题模式').selectOption('light');
  await expect(mac.page.locator('html')).toHaveAttribute('data-theme', 'light');
  await syncNow(mac.page);
  await phone.context.setOffline(false);
  await expect(status(phone.page)).toHaveText('需要选择版本');
  const versions = panel(phone.page).getByRole('region', { name: /有 1 条记录需要你选择/ });
  const version = versions.getByLabel('保留哪个版本？');
  await take(phone.page, 'sync-review', 'before', version, { w: 358, h: 132, top: -76, target: version });
  await version.selectOption('cloud');
  await take(phone.page, 'sync-review', 'middle', version, { w: 358, h: 132, top: -76 });
  await button(phone.page, '确认并开始同步').click();
  await expect(status(phone.page)).toHaveText(/已同步/);
  await take(phone.page, 'sync-review', 'after', status(phone.page),
    { w: 290, h: 104, left: -117, top: -9 });

  for (const device of [mac, phone, tablet]) await device.context.close();
}

try {
  await mkdir(out, { recursive: true });
  if (includesLocal) await localFeatures();
  if (includesSync) await cloudFeatures();
  const previous = includesLocal && includesSync ? {} : JSON.parse(await readFile(metaFile, 'utf8').catch(() => '{}'));
  await writeFile(metaFile, JSON.stringify({ ...previous, ...layout }, null, 2) + '\n');
  console.log(`Captured ${Object.keys(layout).length} verified feature demos.`);
} finally {
  await browser.close();
}
