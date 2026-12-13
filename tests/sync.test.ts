import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, expect, it } from 'vitest';
import { uncategorized } from '../src/database/categories';
import { defaultTemplates } from '../src/database/defaults';
import { db, recordId, resetData } from '../src/database/db';
import { exportBackup, restoreBackup } from '../src/database/backup';
import { changeStatus, deleteCategory, deleteRepeatSeries, moveToCategory, postpone, removeRecord, repeatOccurrencesOn, saveSettings, saveTask, updateSeries, type TaskInput } from '../src/database/tasks';
import { applySync as syncWithConsent, needsContentConsent, prepareSync, reviewSync, type SyncTransport } from '../src/sync/engine';
import type { Resolution, Snapshot } from '../src/sync/merge';
import { rebuildSnapshot, type Change } from '../src/sync/delta';
import { readSyncBinding, routineSync } from '../src/sync/routine';
import { convertQuickNote, deleteQuickNote, editQuickNote, saveQuickNote } from '../src/database/quickNotes';
import { saveCountdown } from '../src/database/countdowns';

const owner = '5a0c6eeb-88db-4b8d-9114-7326de187ba2';
const other = '476be031-b1fb-47cf-aa2f-8fabfb241328';
const date = '2026-12-06';
const input: TaskInput = {
  title: '', description: '', notes: '', categoryId: 'execution', priority: 'medium', date,
  repeat: { kind: 'once' }, editSeries: false,
};

function mockCloud(): SyncTransport {
  let current: { revision: number; snapshot: Snapshot } | undefined;
  return {
    account: owner,
    async read() { return structuredClone(current); },
    async write(revision, snapshot) {
      if (revision !== (current?.revision ?? 0)) return null;
      current = { revision: revision + 1, snapshot: structuredClone(snapshot) };
      return current.revision;
    },
  };
}

beforeEach(() => resetData());

const applySync = (plan: Awaited<ReturnType<typeof prepareSync>>, cloud: SyncTransport, resolution?: Resolution) =>
  syncWithConsent(plan, cloud, resolution, true);

it('checks a clean device and uploads one completed record without reading the full snapshot', async () => {
  const cloud = mockCloud();
  const id = recordId(await saveTask({ ...input, title: 'Quick completion' }, date), date);
  await applySync(await prepareSync(cloud), cloud);
  const original = await cloud.read();
  let writes: Change[][] = [];
  const fast: SyncTransport = {
    ...cloud,
    async read() { throw new Error('Unexpected snapshot read'); },
    async probe(revision) { return { revision, changes: [], delta: true }; },
    async writeChanges(revision, changes) {
      writes.push(changes);
      const next = rebuildSnapshot(original!.snapshot, changes);
      if (!next.contentV2) throw new Error('Missing content');
      // Another edit to the same row is saved before the cloud responds.
      await changeStatus(id, 'pending');
      return cloud.write(revision, { ...next, contentV2: next.contentV2 });
    },
  };
  expect(await routineSync(fast)).toEqual({ revision: 1, pending: false });
  expect(writes).toHaveLength(0);
  await changeStatus(id, 'completed');
  expect(await routineSync(fast)).toEqual({ revision: 2, pending: true });
  expect(writes).toMatchObject([[{ id, collection: 'records', value: { status: 'completed' } }]]);
  expect(await db.records.get(id)).toMatchObject({ status: 'pending' });
  const binding = await db.transaction('r', [db.syncState, db.syncLocal], readSyncBinding);
  expect(binding).toMatchObject({ revision: 2, base: { records: [{ id, status: 'completed' }] } });
  expect((await prepareSync(cloud)).binding?.revision).toBe(2);
});

it('applies a remote completion directly and falls back for structural changes', async () => {
  const cloud = mockCloud();
  const id = recordId(await saveTask({ ...input, title: 'Remote completion' }, date), date);
  await applySync(await prepareSync(cloud), cloud);
  const original = (await db.records.get(id))!;
  const completed = { ...original, status: 'completed' as const, completedAt: original.updatedAt };
  const fast: SyncTransport = {
    ...cloud,
    async read() { throw new Error('Unexpected snapshot read'); },
    async probe() { return { revision: 2, changes: [{ collection: 'records', id, value: completed }], delta: true }; },
    async writeChanges() { throw new Error('Unexpected upload'); },
  };
  expect(await routineSync(fast)).toEqual({ revision: 2, pending: false });
  expect(await db.records.get(id)).toEqual(completed);
  await db.records.update(id, { title: 'Edited task' });
  expect(await routineSync(fast)).toBeUndefined();
  expect(await db.records.get(id)).toMatchObject({ title: 'Edited task' });
});

