import type { Repeat, TaskRecord } from '../database/schema';
import { addDays, calendarDate, daysBetween } from './dates';

export function isScheduled(start: string, repeat: Repeat, date: string): boolean {
  if (date < start) return false;
  if (repeat.kind === 'once') return date === start;
  if (repeat.until && date > repeat.until) return false;
  switch (repeat.kind) {
    case 'daily': return true;
    case 'weekly': return repeat.weekdays.includes(calendarDate(date).getUTCDay());
    case 'monthly': return calendarDate(date).getUTCDate() === repeat.dayOfMonth;
    case 'interval': return daysBetween(start, date) % repeat.every === 0;
  }
}

export function validTask(record: TaskRecord): boolean {
  return !['skipped', 'deferred', 'removed'].includes(record.status);
}

export function progress(records: TaskRecord[]) {
  const total = records.filter(validTask).length;
  const completed = records.filter((record) => record.status === 'completed').length;
  return { total, completed, left: total - completed, percent: total ? Math.round(completed * 100 / total) : null };
}

export function streak(completedDates: string[], today: string): number {
  const days = new Set(completedDates);
  let date = days.has(today) ? today : addDays(today, -1);
  let count = 0;
  while (days.has(date)) {
    count += 1;
    date = addDays(date, -1);
  }
  return count;
}

export function averageRate(groups: TaskRecord[][]): number | null {
  const days = groups.map(progress).filter((day) => day.total > 0);
  return days.length ? Math.round(days.reduce((sum, day) => sum + day.completed / day.total, 0) * 100 / days.length) : null;
}
