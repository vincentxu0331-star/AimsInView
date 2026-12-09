import { writeFile } from 'node:fs/promises';

export async function captureOrganize(page, output, save = true) {
  page.setDefaultTimeout(7000);
  const meta = {};
  const mainTitle = '整理作品集素材';
  const editedTitle = '核对作品集配图';
  const touchTitle = '核对文件命名';
  const row = (name) => page.locator('.task-row').filter({
    has: page.getByText(name, { exact: true }),
  });
  const group = (name) => page.locator('.category-row').filter({
    has: page.locator(`summary[aria-label="${name}"]`),
  });
  const menu = (name) => page.getByRole('button', { name: `${name} 的操作`, exact: true });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const sort = page.getByLabel('排序方式');
  const taskNames = page.locator('.task-row .task-text > strong');
  const options = { animations: 'disabled', caret: 'hide' };

  const rect = async (locator) => {
    await locator.waitFor();
    const box = await locator.boundingBox();
    return { x: Math.floor(box.x), y: Math.floor(box.y),
      width: Math.ceil(box.x + box.width) - Math.floor(box.x),
      height: Math.ceil(box.y + box.height) - Math.floor(box.y) };
  };
  const snap = async (name, locator) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await rect(locator);
    if (save) await page.screenshot({ ...options, path: output + name + '.png', clip: box });
    meta[name] = box;
  };
  const screen = async (name) => {
    if (!save) return;
    const { width, height } = page.viewportSize();
    await page.screenshot({ ...options, path: output + name + '.png', clip: { x: 0, y: 0, width, height } });
  };
  const plate = async (name) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => scrollTo(0, 0));
    await screen(name);
  };
  const sortAndCheck = async (value, expected) => {
    await sort.selectOption(value);
    await taskNames.first().filter({ hasText: expected }).waitFor();
  };

  await page.evaluate(async ({ mainTitle, editedTitle, touchTitle }) => {
    const { saveCategory, saveTask } = await import('/src/database/tasks.ts');
    const { db } = await import('/src/database/db.ts');
    const date = '2026-12-08';
    await saveCategory({ name: '作品集', englishName: '作品集', icon: 'book', color: '#7562df' });
    const portfolio = await db.categories.orderBy('order').last();
    const fields = { date, repeat: { kind: 'once' }, editSeries: false, description: '' };
    await saveTask({ ...fields, title: mainTitle, categoryId: portfolio.id, priority: 'high',
      dueDate: date, dueTime: '18:00', notes: '挑选 3 个代表项目' }, date);
    await db.records.bulkDelete([`sample-7@${date}`, `sample-5@${date}`]);
    await saveTask({ ...fields, title: editedTitle, categoryId: 'uncategorized',
      priority: 'medium', dueDate: date, dueTime: '14:00', notes: '' }, date);
    await saveTask({ ...fields, title: touchTitle, categoryId: 'uncategorized',
      priority: 'medium', notes: '' }, date);
    await db.records.where('date').equals(date).filter((record) => record.title === editedTitle || record.title === touchTitle)
      .modify((record) => { record.order = record.title === editedTitle ? 0 : 1; });
  }, { mainTitle, editedTitle, touchTitle });

  await page.setViewportSize({ width: 1360, height: 2380 });
  await page.locator('.hero-footer button').click();
  await page.locator('.today-progress').getByText('56%', { exact: true }).waitFor();
  await plate('before');
  meta.sourceRow = await rect(row(editedTitle));
  meta.sourceMenu = await rect(menu(editedTitle));

  await menu(editedTitle).click();
  await snap('actions', dialog);
  meta.editButton = await rect(button('编辑任务'));
  await button('编辑任务').click();
  if (await dialog.locator('details.advanced').getAttribute('open') === null) {
    await dialog.getByText('高级设置', { exact: true }).click();
  }
  const note = dialog.locator('textarea');
  await snap('edit-before', dialog);
  await note.fill('统一封面尺寸，补齐图片来源');
  await note.blur();
  await snap('edit-ready', dialog);
  meta.editSave = await rect(button('保存修改'));
  meta.noteField = await rect(note);
  await button('保存修改').click();
  await row(editedTitle).getByText('备注 · 统一封面尺寸，补齐图片来源', { exact: true }).waitFor();
  await plate('edited');
  meta.dragSource = await rect(row(editedTitle));
  meta.dropTarget = await rect(group('作品集').locator('summary'));
  // The two targets are far apart in the list. Send the app's actual drag events
  // with a single DataTransfer so its drag handle and drop target run normally.
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await row(editedTitle).locator('.task-drag-handle').dispatchEvent('dragstart', { dataTransfer: transfer });
  await group('作品集').locator('summary').dispatchEvent('dragover', { dataTransfer: transfer });
  await group('作品集').locator('summary').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  await group('作品集').getByText(editedTitle, { exact: true }).waitFor();
  await plate('dropped');
  meta.dragDest = await rect(group('作品集').locator('.task-row').filter({ hasText: editedTitle }));

  await page.setViewportSize({ width: 430, height: 932 });
  await menu(touchTitle).scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  meta.touchMenu = await rect(menu(touchTitle));
  await screen('touch-page-before');
  await menu(touchTitle).click();
  await snap('touch-actions', dialog);
  meta.touchMove = await rect(button('移动到分类'));
  await page.mouse.move(0, 0);
  await screen('touch-page-actions');
  await button('移动到分类').click();
  await snap('touch-choose', dialog);
  meta.touchSelect = await rect(dialog.getByLabel(/^目标分类/));
  await page.mouse.move(0, 0);
  await screen('touch-page-choose');
  await dialog.getByLabel(/^目标分类/).selectOption({ label: '作品集' });
  await page.mouse.move(0, 0);
  await screen('touch-page-selected');
  meta.touchConfirm = await rect(button('移动'));
  await button('移动').click();
  const touched = group('作品集').getByText(touchTitle, { exact: true });
  await touched.waitFor();
  await snap('touch-result', group('作品集'));
  await page.mouse.move(0, 0);
  await screen('touch-page-result');
  await page.setViewportSize({ width: 1360, height: 2380 });
  await plate('categorized');
  meta.group = await rect(group('作品集'));
  meta.toolbar = await rect(page.locator('.task-toolbar'));
  meta.flatList = meta.toolbar.y + meta.toolbar.height;

  await page.setViewportSize({ width: 810, height: 2200 });
  await plate('compact-category');
  meta.sortSelect = await rect(sort);
  meta.filterAll = await rect(button('全部'));
  meta.filterCompleted = await rect(button('已完成'));
  meta.filterOpen = await rect(button('未完成'));
  await sortAndCheck('manual', editedTitle);
  await plate('manual');
  meta.manualFirst = await rect(row(editedTitle));
  meta.manualSecond = await rect(row(touchTitle));
  meta.manualRowMenu = await rect(menu(touchTitle));
  await menu(touchTitle).click();
  await snap('manual-menu', dialog);
  meta.moveUp = await rect(button('上移任务'));
  await button('上移任务').click();
  await taskNames.first().filter({ hasText: touchTitle }).waitFor();
  await plate('reordered');

  await sortAndCheck('priority', mainTitle);
  await plate('priority');
  await sortAndCheck('time', editedTitle);
  await plate('time');
  await sort.selectOption('priority');
  await button('已完成').click();
  await row('确定作品集结构').waitFor();
  if (await row(mainTitle).count()) throw Error('Completed filter retained an open task');
  await plate('completed');
  await button('未完成').click();
  await row(mainTitle).waitFor();
  if (await row('确定作品集结构').count()) throw Error('Open filter retained a completed task');
  await plate('open');
  await button('全部').click();
  await sort.selectOption('category');
  await page.setViewportSize({ width: 1360, height: 2380 });
  await group('作品集').getByText(mainTitle, { exact: true }).waitFor();
  await plate('returned');
  meta.returned = await rect(group('作品集'));
  if (save) await writeFile(output + '../../src/organize-layout.json', JSON.stringify(meta, null, 2));
}
