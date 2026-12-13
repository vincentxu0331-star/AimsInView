import { validateBackup } from '../database/backup';
import { isLegacyTemplate } from '../database/defaults';
import { categoryFields, uncategorized } from '../database/categories';
import { pruneRepeats, repeatDateExceptions } from '../database/repeatDeletion';
import { preferencesSchema, type Backup, type Preferences } from '../database/schema';

export const tables = ['categories', 'tasks', 'records', 'days', 'deferrals', 'templates'] as const;
export const contentTables = ['quickNotes', 'countdowns'] as const;
type Content = Required<Pick<Backup, typeof contentTables[number]>> & { preferences: Preferences };
type LegacySnapshot = Pick<Backup, typeof tables[number]>;
export type Snapshot = LegacySnapshot & { contentV2?: Content };
export type ExtendedSnapshot = LegacySnapshot & { contentV2: Content };
export type SyncState = { id: 'connection'; account: string; revision: number; base: Snapshot };
type Collections = LegacySnapshot & Required<Pick<Backup, typeof contentTables[number]>>;
export type Table = keyof Collections;
type Row = Collections[Table][number];
export type Resolution = 'device' | 'cloud';
export type DeferralChoices = Partial<Record<string, Resolution>>;
type DeferralConflict = { table: 'deferrals'; id: string; label: string; deviceDate: string; cloudDate: string };
export type Conflict = { table: Table | 'preferences'; id: string; label: string } | DeferralConflict;

const byId = <T extends { id: string }>(a: T, b: T) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export function snapshotOf(backup: Backup): ExtendedSnapshot {
  const legacy = Object.fromEntries(tables.map((table) => [table, [...backup[table]].sort(byId)])) as LegacySnapshot;
  return { ...legacy, contentV2: {
    quickNotes: [...backup.quickNotes ?? []].sort(byId), countdowns: [...backup.countdowns ?? []].sort(byId),
    preferences: preferencesSchema.parse(backup.settings),
  } };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, child]) => [key, canonical(child)]));
  }
  return value;
}

export function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function sameRow(a?: Row, b?: Row) {
  if (!a || !b) return a === b;
  const { createdAt: _aCreated, updatedAt: _aUpdated, ...aContent } = a;
  const { createdAt: _bCreated, updatedAt: _bUpdated, ...bContent } = b;
  return equal(aContent, bContent);
}

function mergeCategoryMove(before: Row | undefined, moved: Row | undefined, edited: Row | undefined): Row | undefined {
  if (!before || !moved || !edited || !('categoryId' in before) || !('categoryId' in moved) || !('categoryId' in edited)) return;
  const fields = ['categoryId', 'categoryName', 'categoryEnglishName', 'categoryColor'] as const;
  const category = (row: Row) => Object.fromEntries(fields.map((field) => [field, Reflect.get(row, field)]));
  const oldCategory = category(before);
  const destination = category(moved);
  if (equal(oldCategory, destination) || !equal(oldCategory, category(edited))) return;
  if (!sameRow(before, { ...moved, ...oldCategory })) return;
  return { ...edited, ...destination, updatedAt: moved.updatedAt > edited.updatedAt ? moved.updatedAt : edited.updatedAt };
}

function mergeRows<K extends Table>(table: K, previousRows: Collections[K] | undefined, localRows: Collections[K],
  remoteRows: Collections[K] | undefined, conflicts: Conflict[], resolution?: Resolution): Collections[K] {
  const index = (rows?: Collections[K]) => new Map<string, Row>(rows?.map((row) => [row.id, row]));
  const previous = index(previousRows);
  const local = index(localRows);
  const remote = index(remoteRows);
  const ids = [...new Set([...previous.keys(), ...local.keys(), ...remote.keys()])].sort();
  return ids.flatMap((id) => {
    const before = previous.get(id);
    const here = local.get(id);
    const there = remote.get(id);
    if (sameRow(here, there)) return there ? [there] : [];
    if (sameRow(before, here)) return there ? [there] : [];
    if (sameRow(before, there)) return here ? [here] : [];

    const combinedMove = mergeCategoryMove(before, here, there) ?? mergeCategoryMove(before, there, here);
    if (combinedMove) return [combinedMove];

    const row = here ?? there;
    const label = row && ('title' in row ? row.title : 'name' in row ? row.name : 'text' in row && typeof row.text === 'string' ? row.text.slice(0, 60) : id);
    conflicts.push({ table, id, label: typeof label === 'string' ? label : id });
    const chosen = resolution === 'cloud' ? there : here;
    return chosen ? [chosen] : [];
  }) as Collections[K];
}

