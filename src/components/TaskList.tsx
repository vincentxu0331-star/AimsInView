import { Check, ChevronDown, CircleCheck, Clock3, Ellipsis, GripVertical, ListTodo, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Category, TaskRecord } from '../database/schema';
import { errorText, priorityNames, statusNames, type Language, type Translate } from '../i18n';
import { progress } from '../utils/progress';
import { taskNoteText } from '../utils/taskNotes';
import { CategoryIcon, categoryStyle, ProgressBar } from './visuals';

const taskDragType = 'application/x-personal-growth-task';

export type Perform = (action: () => Promise<unknown>, message?: string) => Promise<boolean>;
export type TaskActions = {
  t: Translate; language: Language; perform: Perform; time: string;
  pending: ReadonlyMap<string, boolean>; toggle: (id: string, checked: boolean) => void;
  openActions: (record: TaskRecord, previous?: string, next?: string) => void;
};

export function withPending(records: TaskRecord[], pending: ReadonlyMap<string, boolean>) {
  return pending.size ? records.map((record): TaskRecord => {
    const checked = pending.get(record.id);
    return checked == null ? record : { ...record, status: checked ? 'completed' : 'pending' };
  }) : records;
}

export function TaskCheck({ record, t, pending, toggle }: Pick<TaskActions, 't' | 'pending' | 'toggle'> & { record: TaskRecord }) {
  const checked = record.status === 'completed';
  return <label className="task-check">
    <input type="checkbox" checked={checked}
      disabled={pending.has(record.id) || ['deferred', 'removed'].includes(record.status)}
      aria-label={record.title + ' · ' + (checked ? t('取消完成', 'Undo completion') : t('标记完成', 'Mark complete'))}
      onChange={(event) => toggle(record.id, event.target.checked)} />
    <span><Check size={14} strokeWidth={3} /></span>
  </label>;
}

export function TaskDeadline({ record, today, time, t, showEmpty }: {
  record: TaskRecord; today: string; time: string; t: Translate; showEmpty?: boolean;
}) {
  const deadline = record.dueDate ?? (record.dueTime ? record.date : undefined);
  if (!deadline) return showEmpty ? <span>{t('无截止时间', 'No deadline')}</span> : null;
  const overdue = ['pending', 'active'].includes(record.status) &&
    (deadline < today || (deadline === today && record.dueTime && record.dueTime <= time));
  return <span className={overdue ? 'overdue' : ''}><Clock3 size={12} aria-hidden="true" />
    {overdue ? t('逾期', 'Overdue') : t('截止', 'Due')} {deadline}{record.dueTime ? ` ${record.dueTime}` : ''}</span>;
}

export function TaskRow({ record, actions, today, previous, next, detail, draggable }: {
  record: TaskRecord; actions: TaskActions; today: string; previous?: string; next?: string; detail?: ReactNode; draggable?: boolean;
}) {
  const { t } = actions;
  const note = taskNoteText(record);
  return <li className={`task-row status-${record.status}`}>
    {draggable && !['removed', 'deferred'].includes(record.status) &&
      <span className="task-drag-handle" aria-hidden="true" title={t('拖动到分类', 'Drag to a category')} draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(taskDragType, record.id);
        }}><GripVertical size={17} /></span>}
    <TaskCheck record={record} {...actions} />
    <div className="task-text">
      <strong>{record.title}</strong>
      <div className="task-meta">
        <span><i className="category-dot" style={categoryStyle(record.categoryColor)} />{actions.language === 'zh' ? record.categoryName : record.categoryEnglishName}</span>
        {record.status !== 'pending' && <span className="status-label">{t(...statusNames[record.status])}</span>}
        {record.priority === 'high' && <span className="meta-accent">{t('高优先级', 'High priority')}</span>}
        <TaskDeadline record={record} today={today} time={actions.time} t={t} />
      </div>
      {note && <p className="task-description">{t('备注 · ', 'Notes · ')}{note}</p>}
      {detail}
    </div>
    {!['removed', 'deferred'].includes(record.status) && <button className="icon-button task-menu" type="button" aria-label={t(`${record.title} 的操作`, `Actions for ${record.title}`)}
      onClick={() => actions.openActions(record, previous, next)}><Ellipsis size={20} /></button>}
  </li>;
}

