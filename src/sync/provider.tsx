import { createClient, type Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { exportBackup } from '../database/backup';
import { applySync, needsContentConsent, prepareSync, reviewSync, type SyncPlan, type SyncTransport } from './engine';
import { equal, snapshotOf, type DeferralChoices, type Resolution } from './merge';
import { cloudTransport } from './transport';
import { readSyncHead, routineSync } from './routine';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const cloud = url && key?.startsWith('sb_publishable_') ? createClient(url, key) : undefined;

function transportFor(session: Session): SyncTransport {
  // Bind both API calls to the session that prepared the device changes.
  const client = createClient(url, key, { accessToken: async () => session.access_token });
  return cloudTransport(client, session.user.id);
}

type SyncUI = {
  session: Session | null;
  connected: boolean;
  upgradeRequired: boolean;
  offline: boolean;
  status: SyncStatus;
  busy: boolean;
  plan?: SyncPlan;
  error: string;
  lastSync?: Date;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  preview(): Promise<void>;
  syncNow(): Promise<void>;
  confirm(resolution?: Resolution, deferralChoices?: DeferralChoices): Promise<void>;
  cancel(): void;
};
export type SyncStatus = 'local' | 'disabled' | 'offline' | 'offline-local' | 'offline-pending' | 'working' | 'pending' | 'synced' | 'checking' | 'conflict' | 'review' | 'upgrade' | 'error';
const SyncContext = createContext<SyncUI | undefined>(undefined);
export const useSync = () => useContext(SyncContext);

export function SyncProvider({ children }: { children: ReactNode }) {
  return cloud ? <ConnectedSync>{children}</ConnectedSync> : children;
}

function ConnectedSync({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [plan, setPlan] = useState<SyncPlan>();
  const [paused, setPaused] = useState<'conflict' | 'review'>();
  const [offline, setOffline] = useState(!navigator.onLine);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [acknowledged, setAcknowledged] = useState<{ account: string; revision: number; pending: boolean; at: Date }>();
  const running = useRef(false);
  const account = session?.user.id;
  const device = useLiveQuery(() => db.transaction('r', db.tables, async () => {
    const head = account ? await readSyncHead() : undefined;
    if (head) return { account, binding: { ...head, hasContent: true },
      dirty: head.account === account && (await db.syncLocal.where('kind').equals('dirty').count()) > 0 };
    const stored = account ? await db.syncState.get('connection') : undefined;
    const binding = stored && { account: stored.account, revision: stored.revision, hasContent: Boolean(stored.base.contentV2) };
    const dirty = stored?.base.contentV2 && stored.account === account ? !equal(snapshotOf(await exportBackup()), stored.base) : false;
    return { account, binding, dirty };
  }), [account]);
  const binding = device?.account === account ? device?.binding : undefined;
  const connected = Boolean(account && binding?.account === account);
  const upgradeRequired = connected && !binding?.hasContent;
  const recent = acknowledged?.account === account ? acknowledged : undefined;
  const dirty = Boolean(connected && (device?.dirty || (recent?.pending && binding && binding.revision <= recent.revision)));
  const planNeedsChoice = useMemo(() => Boolean(plan && reviewSync(plan).conflicts.length), [plan]);

  useEffect(() => {
    const { data } = cloud!.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setPlan(undefined);
        setAcknowledged(undefined);
        setPaused(undefined);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error && /^SYNC_|^INVALID_BACKUP$/.test(reason.message) ? reason.message : 'SYNC_NETWORK');
    } finally {
      setBusy(false);
      running.current = false;
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (!session || !connected || plan || !navigator.onLine) return;
    await run(async () => {
      const transport = transportFor(session);
      const routine = import.meta.env.VITE_DISABLE_ROUTINE_SYNC === '1' ? undefined : await routineSync(transport);
      if (routine) {
        setAcknowledged({ ...routine, account: transport.account, at: new Date() });
        setPaused(undefined);
        return;
      }
      const next = await prepareSync(transport);
      // A local restore/reset may remove the consent while another tab is open.
      if (!next.binding) return;
      if (needsContentConsent(next) || reviewSync(next).conflicts.length) {
        setPlan(next);
        return;
      }
      const result = await applySync(next, transport);
      setAcknowledged({ ...result, account: next.account, at: new Date() });
      setPaused(undefined);
    });
  }, [session, connected, plan, run]);

  useEffect(() => {
    if (!connected || plan || paused) return;
    const sync = () => { if (!document.hidden) void syncNow(); };
    const interval = window.setInterval(() => void sync(), 20_000);
    window.addEventListener('online', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [connected, plan, paused, syncNow]);

  const lastSync = recent?.revision === binding?.revision ? recent?.at : undefined;
  let status: SyncStatus;
  if (offline) status = !connected ? 'offline-local' : dirty ? 'offline-pending' : 'offline';
  else if (busy) status = connected ? 'working' : session ? 'disabled' : 'local';
  else if (error && error !== 'SYNC_RETRY') status = 'error';
  else if (planNeedsChoice || (!plan && paused === 'conflict')) status = 'conflict';
  else if (upgradeRequired) status = 'upgrade';
  else if (!connected) status = session ? 'disabled' : 'local';
  else if (plan || paused) status = 'review';
  else if (dirty || error === 'SYNC_RETRY') status = 'pending';
  else status = lastSync ? 'synced' : 'checking';

  const value: SyncUI = {
    session, connected, upgradeRequired, offline, status, busy, plan, error, lastSync, syncNow,
    signIn: (email, password) => run(async () => {
      const { error } = await cloud!.auth.signInWithPassword({ email, password });
      if (error) throw new Error('SYNC_LOGIN');
    }),
    signOut: () => run(async () => {
      const { error } = await cloud!.auth.signOut({ scope: 'local' });
      if (error) throw error;
    }),
    preview: () => run(async () => {
      if (session) setPlan(await prepareSync(transportFor(session)));
    }),
    confirm: (resolution, deferralChoices) => run(async () => {
      if (!session || !plan) return;
      try {
        const result = await applySync(plan, transportFor(session), resolution, true, deferralChoices);
        setPlan(undefined);
        setAcknowledged({ ...result, account: plan.account, at: new Date() });
        setPaused(undefined);
      } catch (reason) {
        if (reason instanceof Error && reason.message === 'SYNC_RETRY') {
          setPlan(await prepareSync(transportFor(session)));
        }
        throw reason;
      }
    }),
    cancel: () => { setPlan(undefined); setPaused(planNeedsChoice ? 'conflict' : 'review'); },
  };
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
