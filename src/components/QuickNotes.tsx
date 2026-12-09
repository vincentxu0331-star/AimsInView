import { useLiveQuery } from 'dexie-react-hooks';
import { NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { db, newId } from '../database/db';
import { convertQuickNote, deleteQuickNote, editQuickNote, restoreQuickNote, saveQuickNote } from '../database/quickNotes';
import type { QuickNote } from '../database/schema';
import { errorText, type Translate } from '../i18n';
import type { Perform } from './TaskList';
import { Dialog } from './dialog';

function NoteEditor({ note, t, close }: { note: QuickNote; t: Translate; close: (text?: string) => void }) {
  const [text, setText] = useState(note.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true);
    setError('');
    try { await editQuickNote(note.id, text); close(text); }
    catch (failure) { setError(errorText(failure, t)); }
    finally { setBusy(false); }
  }

  return <Dialog title={t('编辑随手记', 'Edit note')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{t('笔记原文', 'Note text')}<textarea required autoFocus rows={6} maxLength={4000} value={text}
        onChange={(event) => setText(event.target.value)} /></label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button className="secondary" type="button" disabled={busy} onClick={() => close()}>{t('取消', 'Cancel')}</button>
        <button className="primary" type="submit" disabled={busy || !text.trim()}>{t('保存', 'Save')}</button>
      </footer>
    </form>
  </Dialog>;
}

export function QuickNotes({ t, today, perform }: { t: Translate; today?: string; perform: Perform }) {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [deleted, setDeleted] = useState<QuickNote>();
  const [editing, setEditing] = useState<QuickNote>();
  const [changingList, setChangingList] = useState(false);
  const draftId = useRef('');
  const change = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const notes = useLiveQuery(() => db.quickNotes.orderBy('createdAt').reverse().toArray()) ?? [];

  function clearDraft() {
    draftId.current = '';
    setDraft('');
    setFailed(false);
  }

  async function update(text: string) {
    setDraft(text);
    if (!draftId.current && !text.trim()) return;
    if (!draftId.current) {
      draftId.current = newId();
      if (list.current) list.current.scrollTop = 0;
    }
    const id = draftId.current;
    const version = ++change.current;
    setSaving(true);
    setFailed(false);
    const ok = await perform(() => saveQuickNote(id, text));
    if (version !== change.current) return;
    setSaving(false);
    setFailed(!ok);
  }

  async function remove(id: string) {
    setChangingList(true);
    await perform(async () => {
      const note = await deleteQuickNote(id);
      if (draftId.current === id) clearDraft();
      setDeleted(note);
    });
    setChangingList(false);
  }

  async function undo() {
    if (!deleted) return;
    setChangingList(true);
    const ok = await perform(() => restoreQuickNote(deleted), t('已恢复随手记', 'Note restored'));
    if (ok) {
      setDeleted(undefined);
      list.current?.focus({ preventScroll: true });
    }
    setChangingList(false);
  }

  return <section className={`card quick-notes ${today ? 'quick-notes-today' : ''}`}>
    <div className="card-heading"><span className="section-icon"><NotebookPen size={18} aria-hidden="true" /></span>
      <h2>{t('随手记', 'Quick notes')}</h2>
    </div>
    {!today && <div className="quick-note-editor">
      <textarea aria-label={t('写一条随手记', 'Write a quick note')} rows={3} maxLength={4000} value={draft} readOnly={changingList}
        onChange={(event) => void update(event.target.value)} placeholder={t('随手记下一个想法…', 'Jot down a thought…')} />
      <div className="quick-note-controls">
        <p className="section-note" role="status">{saving ? t('正在保存…', 'Saving…') : failed
          ? t('保存失败，请重试。', 'Save failed. Try again.') : draft.trim() ? t('已保存在此设备', 'Saved on this device')
          : t('输入后自动保存在此设备', 'Saved automatically on this device')}</p>
        {failed ? <button className="secondary" type="button" disabled={changingList} onClick={() => void update(draft)}>{t('重试保存', 'Retry save')}</button>
          : <button className="secondary" type="button" disabled={saving || changingList || !draft.trim()} onClick={() => {
            clearDraft();
            if (list.current) list.current.scrollTop = 0;
          }}>{t('再记一条', 'Start another note')}</button>}
      </div>
    </div>}
    {today && notes.length > 0 && <p className="section-note">{t('确认跨设备同步后，随手记原文和转出的任务会同步到同一账号。', 'After you confirm device sync, full notes and converted tasks sync to the same account.')}</p>}
    {today && !notes.length && <p className="section-note">{t('从总览写下的笔记会显示在这里。', 'Notes from the dashboard appear here.')}</p>}
    <ul ref={list} className="quick-note-list" aria-label={t('随手记列表', 'Quick note list')} tabIndex={today ? undefined : notes.length ? 0 : -1}>
      {notes.map((note) => <li key={note.id} className="quick-note-item">
        <p>{note.text}</p>
        {today ? (note.taskId ? <small>{t('已转为任务', 'Converted to a task')}</small>
          : <button className="text-button" type="button" disabled={Boolean(converting)} onClick={async () => {
            setConverting(note.id);
            await perform(() => convertQuickNote(note.id, today), t('任务已添加到未分类', 'Task added to Uncategorized'));
            setConverting(undefined);
          }}>{t('转为任务', 'Convert to task')}</button>)
          : <div className="quick-note-actions">
            <button className="icon-button" type="button" disabled={saving || changingList}
              aria-label={t(`编辑随手记：${note.text.trim().slice(0, 40)}`, `Edit note: ${note.text.trim().slice(0, 40)}`)}
              onClick={() => setEditing(note)}><Pencil size={16} aria-hidden="true" /></button>
            <button className="icon-button quick-note-delete" type="button" disabled={saving || changingList}
              aria-label={t(`删除随手记：${note.text.trim().slice(0, 40)}`, `Delete note: ${note.text.trim().slice(0, 40)}`)}
              onClick={() => void remove(note.id)}><Trash2 size={16} aria-hidden="true" /></button>
          </div>}
      </li>)}
    </ul>
    {deleted && <div className="quick-note-controls">
      <p className="section-note" role="status">{t('已删除随手记', 'Note deleted')}</p>
      <button className="text-button" type="button" disabled={saving || changingList} onClick={() => void undo()}>{t('撤销删除', 'Undo deletion')}</button>
    </div>}
    {editing && <NoteEditor note={editing} t={t} close={(text) => {
      if (text !== undefined && draftId.current === editing.id) {
        if (editing.taskId) clearDraft();
        else setDraft(text);
      }
      setEditing(undefined);
    }} />}
  </section>;
}
