import { db, newId, timestamp } from '../database/db';
import { exportBackup } from '../database/backup';
import { localDay } from '../utils/dates';
import type { Backup } from '../database/schema';
import type { Change } from './delta';
import { readSyncBinding } from './routine';
import { backupWithSnapshot, checkedCloudSnapshot, contentTables, equal, mergeSnapshots, snapshotOf, tables,
  type DeferralChoices, type ExtendedSnapshot, type Resolution, type Snapshot, type SyncState } from './merge';

type Cloud = { revision: number; snapshot: Snapshot };
export interface SyncTransport {
  account: string;
  read(known?: Cloud): Promise<Cloud | undefined>;
  write(revision: number, snapshot: ExtendedSnapshot, previous?: Snapshot): Promise<number | null>;
  probe?(revision: number): Promise<{ revision: number; changes: Change[]; delta: boolean } | undefined>;
  writeChanges?(revision: number, changes: Change[]): Promise<number | null>;
}
export type SyncPlan = {
  device: Backup;
  binding?: SyncState;
  cloud?: Cloud;
  account: string;
};

export async function prepareSync(transport: SyncTransport): Promise<SyncPlan> {
  const { device, binding } = await db.transaction('r', db.tables, async () => ({
    device: await exportBackup(), binding: await readSyncBinding(),
  }));
  if (binding && binding.account !== transport.account) throw new Error('SYNC_ACCOUNT');
  const remote = await transport.read(binding?.base.contentV2 && { revision: binding.revision, snapshot: binding.base });
  if (binding && (!remote || remote.revision < binding.revision)) throw new Error('SYNC_CLOUD_MISSING');
  const cloud = remote && {
    revision: remote.revision,
    snapshot: checkedCloudSnapshot(device, remote.snapshot),
  };
  if (binding?.base.contentV2 && !cloud?.snapshot.contentV2) throw new Error('SYNC_CLOUD_MISSING');
  return { device, binding, cloud, account: transport.account };
}

export function reviewSync(plan: SyncPlan, resolution?: Resolution, deferralChoices?: DeferralChoices) {
  const today = localDay(plan.device.settings.zone, new Date(plan.device.exportedAt));
  const review = mergeSnapshots(plan.binding?.base, snapshotOf(plan.device), plan.cloud?.snapshot, today, resolution, deferralChoices);
  return { ...review, needsResolution: review.conflicts.some((item) => 'deviceDate' in item ? !deferralChoices?.[item.id] : !resolution) };
}

export const needsContentConsent = (plan: SyncPlan) => !plan.binding?.base.contentV2;

export async function applySync(plan: SyncPlan, transport: SyncTransport, resolution?: Resolution, approveContent = false,
  deferralChoices?: DeferralChoices) {
  if (plan.account !== transport.account) throw new Error('SYNC_ACCOUNT');
  if (needsContentConsent(plan) && !approveContent) throw new Error('SYNC_CONSENT');
  const { snapshot, needsResolution } = reviewSync(plan, resolution, deferralChoices);
  if (needsResolution) throw new Error('SYNC_CONFLICT');
  backupWithSnapshot(plan.device, snapshot);

  const original = snapshotOf(plan.device);
  const checkBinding = async () => {
    const binding = await readSyncBinding();
    if (!equal(binding, plan.binding)) throw new Error('SYNC_RETRY');
  };
  const currentRemote = await transport.read(plan.cloud);
  if ((currentRemote?.revision ?? 0) !== (plan.cloud?.revision ?? 0)) throw new Error('SYNC_RETRY');
  await db.transaction('r', db.tables, async () => {
    await checkBinding();
    if (!equal(snapshotOf(await exportBackup()), original)) throw new Error('SYNC_RETRY');
  });
  const revision = plan.cloud && equal(snapshot, plan.cloud.snapshot)
    ? plan.cloud.revision : await transport.write(plan.cloud?.revision ?? 0, snapshot, plan.cloud?.snapshot);
  if (revision == null) throw new Error('SYNC_RETRY');

  return db.transaction('rw', db.tables, async () => {
    await checkBinding();
    const local = await exportBackup();
    const current = snapshotOf(local);
    // Rebase edits made during the request onto the acknowledged revision; a
    // deletion during upload must remain a deletion on the next sync.
    const today = localDay(local.settings.zone, new Date(local.exportedAt));
    const next = equal(current, original) ? snapshot : mergeSnapshots(original, current, snapshot, today, 'device').snapshot;
    backupWithSnapshot(local, next);
    for (const table of [...tables, ...contentTables]) {
      const before = table === 'quickNotes' || table === 'countdowns' ? current.contentV2[table] : current[table];
      const after = table === 'quickNotes' || table === 'countdowns' ? next.contentV2[table] : next[table];
      if (equal(before, after)) continue;
      const keep = new Set(after.map((row) => row.id));
      const prior = new Map(before.map((row) => [row.id, row]));
      await db.table(table).bulkDelete(before.filter((row) => !keep.has(row.id)).map((row) => row.id));
      await db.table(table).bulkPut(after.filter((row) => !equal(row, prior.get(row.id))));
    }
    if (!equal(current.contentV2.preferences, next.contentV2.preferences)) {
      await db.settings.put({ ...local.settings, ...next.contentV2.preferences, updatedAt: timestamp() });
    }
    const pending = !equal(next, snapshot);
    await db.syncState.put({ id: 'connection', account: plan.account, revision, base: snapshot });
    await db.syncLocal.put({ id: 'head', kind: 'head', account: plan.account, revision, anchorRevision: revision, epoch: newId() });
    if (pending) await db.syncLocal.put({ id: 'dirty', kind: 'dirty' });
    return { revision, pending };
  });
}
