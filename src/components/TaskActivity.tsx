import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { TaskRecord } from '../database/schema';
import type { Language, Translate } from '../i18n';
import { activityDays, compactActivityWeeks, wideActivityWeeks } from '../utils/activity';
import { addDays, calendarDate } from '../utils/dates';

const compactScreen = '(max-width: 560px)';
const daySteps = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };

export function TaskActivity({ today, startsOn, groups, language, t }: {
  today: string; startsOn: number; groups: ReadonlyMap<string, TaskRecord[]>; language: Language; t: Translate;
}) {
  const [compact, setCompact] = useState(() => window.matchMedia(compactScreen).matches);
  const [selectedDate, setSelectedDate] = useState(today);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const screen = window.matchMedia(compactScreen);
    const update = () => setCompact(screen.matches);
    screen.addEventListener('change', update);
    update();
    return () => screen.removeEventListener('change', update);
  }, []);

  const weeks = compact ? compactActivityWeeks : wideActivityWeeks;
  const days = activityDays(today, startsOn, weeks, groups);
  const selected = days.find(({ date, level }) => date === selectedDate && level !== 'future') ?? days.find(({ date }) => date === today)!;
  const locale = language === 'zh' ? 'zh-CN' : 'en-GB';
  const timeZone = 'UTC';
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short', timeZone });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: compact ? 'narrow' : 'short', timeZone });
  const dayFormat = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', timeZone });
  const months = days.flatMap(({ date }, index) => date <= today && date.endsWith('-01') ? [{ date, column: Math.floor(index / 7) + 1 }] : []);
  if (!months.length || months[0].column > 2) months.unshift({ date: days[0].date, column: 1 });
  const describe = ({ date, percent }: typeof selected) => {
    const formatted = dayFormat.format(calendarDate(date));
    return `${formatted} · ${percent == null ? t('无有效任务', 'No eligible tasks') : t(`完成率 ${percent}%`, `${percent}% complete`)}`;
  };

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, date: string) {
    const step = daySteps[event.key as keyof typeof daySteps];
    if (step === undefined && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const target = event.key === 'Home' ? days[0].date : event.key === 'End' ? today : addDays(date, step);
    grid.current?.querySelector<HTMLButtonElement>(`button[data-date="${target}"]`)?.focus();
  }

  return <>
    <p className="activity-period">{t(`最近 ${weeks} 周`, `Last ${weeks} weeks`)}</p>
    <div className="activity-chart" style={{ '--activity-weeks': weeks } as CSSProperties}>
      <div className="activity-months" aria-hidden="true">{months.map(({ date, column }) =>
        <span key={date} style={{ gridColumn: column }}>{monthFormat.format(calendarDate(date))}</span>)}</div>
      <div className="activity-weekdays" aria-hidden="true">{days.slice(0, 7).map(({ date }) =>
        <span key={date}>{weekday.format(calendarDate(date)).replace(/^周/, '')}</span>)}</div>
      <div className="activity-cells" ref={grid} role="group" aria-label={t('每日完成率，方向键切换日期', 'Daily completion rates, use arrow keys to move between days')}>
        {days.map((day) => {
          if (day.level === 'future') return <span key={day.date} className="activity-cell" data-level="future" aria-hidden="true" />;
          const label = describe(day);
          return <button className="activity-cell" key={day.date} type="button" data-date={day.date} data-level={day.level}
            aria-label={label} title={label} tabIndex={selected.date === day.date ? 0 : -1}
            aria-current={day.date === today ? 'date' : undefined} aria-pressed={selected.date === day.date}
            onFocus={() => setSelectedDate(day.date)} onClick={() => setSelectedDate(day.date)} onKeyDown={(event) => moveFocus(event, day.date)} />;
        })}
      </div>
    </div>
    <div className="activity-footer">
      <p className="activity-date" role="status">{describe(selected)}</p>
      <div className="activity-legend" aria-label={t('完成率图例', 'Completion legend')}>
        <span><i data-level="empty" aria-hidden="true" />{t('无有效任务', 'No eligible tasks')}</span>
        <span><i data-level="zero" aria-hidden="true" />0%</span>
        <span>{['1', '2', '3', '4'].map((level) => <i key={level} data-level={level} aria-hidden="true" />)}{t('完成率由低到高', 'Low to high completion')}</span>
      </div>
    </div>
  </>;
}
