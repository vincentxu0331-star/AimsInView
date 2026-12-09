import { uncategorized } from './categories';
import { db, timestamp } from './db';
import { quickNoteSchema, type QuickNote } from './schema';
import { saveTask } from './tasks';

export function saveQuickNote(id: string, text: string) {
  return db.transaction('rw', db.quickNotes, async () => {
    const existing = await db.quickNotes.get(id);
    if (existing?.taskId) throw new Error('MISSING');
    if (!text.trim()) {
      if (existing) await db.quickNotes.delete(id);
      return;
    }
    const now = timestamp();
    await db.quickNotes.put(quickNoteSchema.parse({ id, text, createdAt: existing?.createdAt ?? now, updatedAt: now }));
  });
}

export function deleteQuickNote(id: string) {
  return db.transaction('rw', db.quickNotes, async () => {
    const note = await db.quickNotes.get(id);
    if (!note) throw new Error('MISSING');
    await db.quickNotes.delete(id);
    return note;
  });
}

export function editQuickNote(id: string, text: string) {
  return db.transaction('rw', db.quickNotes, async () => {
    const existing = await db.quickNotes.get(id);
    if (!existing) throw new Error('NOTE_MISSING');
    await db.quickNotes.put(quickNoteSchema.parse({ ...existing, text, updatedAt: timestamp() }));
  });
}

export function restoreQuickNote(note: QuickNote) {
  return db.quickNotes.add(note);
}

export function convertQuickNote(id: string, today: string) {
  return db.transaction('rw', [db.quickNotes, db.tasks, db.records, db.categories, db.days], async () => {
    const note = await db.quickNotes.get(id);
    if (!note) throw new Error('MISSING');
    if (note.taskId) return;
    const title = note.text.trim().split(/\r?\n/, 1)[0].slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
    const taskId = await saveTask({
      title, categoryId: uncategorized.id, date: today, description: '', notes: '',
      priority: 'medium', repeat: { kind: 'once' }, editSeries: false,
    }, today);
    await db.quickNotes.update(id, { taskId, updatedAt: timestamp() });
  });
}