export function EmptyTasks({ t, onAdd }: { t: Translate; onAdd?: () => void }) {
  return <div className="empty-tasks">
    <span className="empty-icon"><ListTodo size={24} strokeWidth={1.65} /></span>
    <strong>{t('暂无任务', 'No tasks yet')}</strong>
    {onAdd && <button className="text-button" onClick={onAdd}><Plus size={17} />{t('添加任务', 'Add a task')}</button>}
  </div>;
}

export function CategoryProgress({ category, totals, language }: {
  category: Category; totals: ReturnType<typeof progress>; language: Language;
}) {
  const label = language === 'zh' ? category.name : category.englishName;
  return <>
      <CategoryIcon category={category} />
      <span className="category-title"><strong>{label}</strong>{language === 'zh' && category.englishName !== category.name && <small>{category.englishName}</small>}</span>
      <span className="category-progress"><ProgressBar percent={totals.percent} label={label} /></span>
      <span className="category-ratio">{totals.completed}<span> / {totals.total}</span></span>
      <span className="category-percent">{totals.percent == null ? '—' : `${totals.percent}%`}</span>
  </>;
}

export function TaskGroup({ category, records, actions, today, expanded, children, onDropTask, detailFor }: {
  category: Category; records: TaskRecord[]; actions: TaskActions; today: string; expanded?: boolean; children?: ReactNode;
  onDropTask?: (id: string, folderId: string) => void; detailFor?: (record: TaskRecord) => ReactNode;
}) {
  const { t, language } = actions;
  const [dropTarget, setDropTarget] = useState(false);
  const totals = progress(records);
  const label = language === 'zh' ? category.name : category.englishName;
  return <details open={expanded} className={`category-row ${dropTarget ? 'category-drop-target' : ''}`} style={categoryStyle(category.color)}
    onDragOver={onDropTask ? (event) => {
      if (!event.dataTransfer.types.includes(taskDragType)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDropTarget(true);
    } : undefined}
    onDragLeave={onDropTask ? (event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropTarget(false);
    } : undefined}
    onDrop={onDropTask ? (event) => {
      if (!event.dataTransfer.types.includes(taskDragType)) return;
      event.preventDefault();
      setDropTarget(false);
      const id = event.dataTransfer.getData(taskDragType);
      if (id) onDropTask(id, category.id);
    } : undefined}>
    <summary className="category-row-content" aria-label={onDropTask ? label : undefined}>
      <CategoryProgress category={category} totals={totals} language={language} />
      <ChevronDown className="disclosure" size={16} />
    </summary>
    {records.length ? <ul className="task-list">{records.map((record, index) => <TaskRow key={record.id} record={record} actions={actions} today={today}
      previous={records[index - 1]?.id} next={records[index + 1]?.id} draggable={Boolean(onDropTask)} detail={detailFor?.(record)} />)}</ul> : <p className="category-empty">{t('这个分类暂无任务。', 'There are no tasks in this category.')}</p>}
    {totals.percent === 100 && <p className="category-finished"><CircleCheck size={15} />{t('此分类已全部完成', 'Category complete')}</p>}
    {children}
  </details>;
}

export function useTaskOperation(t: Translate) {
  const [working, setWorking] = useState(0);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const perform: Perform = async (action, message) => {
    setWorking((value) => value + 1);
    setNotice(null);
    try {
      await action();
      if (message) setNotice({ text: message, error: false });
      return true;
    } catch (error) {
      setNotice({ text: errorText(error, t), error: true });
      return false;
    } finally {
      setWorking((value) => value - 1);
    }
  };
  return { perform, working: working > 0, notice, setNotice };
}
