import { db } from '../database/db';
import { recordSchema, type TaskRecord } from '../database/schema';
import { trackRecordChanges, type RecordChange, type SyncHead } from '../database/syncLocal';
import { equal, type SyncState } from './merge';
import type { SyncTransport } from './engine';

export async function readSyncHead() {
  const head = await db.syncLocal.get('head');
  return head?.kind === 'head' ? head : undefined;
}

export async function readSyncBinding(): Promise<SyncState | undefined> {
  const binding = await db.syncState.get('connection');
  const head = await readSyncHead();
  if (!binding || !head || binding.account !== head.account || binding.revision !== head.anchorRevision
    || !binding.base.contentV2 || binding.revision === head.revision) return binding;
  const records = new Map(binding.base.records.map((record) => [record.id, record]));
  for (const entry of await db.syncLocal.where('kind').equals('base').toArray()) {
    if (entry.kind === 'base') records.set(entry.record.id, entry.record);
  }
  return { ...binding, revision: head.revision, base: { ...binding.base, records: [...records.values()]
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) } };
}

const dirtyRows = () => db.syncLocal.where('kind').equals('dirty');

function completionEdit(before: TaskRecord, next: TaskRecord) {
  const { status: oldStatus, completedAt: _oldCompleted, updatedAt: _oldUpdated, ...oldFields } = before;
  const { status, completedAt: _completed, updatedAt: _updated, ...fields } = next;
  return (oldStatus === 'pending' || oldStatus === 'completed') && (status === 'pending' || status === 'completed')
    && equal(oldFields, fields);
}

async function stillAttached(head: SyncHead) {
  const current = await readSyncHead();
  if (!current || current.epoch !== head.epoch || current.revision !== head.revision) throw new Error('SYNC_RETRY');
}

async function acknowledgeRecord(head: SyncHead, revision: number, record: TaskRecord) {
  await db.syncLocal.put({ id: `base:${record.id}`, kind: 'base', record });
  await db.syncLocal.put({ ...head, revision });
}

export async function routineSync(transport: SyncTransport) {
  if (!transport.probe || !transport.writeChanges) return;
  const state = await db.transaction('r', [db.syncLocal, db.records], async () => {
    const head = await readSyncHead();
    if (!head || head.account !== transport.account) return;
    const dirty = await dirtyRows().limit(2).toArray();
    if (!dirty.length) return { head };
    const entry = dirty[0];
    if (dirty.length === 1 && 'before' in entry) {
      const current = await db.records.get(entry.before.id);
      const parsed = recordSchema.safeParse(current);
      if (current && parsed.success && completionEdit(entry.before, parsed.data)) {
        return { head, entry, current, value: parsed.data };
      }
    }
  });
  if (!state) return;
  const { head } = state;
  const remote = await transport.probe(head.revision);
  if (!remote || remote.revision < head.revision) return;

  if ('entry' in state && state.entry && state.current && state.value) {
    if (!remote.delta || remote.revision !== head.revision || remote.changes.length) return;
    const { entry, current, value } = state;
    const identical = entry.before.status === value.status && entry.before.completedAt === value.completedAt;
    await db.transaction('r', [db.syncLocal, db.records], async () => {
      await stillAttached(head);
      const [pending, latest] = await Promise.all([dirtyRows().limit(2).toArray(), db.records.get(value.id)]);
      if (pending.length !== 1 || !equal(pending[0], entry) || !equal(latest, current)) throw new Error('SYNC_RETRY');
    });
    const revision = identical ? head.revision : await transport.writeChanges(head.revision, [{ collection: 'records', id: value.id, value }]);
    if (revision === null) throw new Error('SYNC_RETRY');

    return db.transaction('rw', [db.syncLocal, db.records], async () => {
      await stillAttached(head);
      const acknowledged = identical ? entry.before : value;
      const latest = await db.records.get(value.id);
      if (equal(latest, current)) {
        if (!equal(latest, acknowledged)) await trackRecordChanges(() => db.records.put(acknowledged));
        await db.syncLocal.delete(entry.id);
      } else {
        // Retain edits made in another tab while the upload was in progress.
        const pending = await db.syncLocal.get(entry.id);
        if (pending && 'before' in pending) {
          await db.syncLocal.put({ ...pending, before: acknowledged } satisfies RecordChange);
        }
      }
      if (!identical) await acknowledgeRecord(head, revision, value);
      return { revision, pending: (await dirtyRows().count()) > 0 };
    });
  }

  if (remote.revision === head.revision && !remote.changes.length) {
    return db.transaction('r', db.syncLocal, async () => {
      await stillAttached(head);
      return { revision: head.revision, pending: (await dirtyRows().count()) > 0 };
    });
  }
  const [incoming] = remote.changes;
  if (!remote.delta || remote.revision <= head.revision || remote.changes.length !== 1 || incoming.collection !== 'records') return;
  const parsed = recordSchema.safeParse(incoming.value);
  if (!parsed.success || parsed.data.id !== incoming.id) return;
  const value = parsed.data;
  return db.transaction('rw', [db.syncLocal, db.records], async () => {
    await stillAttached(head);
    if (await dirtyRows().count()) return;
    const before = await db.records.get(value.id);
    if (!before || !completionEdit(before, value)) return;
    await trackRecordChanges(() => db.records.put(value));
    await acknowledgeRecord(head, remote.revision, value);
    return { revision: remote.revision, pending: false };
  });
}
