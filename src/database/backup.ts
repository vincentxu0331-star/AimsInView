import { db, recordId, timestamp } from './db';
import { backupSchema, type Backup } from './schema';

import { uncategorized } from './categories';
import { isLegacyTemplate } from './defaults';

export function exportBackup(): Promise<Backup> {
  return db.transaction('r', db.tables, async () => {
    const [categories, tasks, records, days, deferrals, templates, settings, quickNotes, countdowns] = await Promise.all([
      db.categories.toArray(), db.tasks.toArray(), db.records.toArray(), db.days.toArray(),
      db.deferrals.toArray(), db.templates.toArray(), db.settings.get('preferences'), db.quickNotes.toArray(), db.countdowns.toArray(),
    ]);
    return backupSchema.parse({ app: 'personal-growth', version: 1, exportedAt: timestamp(), categories, tasks, records, days, deferrals, templates, settings, quickNotes, countdowns });
  });
}

export function validateBackup(input: unknown): Backup {
  const result = backupSchema.safeParse(input);
  if (!result.success) throw new Error('INVALID_BACKUP');
  validateBackupRelations(result.data);
  return result.data;
}

type BackupRelations = {
  categories: Pick<Backup['categories'][number], 'id'>[];
  tasks: Pick<Backup['tasks'][number], 'id' | 'categoryId'>[];
  records: Pick<Backup['records'][number], 'id' | 'taskId' | 'date' | 'topOrder' | 'status'>[];
  templates: Pick<Backup['templates'][number], 'id' | 'categoryId'>[];
  days: Pick<Backup['days'][number], 'id'>[];
  deferrals: Pick<Backup['deferrals'][number], 'id' | 'fromRecordId' | 'toRecordId'>[];
  quickNotes?: { id: string }[];
  countdowns?: { id: string }[];
};

export function validateBackupRelations(backup: BackupRelations) {
  for (const rows of [backup.categories, backup.tasks, backup.records, backup.days, backup.deferrals, backup.templates, backup.quickNotes ?? [], backup.countdowns ?? []]) {
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error('INVALID_BACKUP');
  }

  const categories = new Set(backup.categories.map((category) => category.id));
  if (categories.has(uncategorized.id)) throw new Error('INVALID_BACKUP');
  categories.add(uncategorized.id);
  const tasks = new Set(backup.tasks.map((task) => task.id));
  const records = new Map(backup.records.map((record) => [record.id, record]));
  if ([...backup.tasks, ...backup.templates].some((item) => !categories.has(item.categoryId))) throw new Error('INVALID_BACKUP');

  const ranks = new Set<string>();
  for (const record of backup.records) {
    if (!tasks.has(record.taskId) || record.id !== recordId(record.taskId, record.date)) throw new Error('INVALID_BACKUP');
    if (record.topOrder == null) continue;
    const rank = `${record.date}/${record.topOrder}`;
    if (ranks.has(rank) || ['skipped', 'deferred', 'removed'].includes(record.status)) throw new Error('INVALID_BACKUP');
    ranks.add(rank);
  }

  const fromIds = new Set<string>();
  const toIds = new Set<string>();
  for (const entry of backup.deferrals) {
    const from = records.get(entry.fromRecordId);
    const to = records.get(entry.toRecordId);
    if (!from || !to || from.date >= to.date || from.status !== 'deferred' || fromIds.has(from.id) || toIds.has(to.id)) throw new Error('INVALID_BACKUP');
    fromIds.add(from.id);
    toIds.add(to.id);
  }
  if (backup.records.some((record) => record.status === 'deferred' && !fromIds.has(record.id))) throw new Error('INVALID_BACKUP');
}

export async function restoreBackup(input: unknown) {
  const backup = validateBackup(input);
  await db.transaction('rw', db.tables, async () => {
    // Older backups that omit an optional table leave that device's records intact.
    const tables = db.tables.filter((table) => (table.name !== db.quickNotes.name || backup.quickNotes !== undefined)
      && (table.name !== db.countdowns.name || backup.countdowns !== undefined));
    await Promise.all(tables.map((table) => table.clear()));
    await db.categories.bulkAdd(backup.categories);
    await db.tasks.bulkAdd(backup.tasks);
    await db.records.bulkAdd(backup.records);
    await db.days.bulkAdd(backup.days);
    await db.deferrals.bulkAdd(backup.deferrals);
    await db.templates.bulkAdd(backup.templates.filter((item) => !isLegacyTemplate(item)));
    await db.settings.add(backup.settings);
    if (backup.quickNotes) await db.quickNotes.bulkAdd(backup.quickNotes);
    if (backup.countdowns) await db.countdowns.bulkAdd(backup.countdowns);
  });
}
