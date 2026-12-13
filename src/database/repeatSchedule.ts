import type { Repeat, Task, TaskSchedule } from './schema';
import { addDays } from '../utils/dates';

export function scheduleOn(task: Task, date: string): TaskSchedule {
  if (date >= task.startDate) return task;
  return task.previousSchedules?.filter((schedule) => schedule.startDate <= date).at(-1) ?? task;
}

export function schedulesBefore(task: Task, date: string): TaskSchedule[] {
  return [...task.previousSchedules ?? [], task].filter((schedule) => schedule.startDate < date).map(({ startDate, repeat }) => ({
    startDate,
    repeat: repeat.kind === 'once' || (repeat.until && repeat.until < date)
      ? repeat : { ...repeat, until: addDays(date, -1) },
  }));
}

export function sameRepeat(a: Repeat, b: Repeat): boolean {
  const key = (rule: Repeat) => {
    if (rule.kind === 'once') return [rule.kind];
    const common = [rule.kind, rule.until];
    switch (rule.kind) {
      case 'daily': return common;
      case 'weekly': return [...common, ...new Set(rule.weekdays.slice().sort())];
      case 'monthly': return [...common, rule.dayOfMonth];
      case 'interval': return [...common, rule.every];
    }
  };
  return JSON.stringify(key(a)) === JSON.stringify(key(b));
}
