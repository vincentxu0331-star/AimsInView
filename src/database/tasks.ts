import Dexie from 'dexie';
import { db, newId, recordId, timestamp } from './db';
import { categoryFields, uncategorized } from './categories';
import { pruneRepeats } from './repeatDeletion';
import { sameRepeat, scheduleOn, schedulesBefore } from './repeatSchedule';
import { categorySchema, recordSchema, settingsSchema, taskSchema, templateSchema } from './schema';
import type { Category, Deferral, Repeat, Settings, Task, TaskFields, TaskRecord, Template } from './schema';
import { trackRecordChanges } from './syncLocal';
import { isDay } from '../utils/dates';
import { isScheduled } from '../utils/progress';

function makeRecord(task: Task, category: Category, date: string, now: string, order: number, actualMinutes?: number): TaskRecord {
  const { id, startDate: _startDate, repeat: _repeat, archived: _archived, previousSchedules: _previousSchedules, ...fields } = task;
  return {
    ...fields, id: recordId(id, date), taskId: id, date, order, actualMinutes,
    ...categoryFields(category),
    status: 'pending', createdAt: now, updatedAt: now,
  };
}

const getCategory = (id: string) => id === uncategorized.id ? Promise.resolve(uncategorized) : db.categories.get(id);
const recordsOn = (date: string) => db.records.where('date').equals(date).toArray();

const repeatsOn = (task: Task, date: string) => {
  const schedule = scheduleOn(task, date);
  return !task.archived && schedule.repeat.kind !== 'once' && isScheduled(schedule.startDate, schedule.repeat, date);
};
const dayFromRecordId = (id: string) => {
  const separator = id.lastIndexOf('@');
  const date = id.slice(separator + 1);
  return separator > 0 && isDay(date) ? date : undefined;
};

function occurrenceRecord(task: Task, category: Category | undefined, date: string, now: string) {
  if (task.categoryId === uncategorized.id) category = uncategorized;
  if (category && !category.archived) return makeRecord(task, category, date, now, Math.max(0, Date.parse(task.createdAt)));
}

export function repeatingTasks() {
  // Dexie's notEqual walks every duplicate 'once' key. Two open ranges skip them entirely.
  return db.transaction('r', db.tasks, async () => {
    const [before, after] = await Promise.all([
      db.tasks.where('repeat.kind').below('once').toArray(),
      db.tasks.where('repeat.kind').above('once').toArray(),
    ]);
    return before.concat(after);
  });
}

export async function repeatOccurrencesOn(date: string, saved: TaskRecord[]) {
  const existing = new Set(saved.map((record) => record.id));
  const tasks = (await repeatingTasks()).filter((task) => repeatsOn(task, date) && !existing.has(recordId(task.id, date)));
  if (!tasks.length) return [];
  const categories = new Map((await db.categories.toArray()).map((category) => [category.id, category]));
  return tasks.flatMap((task) => {
    const record = occurrenceRecord(task, categories.get(task.categoryId), date, task.updatedAt);
    return record ? [record] : [];
  });
}

async function unrecordedOccurrence(id: string) {
  const date = dayFromRecordId(id);
  if (!date) return;
  const task = await db.tasks.get(id.slice(0, -date.length - 1));
  if (task && repeatsOn(task, date)) return occurrenceRecord(task, await getCategory(task.categoryId), date, timestamp());
}

async function recordForWrite(id: string) {
  return (await db.records.get(id)) ?? unrecordedOccurrence(id);
}

async function markDay(date: string, now: string) {
  const day = await db.days.get(date);
  if (!day) await db.days.add({ id: date, createdAt: now, updatedAt: now });
}

export async function generateDay(date: string) {
  await db.transaction('rw', [db.tasks, db.categories, db.records, db.days], async () => {
    const occurrences = await repeatOccurrencesOn(date, await recordsOn(date));
    const now = timestamp();
    if (occurrences.length) await db.records.bulkAdd(occurrences.map((record, index) => ({
      ...record, order: Date.now() + index, createdAt: now, updatedAt: now,
    })));
    await markDay(date, now);
  });
}

type EditableTaskFields = Omit<TaskFields, 'description' | 'notes'> & Partial<Pick<TaskFields, 'description' | 'notes'>>;

export interface TaskInput extends EditableTaskFields {
  date: string;
  repeat: Repeat;
  effectiveDate?: string;
  actualMinutes?: number;
  editSeries: boolean;
}

