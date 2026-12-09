import type { SupabaseClient } from '@supabase/supabase-js';
import { changesSince, rebuildSnapshot, requestKey, uploadPages, type Change } from './delta';
import type { Snapshot } from './merge';
import type { SyncTransport } from './engine';

type DeltaPage = { mode: 'delta'; revision: number; reset: boolean; hasContent: boolean; next: string | null; changes: Change[] };
type LegacyMode = { mode: 'legacy' };

export function cloudTransport(client: SupabaseClient, account: string): SyncTransport {
  let mode: 'legacy' | 'delta' | undefined;
  async function legacyRead(known?: { revision: number; snapshot: Snapshot }) {
    if (known) {
      const { data, error } = await client.from('personal_growth_sync').select('revision').eq('owner_id', account).maybeSingle();
      if (error) throw error;
      if (!data) return undefined;
      if (data.revision === known.revision) return known;
    }
    const { data, error } = await client.from('personal_growth_sync').select('revision,snapshot').eq('owner_id', account).maybeSingle();
    if (error) throw error;
    return data ? { revision: data.revision, snapshot: data.snapshot as Snapshot } : undefined;
  }

  async function deltaPage(since: number, through: number | null, after: string | null): Promise<DeltaPage | LegacyMode> {
    const { data, error } = await client.rpc('pull_personal_growth_delta', {
      expected_owner: account, since_revision: since, through_revision: through, after_event: after,
    });
    if (error?.code === 'PGRST202') return { mode: 'legacy' };
    if (error?.code === 'PGV03') throw new Error('SYNC_RETRY');
    if (error) throw error;
    return data;
  }

  async function writeChanges(revision: number, changes: Change[]) {
    const pages = uploadPages(changes);
    const key = await requestKey(revision, changes);
    for (const [page, entries] of pages.entries()) {
      const { data, error } = await client.rpc('push_personal_growth_delta', {
        expected_owner: account, expected_revision: revision, request_key: key,
        page_index: page, page_total: pages.length, entries,
      });
      if (error?.code === 'PGV03') throw new Error('SYNC_RETRY');
      if (error) throw error;
      if (data?.conflict) return null;
      if (typeof data?.revision === 'number') return data.revision;
    }
    throw new Error('SYNC_RETRY');
  }

  return {
    account,
    async probe(revision) {
      const page = await deltaPage(revision, null, null);
      if (page.mode === 'legacy') {
        const { data, error } = await client.from('personal_growth_sync').select('revision').eq('owner_id', account).maybeSingle();
        if (error) throw error;
        if (data?.revision === revision) return { revision, changes: [], delta: false };
      } else if (Number.isSafeInteger(page.revision) && !page.reset && page.hasContent && page.next === null && Array.isArray(page.changes)) {
        return { revision: page.revision, changes: page.changes, delta: true };
      }
    },
    writeChanges,
    async read(known) {
      if (mode === 'legacy') return legacyRead(known);
      const since = known?.revision ?? 0;
      const first = await deltaPage(since, null, null);
      if (first.mode === 'legacy') {
        if (mode === 'delta') throw new Error('SYNC_RETRY');
        mode = 'legacy';
        return legacyRead(known);
      }
      mode = 'delta';
      if (first.revision === 0) return undefined;
      if (known?.revision === first.revision && !first.reset) return known;
      const changes = first.changes.slice();
      let cursor = first.next;
      while (cursor !== null) {
        const page = await deltaPage(since, first.revision, cursor);
        if (page.mode !== 'delta' || page.revision !== first.revision || page.reset !== first.reset ||
          page.hasContent !== first.hasContent || page.next === cursor) throw new Error('SYNC_RETRY');
        changes.push(...page.changes);
        cursor = page.next;
      }
      return { revision: first.revision, snapshot: rebuildSnapshot(first.reset ? undefined : known?.snapshot, changes, first.hasContent) };
    },
    async write(revision, snapshot, previous) {
      if (mode !== 'delta') {
        const { data, error } = await client.rpc('save_personal_growth_sync_v2', {
          expected_owner: account, expected_revision: revision, next_snapshot: snapshot,
        });
        if (error?.code === 'PGRST202') throw new Error('SYNC_SERVER_UPGRADE');
        if (error?.code === 'PGV03') throw new Error('SYNC_RETRY');
        if (error) throw error;
        return data;
      }
      return writeChanges(revision, changesSince(previous, snapshot));
    },
  };
}
