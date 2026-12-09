import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesColumnIncreasing, CircleCheck, Flame, Layers3, Sun } from 'lucide-react';
import { uncategorized } from '../database/categories';
import type { Category, Settings, TaskRecord } from '../database/schema';
import { formatDay, weekStart } from '../utils/dates';
import { averageRate, progress, streak } from '../utils/progress';
import { categoryStyle, Counts, ProgressRing } from '../components/visuals';
import { CategoryProgress, type TaskActions } from '../components/TaskList';

import { QuickNotes } from '../components/QuickNotes';
import { Countdowns } from '../components/Countdowns';
import { TaskActivity } from '../components/TaskActivity';

type Props = {
  settings: Settings; today: string; categories: Category[]; records: TaskRecord[];
  completedDates: string[]; actions: Pick<TaskActions, 't' | 'language' | 'perform'>; goToday: () => void; openHistory: () => void;
};

export function Dashboard({ settings, today, categories, records, completedDates, actions, goToday, openHistory }: Props) {
  const { t, language } = actions;
  const daily = records.filter((record) => record.date === today && record.status !== 'removed');
  const totals = progress(daily);
  const groups = new Map<string, TaskRecord[]>();
  for (const record of records) {
    const group = groups.get(record.date) ?? [];
    group.push(record);
    groups.set(record.date, group);
  }
  const start = weekStart(today, settings.weekStartsOn);
  const thisWeek = [...groups].filter(([date]) => date >= start && date <= today).map(([, group]) => group);
  const average = averageRate(thisWeek);
  const done = thisWeek.reduce((sum, group) => sum + progress(group).completed, 0);
  const currentStreak = streak(completedDates, today);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: settings.zone }).format(new Date()));
  const greeting = hour < 11 ? t('早上好', 'Good morning') : hour < 18 ? t('下午好', 'Good afternoon') : t('晚上好', 'Good evening');

  return <div className="page dashboard">
    <header className="page-intro">
      <div>
        <p className="page-date"><CalendarDays size={16} />{formatDay(today, language, { month: 'long', day: 'numeric', weekday: 'long', year: 'numeric' })}</p>
        <h1>{greeting}<span className="greeting-period">{language === 'zh' ? '。' : '.'}</span></h1>
        <p className="intro-note">{t('从今天真正重要的事开始。', 'Start with what matters today.')}</p>
      </div>
    </header>

    <div className="dashboard-grid">
      <section className="card week-card">
        <div className="card-heading"><span className="section-icon"><ChartNoAxesColumnIncreasing size={19} /></span><h2>{t('任务完成热力图', 'Task completion heatmap')}</h2>
          <button className="icon-button history-link" onClick={openHistory} aria-label={t('查看历史记录', 'View history')}><ArrowUpRight size={19} /></button>
        </div>
        <TaskActivity today={today} startsOn={settings.weekStartsOn} groups={groups} language={language} t={t} />
        <dl className="week-stats">
          <div><dt><ArrowDownRight size={15} />{t('本周平均完成率', 'Weekly average')}</dt><dd>{average == null ? '—' : `${average}%`}</dd></div>
          <div><dt><CircleCheck size={15} />{t('本周完成任务', 'Completed this week')}</dt><dd>{done}</dd></div>
          <div><dt><Flame size={15} />{t('当前连续打卡', 'Current streak')}</dt><dd>{currentStreak} <small>{t('天', 'days')}</small></dd></div>
        </dl>
      </section>

      <section className="card hero-card">
        <div className="card-heading"><span className="section-icon hero-icon"><Sun size={19} /></span><h2>{t('今日进度', 'Today’s progress')}</h2></div>
        <div className="hero-main">
          <ProgressRing percent={totals.percent} t={t} />
          <Counts values={totals} t={t} />
        </div>
        <div className="hero-footer">
          {totals.percent === 100 && <span className="completion" role="status"><CircleCheck size={17} />All tasks completed.</span>}
          <button className="text-button" onClick={goToday}>{t('查看今日任务', 'View today’s tasks')}<ArrowRight size={17} /></button>
        </div>
      </section>

      <QuickNotes t={t} perform={actions.perform} />
      <Countdowns zone={settings.zone} t={t} perform={actions.perform} />

      <section className="card category-card">
        <div className="card-heading"><span className="section-icon"><Layers3 size={18} /></span><h2>{t('分类进度', 'Category progress')}</h2></div>
        {[uncategorized, ...categories].filter((category) => !category.archived || daily.some((record) => record.categoryId === category.id)).map((category) =>
          <div key={category.id} className="category-row category-row-content category-summary" style={categoryStyle(category.color)}>
            <CategoryProgress category={category} totals={progress(daily.filter((record) => record.categoryId === category.id))} language={language} />
          </div>)}
      </section>
    </div>
  </div>;
}
