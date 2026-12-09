import 'fake-indexeddb/auto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { exportBackup } from '../src/database/backup';
import { resetData } from '../src/database/db';
import { saveTask, saveTemplate, postpone } from '../src/database/tasks';
import { convertQuickNote, saveQuickNote } from '../src/database/quickNotes';
import { changesSince, rebuildSnapshot, requestKey, uploadPages, type Change } from '../src/sync/delta';
import { checkedCloudSnapshot, snapshotOf, type ExtendedSnapshot } from '../src/sync/merge';

const owner = 'a0000000-0000-4000-8000-000000000001';
const other = 'a0000000-0000-4000-8000-000000000002';
const date = '2026-12-06';

it('migrates all collections, pins paged reads, rejects stale writers and reconstructs rollback', async () => {
  await resetData();
  const fields = { title: 'Synthetic task', description: '', notes: '', categoryId: 'execution', priority: 'medium' as const };
  const id = await saveTask({ ...fields, date, repeat: { kind: 'once' }, editSeries: false }, date);
  await postpone(id + '@' + date, '2026-12-07', date);
  await saveTemplate({ ...fields, title: 'Synthetic template' });
  await saveQuickNote('linked', 'Synthetic linked note');
  await convertQuickNote('linked', date);
  const backup = await exportBackup();
  const initial = snapshotOf(backup);
  const stamp = backup.exportedAt;
  initial.contentV2.countdowns.push({ id: 'deadline', title: 'Synthetic deadline', startsAt: stamp,
    endsAt: '2099-01-01T00:00:00.000Z', createdAt: stamp, updatedAt: stamp });
  initial.contentV2.quickNotes.push(...Array.from({ length: 510 }, (_, i) => ({
    id: `entry-${i}`, text: `Synthetic note ${i}`, createdAt: stamp, updatedAt: stamp,
  })));
  const snapshot = checkedCloudSnapshot(backup, JSON.parse(JSON.stringify(initial))) as ExtendedSnapshot;

  const pg = new PGlite();
  try {
    await pg.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      grant usage on schema auth to anon, authenticated;
      insert into auth.users values ('${owner}'), ('${other}');
    `);
    for (const name of ['202612060001_personal_sync', '202612060002_content_sync', '202612060003_incremental_sync']) {
      await pg.exec(await readFile(`supabase/migrations/${name}.sql`, 'utf8'));
    }
    async function invoke<T>(fn: string, args: unknown[]) {
      const query = `select public.${fn}(${args.map((_arg, i) => '$' + (i + 1)).join(',')}) as result`;
      return (await pg.query<{ result: T }>(query, args)).rows[0].result;
    }
    async function authenticate(id: string) {
      await pg.exec('reset role; set role authenticated');
      await pg.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    }
    const legacy = (revision: number, body = snapshot) => invoke('save_personal_growth_sync_v2', [owner, revision, JSON.stringify(body)]);
    const pull = (since: number, through: number | null = null, cursor: string | null = null) =>
      invoke<{ revision: number; reset: boolean; changes: Change[]; next: string | null }>('pull_personal_growth_delta', [owner, since, through, cursor]);
    const push = (initial: number, key: string, index: number, count: number, entries: Change[]) =>
      invoke('push_personal_growth_delta', [owner, initial, key, index, count, JSON.stringify(entries)]);

    await authenticate(owner);
    await expect(invoke('activate_personal_growth_delta', [owner, 0])).rejects.toThrow();
    expect(await legacy(0)).toBe(1);
    await pg.exec('reset role');
    await expect(invoke('activate_personal_growth_delta', [owner, 0])).rejects.toThrow();
    expect(await invoke('activate_personal_growth_delta', [owner, 1])).toBe(2);
    await authenticate(owner);
    expect((await pg.query('select * from public.personal_growth_sync')).rows).toEqual([]);
    await expect(legacy(1)).rejects.toMatchObject({ code: 'PGV03' });
    await expect(invoke('save_personal_growth_sync', [owner, 1, '{}'])).rejects.toMatchObject({ code: 'PGV03' });
    await expect(pg.query('select * from public.personal_growth_delta_event')).rejects.toThrow();

    const first = await pull(1);
    expect(first).toMatchObject({ revision: 2, reset: true });
    expect(first.changes).toHaveLength(250);
    expect(first.next).not.toBeNull();

    const updated = structuredClone(snapshot);
    updated.contentV2.quickNotes = updated.contentV2.quickNotes.filter((note) => note.id !== 'entry-200');
    updated.contentV2.countdowns = [];
    updated.contentV2.preferences.theme = 'dark';
    updated.records.find((row) => row.status === 'pending')!.priority = 'high';
    const changes = changesSince(snapshot, updated);
    expect(changes.map(({ collection }) => collection)).toEqual(['records', 'quickNotes', 'countdowns', 'preferences']);
    const key = await requestKey(2, changes);
    expect(await push(2, key, 1, 2, changes.slice(2))).toEqual({ staged: true });
    expect(await push(2, key, 1, 2, changes.slice(2))).toEqual({ staged: true });
    expect((await pull(2)).changes).toEqual([]);
    expect(await push(2, key, 0, 2, changes.slice(0, 2))).toEqual({ revision: 3 });
    expect(await push(2, key, 1, 2, changes.slice(2))).toEqual({ revision: 3 });
    await expect(push(2, key, 1, 2, [])).rejects.toThrow();
    expect(await push(2, 'a'.repeat(64), 0, 1, changes)).toEqual({ conflict: true });

    const baseline = first.changes.slice();
    let cursor = first.next;
    while (cursor !== null) {
      const next = await pull(1, 2, cursor);
      expect(next.revision).toBe(2);
      baseline.push(...next.changes);
      cursor = next.next;
    }
    expect(checkedCloudSnapshot(backup, rebuildSnapshot(undefined, baseline))).toEqual(snapshot);
    expect(checkedCloudSnapshot(backup, rebuildSnapshot(snapshot, (await pull(2)).changes))).toEqual(updated);
    expect((await pull(3)).changes).toEqual([]);

    const revision4 = [{ collection: 'preferences', id: 'sound', value: true }] satisfies Change[];
    const revision5 = [{ collection: 'preferences', id: 'animation', value: false }] satisfies Change[];
    const concurrent = await Promise.all([push(3, 'b'.repeat(64), 0, 1, revision4), push(3, 'c'.repeat(64), 0, 1, revision5)]);
    expect(concurrent).toContainEqual({ revision: 4 });
    expect(concurrent).toContainEqual({ conflict: true });
    const latest = rebuildSnapshot(updated, (await pull(3)).changes) as ExtendedSnapshot;

    await authenticate(other);
    await expect(pull(0)).rejects.toMatchObject({ code: '42501' });
    await expect(push(4, 'd'.repeat(64), 0, 1, revision4)).rejects.toMatchObject({ code: '42501' });
    await pg.exec('reset role; set role anon');
    await expect(pull(0)).rejects.toThrow();
    await pg.exec('reset role');
    await expect(invoke('rollback_personal_growth_delta', [owner, 3])).rejects.toThrow();
    expect(await invoke('rollback_personal_growth_delta', [owner, 4])).toBe(5);
    await authenticate(owner);
    const rolledBack = (await pg.query<{ revision: number; snapshot: ExtendedSnapshot }>('select revision,snapshot from public.personal_growth_sync')).rows[0];
    expect(rolledBack.revision).toBe(5);
    expect(checkedCloudSnapshot(backup, rolledBack.snapshot)).toEqual(latest);
    expect(await pull(0)).toEqual({ mode: 'legacy' });
    await expect(push(4, 'e'.repeat(64), 0, 1, revision4)).rejects.toMatchObject({ code: 'PGV03' });
    expect(await legacy(4, latest)).toBeNull();
    expect(await legacy(5, latest)).toBe(6);

    await authenticate(other);
    const { contentV2, ...onlyLegacy } = snapshot;
    expect(await invoke('save_personal_growth_sync', [other, 0, JSON.stringify(onlyLegacy)])).toBe(1);
    await pg.exec('reset role');
    expect(await invoke('activate_personal_growth_delta', [other, 1])).toBe(2);
    expect(await invoke('personal_growth_snapshot_from_delta', [other])).toEqual(onlyLegacy);
    await authenticate(other);
    expect(await invoke('pull_personal_growth_delta', [other, 0, null, null])).toMatchObject({ revision: 2, hasContent: false });
    const upgrade = { ...onlyLegacy, contentV2: { ...contentV2, quickNotes: [], countdowns: [] } };
    const upgradeChanges = changesSince(onlyLegacy, upgrade);
    const sendUpgrade = (entries: Change[]) => invoke('push_personal_growth_delta', [other, 2, 'f'.repeat(64), 0, 1, JSON.stringify(entries)]);
    await expect(sendUpgrade(upgradeChanges.slice(1))).rejects.toThrow();
    expect(await sendUpgrade(upgradeChanges)).toEqual({ revision: 3 });
    expect(await invoke('pull_personal_growth_delta', [other, 2, null, null])).toMatchObject({ revision: 3, hasContent: true });
  } finally {
    await pg.close();
  }
}, 25_000);

it('bounds upload pages by UTF-8 size and keeps request identifiers stable on retry', async () => {
  const changes: Change[] = Array.from({ length: 100 }, (_, i) => ({ collection: 'quickNotes', id: String(i),
    value: { id: String(i), text: '字'.repeat(4000), createdAt: '', updatedAt: '' } }));
  const pages = uploadPages(changes);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages.flat()).toEqual(changes);
  for (const page of pages) expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(256 * 1024);
  expect(await requestKey(1, changes)).toBe(await requestKey(1, structuredClone(changes)));
  expect(await requestKey(1, changes)).not.toBe(await requestKey(2, changes));
});
