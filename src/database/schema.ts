import { z } from 'zod';
import { isDay, validZone } from '../utils/dates';

export const categoryIcons = ['bolt', 'languages', 'graduation', 'code', 'users', 'heart', 'sprout', 'layers', 'book', 'target'] as const;
export const pages = ['dashboard', 'today', 'long-term', 'settings'] as const;
export const priorities = ['high', 'medium', 'low'] as const;
export const statuses = ['pending', 'active', 'completed', 'skipped', 'deferred', 'removed'] as const;
export const themeColors = ['#6253D8', '#267C68', '#2667C3', '#A74175', '#9A5729'] as const;
const key = z.string().min(1).max(180);
const day = z.string().refine(isDay);
const stamp = z.iso.datetime();
const title = z.string().trim().min(1).max(120);
const note = z.string().max(4000);
const minutes = z.number().int().min(0).max(1440);
const color = z.string().regex(/^#[\da-fA-F]{6}$/);
const order = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const entity = z.object({ id: key, createdAt: stamp, updatedAt: stamp });

export const repeatSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('once') }),
  z.object({ kind: z.literal('daily'), until: day.optional() }),
  z.object({ kind: z.literal('weekly'), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7), until: day.optional() }),
  z.object({ kind: z.literal('monthly'), dayOfMonth: z.number().int().min(1).max(31), until: day.optional() }),
  z.object({ kind: z.literal('interval'), every: z.number().int().min(1).max(365), until: day.optional() }),
]);

export const categorySchema = entity.extend({
  name: title, englishName: title, icon: z.enum(categoryIcons), color, order, archived: z.boolean(),
});
export const taskFields = z.object({
  title, description: note, notes: note, categoryId: key, priority: z.enum(priorities),
  plannedMinutes: minutes.optional(), dueDate: day.optional(),
  dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});
const taskSchedule = z.object({ startDate: day, repeat: repeatSchema });
export const taskSchema = entity.extend(taskFields.shape).extend(taskSchedule.shape).extend({
  archived: z.boolean(), previousSchedules: z.array(taskSchedule).optional(),
});
export const recordSchema = entity.extend(taskFields.shape).extend({
  taskId: key, date: day, categoryName: title, categoryEnglishName: title, categoryColor: color,
  actualMinutes: minutes.optional(), topOrder: z.number().int().min(1).max(3).optional(),
  status: z.enum(statuses), order, completedAt: stamp.optional(),
}).refine((record) => Boolean(record.completedAt) === (record.status === 'completed'), 'Invalid completion timestamp');

export const templateSchema = entity.extend(taskFields.shape).extend({
  englishTitle: title.optional(), order, archived: z.boolean(),
});
export const daySchema = entity.extend({ id: day });
export const deferralSchema = entity.extend({ fromRecordId: key, toRecordId: key });
export const settingsSchema = entity.extend({
  id: z.literal('preferences'), language: z.enum(['zh', 'en']), theme: z.enum(['system', 'light', 'dark']),
  accent: color, home: z.enum(['dashboard', 'today', 'history']), zone: z.string().max(100).refine(validZone),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]), animation: z.boolean(), sound: z.boolean(), completedLast: z.boolean(),
});
export const preferencesSchema = settingsSchema.omit({ id: true, createdAt: true, updatedAt: true });

export const quickNoteSchema = entity.extend({
  text: note.refine((value) => value.trim().length > 0),
  taskId: key.optional(),
});
export const countdownSchema = entity.extend({ title, startsAt: stamp, endsAt: stamp })
  .refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt));

export const backupSchema = z.object({
  app: z.literal('personal-growth'), version: z.literal(1), exportedAt: stamp,
  categories: z.array(categorySchema), tasks: z.array(taskSchema), records: z.array(recordSchema),
  days: z.array(daySchema), deferrals: z.array(deferralSchema), templates: z.array(templateSchema), settings: settingsSchema,
  quickNotes: z.array(quickNoteSchema).optional(),
  countdowns: z.array(countdownSchema).optional(),
});

export type Category = z.infer<typeof categorySchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskSchedule = z.infer<typeof taskSchedule>;
export type TaskFields = z.infer<typeof taskFields>;
export type TaskRecord = z.infer<typeof recordSchema>;
export type Repeat = z.infer<typeof repeatSchema>;
export type DayRecord = z.infer<typeof daySchema>;
export type Deferral = z.infer<typeof deferralSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type Preferences = z.infer<typeof preferencesSchema>;
export type Template = z.infer<typeof templateSchema>;
export type QuickNote = z.infer<typeof quickNoteSchema>;
export type Countdown = z.infer<typeof countdownSchema>;
export type Backup = z.infer<typeof backupSchema>;
export type Page = typeof pages[number];
