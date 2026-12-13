import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uncategorized } from '../src/database/categories';
import { defaultTemplates } from '../src/database/defaults';
import { db, recordId, resetData } from '../src/database/db';
import { exportBackup, restoreBackup, validateBackup } from '../src/database/backup';
import { previewBackupFile, restoreBackupFile } from '../src/database/backupFile';
import { categoryImpact, changeStatus, repeatOccurrencesOn, deleteCategory, deleteRepeatSeries, findRepeatingSeries, generateDay, moveRecord, moveToCategory, postpone, removeRecord, saveTask, saveTemplate, updateSeries, type TaskInput } from '../src/database/tasks';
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
  it('previews rules on both sides of the once index key without walking one-off history', async () => {
    const daily = await saveTask({ ...input, title: 'Daily' }, today);
    const weekly = await saveTask({ ...input, title: 'Weekly', repeat: { kind: 'weekly', weekdays: [1] } }, today);
    const task = await db.tasks.get(daily);
    await db.tasks.bulkAdd(Array.from({ length: 100 }, (_, index) => ({
      ...task!, id: `once-${index}`, repeat: { kind: 'once' as const },
    })));
    const advance = vi.spyOn(IDBCursor.prototype, 'continue');
    try {
      expect((await repeatOccurrencesOn(second, [])).map((record) => record.taskId)).toEqual([daily, weekly]);
      expect(advance.mock.calls.length).toBeLessThan(100);
    } finally {
      advance.mockRestore();
    }
  });

  it('computes unrecorded daily occurrences without backfilling and saves completion once per date', async () => {
    const id = await saveTask({ ...input, title: 'Study', repeat: { kind: 'daily', until: third } }, today);
    await saveTask({ ...input, title: 'Once', repeat: { kind: 'once' } }, today);
    const tomorrow = recordId(id, second);
    const finalDay = recordId(id, third);

    expect(await repeatOccurrencesOn(addDays(today, -1), [])).toEqual([]);
    expect(await repeatOccurrencesOn(addDays(third, 1), [])).toEqual([]);
    expect(await repeatOccurrencesOn(today, await db.records.toArray())).toEqual([]);
    for (const date of [second, third, second]) {
      expect(await repeatOccurrencesOn(date, [])).toMatchObject([{ id: recordId(id, date), status: 'pending' }]);
    }
    expect(await db.records.count()).toBe(2);
    expect(await db.days.toCollection().primaryKeys()).toEqual([today]);

    await Promise.all([changeStatus(tomorrow, 'completed'), changeStatus(tomorrow, 'completed')]);
    expect(await db.records.count()).toBe(3);
    await generateDay(second);
    expect(await db.records.count()).toBe(3);
    expect(await repeatOccurrencesOn(second, await db.records.where('date').equals(second).toArray())).toEqual([]);
    expect(await repeatOccurrencesOn(third, [])).toMatchObject([{ id: finalDay, status: 'pending' }]);
    expect(await db.records.get(recordId(id, today))).toMatchObject({ status: 'pending' });

    const backup = await exportBackup();
    await restoreBackup(backup);
    expect(await db.tasks.get(id)).toMatchObject({ repeat: { kind: 'daily', until: third } });
    expect(await db.records.get(tomorrow)).toMatchObject({ status: 'completed' });
    expect(await db.records.get(finalDay)).toBeUndefined();
  });

  it('supports the existing task actions on unrecorded daily occurrences', async () => {
    const id = await saveTask({ ...input, title: 'Daily', categoryId: uncategorized.id }, today);
    const other = await saveTask({ ...input, title: 'One-off', date: second, repeat: { kind: 'once' } }, today);
    const first = recordId(id, second);
    const secondRecord = recordId(id, third);
    await moveRecord(first, recordId(other, second));
    expect(await db.records.get(first)).toBeDefined();
    await moveToCategory(secondRecord, 'technical', third);
    expect(await db.records.get(secondRecord)).toMatchObject({ categoryId: 'technical' });
    await saveTask({ ...input, title: 'Edited instance', date: third, categoryId: 'technical' }, today, secondRecord);
    expect(await db.tasks.get(id)).toMatchObject({ title: 'Daily', categoryId: uncategorized.id });
    expect(await db.records.get(secondRecord)).toMatchObject({ title: 'Edited instance' });

    const fourth = addDays(today, 3);
    const fifth = addDays(today, 4);
    await postpone(recordId(id, fourth), fifth, today);
    expect(await db.records.get(recordId(id, fourth))).toMatchObject({ status: 'deferred' });
    expect(await repeatOccurrencesOn(fifth, await db.records.where('date').equals(fifth).toArray()))
      .toMatchObject([{ id: recordId(id, fifth), status: 'pending' }]);
    await removeRecord(recordId(id, fifth), false);
    expect(await repeatOccurrencesOn(fifth, await db.records.where('date').equals(fifth).toArray())).toEqual([]);
    expect(await db.records.get(recordId(id, fifth))).toMatchObject({ status: 'removed' });
    expect(validateBackup(await exportBackup()).deferrals).toHaveLength(1);
  });

  it('starts a backdated daily series without filling the dates in between', async () => {
    const start = addDays(today, -3);
    const id = await saveTask({ ...input, title: 'Started earlier', date: start }, today);
    expect(await db.records.orderBy('date').toArray()).toMatchObject([{ id: recordId(id, start) }, { id: recordId(id, today) }]);
    expect(await repeatOccurrencesOn(addDays(start, 1), [])).toMatchObject([{ taskId: id, status: 'pending' }]);
  });

  it('previews existing non-daily rules without filling the calendar or changing past completions', async () => {
    const interval = await saveTask({ ...input, title: 'Interval', date: '2026-12-30', repeat: { kind: 'interval', every: 2 } }, today);
    const weekly = await saveTask({ ...input, title: 'Weekdays', date: '2026-12-30', repeat: { kind: 'weekly', weekdays: [1, 3], until: '2027-01-06' } }, today);
    const monthly = await saveTask({ ...input, title: 'Monthly 31st', date: '2027-01-31', repeat: { kind: 'monthly', dayOfMonth: 31 } }, today);
    const leap = await saveTask({ ...input, title: 'Monthly 29th', date: '2027-01-29', repeat: { kind: 'monthly', dayOfMonth: 29 } }, today);
    const previewIds = async (date: string) => (await repeatOccurrencesOn(date, await db.records.where('date').equals(date).toArray()))
      .map((record) => record.taskId);

    expect(await previewIds('2026-12-29')).toEqual([]);
    expect(await previewIds('2026-12-31')).toEqual([]);
    expect(await previewIds('2027-01-01')).toEqual([interval]);
    expect(await previewIds('2027-01-06')).toEqual([weekly]);
    expect(await previewIds('2027-01-13')).toEqual([interval]);
    const february = await previewIds('2027-02-28');
    expect(february).not.toContain(monthly);
    expect(february).not.toContain(leap);
    expect(await previewIds('2027-03-31')).toContain(monthly);
    expect(await previewIds('2028-02-29')).toContain(leap);
    expect(await db.records.count()).toBe(4);

    await changeStatus(recordId(interval, '2027-01-01'), 'completed');
    await generateDay('2027-01-01');
    expect(await db.records.where('date').equals('2027-01-01').toArray()).toMatchObject([{ taskId: interval, status: 'completed' }]);
    expect(await previewIds('2027-01-03')).toEqual([interval]);
    expect(await previewIds('2027-01-01')).toEqual([]);
  });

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

  it('deletes the selected series and its postponement chain by ID', async () => {
    const id = await saveTask({ ...input, title: 'Reading' }, today);
    const independent = await saveTask({ ...input, title: 'Reading' }, today);
    const once = await saveTask({ ...input, title: 'Reading', repeat: { kind: 'once' } }, today);
    await changeStatus(recordId(id, today), 'completed');
    await removeRecord(recordId(id, second), false);
    const postponed = addDays(third, 1);
    await postpone(recordId(id, third), postponed, today);
    const firstLink = await db.deferrals.where('fromRecordId').equals(recordId(id, third)).first();
    await postpone(firstLink!.toRecordId, addDays(postponed, 1), today);
    const lastLink = await db.deferrals.where('fromRecordId').equals(firstLink!.toRecordId).first();
    const last = (await db.records.get(lastLink!.toRecordId))!;
    expect((await findRepeatingSeries(last))?.id).toBe(id);
    await expect(deleteRepeatSeries(recordId(once, today))).rejects.toThrow('MISSING');
    await deleteRepeatSeries(last.id);

    const backup = validateBackup(await exportBackup());
    expect(new Set(backup.tasks.map((task) => task.id))).toEqual(new Set([independent, once]));
    expect(new Set(backup.records.map((record) => record.taskId))).toEqual(new Set([independent, once]));
    expect(backup.deferrals).toHaveLength(0);
    await restoreBackup(backup);
    await generateDay(second);
    expect(await db.records.where('date').equals(second).toArray()).toMatchObject([{ taskId: independent }]);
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

  it('changes a repeat interval from a chosen date and keeps prior plans and completion records', async () => {
    const firstRule = { kind: 'interval', every: 2 } as const;
    const firstChange = '2026-12-10';
    const stop = '2026-12-13';
    const id = await saveTask({ ...input, title: 'Study', repeat: firstRule }, today);
    await changeStatus(recordId(id, today), 'completed');
    await changeStatus(recordId(id, '2026-12-12'), 'completed');
    const starting = await db.records.get(recordId(id, today));
    await saveTask({ ...input, title: 'Study', repeat: { kind: 'interval', every: 3 }, editSeries: true, effectiveDate: firstChange }, today, recordId(id, today));
    expect(await repeatOccurrencesOn(third, [])).toMatchObject([{ taskId: id }]);
    expect(await repeatOccurrencesOn('2026-12-09', [])).toEqual([]);
    expect(await repeatOccurrencesOn('2026-12-11', [])).toEqual([]);
    expect(await db.records.get(recordId(id, '2026-12-12'))).toMatchObject({ status: 'completed' });
    const backup = validateBackup(await exportBackup());
    await restoreBackup(backup);
    expect(await repeatOccurrencesOn(third, [])).toMatchObject([{ taskId: id }]);
    expect(await repeatOccurrencesOn(stop, [])).toMatchObject([{ taskId: id }]);

    await changeStatus(recordId(id, stop), 'completed');
    const completed = await db.records.get(recordId(id, stop));
    const fields = { ...input, title: 'Study' };
    await updateSeries(id, fields, { kind: 'once' }, today, stop);
    await updateSeries(id, fields, { kind: 'once' }, today, stop);
    const singles = await db.records.where('date').equals(stop).toArray();
    expect(singles).toHaveLength(1);
    expect(singles[0]).toMatchObject({ status: 'completed', completedAt: completed?.completedAt });
    expect(await db.tasks.get(singles[0].taskId)).toMatchObject({ repeat: { kind: 'once' }, startDate: stop });
    expect(await repeatOccurrencesOn('2026-12-16', [])).toEqual([]);
    expect(await repeatOccurrencesOn(third, [])).toMatchObject([{ taskId: id }]);
    expect(await db.records.get(recordId(id, today))).toMatchObject({ date: today, status: 'completed', completedAt: starting?.completedAt });
  });

  it('moves a one-off task by date while retaining its postponement link', async () => {
    const id = await saveTask({ ...input, title: 'Once', repeat: { kind: 'once' } }, today);
    await postpone(recordId(id, today), second, today);
    const [link] = await db.deferrals.toArray();
    const moved = await saveTask({ ...input, title: 'Once', date: third, repeat: { kind: 'once' } }, today, link.toRecordId);
    const backup = validateBackup(await exportBackup());
    expect(backup.deferrals).toMatchObject([{ id: link.id, toRecordId: recordId(moved, third) }]);
    expect(await db.records.get(link.toRecordId)).toBeUndefined();
    expect(await db.tasks.get(moved)).toMatchObject({ startDate: third });
    await changeStatus(recordId(moved, third), 'completed');
    await expect(saveTask({ ...input, title: 'Once', date: second, repeat: { kind: 'once' } }, today, recordId(moved, third)))
      .rejects.toThrow('INVALID_DATES');
  });

  it('reuses the latest saved one-off notes when converting to a repeat', async () => {
    const id = await saveTask({ ...input, title: 'Study', repeat: { kind: 'once' } }, today);
    await saveTask({ ...input, title: 'Study', repeat: { kind: 'once' }, notes: 'Latest note' }, today, recordId(id, today));
    await saveTask({ title: 'Study', date: today, categoryId: input.categoryId, priority: input.priority, repeat: { kind: 'daily' }, editSeries: true }, today, recordId(id, today));
    expect(await repeatOccurrencesOn(second, [])).toMatchObject([{ taskId: id, notes: 'Latest note' }]);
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
    await saveTask({ ...input, date, title, repeat: { kind: 'once' } }, december);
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
