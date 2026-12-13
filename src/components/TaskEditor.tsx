import { ChevronDown } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Category, Repeat, Task, TaskFields, TaskRecord, Template } from '../database/schema';
import { uncategorized } from '../database/categories';
import { priorities } from '../database/schema';
import { sameRepeat, scheduleOn } from '../database/repeatSchedule';
import { saveTask, updateSeries } from '../database/tasks';
import { calendarDate } from '../utils/dates';
import { taskNoteFields, taskNoteText } from '../utils/taskNotes';
import { errorText, priorityNames, type Language, type Translate } from '../i18n';
import { Dialog } from './dialog';

type Props = {
  date: string; today: string; categories: Category[]; language: Language; t: Translate;
  record?: TaskRecord; definition?: Task; template?: Template; seriesOnly?: boolean; close: (saved?: boolean) => void;
};

export function TaskEditor({ date, today, categories, language, t, record, definition, template, seriesOnly, close }: Props) {
  const initial = record ?? (seriesOnly ? definition : template);
  const blank: TaskFields = { title: '', categoryId: uncategorized.id, description: '', notes: '', priority: 'medium' };
  const [fields, setFields] = useState<TaskFields>({ ...blank, ...initial, title: language === 'en' && !record && !seriesOnly ? template?.englishTitle ?? template?.title ?? '' : initial?.title ?? '' });
  const [selectedDate, setDate] = useState(date);
  const initialNote = taskNoteText(initial);
  const [note, setNote] = useState(initialNote);
  const originalRepeat: Repeat = definition ? (seriesOnly ? definition.repeat : scheduleOn(definition, date).repeat) : { kind: 'once' };
  const [repeat, setRepeat] = useState<Repeat>(originalRepeat);
  const proposedDate = seriesOnly ? definition?.startDate ?? date : date;
  const defaultEffectiveDate = proposedDate < today ? today : proposedDate;
  const [effectiveDate, setEffectiveDate] = useState(defaultEffectiveDate);
  const [series, setSeries] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(seriesOnly));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const repeating = Boolean(definition && definition.repeat.kind !== 'once');
  const repeatChanged = Boolean(definition && !sameRepeat(originalRepeat, repeat));
  const showEffectiveDate = seriesOnly || (repeating && (series || repeatChanged));
  const changingSchedule = repeatChanged || (showEffectiveDate && effectiveDate !== defaultEffectiveDate);
  const dateForRule = showEffectiveDate ? effectiveDate : record && selectedDate < today ? today : selectedDate;
  const addingInPast = !record && !seriesOnly && selectedDate < today;
  const selectedRepeat: Repeat = addingInPast && repeat.kind !== 'daily' ? { kind: 'once' } : repeat;
  const availableCategories = categories.filter((category) => !category.archived || category.id === (record?.categoryId ?? definition?.categoryId));
  const set = <K extends keyof TaskFields>(key: K, value: TaskFields[K]) => setFields((previous) => ({ ...previous, [key]: value }));

  function switchRepeat(kind: Repeat['kind']) {
    const days = calendarDate(repeating ? effectiveDate : dateForRule);
    if (kind === 'weekly') return setRepeat({ kind, weekdays: [days.getUTCDay()] });
    if (kind === 'monthly') return setRepeat({ kind, dayOfMonth: days.getUTCDate() });
    if (kind === 'interval') return setRepeat({ kind, every: 2 });
    setRepeat({ kind });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const noteFields = note === initialNote ? template : taskNoteFields(note);
    if (note !== initialNote && !noteFields) {
      setError(t('备注太长，请缩短后再保存。', 'This note is too long. Shorten it before saving.'));
      return;
    }
    setBusy(true);
    setError('');
    const changes = {
      title: fields.title, categoryId: fields.categoryId,
      ...(noteFields && { description: noteFields.description, notes: noteFields.notes }),
      priority: fields.priority, dueDate: fields.dueDate, dueTime: fields.dueTime,
      ...(template && { plannedMinutes: template.plannedMinutes }),
    };
    try {
      if (seriesOnly && definition) await updateSeries(definition.id, changes, repeat, today, changingSchedule ? dateForRule : undefined);
      else await saveTask({
        ...changes, date: selectedDate, repeat: selectedRepeat, editSeries: series || changingSchedule,
        effectiveDate: changingSchedule ? dateForRule : undefined,
      }, today, record?.id);
      close(true);
    } catch (error) {
      setError(errorText(error, t));
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title={seriesOnly ? t('编辑重复任务', 'Edit repeating task') : record ? t('编辑任务', 'Edit task') : t('添加任务', 'Add task')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{t('任务名称', 'Task name')}<input autoFocus required maxLength={120} value={fields.title} onChange={(event) => set('title', event.target.value)}
        placeholder={t('你想完成什么？', 'What do you want to get done?')} /></label>
      <div className="form-grid">
        <label>{t('所属分类', 'Category')}<select value={fields.categoryId} onChange={(event) => set('categoryId', event.target.value)}>
          <option value={uncategorized.id}>{t('未分类', 'Uncategorized')}</option>
          {record && record.categoryId !== uncategorized.id && !availableCategories.some((category) => category.id === record.categoryId) &&
            <option value={record.categoryId}>{language === 'zh' ? record.categoryName : record.categoryEnglishName}</option>}
          {availableCategories.map((category) => <option key={category.id} value={category.id}>{language === 'zh' ? category.name : category.englishName}</option>)}
        </select></label>
        {!seriesOnly && <label>{t('安排日期', 'Scheduled date')}<input required type="date" value={selectedDate}
          readOnly={repeating || record?.status === 'completed'} onChange={(event) => { if (event.target.value) setDate(event.target.value); }} /></label>}
      </div>
      <details className="advanced" open={showAdvanced} onToggle={(event) => setShowAdvanced(event.currentTarget.open)}>
        <summary>{t('高级设置', 'Advanced options')}<ChevronDown size={16} /></summary>
        <div className="advanced-fields">
          <label>{t('备注', 'Notes')}<textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <label>{t('优先级', 'Priority')}<select value={fields.priority} onChange={(event) => set('priority', event.target.value as TaskFields['priority'])}>
            {priorities.map((level) => <option key={level} value={level}>{t(priorityNames[level][0], priorityNames[level][1])}</option>)}
          </select></label>
          <fieldset className="deadline-fields">
            <legend>{t('截止（可选）', 'Deadline (optional)')}</legend>
            <div className="form-grid">
              <label>{t('截止日期', 'Due date')}<input type="date" value={fields.dueDate ?? ''} onChange={(event) => set('dueDate', event.target.value || undefined)} /></label>
              <label>{t('截止时间', 'Due time')}<input type="time" value={fields.dueTime ?? ''} onChange={(event) => set('dueTime', event.target.value || undefined)} /></label>
            </div>
          </fieldset>
          {record && repeating && <label className="check-label"><input type="checkbox" checked={series || repeatChanged} disabled={repeatChanged} onChange={(event) => {
            setSeries(event.target.checked);
            if (!event.target.checked) setEffectiveDate(defaultEffectiveDate);
          }} />{t('同时更新后续重复任务', 'Also update future repeats')}</label>}
          <div className="repeat-fields">
            <label>{t('重复规则', 'Repeat rule')}<select value={selectedRepeat.kind} onChange={(event) => switchRepeat(event.target.value as Repeat['kind'])}>
              <option value="once">{t('不重复', 'Does not repeat')}</option>
              <option value="daily">{t('每天', 'Every day')}</option>
              {!addingInPast && <><option value="weekly">{t('每周指定日期', 'Selected weekdays')}</option>
                <option value="monthly">{t('每月指定日期', 'Selected day of the month')}</option><option value="interval">{t('每隔几天', 'Every few days')}</option></>}
            </select></label>
            {selectedRepeat.kind === 'weekly' && <fieldset><legend>{t('执行日', 'Scheduled weekdays')}</legend><div className="weekday-options">
              {[[1, '一', 'Mon'], [2, '二', 'Tue'], [3, '三', 'Wed'], [4, '四', 'Thu'], [5, '五', 'Fri'], [6, '六', 'Sat'], [0, '日', 'Sun']].map(([day, zh, en]) => {
                const value = Number(day);
                return <label className="weekday-option" key={value}><input type="checkbox" checked={selectedRepeat.weekdays.includes(value)} onChange={(event) =>
                  setRepeat({ ...selectedRepeat, weekdays: event.target.checked ? [...selectedRepeat.weekdays, value] : selectedRepeat.weekdays.filter((item) => item !== value) })} />
                  <span>{t(String(zh), String(en))}</span></label>;
              })}
            </div></fieldset>}
            {selectedRepeat.kind === 'monthly' && <label>{t('每月第几日', 'Day of the month')}<input type="number" min={1} max={31} required value={selectedRepeat.dayOfMonth} onChange={(event) => setRepeat({ ...selectedRepeat, dayOfMonth: Number(event.target.value) })} /></label>}
            {selectedRepeat.kind === 'interval' && <label>{t('间隔天数', 'Days between repeats')}<input type="number" min={1} max={365} required value={selectedRepeat.every} onChange={(event) => setRepeat({ ...selectedRepeat, every: Number(event.target.value) })} /></label>}
            {selectedRepeat.kind !== 'once' && <label>{t('重复结束日期（可选）', 'End date (optional)')}<input type="date"
              min={!definition || changingSchedule ? dateForRule : undefined} value={selectedRepeat.until ?? ''}
              onChange={(event) => setRepeat({ ...selectedRepeat, until: event.target.value || undefined })} /></label>}
            {showEffectiveDate && <label>{t('新规则生效日期', 'New rule start date')}<input required type="date" min={today}
              value={effectiveDate} onChange={(event) => { if (event.target.value) setEffectiveDate(event.target.value); }} /></label>}
            {changingSchedule && <p className="muted">{t(`新规则从 ${dateForRule} 起生效，之前的安排和已完成记录会保留。`,
              `The new rule takes effect on ${dateForRule}. Earlier plans and completion records are kept.`)}</p>}
          </div>
        </div>
      </details>
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button className="secondary" type="button" onClick={() => close()} disabled={busy}>{t('取消', 'Cancel')}</button>
        <button className="primary" disabled={busy}>{busy ? t('保存中…', 'Saving…') : record || seriesOnly ? t('保存修改', 'Save changes') : t('添加任务', 'Add task')}</button>
      </footer>
    </form>
  </Dialog>;
}
