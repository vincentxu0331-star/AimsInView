import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarCheck, CalendarRange, Check, CircleAlert, Columns2, HardDrive, LayoutGrid, Settings2, WifiOff, X } from 'lucide-react';
import { Component, lazy, Suspense, useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { db, initialise } from './database/db';
import { categoryFields, uncategorized } from './database/categories';
import { pages, type Page, type Settings, type Task, type TaskRecord, type Template } from './database/schema';
import { changeStatus, generateDay } from './database/tasks';
import { pageNames, translate } from './i18n';
import { Dashboard } from './pages/Dashboard';
import { Today } from './pages/Today';
import { LongTerm } from './pages/LongTerm';
import { TaskEditor } from './components/TaskEditor';
import { TaskActionsDialog } from './components/TaskActions';
import { useTaskOperation, withPending, type TaskActions } from './components/TaskList';
import { Brand } from './components/visuals';
import { addDays, daysBetween, isDay, localClock } from './utils/dates';
import { activityStart } from './utils/activity';
import { streak } from './utils/progress';
import { useSync } from './sync/provider';
import { syncStatusText } from './sync/status';

const SettingsPage = lazy(() => import('./pages/Settings').then((module) => ({ default: module.SettingsPage })));
const navIcons = { dashboard: LayoutGrid, today: CalendarCheck, 'long-term': CalendarRange, settings: Settings2 };
type Overlay =
  | { kind: 'new'; date: string; template?: Template }
  | { kind: 'edit' | 'actions'; record: TaskRecord; previous?: string; next?: string }
  | { kind: 'series'; task: Task };

function routeFromHash(): { page: Page; date?: string; focusSync?: number } | undefined {
  const [path, query] = location.hash.slice(1).split('?');
  const [segment, pathDate] = path.split('/');
  if (segment === 'history' || segment === 'today') {
    const legacyDate = segment === 'history' ? new URLSearchParams(location.search).get('date') : null;
    const date = new URLSearchParams(query).get('date') ?? pathDate ?? legacyDate ?? '';
    return { page: 'today', date: isDay(date) ? date : undefined };
  }
  if (segment === 'settings' && new URLSearchParams(query).get('section') === 'sync') return { page: 'settings', focusSync: 1 };
  const page = pages.find((candidate) => candidate === segment);
  return page ? { page } : undefined;
}

export function App() {
  const [boot, setBoot] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => { void initialise().then(() => setBoot('ready'), () => setBoot('error')); }, []);
  if (boot === 'error') return <StorageError />;
  return boot === 'ready' ? <Preferences /> : <div className="boot"><Brand /><p>AimsInView</p></div>;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('AimsInView could not render the local workspace.', error.name, error.message);
  }
  render() { return this.state.failed ? <StorageError /> : this.props.children; }
}

function StorageError() {
  return <main className="boot"><Brand /><h1>无法读取本地数据 · Local storage unavailable</h1>
    <p>请确认浏览器允许网站存储，然后重试。<br />Allow site storage in your browser and try again.</p>
    <button className="primary" onClick={() => location.reload()}>重试 · Retry</button>
  </main>;
}

function Preferences() {
  const settings = useLiveQuery(() => db.settings.get('preferences'));
  return settings ? <Workspace settings={settings} /> : <div className="boot"><Brand /></div>;
}

let audioContext: AudioContext | undefined;
function prepareSound(enabled: boolean) {
  if (!enabled) return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') void audioContext.resume().catch(() => undefined);
  } catch { /* Sound is optional on devices that block web audio. */ }
}

function completeSound(enabled: boolean) {
  if (!enabled || !audioContext || audioContext.state !== 'running') return;
  const time = audioContext.currentTime;
  const oscillator = audioContext.createOscillator();
  const volume = audioContext.createGain();
  oscillator.frequency.value = 700;
  volume.gain.setValueAtTime(0.06, time);
  volume.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
  oscillator.connect(volume).connect(audioContext.destination);
  oscillator.start(time);
  oscillator.stop(time + 0.16);
}