it('syncs overlapping legacy slots from two devices without losing any task or blocking older clients', async () => {
  const cloud = mockCloud();
  for (const device of ['one', 'two']) {
    await resetData();
    for (const [index, topOrder] of ([1, 2] as const).entries()) {
      const taskId = await saveTask({ ...input, title: `${device}-${topOrder}` }, date);
      const record = (await db.records.where('[taskId+date]').equals([taskId, date]).first())!;
      await db.records.update(record.id, { topOrder, order: index });
      if (topOrder === 1) await changeStatus(record.id, 'completed');
    }
    await applySync(await prepareSync(cloud), cloud);
  }
  const rows = (await cloud.read())!.snapshot.records;
  expect(rows).toHaveLength(4);
  expect(rows.filter(({ status, order }) => status === 'completed' && order === 0)).toHaveLength(2);
  expect(rows.flatMap(({ topOrder }) => topOrder == null ? [] : [topOrder]).sort()).toEqual([1, 2, 3]);
});

it('combines three existing devices on first sync and pulls the full set back to the first device', async () => {
  const cloud = mockCloud();
  await saveTask({ ...input, title: 'Mac record' }, date);
  const first = await prepareSync(cloud);
  expect(await cloud.read()).toBeUndefined();
  await applySync(first, cloud);
  const mac = await exportBackup();
  const binding = await db.syncState.get('connection');

  for (const title of ['iPhone record', 'iPad record']) {
    await resetData();
    await saveTask({ ...input, title }, date);
    const plan = await prepareSync(cloud);
    expect(reviewSync(plan).conflicts).toHaveLength(0);
    await applySync(plan, cloud);
  }

  await restoreBackup(mac);
  await db.syncState.put(binding!);
  await applySync(await prepareSync(cloud), cloud);
  expect((await exportBackup()).records.map((record) => record.title).sort()).toEqual(['Mac record', 'iPad record', 'iPhone record']);
});

it('blocks stale plans and asks for a choice when an offline edit conflicts', async () => {
  const cloud = mockCloud();
  await saveTask({ ...input, title: 'Shared task' }, date);
  await applySync(await prepareSync(cloud), cloud);
  const [record] = await db.records.toArray();
  const original = await exportBackup();
  const connection = await db.syncState.get('connection');
  const stale = await prepareSync(cloud);

  await changeStatus(record.id, 'completed');
  await expect(applySync(stale, cloud)).rejects.toThrow('SYNC_RETRY');
  await applySync(await prepareSync(cloud), cloud);
  await restoreBackup(original);
  await db.syncState.put(connection!);
  await changeStatus(record.id, 'skipped');

  const conflict = await prepareSync(cloud);
  expect(reviewSync(conflict).conflicts).toContainEqual({ table: 'records', id: record.id, label: 'Shared task' });
  await expect(applySync(conflict, cloud)).rejects.toThrow('SYNC_CONFLICT');
  expect((await db.records.get(record.id))?.status).toBe('skipped');
  expect((await cloud.read())?.snapshot.records[0].status).toBe('completed');
  await applySync(conflict, cloud, 'cloud');
  expect((await db.records.get(record.id))?.status).toBe('completed');
});

it('syncs earlier repeat plans and keeps one one-off when two devices stop the same series', async () => {
  const cloud = mockCloud();
  const id = await saveTask({ ...input, title: 'Shared schedule', repeat: { kind: 'daily' } }, date);
  await changeStatus(recordId(id, date), 'completed');
  await applySync(await prepareSync(cloud), cloud);
  const fields = { ...input, title: 'Shared schedule' };
  const from = '2026-12-10';
  const stop = '2026-12-13';
  await updateSeries(id, fields, { kind: 'interval', every: 3 }, date, from);
  await applySync(await prepareSync(cloud), cloud);
  expect((await cloud.read())?.snapshot.tasks[0]).toMatchObject({
    startDate: from, previousSchedules: [{ startDate: date, repeat: { kind: 'daily', until: '2026-12-09' } }],
  });
  const original = await exportBackup();
  const binding = (await readSyncBinding())!;
  await updateSeries(id, fields, { kind: 'once' }, date, stop);
  await applySync(await prepareSync(cloud), cloud);

  await restoreBackup(original);
  await db.syncState.put(binding);
  await updateSeries(id, fields, { kind: 'once' }, date, stop);
  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual([]);
  await applySync(plan, cloud);
  expect(await db.records.where('date').equals(stop).count()).toBe(1);
  expect(await repeatOccurrencesOn('2026-12-08', [])).toMatchObject([{ taskId: id }]);
  expect(await repeatOccurrencesOn('2026-12-16', [])).toEqual([]);
  expect(await db.records.get(recordId(id, date))).toMatchObject({ status: 'completed' });
});

