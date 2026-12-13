import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, CircleCheck, FolderPlus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { QuickNotes } from '../components/QuickNotes';
import { CategoryEditor } from '../components/CategoryEditor';
import { uncategorized } from '../database/categories';
import { db } from '../database/db';
import { moveToCategory, repeatOccurrencesOn } from '../database/tasks';
import type { Category, Settings, TaskRecord } from '../database/schema';
import { addDays, formatDay, isDay } from '../utils/dates';
import { progress, validTask } from '../utils/progress';
import { EmptyTasks, TaskGroup, TaskRow, withPending, type TaskActions } from '../components/TaskList';
import { Counts, ProgressBar } from '../components/visuals';

export function Today({ today, date, setDate, categories, settings, actions, onAdd, reconcile }: {
  today: string; date: string; setDate: (date: string) => void; categories: Category[]; settings: Settings;
  actions: TaskActions; onAdd: () => void; reconcile: (records: TaskRecord[]) => void;
}) {
  const { t, language } = actions;
  const [addingCategory, setAddingCategory] = useState(false);
  const [filter, setFilter] = useState<'all' | 'completed' | 'open'>('all');
  const [sort, setSort] = useState('category');
  useEffect(() => { setFilter('all'); }, [date]);
  const selected = useLiveQuery(() => db.transaction('r', [db.records, db.deferrals, db.tasks, db.categories], async () => {
    const records = await db.records.where('date').equals(date).toArray();
    const [links, repeats] = await Promise.all([
      db.deferrals.where('fromRecordId').anyOf(records.filter((record) => record.status === 'deferred').map((record) => record.id)).toArray(),
      repeatOccurrencesOn(date, records),
    ]);
    const destinations = await db.records.bulkGet(links.map((link) => link.toRecordId));
    return { date, records, repeats, deferred: new Map(links.map((link, index) => [link.fromRecordId, destinations[index]?.date])) };
  }), [date]);
  const data = selected?.date === date ? selected : undefined;
  useEffect(() => { if (data) reconcile(data.records); }, [data, reconcile]);
  const records = withPending(data ? [...data.records, ...data.repeats] : [], actions.pending);
  const unsavedIds = new Set(data?.repeats.map((record) => record.id));
  const groups = new Map([uncategorized, ...categories].map((category) => [category.id, category]));
  for (const record of records) {
    if (!groups.has(record.categoryId)) groups.set(record.categoryId, {
      ...uncategorized, id: record.categoryId, name: record.categoryName, englishName: record.categoryEnglishName,
      color: record.categoryColor, archived: true,
    });
  }
  const removed = records.filter((record) => record.status === 'removed');
  const isToday = date === today;
  const totals = progress(records);
  const active = records.filter((record) => record.status !== 'removed' && (
    filter === 'all' || (filter === 'completed' && record.status === 'completed') || (filter === 'open' && validTask(record) && record.status !== 'completed')
  ));
  const rank = { high: 0, medium: 1, low: 2 };
  active.sort((a, b) => {
    if (settings.completedLast && (a.status === 'completed') !== (b.status === 'completed')) return a.status === 'completed' ? 1 : -1;
    if (sort === 'priority') return rank[a.priority] - rank[b.priority] || a.order - b.order;
    if (sort === 'time') return (a.dueDate ?? a.date).localeCompare(b.dueDate ?? b.date) || (a.dueTime ?? '24:00').localeCompare(b.dueTime ?? '24:00') || a.order - b.order;
    return a.order - b.order || a.id.localeCompare(b.id);
  });
  const updated = new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: settings.zone });
  const detailFor = (record: TaskRecord) => {
    const destination = data?.deferred.get(record.id);
    if ((date >= today && !destination && record.status !== 'removed') || unsavedIds.has(record.id)) return undefined;
    return <div className="task-meta history-detail">
      {date < today || record.status === 'removed' ? <span>{t('修改于', 'Updated')} {updated.format(new Date(record.updatedAt))}</span> : null}
      {destination && <button className="text-button" onClick={() => setDate(destination)}><CalendarClock size={14} />{t('延期至', 'Moved to')} {destination}</button>}
    </div>;
  };
  return <div className="page">
    <header className="page-intro">
      <div><p className="page-date"><CalendarDays size={16} />{formatDay(date, language, { month: 'long', day: 'numeric', weekday: 'long', year: 'numeric' })}</p>
        <h1>{isToday ? t('今日任务', 'Today') : t('日期任务', 'Tasks by date')}</h1></div>
      <div className="intro-actions">
        <button className="secondary" onClick={() => setAddingCategory(true)}><FolderPlus size={17} />{t('添加分类', 'Add category')}</button>
        <button className="primary" onClick={onAdd}><Plus size={19} />{t('添加任务', 'Add task')}</button>
      </div>
    </header>
    <section className="card today-progress">
      <div className="history-controls">
        <button className="icon-button" aria-label={t('前一天', 'Previous day')} onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={20} /></button>
        <input aria-label={t('选择日期', 'Choose date')} type="date" value={date} onChange={(event) => isDay(event.target.value) && setDate(event.target.value)} />
        <button className="icon-button" aria-label={t('后一天', 'Next day')} onClick={() => setDate(addDays(date, 1))}><ChevronRight size={20} /></button>
        <button className="text-button" disabled={isToday} onClick={() => setDate(today)}>{t('回到今天', 'Back to today')}</button>
      </div>
      <div className="today-progress-top"><h2>{isToday ? t('今日进度', 'Today’s progress') : t('当日进度', 'Selected date progress')}</h2>
        <strong>{totals.percent == null ? '—' : `${totals.percent}%`}</strong></div>
      <ProgressBar percent={totals.percent} label={isToday ? t('今日完成率', 'Today’s completion rate') : t('所选日期完成率', 'Selected date completion rate')} />
      <Counts values={totals} t={t} />
      {totals.percent === 100 && <span className="completion" role="status"><CircleCheck size={17} />All tasks completed.</span>}
    </section>
    <QuickNotes t={t} today={today} perform={actions.perform} />
    <section className="card task-panel">
      <div className="task-toolbar">
        <div className="segmented" aria-label={t('显示任务', 'Show tasks')}>
          {([['all', '全部', 'All'], ['completed', '已完成', 'Completed'], ['open', '未完成', 'Open']] as const).map(([key, zh, en]) =>
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{t(zh, en)}</button>)}
        </div>
        <select aria-label={t('排序方式', 'Sort tasks')} value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="category">{t('按分类', 'By category')}</option><option value="manual">{t('手动顺序', 'Manual order')}</option>
          <option value="priority">{t('按优先级', 'By priority')}</option><option value="time">{t('按截止时间', 'By due time')}</option>
        </select>
      </div>
      {!data ? <p className="section-note">{t('正在读取…', 'Loading…')}</p> : !active.length && <EmptyTasks t={t} onAdd={filter === 'all' ? onAdd : undefined} />}
      {data && (sort === 'category' ? [...groups.values()].map((category) => {
        const group = active.filter((record) => record.categoryId === category.id);
        if (category.archived && !group.length) return null;
        return <TaskGroup key={category.id} category={category} records={group} actions={actions} today={today}
          expanded={group.length > 0} detailFor={detailFor}
          onDropTask={category.archived ? undefined : (id, folderId) => void actions.perform(() => moveToCategory(id, folderId, date))} />;
      }) : <ul className="task-list">{active.map((record, index) =>
        <TaskRow key={record.id} record={record} actions={actions} today={today}
          previous={sort === 'manual' ? active[index - 1]?.id : undefined} next={sort === 'manual' ? active[index + 1]?.id : undefined} detail={detailFor(record)} />)}</ul>)}
      {filter === 'all' && removed.length > 0 && <details className="removed-tasks">
        <summary>{t('已移除任务', 'Removed tasks')} ({removed.length})</summary>
        <ul className="task-list">{removed.map((record) => <TaskRow key={record.id} record={record} actions={actions} today={today} detail={detailFor(record)} />)}</ul>
      </details>}
      {addingCategory && <CategoryEditor t={t} close={() => setAddingCategory(false)} />}
    </section>
  </div>;
}