function mergePreferences(base: Preferences | undefined, device: Preferences, cloud: Preferences | undefined,
  conflicts: Conflict[], resolution?: Resolution): Preferences {
  if (!cloud || !base) return cloud ?? device;
  const keys = Object.keys(preferencesSchema.shape) as (keyof Preferences)[];
  const entries = keys.map((key) => {
    const here = device[key];
    const there = cloud[key];
    if (here === there || here === base[key]) return [key, there];
    if (there === base[key]) return [key, here];
    conflicts.push({ table: 'preferences', id: key, label: key });
    return [key, resolution === 'cloud' ? there : here];
  });
  return preferencesSchema.parse(Object.fromEntries(entries));
}

function indexDeferrals<T extends Snapshot>(snapshot: T) {
  const links = new Map(snapshot.deferrals.map((link) => [link.fromRecordId, link]));
  const records = new Map(snapshot.records.map((record) => [record.id, record]));
  const removedTasks = new Set<string>();
  function follow(source: string) {
    const chain = [];
    for (let link = links.get(source); link; link = links.get(link.toRecordId)) chain.push(link);
    return chain;
  }
  return {
    links, records, follow,
    discard(source: string) {
      for (const step of follow(source)) {
        links.delete(step.fromRecordId);
        const record = records.get(step.toRecordId)!;
        records.delete(record.id);
        removedTasks.add(record.taskId);
      }
    },
    remaining(): T {
      return { ...snapshot, deferrals: [...links.values()].sort(byId),
        records: snapshot.records.filter((record) => records.has(record.id)),
        tasks: snapshot.tasks.filter((task) => !removedTasks.has(task.id)),
      };
    },
  };
}

function mergeDeferrals(base: Snapshot | undefined, device: ExtendedSnapshot, cloud: Snapshot, choices: DeferralChoices, conflicts: Conflict[]) {
  const remoteLinks = new Map(cloud.deferrals.map((link) => [link.fromRecordId, link]));
  const forks = device.deferrals.filter((link) => {
    const remote = remoteLinks.get(link.fromRecordId);
    return remote && (remote.id !== link.id || remote.toRecordId !== link.toRecordId);
  });
  if (!forks.length) return { base, device, cloud };

  const previous = base && indexDeferrals(base);
  const local = indexDeferrals(device);
  const remote = indexDeferrals(cloud);
  // Resolve original occurrences before any later occurrences in their postponement chains.
  forks.sort((a, b) => local.records.get(a.fromRecordId)!.date.localeCompare(local.records.get(b.fromRecordId)!.date));
  for (const { fromRecordId: id } of forks) {
    const here = local.links.get(id);
    const there = remote.links.get(id);
    if (!here || !there) continue;
    const shared = previous?.links.get(id);
    if (here.toRecordId === there.toRecordId) {
      local.links.set(id, there);
      if (shared?.toRecordId === there.toRecordId) previous!.links.set(id, there);
      continue;
    }
    let keep = choices[id] ?? 'device';
    if (shared?.toRecordId === here.toRecordId) {
      // This device still has the branch from its last sync. Pull the replacement.
      keep = 'cloud';
    } else {
      conflicts.push({ table: 'deferrals', id, label: local.records.get(id)!.title,
        deviceDate: local.records.get(local.follow(id).at(-1)!.toRecordId)!.date,
        cloudDate: remote.records.get(remote.follow(id).at(-1)!.toRecordId)!.date,
      });
    }
    const destination = keep === 'cloud' ? there.toRecordId : here.toRecordId;
    (keep === 'cloud' ? local : remote).discard(id);
    if (shared && shared.toRecordId !== destination) previous!.discard(id);
  }
  return { base: previous?.remaining(), device: local.remaining(), cloud: remote.remaining() };
}

