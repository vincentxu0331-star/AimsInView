import { db, newId, timestamp } from './db';
import { countdownSchema, type Countdown } from './schema';

export async function saveCountdown(fields: Pick<Countdown, 'title' | 'startsAt' | 'endsAt'>, event?: Countdown) {
  const now = timestamp();
  const item = countdownSchema.parse({ ...fields, id: event?.id ?? newId(), createdAt: event?.createdAt ?? now, updatedAt: now });
  if (!event) return db.countdowns.add(item);
  if (!await db.countdowns.update(event.id, item)) throw new Error('COUNTDOWN_MISSING');
  return item.id;
}
