import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { uncategorized } from '../src/database/categories';
import { defaultTemplates } from '../src/database/defaults';
import { db, resetData } from '../src/database/db';
import { exportBackup, restoreBackup, validateBackup } from '../src/database/backup';
import { previewBackupFile, restoreBackupFile } from '../src/database/backupFile';
import { categoryImpact, changeStatus, deleteCategory, generateDay, moveRecord, moveToCategory, postpone, removeRecord, saveTask, saveTemplate, type TaskInput } from '../src/database/tasks';
import { addDays, isDay, localDay, weekStart } from '../src/utils/dates';
import { averageRate, isScheduled, progress, streak } from '../src/utils/progress';
import { activityDays, activityStart } from '../src/utils/activity';

const today = '2026-12-06';
const second = addDays(today, 1);
const third = addDays(today, 2);
const input: Omit<TaskInput, 'title'> = {
  date: today, description: '', notes: '', categoryId: 'execution', priority: 'medium',
  repeat: { kind: 'daily' }, editSeries: false,
};

beforeEach(() => resetData());

it('rolls back a file restore when reading fails after the first chunk', async () => {
  const backup = await exportBackup();
  const stamp = backup.exportedAt;
  backup.quickNotes = Array.from({ length: 100 }, (_, index) => ({
    id: `backup-${index}`, text: '备份内容'.repeat(500), createdAt: stamp, updatedAt: stamp,
  }));
  let interrupt = false;
  class InterruptibleBackup extends Blob {
    override slice(start = 0, end?: number, type?: string) {
      if (interrupt && start > 0) throw new Error('File read interrupted');
      return super.slice(start, end, type);
    }
  }
  const file = new InterruptibleBackup([JSON.stringify(backup)]);
  const preview = await previewBackupFile(file);
  expect(preview.counts.quickNotes).toBe(100);
  await db.quickNotes.add({ id: 'prior-note', text: '恢复前的内容', createdAt: stamp, updatedAt: stamp });
  interrupt = true;
  await expect(restoreBackupFile(preview)).rejects.toThrow('File read interrupted');
  expect(await db.quickNotes.toArray()).toMatchObject([{ id: 'prior-note' }]);
  expect(await db.settings.get('preferences')).toEqual(backup.settings);
});

it('preserves optional local records when restoring a legacy file', async () => {
  const { quickNotes: _notes, countdowns: _countdowns, ...old } = await exportBackup();
  await db.quickNotes.add({ id: 'local-note', text: '旧格式没有随手记', createdAt: old.exportedAt, updatedAt: old.exportedAt });
  const preview = await previewBackupFile(new Blob([JSON.stringify(old, null, 2)]));
  expect(preview.counts.quickNotes).toBeUndefined();
  expect(preview.counts.countdowns).toBeUndefined();
  await restoreBackupFile(preview);
  expect(await db.quickNotes.toArray()).toMatchObject([{ id: 'local-note' }]);
});