function Workspace({ settings }: { settings: Settings }) {
  const t = translate(settings.language);
  const sync = useSync();
  const [route, setRoute] = useState(routeFromHash);
  const [clock, setClock] = useState(() => localClock(settings.zone));
  const [pending, setPending] = useState(new Map<string, boolean>());
  const [overlay, setOverlay] = useState<Overlay>();
  const [generation, setGeneration] = useState(0);
  const [dayError, setDayError] = useState('');
  const [offline, setOffline] = useState(!navigator.onLine);
  const [savedFlash, setSavedFlash] = useState(false);
  const { perform, notice, setNotice, working } = useTaskOperation(t);
  const current = route?.page ?? (settings.home === 'history' ? 'today' : settings.home);
  const { day: today, time } = clock.zone === settings.zone ? clock : localClock(settings.zone);
  const taskDate = route?.date ?? today;
  const recordStart = current === 'dashboard' ? activityStart(today, settings.weekStartsOn) : addDays(today, -6);

  useEffect(() => {
    const update = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    document.documentElement.lang = settings.language === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.dataset.theme = settings.theme;
    document.title = `${t(...pageNames[current])} · AimsInView`;
  }, [settings.language, settings.theme, current, t]);
  useEffect(() => {
    const update = () => {
      const next = localClock(settings.zone);
      setClock((previous) => previous.zone === next.zone && previous.day === next.day && previous.time === next.time ? previous : next);
    };
    const interval = window.setInterval(update, 10_000);
    window.addEventListener('focus', update);
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', update);
      window.removeEventListener('pageshow', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [settings.zone]);
  useEffect(() => {
    let cancelled = false;
    setDayError('');
    void generateDay(today).catch(() => { if (!cancelled) setDayError(today); });
    return () => { cancelled = true; };
  }, [today, generation]);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timeout = window.setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timeout);
  }, [notice, setNotice]);
  useEffect(() => {
    if (!savedFlash) return;
    const timeout = window.setTimeout(() => setSavedFlash(false), 2200);
    return () => clearTimeout(timeout);
  }, [savedFlash]);

  const data = useLiveQuery(() => db.transaction('r', [db.categories, db.templates, db.records], async () => {
    const [categories, templates, records] = await Promise.all([
      db.categories.orderBy('order').toArray(), db.templates.toArray(),
      db.records.where('date').between(recordStart, today, true, true).toArray(),
    ]);
    const olderCompletedDates: string[] = [];
    const recentCompletedDates = new Set(records.filter((record) => record.status === 'completed').map((record) => record.date));
    const reachesStart = recentCompletedDates.has(recordStart) && streak([...recentCompletedDates], today) >= daysBetween(recordStart, today);
    if (current === 'dashboard' && reachesStart) {
      let date = addDays(recordStart, -1);
      while (await db.records.where('[status+date]').equals(['completed', date]).count()) {
        olderCompletedDates.push(date);
        date = addDays(date, -1);
      }
    }
    return { categories, templates, records, olderCompletedDates, today, recordStart };
  }), [today, recordStart, current === 'dashboard']);

  const recordId = overlay && 'record' in overlay ? overlay.record.taskId : undefined;
  const loadedDefinition = useLiveQuery(() => recordId ? db.tasks.get(recordId) : undefined, [recordId]);
  const definition = loadedDefinition?.id === recordId ? loadedDefinition : undefined;
  const reconcile = useCallback((records: TaskRecord[]) => {
    setPending((previous) => {
      if (!previous.size) return previous;
      const applied = records.filter((record) => previous.get(record.id) === (record.status === 'completed')).map((record) => record.id);
      if (!applied.length) return previous;
      const remaining = new Map(previous);
      applied.forEach((id) => remaining.delete(id));
      return remaining;
    });
  }, []);
  useEffect(() => { if (data) reconcile(data.records); }, [data, reconcile]);
  const categories = data?.categories ?? [];
  const templates = data?.templates ?? [];
  const records = data?.today === today ? withPending(data.records, pending).map((record) =>
    record.date === today && record.categoryId !== uncategorized.id && !categories.some((category) => category.id === record.categoryId)
      ? { ...record, ...categoryFields(uncategorized) } : record) : [];
  const completedDates = [
    ...(data?.today === today ? data.olderCompletedDates : []),
    ...records.filter((record) => record.status === 'completed').map((record) => record.date),
  ];
  const navigate = (next: Page, date?: string) => {
    setRoute({ page: next, date });
    location.hash = date ? `${next}?date=${date}` : next;
    if (current !== next || !date) window.scrollTo(0, 0);
  };
  const openDay = (date: string) => { if (isDay(date)) navigate('today', date === today ? undefined : date); };
  const openSync = () => {
    setRoute({ page: 'settings', focusSync: (route?.focusSync ?? 0) + 1 });
    location.hash = 'settings?section=sync';
  };
  const openNew = () => setOverlay({ kind: 'new', date: taskDate });
  const actions: TaskActions = {
    t, language: settings.language, perform,
    openActions: (record, previous, next) => setOverlay({ kind: 'actions', record, previous, next }),
    pending, time,
    toggle: async (id, checked) => {
      setPending((previous) => new Map(previous).set(id, checked));
      const saved = await perform(() => changeStatus(id, checked ? 'completed' : 'pending'));
      if (saved) {
        if (checked) completeSound(settings.sound);
      } else {
        setPending((previous) => {
          const restored = new Map(previous);
          restored.delete(id);
          return restored;
        });
      }
    },
  };
  const regenerate = () => { setPending(new Map()); setGeneration((value) => value + 1); };
  const close = (saved = false) => { setOverlay(undefined); if (saved) setSavedFlash(true); };

  return <div className="app-shell" data-animate={settings.animation ? 'yes' : 'no'} style={{ '--accent-input': settings.accent } as CSSProperties}
    onPointerDownCapture={() => prepareSound(settings.sound)} onKeyDownCapture={() => prepareSound(settings.sound)}>
    <a className="skip-link" href="#main-content" onClick={(event) => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>{t('跳到主要内容', 'Skip to content')}</a>
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('dashboard')}><Brand />
        <span><strong>AimsInView</strong><small>{t('个人成长管理', 'Personal growth dashboard')}</small></span></button>
      <nav className="nav" aria-label={t('主要导航', 'Main navigation')}>
        {pages.map((item) => {
          const Icon = navIcons[item];
          return <a key={item} href={`#${item}`} aria-current={current === item ? 'page' : undefined}
            onClick={(event) => { event.preventDefault(); navigate(item); }}><Icon size={20} /><span>{t(...pageNames[item])}</span></a>;
        })}
      </nav>
      <div className="sidebar-footer"><span className="local-icon"><HardDrive size={16} /></span><div><strong>{t('本地工作区', 'Local workspace')}</strong><small>{t('数据保存在此设备', 'Data stays on this device')}</small></div></div>
    </aside>
    <div className="workspace">
      <div className="topbar">
        <div className="breadcrumb"><Columns2 size={17} /><span className="breadcrumb-divider" /><span>{t(...pageNames[current])}</span></div>
        <div className="mobile-brand"><Brand /><strong>AimsInView</strong></div>
        {sync ? <a className="save-indicator sync-indicator" href="#settings?section=sync" onClick={(event) => { event.preventDefault(); openSync(); }}>
          <span role="status">
            {sync.offline ? <WifiOff size={15} aria-hidden="true" /> : sync.status === 'synced' && !working ? <Check size={16} aria-hidden="true" /> : null}
            <span>{working ? t('保存中…', 'Saving…') : syncStatusText(sync.status, sync.lastSync, settings, t)}</span>
          </span>
        </a> : <div className="save-indicator" role="status">
          {offline && <span><WifiOff size={15} />{t('离线', 'Offline')}</span>}
          {working ? <span>{t('保存中…', 'Saving…')}</span> :
            <span><Check size={16} />{savedFlash ? t('已保存', 'Saved') : t('本地自动保存', 'Autosave on')}</span>}
        </div>}
      </div>
      <main id="main-content" tabIndex={-1}>
        {dayError === today && <div className="page-error" role="alert"><CircleAlert size={18} />{t('无法生成今日任务。', 'Could not generate today’s tasks.')}
          <button className="text-button" onClick={regenerate}>{t('重试', 'Retry')}</button></div>}
        {(!data || (current === 'dashboard' && data.recordStart !== recordStart)) ? <p className="loading">{t('正在读取本地数据…', 'Loading local data…')}</p> : <>
          {current === 'dashboard' && <Dashboard settings={settings} today={today} categories={categories} records={records}
            completedDates={completedDates} actions={actions} goToday={() => navigate('today')} openHistory={() => openDay(addDays(today, -1))} />}
          {current === 'today' && <Today today={today} date={taskDate} setDate={openDay} categories={categories} settings={settings}
            actions={actions} onAdd={openNew} reconcile={reconcile} />}
          {current === 'long-term' && <LongTerm today={today} actions={actions} openDay={openDay} />}
          {current === 'settings' && <Suspense fallback={<p className="loading">{t('正在打开设置…', 'Opening settings…')}</p>}><SettingsPage settings={settings} categories={categories} templates={templates} t={t} today={today} perform={perform}
            focusSync={route?.focusSync} useTemplate={(template) => { navigate('today'); setOverlay({ kind: 'new', date: today, template }); }} editSeries={(task) => setOverlay({ kind: 'series', task })} regenerate={regenerate} /></Suspense>}
        </>}
      </main>
    </div>
    {notice && <div className={`toast ${notice.error ? 'toast-error' : ''}`} role={notice.error ? 'alert' : 'status'}>
      {notice.error ? <CircleAlert size={18} /> : <Check size={18} />}{notice.text}
      <button className="icon-button" aria-label={t('关闭提示', 'Dismiss message')} onClick={() => setNotice(null)}><X size={17} /></button></div>}
    {overlay && overlay.kind !== 'actions' && (overlay.kind !== 'edit' || definition) && <TaskEditor key={overlay.kind} today={today}
      date={overlay.kind === 'new' ? overlay.date : overlay.kind === 'series' ? today : overlay.record.date}
      categories={categories} language={settings.language} t={t}
      record={overlay.kind === 'edit' ? overlay.record : undefined}
      definition={overlay.kind === 'series' ? overlay.task : definition} seriesOnly={overlay.kind === 'series'}
      template={overlay.kind === 'new' ? overlay.template : undefined}
      close={(saved?: boolean) => close(saved)} />}
    {overlay?.kind === 'actions' && <TaskActionsDialog record={overlay.record} definition={definition} today={today} t={t}
      categories={categories} language={settings.language} previous={overlay.previous} next={overlay.next} close={() => close()} edit={definition ? () => setOverlay({ ...overlay, kind: 'edit' }) : undefined} />}
  </div>;
}
