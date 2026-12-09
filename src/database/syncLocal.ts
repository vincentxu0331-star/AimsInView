import Dexie, { type DBCore, type DBCoreTransaction } from 'dexie';
import type { TaskRecord } from './schema';

export type SyncHead = {
  id: 'head';
  kind: 'head';
  account: string;
  revision: number;
  anchorRevision: number;
  epoch: string;
};

export type RecordChange = { id: `dirty:${string}`; kind: 'dirty'; before: TaskRecord };
export type RecordBaseline = { id: `base:${string}`; kind: 'base'; record: TaskRecord };
export type SyncLocal = SyncHead | RecordChange | RecordBaseline | { id: 'dirty'; kind: 'dirty' };

const tracked = new Set(['categories', 'tasks', 'records', 'days', 'deferrals', 'templates', 'quickNotes', 'countdowns', 'settings', 'syncState']);
const listedChanges = new WeakSet<DBCoreTransaction>();

// This operation accounts for its record changes in the same transaction.
export async function trackRecordChanges<T>(action: () => Promise<T>): Promise<T> {
  const transaction = Dexie.currentTransaction!.idbtrans;
  listedChanges.add(transaction);
  try {
    return await action();
  } finally {
    listedChanges.delete(transaction);
  }
}

export const syncTracking = {
  stack: 'dbcore' as const,
  name: 'personal-growth-sync-tracking',
  create(core: DBCore): DBCore {
    return {
      ...core,
      transaction(stores, mode, options) {
        const needsTracking = mode === 'readwrite' && stores.some((name) => tracked.has(name))
          && core.schema.tables.some(({ name }) => name === 'syncLocal');
        return core.transaction(needsTracking && !stores.includes('syncLocal') ? [...stores, 'syncLocal'] : stores, mode, options);
      },
      table(name) {
        const table = core.table(name);
        if (!tracked.has(name)) return table;
        return {
          ...table,
          mutate(request) {
            return table.mutate(request).then((result) => {
              const transaction = request.trans as IDBTransaction;
              if (!transaction.objectStoreNames.contains('syncLocal') || (name === 'records' && listedChanges.has(transaction))) {
                return result;
              }
              const local = core.table('syncLocal');
              const recorded = name === 'syncState'
                ? local.mutate({ type: 'deleteRange', trans: request.trans, range: { type: 3, lower: undefined, upper: undefined } })
                : local.mutate({ type: 'put', trans: request.trans, values: [{ id: 'dirty', kind: 'dirty' }] });
              return recorded.then((marker) => {
                if (marker.numFailures) {
                  request.trans.abort();
                  throw marker.failures[0];
                }
                return result;
              });
            });
          },
        };
      },
    };
  },
};
