import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { exportBackup, restoreBackup, validateBackup } from '../src/database/backup';
import { saveCountdown } from '../src/database/countdowns';
import { db, resetData } from '../src/database/db';
import { snapshotOf } from '../src/sync/merge';
import { countdownProgress } from '../src/utils/countdown';
import { dateTimeInZone, localDateTime } from '../src/utils/dates';

const event = { title: 'Deadline', startsAt: '2026-12-06T08:00:00.000Z', endsAt: '2026-12-06T18:00:00.000Z' };

it('applies the exact color thresholds and uses absolute times before start and after expiry', () => {
  const at = (clock: string) => countdownProgress(event, Date.parse(`2026-12-06T${clock}Z`));
  expect(at('11:59:59.999').tone).toBe('green');
  expect(at('12:00:00')).toMatchObject({ tone: 'yellow', remainingPercent: 60, usedPercent: 40 });
  expect(at('12:00:00.001').tone).toBe('yellow');
  expect(at('12:59:59.999').tone).toBe('yellow');
  expect(at('13:00:00')).toMatchObject({ tone: 'red', remainingPercent: 50, usedPercent: 50 });
  expect(at('13:00:00.001').tone).toBe('red');
  expect(at('07:00:00')).toMatchObject({ status: 'upcoming', remaining: 11 * 3600_000, elapsed: 0, usedPercent: 0 });
  expect(at('08:00:00').status).toBe('active');
  expect(at('18:00:00')).toMatchObject({ status: 'expired', remaining: 0, usedPercent: 100 });
  expect(at('19:00:00')).toMatchObject({ status: 'expired', elapsed: 11 * 3600_000, usedPercent: 100 });
});

it('converts local times using the chosen time zone, spring gap and fall overlap', () => {
  const london = 'Europe/London';
  expect(dateTimeInZone('2026-03-29T01:30', london)).toBeUndefined();
  expect(dateTimeInZone('2026-10-25T01:30', london)?.toISOString()).toBe('2026-10-25T00:30:00.000Z');
  expect(dateTimeInZone('2026-07-01T18:00', london)?.toISOString()).toBe('2026-07-01T17:00:00.000Z');
  expect(dateTimeInZone('2026-07-01T18:00', 'Asia/Shanghai')?.toISOString()).toBe('2026-07-01T10:00:00.000Z');
  expect(localDateTime(london, new Date('2026-10-25T01:30:00Z'))).toBe('2026-10-25T01:30');
  expect(dateTimeInZone('2026-02-30T10:00', london)).toBeUndefined();
  expect(dateTimeInZone('0001-01-01T12:00', 'UTC')?.toISOString()).toBe('0001-01-01T12:00:00.000Z');
});

it('validates countdown backups, retains local countdowns with old backups and includes them in versioned sync', async () => {
  await resetData();
  const { countdowns: _omitted, ...oldBackup } = await exportBackup();
  const id = await saveCountdown(event);
  await restoreBackup(oldBackup);
  const current = await db.countdowns.get(id);
  expect(current).toMatchObject(event);
  await saveCountdown({ ...event, title: 'Updated' }, current);
  const backup = await exportBackup();
  expect(backup.countdowns).toHaveLength(1);
  expect(backup.countdowns?.[0]).toMatchObject({ id, title: 'Updated', createdAt: current?.createdAt });
  expect(snapshotOf(backup).contentV2.countdowns).toEqual(backup.countdowns);
  expect(() => validateBackup({ ...backup, countdowns: [...backup.countdowns!, ...backup.countdowns!] })).toThrow('INVALID_BACKUP');
  expect(() => validateBackup({ ...backup, countdowns: [{ ...backup.countdowns![0], endsAt: event.startsAt }] })).toThrow('INVALID_BACKUP');
  await db.countdowns.clear();
  await restoreBackup(JSON.parse(JSON.stringify(backup)));
  expect(await db.countdowns.toArray()).toEqual(backup.countdowns);
});
