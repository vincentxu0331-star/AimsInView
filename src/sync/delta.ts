import type { Backup, Preferences } from '../database/schema';
import { contentTables, equal, tables, type ExtendedSnapshot, type Snapshot, type Table } from './merge';

const collections = [...tables, ...contentTables];
type Value = Backup[Table] extends infer R ? NonNullable<R> extends readonly (infer E)[] ? E : never : never;
export type Change =
  | { collection: Table; id: string; value: Value | null }
  | { collection: 'preferences'; id: keyof Preferences; value: Preferences[keyof Preferences] };

function rows(snapshot: Snapshot | undefined, table: Table): readonly Value[] {
  if (!snapshot) return [];
  if (table === 'quickNotes' || table === 'countdowns') return snapshot.contentV2?.[table] ?? [];
  return snapshot[table];
}

export function changesSince(before: Snapshot | undefined, next: ExtendedSnapshot): Change[] {
  const changes: Change[] = [];
  for (const collection of collections) {
    const previous = new Map(rows(before, collection).map((row) => [row.id, row]));
    for (const row of rows(next, collection)) {
      if (!equal(previous.get(row.id), row)) changes.push({ collection, id: row.id, value: row });
      previous.delete(row.id);
    }
    for (const id of previous.keys()) changes.push({ collection, id, value: null });
  }
  for (const id of Object.keys(next.contentV2.preferences) as (keyof Preferences)[]) {
    const value = next.contentV2.preferences[id];
    if (before?.contentV2?.preferences[id] !== value) changes.push({ collection: 'preferences', id, value });
  }
  return changes;
}

export function rebuildSnapshot(base: Snapshot | undefined, changes: readonly Change[], hasContent = true): Snapshot {
  const index = new Map(collections.map((table) => [table, new Map(rows(base, table).map((row) => [row.id, row]))]));
  const preferences = { ...base?.contentV2?.preferences };
  for (const change of changes) {
    if (change.collection === 'preferences') Object.assign(preferences, { [change.id]: change.value });
    else if (change.value === null) index.get(change.collection)?.delete(change.id);
    else index.get(change.collection)?.set(change.id, change.value);
  }
  const values = (table: Table) => [...index.get(table)!.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  // The existing cloud snapshot validator checks the reconstructed rows and their relationships.
  const legacy = Object.fromEntries(tables.map((table) => [table, values(table)]));
  return (hasContent ? { ...legacy, contentV2: { quickNotes: values('quickNotes'), countdowns: values('countdowns'), preferences } } : legacy) as Snapshot;
}

const uploadPageBytes = 256 * 1024;
export function uploadPages(changes: Change[]): Change[][] {
  const encoder = new TextEncoder();
  const pages: Change[][] = [[]];
  let bytes = 2;
  for (const change of changes) {
    const size = encoder.encode(JSON.stringify(change)).length + 1;
    if (bytes + size > uploadPageBytes) { pages.push([]); bytes = 2; }
    pages[pages.length - 1].push(change);
    bytes += size;
  }
  return pages;
}

export async function requestKey(revision: number, changes: Change[]) {
  const bytes = new TextEncoder().encode(JSON.stringify([revision, changes]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