export function mergeSnapshots(base: Snapshot | undefined, device: ExtendedSnapshot, cloud: Snapshot | undefined, today: string,
  resolution?: Resolution, deferralChoices: DeferralChoices = {}) {
  const conflicts: Conflict[] = [];
  if (cloud) {
    const localTasks = new Set(device.tasks.map((task) => task.id));
    const remoteTasks = new Set(cloud.tasks.map((task) => task.id));
    const deletedSeries = new Set(base?.tasks.filter((task) => task.repeat.kind !== 'once'
      && (!localTasks.has(task.id) || !remoteTasks.has(task.id))).map((task) => task.id));
    if (deletedSeries.size) {
      device = { ...device, ...pruneRepeats(device, deletedSeries) };
      cloud = { ...cloud, ...pruneRepeats(cloud, deletedSeries) };
    }

    // Removing an occurrence wins over a stale completion or postponement of
    // the same occurrence. Ordinary task removal keeps its usual sync rules.
    const exceptions = new Map([...repeatDateExceptions(cloud), ...repeatDateExceptions(device)].map((record) => [record.id, record]));
    if (exceptions.size) {
      device = { ...device, ...pruneRepeats(device, new Set(), exceptions) };
      cloud = { ...cloud, ...pruneRepeats(cloud, new Set(), exceptions) };
    }
  }
  if (device.deferrals.length && cloud?.deferrals.length) {
    ({ base, device, cloud } = mergeDeferrals(base, device, cloud, deferralChoices, conflicts));
  }
  const combined = {} as Record<typeof tables[number], Row[]>;
  for (const table of tables) {
    combined[table] = mergeRows(table, base?.[table], device[table], cloud?.[table], conflicts, resolution);
  }
  const snapshot: ExtendedSnapshot = { ...combined as LegacySnapshot, contentV2: {
    quickNotes: mergeRows('quickNotes', base?.contentV2?.quickNotes, device.contentV2.quickNotes, cloud?.contentV2?.quickNotes, conflicts, resolution),
    countdowns: mergeRows('countdowns', base?.contentV2?.countdowns, device.contentV2.countdowns, cloud?.contentV2?.countdowns, conflicts, resolution),
    preferences: mergePreferences(base?.contentV2?.preferences, device.contentV2.preferences, cloud?.contentV2?.preferences, conflicts, resolution),
  } };
  snapshot.templates = snapshot.templates.filter((item) => !isLegacyTemplate(item));
  // An offline edit can still refer to a folder another device removed.
  const folders = new Set(snapshot.categories.map((category) => category.id));
  folders.add(uncategorized.id);
  snapshot.tasks = snapshot.tasks.map((item) => folders.has(item.categoryId) ? item : { ...item, categoryId: uncategorized.id });
  snapshot.templates = snapshot.templates.map((item) => folders.has(item.categoryId) ? item : { ...item, categoryId: uncategorized.id });
  snapshot.records = snapshot.records.map((record) =>
    !folders.has(record.categoryId) && record.date >= today && !['removed', 'deferred'].includes(record.status)
      ? { ...record, ...categoryFields(uncategorized) } : record);
  // Resolve overlapping legacy slots without blocking sync or dropping tasks.
  const byDay = new Map<string, Backup['records']>();
  for (const record of snapshot.records) {
    if (record.topOrder == null) continue;
    const group = byDay.get(record.date) ?? [];
    group.push(record);
    byDay.set(record.date, group);
  }
  const legacyRanks = new Map<string, 1 | 2 | 3 | undefined>();
  for (const group of byDay.values()) {
    if (new Set(group.map((record) => record.topOrder)).size !== group.length) {
      group.sort((a, b) => a.topOrder! - b.topOrder! || (a.id < b.id ? -1 : 1));
      const slots = [1, 2, 3] as const;
      group.forEach((record, index) => legacyRanks.set(record.id, slots[index]));
    }
  }
  if (legacyRanks.size) snapshot.records = snapshot.records.map((record) =>
    legacyRanks.has(record.id) ? { ...record, topOrder: legacyRanks.get(record.id) } : record);
  return { snapshot, conflicts };
}

export function backupWithSnapshot(backup: Backup, snapshot: Snapshot): Backup {
  if (!snapshot || typeof snapshot !== 'object' || tables.some((table) => !Array.isArray(snapshot[table]))) {
    throw new Error('INVALID_BACKUP');
  }
  const content = Object.fromEntries(tables.map((table) => [table, snapshot[table]]));
  if (!Object.hasOwn(snapshot, 'contentV2')) return validateBackup({ ...backup, ...content });
  const newer = snapshot.contentV2;
  if (!newer || !Array.isArray(newer.quickNotes) || !Array.isArray(newer.countdowns) || !preferencesSchema.safeParse(newer.preferences).success) {
    throw new Error('INVALID_BACKUP');
  }
  return validateBackup({ ...backup, ...content, quickNotes: newer.quickNotes, countdowns: newer.countdowns,
    settings: { ...backup.settings, ...preferencesSchema.parse(newer.preferences) } });
}

export function checkedCloudSnapshot(device: Backup, snapshot: Snapshot): Snapshot {
  const { contentV2, ...legacy } = snapshotOf(backupWithSnapshot(device, snapshot));
  return Object.hasOwn(snapshot, 'contentV2') ? { ...legacy, contentV2 } : legacy;
}
