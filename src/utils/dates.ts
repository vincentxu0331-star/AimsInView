const dayMs = 86_400_000;
let dateFormatter: Intl.DateTimeFormat | undefined;
let formatterZone = '';
let timeFormatter: Intl.DateTimeFormat | undefined;

export function localDay(zone: string, now = new Date()): string {
  if (!dateFormatter || formatterZone !== zone) {
    dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatterZone = zone;
  }
  const parts = dateFormatter.formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function localClock(zone: string, now = new Date()) {
  const day = localDay(zone, now);
  if (!timeFormatter || timeFormatter.resolvedOptions().timeZone !== zone) {
    timeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  return { zone, day, time: timeFormatter.format(now) };
}

export function localDateTime(zone: string, instant: Date): string {
  const { day, time } = localClock(zone, instant);
  return `${day.padStart(10, '0')}T${time}`;
}

export function dateTimeInZone(value: string, zone: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) || !isDay(value.slice(0, 10))) return;
  const wallTime = Date.parse(`${value}Z`);
  // Sample both sides of clock changes, then check which offsets produce the requested wall time.
  const matches = [-dayMs, 0, dayMs].map((distance) => {
    const sample = wallTime + distance;
    const offset = Date.parse(`${localDateTime(zone, new Date(sample))}Z`) - sample;
    return new Date(wallTime - offset);
  }).filter((instant) => Number.isFinite(+instant) && localDateTime(zone, instant) === value);
  // For a repeated fall-back hour, use the first occurrence.
  return matches.sort((a, b) => +a - +b)[0];
}

export function calendarDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function isDay(day: string): boolean {
  const value = calendarDate(day);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(+value) && value.toISOString().slice(0, 10) === day;
}

export function addDays(day: string, amount: number): string {
  return new Date(+calendarDate(day) + amount * dayMs).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return (+calendarDate(to) - +calendarDate(from)) / dayMs;
}

export function weekStart(day: string, startsOn: number): string {
  return addDays(day, -((calendarDate(day).getUTCDay() - startsOn + 7) % 7));
}

export function formatDay(day: string, language: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-GB', { ...options, timeZone: 'UTC' }).format(calendarDate(day));
}

export function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
