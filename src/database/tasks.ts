import { db, newId, recordId, timestamp } from './db';
import { categoryFields, uncategorized } from './categories';
import { categorySchema, recordSchema, settingsSchema, taskSchema, templateSchema } from './schema';
import type { Category, Repeat, Settings, Task, TaskFields, TaskRecord, Template } from './schema';
import { trackRecordChanges } from './syncLocal';
import { isScheduled } from '../utils/progress';

function makeRecord(task: Task, category: Category, date: string, now: string, order: number, actualMinutes?: number): TaskRecord {
  const { id, startDate: _startDate, repeat: _repeat, archived: _archived, ...fields } = task;
  return {
    ...fields, id: recordId(id, date), taskId: id, date, order, actualMinutes,
    ...categoryFields(category),
    status: 'pending', createdAt: now, updatedAt: now,
  };
}

const getCategory = (id: string) => id === uncategorized.id ? Promise.resolve(uncategorized) : db.categories.get(id);
const recordsOn = (date: string) => db.records.where('date').equals(date).toArray();

async function markDay(date: string, now: string) {
  const day = await db.days.get(date);
  if (!day) await db.days.add({ id: date, createdAt: now, updatedAt: now });
}

export async function generateDay(date: string) {
  await db.transaction('rw', [db.tasks, db.categories, db.records, db.days], async () => {
    const [tasks, categories, existing] = await Promise.all([
      db.tasks.where('repeat.kind').anyOf('daily', 'weekly', 'monthly', 'interval').filter((task) => !task.archived && isScheduled(task.startDate, task.repeat, date)).toArray(),
      db.categories.toArray(), recordsOn(date),
    ]);
    const now = timestamp();
    const existingIds = new Set(existing.map((record) => record.id));
    const activeCategories = new Map(categories.filter((category) => !category.archived).map((category) => [category.id, category]));
    const additions = tasks.flatMap((task, index) => {
      const category = task.categoryId === uncategorized.id ? uncategorized : activeCategories.get(task.categoryId);
      return category && !existingIds.has(recordId(task.id, date)) ? [makeRecord(task, category, date, now, Date.now() + index)] : [];
    });
    if (additions.length) await db.records.bulkAdd(additions);
    await markDay(date, now);
  });
}

type EditableTaskFields = Omit<TaskFields, 'description' | 'notes'> & Partial<Pick<TaskFields, 'description' | 'notes'>>;

export interface TaskInput extends EditableTaskFields {
  date: string;
  repeat: Repeat;
  actualMinutes?: number;
  editSeries: boolean;
}

export function saveTask(input: TaskInput, today: string, id?: string) {
  return db.transaction('rw', [db.tasks, db.records, db.categories, db.days], async () => {
    const { date, actualMinutes, editSeries, repeat, ...fields } = input;
    const [existing, category] = await Promise.all([id ? db.records.get(id) : undefined, getCategory(fields.categoryId)]);
    if ((id && !existing) || (existing && (date !== existing.date || ['deferred', 'removed'].includes(existing.status)))) throw new Error('MISSING');
    const preserveCategory = existing && date < today && existing.categoryId === fields.categoryId;
    if ((!category && !preserveCategory) || (category?.archived && existing?.categoryId !== category.id)) throw new Error('MISSING');
    const definition = existing ? await db.tasks.get(existing.taskId) : undefined;
    const now = timestamp();
    const task = taskSchema.parse({
      description: definition?.description ?? existing?.description ?? '',
      notes: definition?.notes ?? existing?.notes ?? '',
      plannedMinutes: definition ? definition.plannedMinutes : existing?.plannedMinutes,
      ...fields, id: definition?.id ?? newId(), startDate: definition?.startDate ?? date, repeat,
      archived: definition?.archived ?? false, createdAt: definition?.createdAt ?? now, updatedAt: now,
    });
    if ((!existing || editSeries) && 'until' in repeat && repeat.until && repeat.until < date) throw new Error('INVALID_DATES');
    if (!existing && repeat.kind !== 'once' && !isScheduled(date, repeat, date) && actualMinutes != null) throw new Error('REPEAT_DAY');
    if (definition && editSeries && !definition.archived && definition.repeat.kind !== 'once' && repeat.kind === 'once') throw new Error('REPEAT_KIND');
    if (!definition || (editSeries && date === today && !definition.archived)) await db.tasks.put(task);

    if (existing || isScheduled(date, repeat, date)) {
      const piece = makeRecord(task, category ?? uncategorized, date, now, Date.now(), actualMinutes);
      const candidate = existing ? {
        ...piece, id: existing.id, date: existing.date, order: existing.order, status: existing.status,
        topOrder: existing.topOrder, createdAt: existing.createdAt, completedAt: existing.completedAt,
        description: fields.description ?? existing.description, notes: fields.notes ?? existing.notes,
        plannedMinutes: 'plannedMinutes' in fields ? fields.plannedMinutes : existing.plannedMinutes,
        actualMinutes: 'actualMinutes' in input ? actualMinutes : existing.actualMinutes,
        ...(preserveCategory ? { categoryId: existing.categoryId, categoryName: existing.categoryName, categoryEnglishName: existing.categoryEnglishName, categoryColor: existing.categoryColor } : {}),
      } : piece;
      await db.records.put(recordSchema.parse(candidate));
    }
    if (date <= today) await markDay(date, now);
    return task.id;
  });
}

