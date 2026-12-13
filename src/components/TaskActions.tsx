import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowDown, ArrowUp, CalendarClock, CirclePlay, FolderInput, Pencil, SkipForward, Trash2, Undo2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { uncategorized } from '../database/categories';
import type { Category, TaskRecord } from '../database/schema';
import { changeStatus, deleteRepeatSeries, findRepeatingSeries, moveRecord, moveToCategory, postpone, removeRecord } from '../database/tasks';
import { errorText, type Language, type Translate } from '../i18n';
import { addDays } from '../utils/dates';
import { Dialog } from './dialog';

export function TaskActionsDialog({ record, today, t, categories, language, previous, next, close, edit }: {
  record: TaskRecord; today: string; t: Translate; categories: Category[]; language: Language;
  previous?: string; next?: string; close: () => void; edit?: () => void;
}) {
  const [view, setView] = useState<'actions' | 'remove' | 'postpone' | 'move'>('actions');
  const minDate = record.date >= today ? addDays(record.date, 1) : today;
  const [date, setDate] = useState(minDate);
  const [destination, setDestination] = useState(record.categoryId);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const removal = useLiveQuery(async () => ({ series: await findRepeatingSeries(record) }), [record.id]);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); close(); }
    catch (error) { setError(errorText(error, t)); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (view === 'move') void run(() => moveToCategory(record.id, destination, record.date));
    else void run(() => view === 'postpone' ? postpone(record.id, date, today) : removeRecord(record.id, false));
  }

  if (view === 'remove' && removal?.series) {
    return <Dialog title={t('删除重复任务', 'Delete repeating task')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
      <div className="dialog-form">
        <p className="action-task-name">{record.title}</p>
        <p className="muted">{t(`仅删除当天只影响 ${record.date} 这一次。`, `Delete this day affects only the occurrence on ${record.date}.`)}</p>
        <p className="muted">{t('删除全部会永久删除整个系列，包括已完成的记录和延期到其他日期的单次任务，并停止之后的重复。此操作无法撤销。',
          'Delete all permanently removes the series, including completed and postponed occurrences, and stops it from repeating. This cannot be undone.')}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <footer className="dialog-actions repeat-delete-actions">
          <button className="secondary" onClick={close} disabled={busy}>{t('取消', 'Cancel')}</button>
          <button className="secondary" onClick={() => void run(() => removeRecord(record.id, false))} disabled={busy}>{t('仅删除当天', 'Delete this day')}</button>
          <button className="danger" onClick={() => void run(() => deleteRepeatSeries(record.id))} disabled={busy}>{t('删除全部', 'Delete all')}</button>
        </footer>
      </div>
    </Dialog>;
  }

  const title = view === 'move' ? t('移动到分类', 'Move to category') : view === 'remove' ? t('移除任务', 'Remove task') : view === 'postpone' ? t('延期任务', 'Postpone task') : t('任务操作', 'Task actions');
  const inactive = record.status === 'completed' || record.status === 'skipped';
  return <Dialog title={title} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    {view === 'actions' ? <div className="dialog-form">
      <p className="action-task-name">{record.title}</p>
      <div className="action-list">
        <button onClick={edit} disabled={busy || !edit}><Pencil size={18} />{t('编辑任务', 'Edit task')}</button>
        <button onClick={() => setView('move')} disabled={busy}><FolderInput size={18} />{t('移动到分类', 'Move to category')}</button>
        {record.status === 'pending' && <button onClick={() => void run(() => changeStatus(record.id, 'active'))} disabled={busy}><CirclePlay size={18} />{t('标记为进行中', 'Mark in progress')}</button>}
        {record.status !== 'pending' && <button onClick={() => void run(() => changeStatus(record.id, 'pending'))} disabled={busy}><Undo2 size={18} />{t('设为未开始', 'Reset to not started')}</button>}
        {!inactive && <button onClick={() => void run(() => changeStatus(record.id, 'skipped'))} disabled={busy}><SkipForward size={18} />{t('跳过任务', 'Skip task')}</button>}
        {!inactive && <button onClick={() => setView('postpone')} disabled={busy}><CalendarClock size={18} />{t('延期任务', 'Postpone task')}</button>}
        {previous && <button onClick={() => void run(() => moveRecord(record.id, previous))} disabled={busy}><ArrowUp size={18} />{t('上移任务', 'Move task up')}</button>}
        {next && <button onClick={() => void run(() => moveRecord(record.id, next))} disabled={busy}><ArrowDown size={18} />{t('下移任务', 'Move task down')}</button>}
        <button className="danger-text" onClick={() => setView('remove')} disabled={busy || !removal}><Trash2 size={18} />{t('移除任务', 'Remove task')}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div> : <form className="dialog-form" onSubmit={submit}>
      <p className="action-task-name">{record.title}</p>
      {view === 'move' ? <label>{t('目标分类', 'Destination category')}
        <select value={destination} onChange={(event) => setDestination(event.target.value)}>
          {[uncategorized, ...categories.filter((category) => !category.archived || category.id === record.categoryId)].map((category) =>
            <option key={category.id} value={category.id}>{language === 'zh' ? category.name : category.englishName}</option>)}
        </select>
      </label> : view === 'postpone' ? <label>{t('新的安排日期', 'New scheduled date')}<input autoFocus type="date" required min={minDate} value={date} onChange={(event) => setDate(event.target.value)} /></label>
        : <p className="muted">{t('任务移除后，仍可在该日期的「已移除任务」查看。', 'After removal, this task is still available under Removed tasks on its scheduled date.')}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button className="secondary" type="button" onClick={() => setView('actions')} disabled={busy}>{t('返回', 'Back')}</button>
        <button className={view === 'remove' ? 'danger' : 'primary'} disabled={busy || (view === 'move' && destination === record.categoryId)}>{view === 'move' ? t('移动', 'Move') : t('确认', 'Confirm')}</button></footer>
    </form>}
  </Dialog>;
}
