import { writeFile } from 'node:fs/promises';

export async function captureTask(page, output) {
  page.setDefaultTimeout(7000);
  const data = {};
  const snap = async (name, locator) => {
    await locator.waitFor();
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    const x = Math.floor(box.x);
    const y = Math.floor(box.y);
    const width = Math.ceil(box.x + box.width) - x;
    const height = Math.ceil(box.y + box.height) - y;
    await page.screenshot({ path: output + name + '.png', clip: { x, y, width, height },
      animations: 'disabled', caret: 'hide' });
    data[name] = { x, y, width, height };
    return data[name];
  };
  const capturePage = async (name, group) => {
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: viewport.width, height: 2380 });
    await page.evaluate(() => scrollTo(0, 0));
    data[name] = await group.boundingBox();
    if (name === 'page-saved') data.savedRow = await group.locator('.task-row').boundingBox();
    await page.screenshot({ path: output + name + '.png',
      clip: { x: 0, y: 0, width: viewport.width, height: 2380 },
      animations: 'disabled', caret: 'hide' });
    await page.setViewportSize(viewport);
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const editor = page.getByRole('dialog');

  await page.locator('.hero-footer button').click();
  await page.getByRole('heading', { name: '今日任务', exact: true }).waitFor();
  await page.locator('.today-progress').getByText('63%', { exact: true }).waitFor();
  await snap('header', page.locator('.page-intro'));
  data.categoryButton = await button('添加分类').boundingBox();
  data.taskButton = await button('添加任务').boundingBox();
  await button('添加分类').click();

  const categoryName = editor.getByLabel('分类名称', { exact: true });
  for (let n = 0; n <= 3; n++) {
    await categoryName.fill('作品集'.slice(0, n));
    await snap('category-' + n, editor);
  }
  await editor.getByLabel(/^图标/).selectOption('book');
  await editor.getByLabel('分类颜色', { exact: true }).fill('#7562df');
  await snap('category-ready', editor);
  data.categorySave = await editor.getByRole('button', { name: '保存', exact: true }).boundingBox();
  await editor.getByRole('button', { name: '保存', exact: true }).click();

  const group = page.locator('details.category-row').filter({
    has: page.locator('summary[aria-label="作品集"]'),
  });
  await snap('group-empty', group);
  await capturePage('page-empty', group);
  await page.evaluate(() => scrollTo(0, 0));
  await button('添加任务').click();
  const title = editor.getByLabel('任务名称', { exact: true });
  const taskName = '整理作品集素材';
  for (let n = 0; n <= taskName.length; n++) {
    await title.fill(taskName.slice(0, n));
    await snap('task-' + n, editor);
  }
  await editor.getByLabel(/^所属分类/).selectOption({ label: '作品集' });
  await snap('task-category', editor);
  await editor.getByText('高级设置', { exact: true }).click();
  await snap('task-advanced', editor);
  await editor.getByLabel('备注', { exact: true }).fill('挑选 3 个代表项目');
  await editor.getByLabel(/^优先级/).selectOption('high');
  await editor.getByLabel('截止日期', { exact: true }).fill('2026-12-08');
  await editor.getByLabel('截止时间', { exact: true }).fill('18:00');
  await editor.getByLabel('截止时间', { exact: true }).blur();
  await snap('task-ready', editor);
  data.taskSave = await editor.getByRole('button', { name: '添加任务', exact: true }).boundingBox();
  await editor.getByRole('button', { name: '添加任务', exact: true }).click();
  const row = group.locator('.task-row').filter({ hasText: taskName });
  await row.getByText('高优先级', { exact: true }).waitFor();
  await row.getByText('截止 2026-12-08 18:00', { exact: true }).waitFor();
  await page.locator('.today-progress').getByText('56%', { exact: true }).waitFor();

  await capturePage('page-saved', group);
  await snap('group-saved', group);
  await snap('row', row);
  await snap('progress', page.locator('.today-progress'));
  await page.evaluate(() => scrollTo(0, 0));
  await page.reload();
  await row.getByText(taskName, { exact: true }).waitFor();
  await writeFile(output + '../../src/task-layout.json', JSON.stringify(data, null, 2));
}