describe('Calendar and progress', () => {
  it('uses the London calendar date through both UK clock changes', () => {
    expect(localDay('Europe/London', new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-28');
    expect(localDay('Europe/London', new Date('2026-03-29T23:30:00Z'))).toBe('2026-03-30');
    expect(localDay('Europe/London', new Date('2026-10-24T23:15:00Z'))).toBe('2026-10-25');
    expect(localDay('Europe/London', new Date('2026-10-25T23:15:00Z'))).toBe('2026-10-25');
    expect(isDay('2026-02-30')).toBe(false);
    expect(weekStart(today, 1)).toBe('2026-11-30');
    expect(weekStart(today, 0)).toBe(today);
  });

  it('handles bounds, weekdays, month gaps and calendar intervals', () => {
    expect(isScheduled(today, { kind: 'once' }, second)).toBe(false);
    expect(isScheduled(today, { kind: 'daily', until: second }, second)).toBe(true);
    expect(isScheduled(today, { kind: 'daily', until: second }, third)).toBe(false);
    expect(isScheduled(today, { kind: 'weekly', weekdays: [1] }, second)).toBe(true);
    expect(isScheduled(today, { kind: 'weekly', weekdays: [1] }, third)).toBe(false);
    expect(isScheduled('2026-01-31', { kind: 'monthly', dayOfMonth: 31 }, '2026-02-28')).toBe(false);
    expect(isScheduled('2026-01-31', { kind: 'monthly', dayOfMonth: 31 }, '2026-03-31')).toBe(true);
    expect(isScheduled(today, { kind: 'interval', every: 2 }, third)).toBe(true);
  });

  it('calculates categories with valid tasks only and excludes empty dates from averages', async () => {
    const tasks = Array.from({ length: 5 }, (_, index) => saveTask({
      ...input, title: String(index), categoryId: index < 2 ? 'execution' : 'technical',
    }, today));
    await Promise.all(tasks);
    const records = await db.records.toArray();
    await Promise.all([
      changeStatus(records.find((item) => item.title === '0')!.id, 'completed'),
      changeStatus(records.find((item) => item.title === '2')!.id, 'skipped'),
      changeStatus(records.find((item) => item.title === '3')!.id, 'active'),
    ]);
    const updated = await db.records.toArray();
    expect(progress(updated)).toEqual({ total: 4, completed: 1, left: 3, percent: 25 });
    expect(progress(updated.filter((item) => item.categoryId === 'execution')).percent).toBe(50);
    expect(averageRate([updated, []])).toBe(25);
    expect(progress([]).percent).toBeNull();
    expect(averageRate([[]])).toBeNull();
    expect(streak([today, second, second], third)).toBe(2);
    expect(streak([today, third], third)).toBe(1);
  });
});

describe('Records and backups', () => {
  it('generates one record per task and date across concurrent opens', async () => {
    await saveTask({ ...input, title: 'Study' }, today);
    await Promise.all([generateDay(today), generateDay(second), generateDay(second), generateDay(second)]);
    const records = await db.records.orderBy('date').toArray();
    expect(records.map((item) => item.date)).toEqual([today, second]);
    await changeStatus(records[0].id, 'completed');
    expect((await db.records.get(records[1].id))?.status).toBe('pending');
    await changeStatus(records[0].id, 'pending');
    expect((await db.records.get(records[0].id))?.completedAt).toBeUndefined();
  });

  it('preserves past snapshots after editing and archiving the series', async () => {
    await saveTask({ ...input, title: 'Original' }, today);
    const first = (await db.records.toArray())[0];
    await changeStatus(first.id, 'completed');
    await generateDay(second);
    const record = (await db.records.where('date').equals(second).toArray())[0];
    await saveTask({ ...input, date: second, title: 'New title', editSeries: true }, second, record.id);
    expect(await db.records.get(first.id)).toMatchObject({ title: 'Original', status: 'completed' });
    expect(await db.records.get(record.id)).toMatchObject({ title: 'New title' });
    await removeRecord(record.id, true);
    await generateDay(third);
    expect(await db.records.get(first.id)).toMatchObject({ title: 'Original', status: 'completed' });
    expect(await db.records.get(record.id)).toMatchObject({ status: 'removed' });
    expect(await db.records.where('date').equals(third).count()).toBe(0);
  });

  it('keeps the postponement chain separate from occurrences and unchanged after invalid import', async () => {
    await saveTask({ ...input, title: 'Report', repeat: { kind: 'once' } }, today);
    const [record] = await db.records.toArray();
    await postpone(record.id, second, today);
    const latest = (await db.records.where('date').equals(second).toArray())[0];
    await postpone(latest.id, third, today);
    const backup = await exportBackup();
    expect(backup.deferrals).toHaveLength(2);
    expect(backup.records.filter((item) => item.status === 'deferred')).toHaveLength(2);
    expect(() => validateBackup({ ...backup, version: 999 })).toThrow('INVALID_BACKUP');
    await expect(restoreBackup({ ...backup, deferrals: [] })).rejects.toThrow('INVALID_BACKUP');
    expect(await db.records.count()).toBe(3);
    await resetData();
    await restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect((await exportBackup()).records).toEqual(backup.records);
    expect((await exportBackup()).deferrals).toEqual(backup.deferrals);
  });

  it('keeps legacy priority metadata on restore and edit while new tasks and manual order stay independent', async () => {
    for (const title of ['A', 'B', 'C']) await saveTask({ ...input, title }, today);
    const backup = await exportBackup();
    const [first, second] = backup.records;
    for (const [index, record] of backup.records.entries()) {
      record.topOrder = (index + 1) as 1 | 2 | 3;
      record.order = index;
    }
    first.status = 'completed';
    first.completedAt = first.updatedAt;
    await restoreBackup(backup);
    await saveTask({ ...input, title: 'Edited' }, today, first.id);
    await saveTask({ ...input, title: 'New' }, today);
    await moveRecord(first.id, second.id);
    const records = (await exportBackup()).records;
    expect(records.find(({ id }) => id === first.id)).toMatchObject({ title: 'Edited', topOrder: 1, order: 1, status: 'completed', completedAt: first.completedAt });
    expect(records.find(({ title }) => title === 'New')?.topOrder).toBeUndefined();
  });
});

it('aligns activity weeks with the preference and separates actual zero, empty and future dates across months', async () => {
  const december = '2026-12-02';
  for (const [date, title] of [['2026-11-30', 'Open'], ['2026-12-01', 'Skipped'], [december, 'Done'], [december, 'Still open']]) {
    await saveTask({ ...input, date, title }, december);
  }
  const records = await db.records.toArray();
  await changeStatus(records.find(({ title }) => title === 'Done')!.id, 'completed');
  await changeStatus(records.find(({ title }) => title === 'Skipped')!.id, 'skipped');
  const groups = new Map(['2026-11-30', '2026-12-01', december].map((date) => [date, [] as typeof records]));
  for (const record of await db.records.toArray()) groups.get(record.date)?.push(record);
  const monday = activityDays(december, 1, 26, groups);
  const sunday = activityDays(december, 0, 13, groups);
  expect(monday).toHaveLength(182);
  expect(sunday).toHaveLength(91);
  expect(monday[0].date).toBe(activityStart(december, 1));
  expect(sunday.at(-7)?.date).toBe('2026-11-29');
  expect(monday.slice(-7, -3)).toEqual([
    { date: '2026-11-30', percent: 0, level: 'zero' }, { date: '2026-12-01', percent: null, level: 'empty' },
    { date: december, percent: 50, level: '2' }, { date: '2026-12-03', percent: null, level: 'future' },
  ]);
});

it('creates, repeats and postpones uncategorized tasks with no custom folders', async () => {
  await db.categories.clear();
  await saveTask({ ...input, categoryId: uncategorized.id, title: '只填标题' }, today);
  await generateDay(second);
  const [first, next] = await db.records.orderBy('date').toArray();
  expect([first.categoryId, next.categoryId]).toEqual([uncategorized.id, uncategorized.id]);
  await postpone(first.id, third, second);
  expect((await db.records.where('date').equals(third).first())?.categoryId).toBe(uncategorized.id);
  expect(validateBackup(await exportBackup()).categories).toEqual([]);
});

it('moves one occurrence and safely deletes the series folder, retaining historic names', async () => {
  await saveTask({ ...input, title: '重复任务' }, today);
  const past = (await db.records.toArray())[0];
  await changeStatus(past.id, 'completed');
  await generateDay(second);
  const current = (await db.records.where('date').equals(second).toArray())[0];
  await changeStatus(current.id, 'completed');
  const completed = await db.records.get(current.id);
  await moveToCategory(current.id, 'technical', second);
  expect(await db.records.get(current.id)).toMatchObject({ categoryId: 'technical', status: 'completed', completedAt: completed?.completedAt });
  expect((await db.tasks.get(current.taskId))?.categoryId).toBe('execution');
  expect(await categoryImpact('technical', second)).toEqual({ records: 1, series: 0 });
  await deleteCategory('technical', second);
  expect(await categoryImpact('execution', second)).toEqual({ records: 0, series: 1 });
  await deleteCategory('execution', second);
  await generateDay(third);
  expect(await db.records.get(past.id)).toMatchObject({ categoryId: 'execution', categoryName: '执行力', status: 'completed' });
  expect(await db.records.get(current.id)).toMatchObject({ categoryId: uncategorized.id, status: 'completed', completedAt: completed?.completedAt });
  expect(await db.records.where('date').equals(third).first()).toMatchObject({ categoryId: uncategorized.id });
  const backup = await exportBackup();
  await restoreBackup(backup);
  expect(await db.categories.get('execution')).toBeUndefined();
  expect(await db.records.get(past.id)).toMatchObject({ categoryName: '执行力' });
});

it('restores an older backup without reintroducing stock templates', async () => {
  expect(await db.templates.count()).toBe(0);
  await saveTemplate({ ...input, title: '自建模板', categoryId: uncategorized.id });
  const legacy = await exportBackup();
  const [first, ...stock] = defaultTemplates(legacy.exportedAt);
  legacy.templates.push({ ...first, title: '我修改过的模板' }, ...stock);
  await restoreBackup(legacy);
  expect((await db.templates.toArray()).map((item) => item.title).sort()).toEqual(['我修改过的模板', '自建模板']);
});

it('restores notes from new backups and keeps them when importing a backup made before notes existed', async () => {
  const { saveQuickNote, convertQuickNote } = await import('../src/database/quickNotes');
  const { quickNotes: _unused, ...legacy } = await exportBackup();
  const text = '待办标题\n第二行原文保留';
  await saveQuickNote('note-1', text);
  await saveQuickNote('note-2', '只是一条笔记');
  await Promise.all([convertQuickNote('note-1', today), convertQuickNote('note-1', today)]);
  const records = await db.records.toArray();
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ title: '待办标题', categoryId: uncategorized.id, status: 'pending' });
  expect(await db.quickNotes.get('note-1')).toMatchObject({ text, taskId: records[0].taskId });
  expect((await db.quickNotes.get('note-2'))?.taskId).toBeUndefined();
  await changeStatus(records[0].id, 'completed');

  const backup = await exportBackup();
  await resetData();
  await restoreBackup(backup);
  expect(await db.quickNotes.toArray()).toEqual(backup.quickNotes);
  expect(await db.records.get(records[0].id)).toMatchObject({ status: 'completed' });
  await restoreBackup(legacy);
  expect(await db.quickNotes.toArray()).toEqual(backup.quickNotes);
});
