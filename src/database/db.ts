import Dexie, { type EntityTable, type Table } from 'dexie';
import { defaultCategories, defaultSettings, isLegacyTemplate } from './defaults';
import type { Category, Countdown, DayRecord, Deferral, QuickNote, Settings, Task, TaskRecord, Template } from './schema';
import { syncTracking, type SyncLocal } from './syncLocal';

import type { SyncState } from '../sync/merge';

class GrowthDatabase extends Dexie {
  categories!: EntityTable<Category, 'id'>;
  tasks!: EntityTable<Task, 'id'>;
  records!: EntityTable<TaskRecord, 'id'>;
  days!: EntityTable<DayRecord, 'id'>;
  deferrals!: EntityTable<Deferral, 'id'>;
  templates!: EntityTable<Template, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  quickNotes!: EntityTable<QuickNote, 'id'>;
  countdowns!: EntityTable<Countdown, 'id'>;

  syncState!: EntityTable<SyncState, 'id'>;
  syncLocal!: Table<SyncLocal, string>;

  constructor() {
    super('PersonalGrowth');
    this.version(1).stores({
      categories: 'id, order',
      tasks: 'id, startDate, categoryId, repeat.kind',
      records: 'id, &[taskId+date], date, status, [status+date]',
      days: 'id',
      deferrals: 'id, &fromRecordId, &toRecordId',
      templates: 'id, categoryId',
      settings: 'id',
    });
    this.version(2).stores({ syncState: 'id' });
    this.version(3).stores({ records: 'id, &[taskId+date], date, status, [status+date], categoryId' })
      .upgrade((tx) => tx.table<Template>('templates').filter(isLegacyTemplate).delete());
    this.version(4).stores({ quickNotes: 'id, createdAt' });
    this.version(5).stores({ countdowns: 'id' });
    this.version(6).stores({ syncLocal: 'id, kind' });
    this.use(syncTracking);
  }
}

export const db = new GrowthDatabase();
export const timestamp = () => new Date().toISOString();
export const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('');
export const recordId = (taskId: string, date: string) => `${taskId}@${date}`;

async function seed() {
  const now = timestamp();
  await db.categories.bulkAdd(defaultCategories(now));
  await db.settings.add(defaultSettings(now));
}

export function initialise() {
  return db.transaction('rw', [db.categories, db.templates, db.settings], async () => {
    if (!(await db.settings.get('preferences'))) await seed();
  });
}

export function resetData() {
  return db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()));
    await seed();
  });
}
