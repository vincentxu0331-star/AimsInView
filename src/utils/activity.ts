import type { TaskRecord } from '../database/schema';
import { addDays, weekStart } from './dates';
import { progress } from './progress';

export const wideActivityWeeks = 26;
export const compactActivityWeeks = 13;

export function activityStart(today: string, startsOn: number, weeks = wideActivityWeeks) {
  return addDays(weekStart(today, startsOn), -7 * (weeks - 1));
}

export function activityDays(today: string, startsOn: number, weeks: number, groups: ReadonlyMap<string, TaskRecord[]>) {
  const start = activityStart(today, startsOn, weeks);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const date = addDays(start, index);
    if (date > today) return { date, percent: null, level: 'future' };
    const { percent } = progress(groups.get(date) ?? []);
    const level = percent == null ? 'empty' : percent === 0 ? 'zero' : String(Math.ceil(percent / 25));
    return { date, percent, level };
  });
}