it.each(['completion', 'postponement'] as const)('keeps a repeat date exception when it races an offline %s', async (change) => {
  const cloud = mockCloud();
  const id = await saveTask({ ...input, title: 'Shared daily', repeat: { kind: 'daily' } }, date);
  await applySync(await prepareSync(cloud), cloud);
  const original = await exportBackup();
  const binding = (await readSyncBinding())!;
  const occurrence = recordId(id, '2026-12-07');
  if (change === 'completion') await changeStatus(occurrence, 'completed');
  else await postpone(occurrence, '2026-12-09', date);
  await applySync(await prepareSync(cloud), cloud);

  await restoreBackup(original);
  await db.syncState.put(binding);
  await removeRecord(occurrence, false);
  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual([]);
  await applySync(plan, cloud);
  const result = (await cloud.read())!.snapshot;
  expect(result.records.find((record) => record.id === occurrence)?.status).toBe('removed');
  expect(result.tasks.map((task) => task.id)).toEqual([id]);
  expect(result.deferrals).toHaveLength(0);
});

it('keeps a series deletion across sync with new occurrences and postponements from an offline device', async () => {
  const cloud = mockCloud();
  const id = await saveTask({ ...input, title: 'Reading', repeat: { kind: 'daily' } }, date);
  const unrelated = await saveTask({ ...input, title: 'Reading', repeat: { kind: 'daily' } }, date);
  await applySync(await prepareSync(cloud), cloud);
  const original = await exportBackup();
  const base = (await readSyncBinding())!;
  await changeStatus(recordId(id, date), 'completed');
  await postpone(recordId(id, '2026-12-07'), '2026-12-10', date);
  await changeStatus(recordId(unrelated, date), 'completed');
  await applySync(await prepareSync(cloud), cloud);
  const stale = await exportBackup();
  const staleBinding = (await readSyncBinding())!;

  await restoreBackup(original);
  await db.syncState.put(base);
  await deleteRepeatSeries(recordId(id, date));
  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual([]);
  await applySync(plan, cloud);
  const current = (await cloud.read())!.snapshot;
  expect(current.tasks.map((task) => task.id)).toEqual([unrelated]);
  expect(current.records).toMatchObject([{ taskId: unrelated, status: 'completed' }]);
  expect(current.deferrals).toHaveLength(0);

  await restoreBackup(stale);
  await db.syncState.put(staleBinding);
  await changeStatus(recordId(id, '2026-12-11'), 'completed');
  await applySync(await prepareSync(cloud), cloud);
  expect(await db.tasks.toArray()).toMatchObject([{ id: unrelated }]);
});

