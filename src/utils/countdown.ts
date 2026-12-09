import type { Countdown } from '../database/schema';
import type { Translate } from '../i18n';

export function countdownProgress(event: Pick<Countdown, 'startsAt' | 'endsAt'>, now: number) {
  const start = Date.parse(event.startsAt);
  const end = Date.parse(event.endsAt);
  const duration = end - start;
  const elapsed = Math.max(0, now - start);
  const remaining = Math.max(0, end - now);
  const remainingWithinWindow = Math.min(duration, remaining);
  const status = now < start ? 'upcoming' : now >= end ? 'expired' : 'active';
  const tone = remainingWithinWindow * 5 > duration * 3 ? 'green'
    : remainingWithinWindow * 2 > duration ? 'yellow' : 'red';
  return { status, tone, elapsed, remaining, usedPercent: Math.min(100, elapsed / duration * 100),
    remainingPercent: remainingWithinWindow / duration * 100 };
}

export function countdownDuration(milliseconds: number, t: Translate) {
  let minutes = Math.floor(milliseconds / 60_000);
  if (!minutes) return milliseconds ? t('不到 1 分钟', 'Under 1 min') : t('0 分钟', '0 min');
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  minutes %= 60;
  return [days ? t(`${days} 天`, `${days}d`) : '', hours ? t(`${hours} 小时`, `${hours}h`) : '',
    minutes ? t(`${minutes} 分钟`, `${minutes}m`) : ''].filter(Boolean).join(' ');
}
