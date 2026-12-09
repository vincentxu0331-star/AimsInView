import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { db } from '../database/db';
import type { TaskRecord } from '../database/schema';
import { statusNames } from '../i18n';
import { formatDay } from '../utils/dates';
import { categoryStyle } from '../components/visuals';
import { EmptyTasks, TaskDeadline, type TaskActions } from '../components/TaskList';

export function LongTerm({ today, actions, openDay }: {
  today: string; actions: TaskActions; openDay: (date: string) => void;
}) {
  const { t, language, time } = actions;
  const result = useLiveQuery(async () => ({ today, records: await db.records.where('date').aboveOrEqual(today)
    .filter((record) => record.status !== 'removed' && record.status !== 'deferred').toArray() }), [today]);
  const groups = new Map<string, TaskRecord[]>();
  if (result?.today === today) for (const record of result.records) {
    const group = groups.get(record.date) ?? [];
    group.push(record);
    groups.set(record.date, group);
  }

  return <div className="page">
    <header className="page-intro"><div>
      <h1>{t('长期任务', 'Long-term tasks')}</h1>
      <p className="intro-note">{t('按安排日期查看今天及之后的任务。', 'See tasks scheduled for today and later.')}</p>
    </div></header>
    <section className="card task-panel long-term-list">
      {result?.today !== today ? <p className="section-note">{t('正在读取…', 'Loading…')}</p> : !groups.size && <EmptyTasks t={t} />}
      {[...groups].map(([date, records]) => <section className="long-term-day" key={date}>
        <h2><button className="text-button" onClick={() => openDay(date)}>
          <CalendarDays size={16} aria-hidden="true" />
          <time dateTime={date}>{formatDay(date, language, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</time>
          <ArrowRight size={16} aria-hidden="true" />
        </button></h2>
        <ul className="task-list">{records.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map((record) =>
          <li className="long-term-task" key={record.id}>
            <strong>{record.title}</strong>
            <div className="task-meta">
              <span><i className="category-dot" style={categoryStyle(record.categoryColor)} />{language === 'zh' ? record.categoryName : record.categoryEnglishName}</span>
              <span>{t(...statusNames[record.status])}</span>
              <TaskDeadline record={record} today={today} time={time} t={t} showEmpty />
            </div>
          </li>)}</ul>
      </section>)}
      <p className="history-note">{t('尚未生成的重复任务会在安排日期到来并打开应用时出现。', 'New occurrences of repeating tasks appear when the app is open on their scheduled date.')}</p>
    </section>
  </div>;
}