it.each(['device', 'cloud'] as const)('keeps the %s postponement and syncs independent edits on both devices', async (keep) => {
  const cloud = mockCloud();
  const cloudDate = '2026-12-08';
  const deviceDate = '2026-12-09';
  const laterDate = '2026-12-10';
  const id = recordId(await saveTask({ ...input, title: 'Shared postponement' }, date), date);
  await applySync(await prepareSync(cloud), cloud);
  const original = await exportBackup();
  const base = (await readSyncBinding())!;

  await postpone(id, cloudDate, date);
  await saveQuickNote('cloud-edit', 'Other edit from the first device');
  await applySync(await prepareSync(cloud), cloud);
  const firstDevice = await exportBackup();
  const firstBinding = (await readSyncBinding())!;

  await restoreBackup(original);
  await db.syncState.put(base);
  await postpone(id, deviceDate, date);
  const firstDestination = (await db.deferrals.toArray())[0].toRecordId;
  await postpone(firstDestination, laterDate, date);
  await saveQuickNote('device-edit', 'Other edit from the second device');

  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual([
    { table: 'deferrals', id, label: 'Shared postponement', deviceDate: laterDate, cloudDate },
  ]);
  await expect(applySync(plan, cloud)).rejects.toThrow('SYNC_CONFLICT');
  expect((await cloud.read())?.revision).toBe(firstBinding.revision);
  expect((await db.deferrals.toArray()).some(({ toRecordId }) => toRecordId === firstDestination)).toBe(true);

  await syncWithConsent(plan, cloud, undefined, true, { [id]: keep });
  const resolved = (await cloud.read())!;
  const expectedDates = keep === 'device' ? [date, deviceDate, laterDate] : [date, cloudDate];
  expect(resolved.snapshot.records.map(({ date }) => date).sort()).toEqual(expectedDates);
  expect(resolved.snapshot.tasks).toHaveLength(expectedDates.length);
  expect(resolved.snapshot.deferrals).toHaveLength(expectedDates.length - 1);
  expect(resolved.snapshot.contentV2?.quickNotes.map(({ id }) => id)).toEqual(['cloud-edit', 'device-edit']);

  await restoreBackup(firstDevice);
  await db.syncState.put(firstBinding);
  const pull = await prepareSync(cloud);
  expect(reviewSync(pull).conflicts).toEqual([]);
  expect(await applySync(pull, cloud)).toEqual({ revision: resolved.revision, pending: false });
  expect(await readSyncBinding()).toMatchObject({ base: resolved.snapshot });
  expect((await db.records.toArray()).map(({ date }) => date).sort()).toEqual(expectedDates);
  expect(await db.quickNotes.count()).toBe(2);
});

it('asks for a date if a local postponement races an upload that includes a remote postponement', async () => {
  const cloud = mockCloud();
  const id = recordId(await saveTask({ ...input, title: 'Postponed during upload' }, date), date);
  const cloudDate = '2026-12-08';
  const deviceDate = '2026-12-09';
  await applySync(await prepareSync(cloud), cloud);
  const original = await exportBackup();
  const base = (await readSyncBinding())!;
  await postpone(id, cloudDate, date);
  await applySync(await prepareSync(cloud), cloud);

  await restoreBackup(original);
  await db.syncState.put(base);
  await saveQuickNote('pending-edit', 'Upload alongside the remote postponement');
  const transport: SyncTransport = {
    ...cloud,
    async write(revision, snapshot) {
      await postpone(id, deviceDate, date);
      return cloud.write(revision, snapshot);
    },
  };
  const uploaded = await applySync(await prepareSync(transport), transport);
  expect(uploaded.pending).toBe(true);
  expect((await db.records.toArray()).map(({ date }) => date).sort()).toEqual([date, deviceDate]);
  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual([
    { table: 'deferrals', id, label: 'Postponed during upload', deviceDate, cloudDate },
  ]);
  await syncWithConsent(plan, cloud, undefined, true, { [id]: 'device' });
  expect((await cloud.read())?.snapshot.records.map(({ date }) => date).sort()).toEqual([date, deviceDate]);
});

it('rejects another account and malformed cloud data before changing device records', async () => {
  const cloud = mockCloud();
  await saveTask({ ...input, title: 'Keep my record' }, date);
  await applySync(await prepareSync(cloud), cloud);
  await expect(prepareSync({ ...cloud, account: other })).rejects.toThrow('SYNC_ACCOUNT');
  await expect(prepareSync({ ...cloud, read: async () => ({ revision: 2, snapshot: {} as Snapshot }) })).rejects.toThrow('INVALID_BACKUP');
  expect((await db.records.toArray()).map((record) => record.title)).toEqual(['Keep my record']);
});