async function writeEditedRecord(record: TaskRecord, oldId: string) {
  if (record.id !== oldId) {
    const link = await db.deferrals.where('toRecordId').equals(oldId).first();
    if (link) {
      const source = await db.records.get(link.fromRecordId);
      if (!source || record.date <= source.date) throw new Error('INVALID_DATES');
      await db.deferrals.update(link.id, { toRecordId: record.id, updatedAt: record.updatedAt });
    }
    await db.records.delete(oldId);
  }
  await db.records.put(recordSchema.parse(record));
}

async function reviseSchedule(previous: Task, next: Task, category: Category, effective: string, today: string, now: string, editedId?: string) {
  if (!isDay(effective) || effective < today || ('until' in next.repeat && next.repeat.until && next.repeat.until < effective)) {
    throw new Error('INVALID_DATES');
  }
  const previousSchedules = schedulesBefore(previous, effective);
  const order = Math.max(0, Date.parse(previous.createdAt));
  if (next.repeat.kind === 'once') {
    const last = previousSchedules.pop();
    await db.tasks.put(taskSchema.parse({ ...previous, ...last, previousSchedules, archived: previous.archived || !last, updatedAt: now }));
    const saved = await db.records.get(recordId(previous.id, effective));
    const reusable = saved && !['removed', 'deferred'].includes(saved.status) ? saved : undefined;
    const digest = await Dexie.waitFor(crypto.subtle.digest('SHA-256', new TextEncoder().encode(recordId(previous.id, effective))));
    const id = `single-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    if (!await db.tasks.get(id)) {
      const single = taskSchema.parse({ ...next, id, startDate: effective, previousSchedules: undefined, archived: false, createdAt: now });
      await db.tasks.add(single);
      const fresh = makeRecord(single, category, effective, now, reusable?.order ?? order, reusable?.actualMinutes);
      const record = reusable && (reusable.status === 'completed' || reusable.id === editedId)
        ? { ...reusable, id: fresh.id, taskId: fresh.taskId }
        : reusable ? { ...fresh, status: reusable.status, topOrder: reusable.topOrder, createdAt: reusable.createdAt } : fresh;
      await writeEditedRecord(record, reusable?.id ?? record.id);
    }
  } else {
    const task = taskSchema.parse({ ...next, startDate: effective, previousSchedules });
    await db.tasks.put(task);
    if (repeatsOn(task, effective) && !await db.records.get(recordId(task.id, effective))) {
      await db.records.add(makeRecord(task, category, effective, now, order));
    }
  }

  const pending = await db.records.where('[taskId+date]').between([previous.id, effective], [previous.id, '9999-12-31'], true, true)
    .filter((record) => record.status === 'pending' && (next.repeat.kind === 'once' || !isScheduled(effective, next.repeat, record.date))).primaryKeys();
  const linked = await db.deferrals.where('toRecordId').anyOf(pending).toArray();
  const linkedIds = new Set(linked.map((link) => link.toRecordId));
  await db.records.bulkDelete(pending.filter((id) => !linkedIds.has(id)));
  if (effective === today) await markDay(today, now);
}

export function saveTask(input: TaskInput, today: string, id?: string) {
  return db.transaction('rw', [db.tasks, db.records, db.categories, db.days, ...(id ? [db.deferrals] : [])], async () => {
    const { date, actualMinutes, editSeries, repeat, effectiveDate, ...fields } = input;
    const [existing, category] = await Promise.all([id ? recordForWrite(id) : undefined, getCategory(fields.categoryId)]);
    const definition = existing ? await db.tasks.get(existing.taskId) : undefined;
    if (id && (!existing || !definition || ['deferred', 'removed'].includes(existing.status))) throw new Error('MISSING');
    const moving = Boolean(existing && date !== existing.date);
    if (moving && (definition?.repeat.kind !== 'once' || existing?.status === 'completed')) throw new Error('INVALID_DATES');
    const preserveCategory = existing && !moving && date < today && existing.categoryId === fields.categoryId;
    if ((!category && !preserveCategory) || (category?.archived && existing?.categoryId !== category.id)) throw new Error('MISSING');
    const now = timestamp();
    const baseFields = definition?.repeat.kind === 'once' && existing ? existing : definition ?? existing;
    const task = taskSchema.parse({
      ...definition,
      description: baseFields?.description ?? '', notes: baseFields?.notes ?? '', plannedMinutes: baseFields?.plannedMinutes,
      ...fields, id: definition?.id ?? newId(), startDate: moving ? date : definition?.startDate ?? date, repeat,
      archived: definition?.archived ?? false, createdAt: definition?.createdAt ?? now, updatedAt: now,
    });
    if (!existing && 'until' in repeat && repeat.until && repeat.until < date) throw new Error('INVALID_DATES');
    if (!existing && repeat.kind !== 'once' && !isScheduled(date, repeat, date) && actualMinutes != null) throw new Error('REPEAT_DAY');
    const changeRule = existing && definition && editSeries && (effectiveDate != null || !sameRepeat(scheduleOn(definition, existing.date).repeat, repeat));
    if (!definition || (!changeRule && (moving || editSeries))) {
      await db.tasks.put(definition ? { ...task, categoryId: category?.id ?? definition.categoryId, repeat: definition.repeat } : task);
    }

    if (existing || isScheduled(date, repeat, date)) {
      const piece = makeRecord(task, category ?? uncategorized, date, now, Date.now(), actualMinutes);
      const candidate = existing ? {
        ...piece, order: existing.order, status: existing.status,
        topOrder: existing.topOrder, createdAt: existing.createdAt, completedAt: existing.completedAt,
        description: fields.description ?? existing.description, notes: fields.notes ?? existing.notes,
        plannedMinutes: 'plannedMinutes' in fields ? fields.plannedMinutes : existing.plannedMinutes,
        actualMinutes: 'actualMinutes' in input ? actualMinutes : existing.actualMinutes,
        ...(preserveCategory ? { categoryId: existing.categoryId, categoryName: existing.categoryName, categoryEnglishName: existing.categoryEnglishName, categoryColor: existing.categoryColor } : {}),
      } : piece;
      if (existing) await writeEditedRecord(candidate, existing.id);
      else await db.records.add(recordSchema.parse(candidate));
    }
    if (changeRule && definition) {
      const targetCategory = category ?? await getCategory(definition.categoryId) ?? uncategorized;
      if (targetCategory.archived) throw new Error('MISSING');
      await reviseSchedule(definition, { ...task, categoryId: targetCategory.id }, targetCategory,
        effectiveDate ?? (date < today ? today : date), today, now, existing?.id);
    }
    if (date <= today) await markDay(date, now);
    if (!existing && date < today && task.repeat.kind === 'daily' && repeatsOn(task, today)) {
      await db.records.add(makeRecord(task, category ?? uncategorized, today, now, Date.now()));
      await markDay(today, now);
    }
    return task.id;
  });
}

export async function changeStatus(id: string, status: 'pending' | 'active' | 'completed' | 'skipped') {
  await db.transaction('rw', [db.records, db.tasks, db.categories, db.syncLocal], async () => {
    const saved = await db.records.get(id);
    const record = saved ?? await unrecordedOccurrence(id);
    if (!record || ['deferred', 'removed'].includes(record.status)) throw new Error('MISSING');
    const now = timestamp();
    const changes = {
      status, updatedAt: now, completedAt: status === 'completed' ? (record.completedAt ?? now) : undefined,
      topOrder: status === 'skipped' ? undefined : record.topOrder,
    };
    if (!saved) {
      await db.records.add({ ...record, ...changes });
      return;
    }
    await trackRecordChanges(() => db.records.update(id, changes));
    const key = `dirty:${id}` as const;
    if (await db.syncLocal.get('head') && !await db.syncLocal.get(key)) {
      await db.syncLocal.add({ id: key, kind: 'dirty', before: record });
    }
  });
}

export async function moveRecord(id: string, otherId: string) {
  await db.transaction('rw', [db.records, db.tasks, db.categories], async () => {
    const date = (await db.records.get(id))?.date ?? dayFromRecordId(id);
    if (!date) return;
    const existing = await recordsOn(date);
    const occurrences = await repeatOccurrencesOn(date, existing);
    // Normalise only this day's order so even records created in the same tick can move.
    const siblings = [...existing, ...occurrences].sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
    const first = siblings.findIndex((record) => record.id === id);
    const second = siblings.findIndex((record) => record.id === otherId);
    if (first < 0 || second < 0) return;
    const now = timestamp();
    [siblings[first], siblings[second]] = [siblings[second], siblings[first]];
    const newIds = new Set(occurrences.map((record) => record.id));
    await db.records.bulkPut(siblings.map((record, order) => newIds.has(record.id)
      ? { ...record, order, createdAt: now, updatedAt: now }
      : record.order === order ? record : { ...record, order, updatedAt: now }));
  });
}

export async function removeRecord(id: string, archiveSeries: boolean) {
  await db.transaction('rw', [db.tasks, db.records, db.categories], async () => {
    const record = await recordForWrite(id);
    if (!record || ['deferred', 'removed'].includes(record.status)) throw new Error('MISSING');
    const task = await db.tasks.get(record.taskId);
    const now = timestamp();
    if (task && (archiveSeries || task.repeat.kind === 'once')) await db.tasks.update(task.id, { archived: true, updatedAt: now });
    await db.records.put({ ...record, status: 'removed', completedAt: undefined, topOrder: undefined, updatedAt: now });
  });
}

export function findRepeatingSeries(record: TaskRecord) {
  return db.transaction('r', [db.tasks, db.records, db.deferrals], async () => {
    let current: TaskRecord | undefined = record;
    while (current) {
      const task = await db.tasks.get(current.taskId);
      if (task && scheduleOn(task, current.date).repeat.kind !== 'once') return task;
      const link: Deferral | undefined = await db.deferrals.where('toRecordId').equals(current.id).first();
      current = link ? await db.records.get(link.fromRecordId) : undefined;
    }
  });
}

function removedIds(before: { id: string }[], after: { id: string }[]) {
  const retained = new Set(after.map((row) => row.id));
  return before.filter((row) => !retained.has(row.id)).map((row) => row.id);
}

export async function deleteRepeatSeries(id: string) {
  await db.transaction('rw', [db.tasks, db.records, db.categories, db.deferrals], async () => {
    const record = await recordForWrite(id);
    const series = record && await findRepeatingSeries(record);
    if (!series) throw new Error('MISSING');
    const [tasks, records, deferrals] = await Promise.all([db.tasks.toArray(), db.records.toArray(), db.deferrals.toArray()]);
    const next = pruneRepeats({ tasks, records, deferrals }, new Set([series.id]));
    const existing = new Set(records);
    const now = timestamp();
    await db.deferrals.bulkDelete(removedIds(deferrals, next.deferrals));
    await db.records.bulkDelete(removedIds(records, next.records));
    await db.tasks.bulkDelete(removedIds(tasks, next.tasks));
    await db.records.bulkPut(next.records.filter((row) => !existing.has(row)).map((row) => ({ ...row, updatedAt: now })));
  });
}

export async function postpone(id: string, date: string, today: string) {
  await db.transaction('rw', [db.tasks, db.records, db.deferrals, db.categories], async () => {
    const record = await recordForWrite(id);
    if (!record || !['pending', 'active'].includes(record.status)) throw new Error('MISSING');
    if (date <= record.date || date < today) throw new Error('INVALID_DATES');
    const original = await db.tasks.get(record.taskId);
    const category = await getCategory(record.categoryId) ?? uncategorized;
    if (!original) throw new Error('MISSING');
    const now = timestamp();
    const task = taskSchema.parse({ ...record, categoryId: category.id, id: newId(), startDate: date, repeat: { kind: 'once' }, archived: false, createdAt: now, updatedAt: now });
    await db.tasks.add(task);
    const scheduled = recordSchema.parse(makeRecord(task, category, date, now, Date.now()));
    await db.records.add(scheduled);
    await db.deferrals.add({ id: newId(), fromRecordId: id, toRecordId: scheduled.id, createdAt: now, updatedAt: now });
    if (original.repeat.kind === 'once') await db.tasks.update(original.id, { archived: true, updatedAt: now });
    await db.records.put({ ...record, status: 'deferred', topOrder: undefined, updatedAt: now });
  });
}

export function saveSettings(changes: Partial<Settings>) {
  return db.transaction('rw', db.settings, async () => {
    const existing = await db.settings.get('preferences');
    await db.settings.put(settingsSchema.parse({ ...existing, ...changes, updatedAt: timestamp() }));
  });
}

export function saveCategory(changes: Pick<Category, 'name' | 'englishName' | 'icon' | 'color'>, id?: string) {
  return db.transaction('rw', db.categories, async () => {
    const now = timestamp();
    const existing = id ? await db.categories.get(id) : undefined;
    if (id && !existing) throw new Error('MISSING');
    await db.categories.put(categorySchema.parse({
      id: newId(), order: Date.now(), archived: false, createdAt: now, ...existing, ...changes, updatedAt: now,
    }));
  });
}

export async function reorderCategory(a: Category, b: Category) {
  await db.transaction('rw', db.categories, async () => {
    const now = timestamp();
    const categories = await db.categories.orderBy('order').toArray();
    const first = categories.findIndex((item) => item.id === a.id);
    const second = categories.findIndex((item) => item.id === b.id);
    if (first < 0 || second < 0) return;
    [categories[first], categories[second]] = [categories[second], categories[first]];
    await db.categories.bulkPut(categories.map((item, order) => item.order === order ? item : { ...item, order, updatedAt: now }));
  });
}

export function saveTemplate(fields: EditableTaskFields & { englishTitle?: string }, id?: string) {
  return db.transaction('rw', [db.templates, db.categories], async () => {
    const existing = id ? await db.templates.get(id) : undefined;
    if ((id && !existing) || !(await getCategory(fields.categoryId))) throw new Error('MISSING');
    const now = timestamp();
    await db.templates.put(templateSchema.parse({
      id: id ?? newId(), order: Date.now(), archived: false, createdAt: now, description: '', notes: '', ...existing, ...fields, updatedAt: now,
    }));
  });
}

export async function categoryImpact(id: string, today: string) {
  return db.transaction('r', [db.records, db.tasks], async () => ({
    records: await db.records.where('categoryId').equals(id)
      .filter((record) => record.date >= today && record.status !== 'removed' && record.status !== 'deferred').count(),
    series: await db.tasks.where('categoryId').equals(id).filter((task) => !task.archived && task.repeat.kind !== 'once').count(),
  }));
}

export function deleteCategory(id: string, today: string) {
  return db.transaction('rw', [db.categories, db.tasks, db.records, db.templates], async () => {
    if (!(await db.categories.get(id))) throw new Error('MISSING');
    const updatedAt = timestamp();
    const destination = { categoryId: uncategorized.id, updatedAt };
    await db.tasks.where('categoryId').equals(id).modify(destination);
    await db.templates.where('categoryId').equals(id).modify(destination);
    await db.records.where('categoryId').equals(id)
      .filter((record) => record.date >= today && record.status !== 'removed' && record.status !== 'deferred')
      .modify({ ...categoryFields(uncategorized), updatedAt });
    await db.categories.delete(id);
  });
}

export function moveToCategory(id: string, categoryId: string, date: string) {
  return db.transaction('rw', [db.records, db.tasks, db.categories], async () => {
    const [record, category] = await Promise.all([recordForWrite(id), getCategory(categoryId)]);
    if (!record || record.date !== date || !category || category.archived || ['removed', 'deferred'].includes(record.status)) throw new Error('MISSING');
    if (record.categoryId === categoryId) return;
    const updatedAt = timestamp();
    await db.records.put({ ...record, ...categoryFields(category), updatedAt });
    const task = await db.tasks.get(record.taskId);
    if (task?.repeat.kind === 'once') await db.tasks.update(task.id, { categoryId, updatedAt });
  });
}

export function setSeriesArchived(id: string, archived: boolean) {
  return db.tasks.update(id, { archived, updatedAt: timestamp() });
}

export function reorderTemplate(a: Template, b: Template) {
  return db.transaction('rw', db.templates, async () => {
    const siblings = (await db.templates.where('categoryId').equals(a.categoryId).toArray()).sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
    const first = siblings.findIndex((item) => item.id === a.id);
    const second = siblings.findIndex((item) => item.id === b.id);
    if (first < 0 || second < 0) return;
    [siblings[first], siblings[second]] = [siblings[second], siblings[first]];
    const now = timestamp();
    await db.templates.bulkPut(siblings.map((item, order) => item.order === order ? item : { ...item, order, updatedAt: now }));
  });
}

export function updateSeries(id: string, fields: EditableTaskFields, repeat: Repeat, today: string, effectiveDate?: string) {
  return db.transaction('rw', [db.tasks, db.categories, db.records, db.days, db.deferrals], async () => {
    const [task, category] = await Promise.all([db.tasks.get(id), getCategory(fields.categoryId)]);
    if (!task || !category || category.archived) throw new Error('MISSING');
    const now = timestamp();
    const next = taskSchema.parse({ ...task, ...fields, repeat, updatedAt: now });
    if (effectiveDate != null || !sameRepeat(task.repeat, repeat)) {
      await reviseSchedule(task, next, category, effectiveDate ?? (task.startDate < today ? today : task.startDate), today, now);
    } else await db.tasks.put(next);
  });
}