export async function changeStatus(id: string, status: 'pending' | 'active' | 'completed' | 'skipped') {
  await db.transaction('rw', [db.records, db.syncLocal], async () => {
    const record = await db.records.get(id);
    if (!record || ['deferred', 'removed'].includes(record.status)) throw new Error('MISSING');
    const now = timestamp();
    await trackRecordChanges(() => db.records.update(id, {
      status, updatedAt: now, completedAt: status === 'completed' ? (record.completedAt ?? now) : undefined,
      topOrder: status === 'skipped' ? undefined : record.topOrder,
    }));
    const key = `dirty:${id}` as const;
    if (await db.syncLocal.get('head') && !await db.syncLocal.get(key)) {
      await db.syncLocal.add({ id: key, kind: 'dirty', before: record });
    }
  });
}

export async function moveRecord(id: string, otherId: string) {
  await db.transaction('rw', db.records, async () => {
    const [a, b] = await db.records.bulkGet([id, otherId]);
    if (!a || !b || a.date !== b.date) return;
    const now = timestamp();
    // Normalise only this day's order so even records created in the same tick can move.
    const siblings = (await recordsOn(a.date)).sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
    const first = siblings.findIndex((record) => record.id === id);
    const second = siblings.findIndex((record) => record.id === otherId);
    [siblings[first], siblings[second]] = [siblings[second], siblings[first]];
    await db.records.bulkPut(siblings.map((record, index) => record.order === index ? record : { ...record, order: index, updatedAt: now }));
  });
}

export async function removeRecord(id: string, archiveSeries: boolean) {
  await db.transaction('rw', [db.tasks, db.records], async () => {
    const record = await db.records.get(id);
    if (!record || ['deferred', 'removed'].includes(record.status)) throw new Error('MISSING');
    const task = await db.tasks.get(record.taskId);
    const now = timestamp();
    if (task && (archiveSeries || task.repeat.kind === 'once')) await db.tasks.update(task.id, { archived: true, updatedAt: now });
    await db.records.update(id, { status: 'removed', completedAt: undefined, topOrder: undefined, updatedAt: now });
  });
}

export async function postpone(id: string, date: string, today: string) {
  await db.transaction('rw', [db.tasks, db.records, db.deferrals, db.categories], async () => {
    const record = await db.records.get(id);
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
    await db.records.update(id, { status: 'deferred', topOrder: undefined, updatedAt: now });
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
    const [record, category] = await Promise.all([db.records.get(id), getCategory(categoryId)]);
    if (!record || record.date !== date || !category || category.archived || ['removed', 'deferred'].includes(record.status)) throw new Error('MISSING');
    if (record.categoryId === categoryId) return;
    const updatedAt = timestamp();
    await db.records.update(id, { ...categoryFields(category), updatedAt });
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

export function updateSeries(id: string, fields: EditableTaskFields, repeat: Repeat, today: string) {
  return db.transaction('rw', [db.tasks, db.categories], async () => {
    const [task, category] = await Promise.all([db.tasks.get(id), getCategory(fields.categoryId)]);
    if (!task || !category) throw new Error('MISSING');
    if (repeat.kind === 'once') throw new Error('REPEAT_KIND');
    if (repeat.until && repeat.until < today) throw new Error('INVALID_DATES');
    await db.tasks.put(taskSchema.parse({ ...task, ...fields, repeat, updatedAt: timestamp() }));
  });
}