it('enforces owner isolation and revision checks in PostgreSQL', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      grant usage on schema auth to authenticated, anon;
      insert into auth.users values ('${owner}'), ('${other}');
    `);
    await pg.exec(await readFile('supabase/migrations/202612060001_personal_sync.sql', 'utf8'));
    await pg.exec('set role authenticated');
    await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
    const write = (account: string, revision: number, text: string) =>
      pg.query('select public.save_personal_growth_sync($1, $2, $3) as revision', [account, revision, JSON.stringify({ text })]);
    expect((await write(owner, 0, 'first')).rows).toEqual([{ revision: 1 }]);
    expect((await write(owner, 0, 'stale insert')).rows).toEqual([{ revision: null }]);
    expect((await write(owner, 1, 'latest')).rows).toEqual([{ revision: 2 }]);
    expect((await write(owner, 1, 'stale update')).rows).toEqual([{ revision: null }]);
    expect((await pg.query('select snapshot from public.personal_growth_sync')).rows).toEqual([{ snapshot: { text: 'latest' } }]);
    await pg.exec('reset role');
    await pg.exec(await readFile('supabase/migrations/202612060002_content_sync.sql', 'utf8'));
    await pg.exec('set role authenticated');
    const writeV2 = (account: string, revision: number, snapshot: unknown) =>
      pg.query('select public.save_personal_growth_sync_v2($1, $2, $3) as revision', [account, revision, JSON.stringify(snapshot)]);
    const current = () => pg.query('select revision, snapshot from public.personal_growth_sync');
    expect((await current()).rows).toEqual([{ revision: 2, snapshot: { text: 'latest' } }]);
    const contentV2 = { quickNotes: [{ text: 'keep private' }], countdowns: [{ title: 'deadline' }], preferences: { theme: 'dark' } };
    await expect(writeV2(owner, 2, { text: 'no new fields' })).rejects.toThrow();
    expect((await writeV2(owner, 2, { text: 'new', contentV2 })).rows).toEqual([{ revision: 3 }]);
    expect((await write(owner, 2, 'stale legacy')).rows).toEqual([{ revision: null }]);
    expect((await write(owner, 3, 'legacy change')).rows).toEqual([{ revision: 4 }]);
    expect((await current()).rows).toEqual([{ revision: 4, snapshot: { text: 'legacy change', contentV2 } }]);
    expect((await writeV2(owner, 3, { text: 'stale new', contentV2 })).rows).toEqual([{ revision: null }]);
    const removal = { ...contentV2, quickNotes: [], countdowns: [] };
    expect((await writeV2(owner, 4, { text: 'new deletes', contentV2: removal })).rows).toEqual([{ revision: 5 }]);
    expect((await write(owner, 5, 'legacy after deletion')).rows).toEqual([{ revision: 6 }]);
    expect((await current()).rows).toEqual([{ revision: 6, snapshot: { text: 'legacy after deletion', contentV2: removal } }]);
    const concurrent = await Promise.all([write(owner, 6, 'parallel legacy'), writeV2(owner, 6, { text: 'parallel new', contentV2 })]);
    const legacyWon = (concurrent[0].rows[0] as { revision: number | null }).revision === 7;
    expect(concurrent.map(({ rows }) => rows)).toEqual(legacyWon ? [[{ revision: 7 }], [{ revision: null }]]
      : [[{ revision: null }], [{ revision: 7 }]]);
    expect((await current()).rows).toEqual([{ revision: 7, snapshot: legacyWon
      ? { text: 'parallel legacy', contentV2: removal } : { text: 'parallel new', contentV2 } }]);
    await expect(pg.query('update public.personal_growth_sync set revision = 1')).rejects.toThrow();
    await expect(pg.query('select public.write_personal_growth_snapshot($1, 6, $2, false)', [owner, '{"text":"bypass"}'])).rejects.toThrow();
    await pg.query("select set_config('request.jwt.claim.sub', $1, false)", [other]);
    expect((await pg.query('select * from public.personal_growth_sync')).rows).toEqual([]);
    await expect(write(owner, 2, 'forged')).rejects.toThrow();
    await expect(writeV2(owner, 6, { contentV2 })).rejects.toThrow();
    await pg.exec('reset role; set role anon');
    await expect(pg.query('select * from public.personal_growth_sync')).rejects.toThrow();
    await expect(writeV2(owner, 6, { contentV2 })).rejects.toThrow();
  } finally { await pg.close(); }
}, 15_000);

it('syncs moving and deleting folders across three device snapshots while retaining completion', async () => {
  const cloud = mockCloud();
  await saveTask({ ...input, categoryId: uncategorized.id, title: 'Shared task' }, date);
  const [record] = await db.records.toArray();
  await applySync(await prepareSync(cloud), cloud);
  const device = await exportBackup();
  const binding = await db.syncState.get('connection');
  const switchToBaseline = async () => {
    await restoreBackup(device);
    await db.syncState.put(binding!);
  };

  await moveToCategory(record.id, 'technical', date);
  await applySync(await prepareSync(cloud), cloud);
  expect((await cloud.read())?.snapshot.records[0].categoryId).toBe('technical');

  await switchToBaseline();
  await applySync(await prepareSync(cloud), cloud);
  await deleteCategory('technical', date);
  await applySync(await prepareSync(cloud), cloud);

  await switchToBaseline();
  await changeStatus(record.id, 'completed');
  await applySync(await prepareSync(cloud), cloud);
  expect(await db.records.get(record.id)).toMatchObject({ categoryId: uncategorized.id, status: 'completed' });
  await switchToBaseline();
  await applySync(await prepareSync(cloud), cloud);
  expect(await db.categories.get('technical')).toBeUndefined();
  expect(await db.records.get(record.id)).toMatchObject({ categoryId: uncategorized.id, status: 'completed' });
});

it('removes legacy cloud presets while keeping edited templates', async () => {
  const cloud = mockCloud();
  const local = await exportBackup();
  const initial = await prepareSync(cloud);
  const snapshot = reviewSync(initial).snapshot;
  const [first, ...stock] = defaultTemplates(local.exportedAt);
  snapshot.templates = [{ ...first, title: '自定义旧模板' }, ...stock];
  await cloud.write(0, snapshot);
  await applySync(await prepareSync(cloud), cloud);
  expect((await cloud.read())?.snapshot.templates.map((item) => item.title)).toEqual(['自定义旧模板']);
  expect((await db.templates.toArray()).map((item) => item.title)).toEqual(['自定义旧模板']);
});

it('asks legacy devices for consent before uploading full notes, including when a legacy binding knows the current revision', async () => {
  const cloud = mockCloud();
  await saveQuickNote('note-send', '要完成的任务\n完整原文');
  await convertQuickNote('note-send', date);
  const previous = reviewSync(await prepareSync(cloud)).snapshot;
  const { contentV2, ...legacy } = previous;
  const remoteV2 = { ...legacy, contentV2: { ...contentV2, quickNotes: [], preferences: { ...contentV2.preferences, theme: 'dark' as const } } };
  await cloud.write(0, remoteV2);
  await db.syncState.put({ id: 'connection', account: owner, revision: 1, base: legacy });
  const transport = { ...cloud, read: async (known?: Awaited<ReturnType<typeof cloud.read>>) => known ?? cloud.read() };
  const plan = await prepareSync(transport);
  expect(plan.cloud?.snapshot.contentV2).toEqual(remoteV2.contentV2);
  expect(needsContentConsent(plan)).toBe(true);
  await expect(syncWithConsent(plan, transport)).rejects.toThrow('SYNC_CONSENT');
  expect((await cloud.read())?.snapshot.contentV2?.quickNotes).toEqual([]);
  await applySync(plan, transport);
  const snapshot = (await cloud.read())!.snapshot;
  expect(snapshot.contentV2?.quickNotes).toMatchObject([{ text: '要完成的任务\n完整原文', taskId: snapshot.records[0].taskId }]);
  expect((await db.settings.get('preferences'))?.theme).toBe('dark');
  expect(needsContentConsent(await prepareSync(cloud))).toBe(false);
});

it('merges three devices in both directions, preserving preference edits, note links and countdowns', async () => {
  const cloud = mockCloud();
  const saveDevice = async () => ({ backup: await exportBackup(), binding: await db.syncState.get('connection') });
  const switchDevice = async ({ backup, binding }: Awaited<ReturnType<typeof saveDevice>>) => {
    await restoreBackup(backup);
    if (binding) await db.syncState.put(binding);
  };
  const deadline = { title: 'Original deadline', startsAt: '2026-12-05T12:00:00.000Z', endsAt: '2026-12-08T12:00:00.000Z' };
  await saveSettings({ theme: 'dark', language: 'en', zone: 'Asia/Shanghai', weekStartsOn: 0, accent: '#267C68' });
  const id = await saveCountdown(deadline);
  await saveQuickNote('shared-note', 'Convert me\nwith full text');
  await applySync(await prepareSync(cloud), cloud);
  const mac = await saveDevice();

  await resetData();
  await saveSettings({ theme: 'light', zone: 'UTC' });
  await applySync(await prepareSync(cloud), cloud);
  expect(await db.settings.get('preferences')).toMatchObject({ theme: 'dark', language: 'en', zone: 'Asia/Shanghai', weekStartsOn: 0, accent: '#267C68' });
  await saveSettings({ animation: false, home: 'today' });
  await convertQuickNote('shared-note', date);
  await editQuickNote('shared-note', 'Convert me\nnew full text');
  let phone = await saveDevice();

  await resetData();
  await applySync(await prepareSync(cloud), cloud);
  await saveSettings({ sound: true, completedLast: false });
  await saveCountdown({ ...deadline, title: 'Edited on iPad' }, await db.countdowns.get(id));
  await applySync(await prepareSync(cloud), cloud);
  const tablet = await saveDevice();

  await switchDevice(phone);
  await syncWithConsent(await prepareSync(cloud), cloud);
  expect(await db.countdowns.get(id)).toMatchObject({ title: 'Edited on iPad' });
  expect(await db.settings.get('preferences')).toMatchObject({ animation: false, home: 'today', sound: true, completedLast: false });
  const [task] = await db.tasks.toArray();
  expect(await db.quickNotes.get('shared-note')).toMatchObject({ taskId: task.id, text: 'Convert me\nnew full text' });
  phone = await saveDevice();

  for (const device of [mac, tablet]) {
    await switchDevice(device);
    await syncWithConsent(await prepareSync(cloud), cloud);
    expect(await db.quickNotes.get('shared-note')).toMatchObject({ taskId: task.id });
    expect(await db.settings.get('preferences')).toMatchObject({ animation: false, home: 'today', sound: true, completedLast: false });
  }
  await deleteQuickNote('shared-note');
  await db.countdowns.delete(id);
  await syncWithConsent(await prepareSync(cloud), cloud);
  await switchDevice(phone);
  await syncWithConsent(await prepareSync(cloud), cloud);
  expect(await db.quickNotes.count()).toBe(0);
  expect(await db.countdowns.count()).toBe(0);
  expect(await db.tasks.get(task.id)).toBeDefined();
});

it('prompts for a choice when an offline deletion races an edit or the same setting changes', async () => {
  const cloud = mockCloud();
  await saveQuickNote('note', 'Original');
  await applySync(await prepareSync(cloud), cloud);
  const before = await exportBackup();
  const binding = (await db.syncState.get('connection'))!;
  await saveSettings({ theme: 'light', sound: true });
  await editQuickNote('note', 'Remote edit');
  await syncWithConsent(await prepareSync(cloud), cloud);
  await restoreBackup(before);
  await db.syncState.put(binding);
  await saveSettings({ theme: 'dark', language: 'en' });
  await deleteQuickNote('note');
  const plan = await prepareSync(cloud);
  expect(reviewSync(plan).conflicts).toEqual(expect.arrayContaining([
    { table: 'quickNotes', id: 'note', label: 'Remote edit' }, { table: 'preferences', id: 'theme', label: 'theme' },
  ]));
  await expect(syncWithConsent(plan, cloud)).rejects.toThrow('SYNC_CONFLICT');
  await syncWithConsent(plan, cloud, 'device');
  expect(await db.quickNotes.count()).toBe(0);
  expect(await db.settings.get('preferences')).toMatchObject({ theme: 'dark', sound: true, language: 'en' });
});

it('acknowledges an upload before reconciling a new local deletion during the request', async () => {
  const cloud = mockCloud();
  await applySync(await prepareSync(cloud), cloud);
  await saveQuickNote('during-write', 'Delete during upload');
  const delayed = { ...cloud, write: async (...args: Parameters<typeof cloud.write>) => {
    const revision = await cloud.write(...args);
    await deleteQuickNote('during-write');
    return revision;
  } };
  const acknowledged = await syncWithConsent(await prepareSync(delayed), delayed);
  expect(acknowledged.pending).toBe(true);
  expect(await db.quickNotes.count()).toBe(0);
  expect((await cloud.read())?.snapshot.contentV2?.quickNotes).toHaveLength(1);
  const cleared = await syncWithConsent(await prepareSync(cloud), cloud);
  expect(cleared.pending).toBe(false);
  expect((await cloud.read())?.snapshot.contentV2?.quickNotes).toEqual([]);
});
