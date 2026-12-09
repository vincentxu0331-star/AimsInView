import type { TaskFields } from '../database/schema';

type NoteFields = Pick<TaskFields, 'description' | 'notes'>;
const fieldLimit = 4000;
const separator = '\n\n';

export function taskNoteText(fields?: NoteFields): string {
  return [fields?.description, fields?.notes].filter(Boolean).join(separator).replace(/\r\n?/g, '\n');
}

export function taskNoteFields(text: string): NoteFields | undefined {
  if (text.length <= fieldLimit) return { description: '', notes: text };

  // Prefer an existing paragraph break so old readers can still show both fields naturally.
  const split = text.lastIndexOf(separator, fieldLimit);
  if (split > 0 && text.length - split - separator.length <= fieldLimit) {
    return { description: text.slice(0, split), notes: text.slice(split + separator.length) };
  }

  // Keep a Unicode character together when the storage boundary falls inside it.
  const end = /[\uD800-\uDBFF]/.test(text[fieldLimit - 1]) && /[\uDC00-\uDFFF]/.test(text[fieldLimit])
    ? fieldLimit - 1 : fieldLimit;
  if (text.length - end > fieldLimit) return undefined;
  return { description: text.slice(0, end), notes: text.slice(end) };
}
