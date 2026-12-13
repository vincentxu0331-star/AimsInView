import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown, ArrowUp, ChevronDown, Cloud, Database, Download, HardDrive, LayoutTemplate, Layers3, Palette, Pencil, Plus, Repeat2, Trash2, Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type Ref } from 'react';
import { exportBackupFile, previewBackupFile, restoreBackupFile } from '../database/backupFile';
import { db, resetData } from '../database/db';
import { priorities, themeColors, type Category, type Settings as Preferences, type Task, type Template } from '../database/schema';
import { categoryImpact, deleteCategory, reorderCategory, reorderTemplate, repeatingTasks, saveSettings, saveTemplate, setSeriesArchived } from '../database/tasks';
import { errorText, pageNames, priorityNames, type Translate } from '../i18n';
import { validZone } from '../utils/dates';
import { taskNoteFields, taskNoteText } from '../utils/taskNotes';
import { uncategorized } from '../database/categories';
import { CategoryEditor } from '../components/CategoryEditor';
import { SyncPanel } from '../sync/SyncPanel';
import { useSync } from '../sync/provider';
import { Dialog } from '../components/dialog';
import { CategoryIcon } from '../components/visuals';
import type { Perform } from '../components/TaskList';

function Section({ icon, title, children, sectionRef }: { icon: ReactNode; title: string; children: ReactNode; sectionRef?: Ref<HTMLElement> }) {
  return <section className="card settings-card" ref={sectionRef}><details open>
    <summary className="card-heading"><span className="section-icon" aria-hidden="true">{icon}</span><h2>{title}</h2>
      <ChevronDown className="disclosure settings-chevron" size={18} aria-hidden="true" /></summary>
    <div className="settings-content">{children}</div>
  </details></section>;
}

export function SettingsPage({ settings, categories, templates, t, today, perform, useTemplate, editSeries, regenerate, focusSync }: {
  settings: Preferences; categories: Category[]; templates: Template[]; t: Translate; today: string; perform: Perform;
  useTemplate: (template: Template) => void; editSeries: (task: Task) => void; regenerate: () => void;
  focusSync?: number;
}) {
  const sync = useSync();
  const [categoryEditor, setCategoryEditor] = useState<Category | 'new'>();
  const [templateEditor, setTemplateEditor] = useState<Template | 'new'>();
  const [confirmation, setConfirmation] = useState<Awaited<ReturnType<typeof previewBackupFile>> | Template | 'reset' | 'clear-templates'>();
  const [folderRemoval, setFolderRemoval] = useState<{ item: Category; records: number; series: number }>();
  const [clearWord, setClearWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [backupError, setBackupError] = useState('');
  const [readingBackup, setReadingBackup] = useState(false);
  const [zone, setZone] = useState(settings.zone);
  const [customColor, setCustomColor] = useState(settings.accent);
  const [confirmError, setConfirmError] = useState('');
  useEffect(() => setZone(settings.zone), [settings.zone]);
  useEffect(() => setCustomColor(settings.accent), [settings.accent]);
  useEffect(() => setConfirmError(''), [confirmation]);
  const syncSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusSync) return;
    const disclosure = syncSection.current?.querySelector('details');
    if (!disclosure) return;
    disclosure.open = true;
    disclosure.querySelector('summary')?.focus({ preventScroll: true });
    syncSection.current?.scrollIntoView({ block: 'nearest' });
  }, [focusSync]);
  const fileInput = useRef<HTMLInputElement>(null);
  const series = useLiveQuery(async () => (await repeatingTasks()).sort((a, b) => indexedDB.cmp(a.id, b.id))) ?? [];
  const completeLabel = t('已保存', 'Saved');
  const apply = (changes: Partial<Preferences>) => void perform(() => saveSettings(changes), completeLabel);
  const name = (item: Category) => settings.language === 'en' ? item.englishName : item.name;
  const templateName = (item: Template) => settings.language === 'en' ? item.englishTitle ?? item.title : item.title;

  async function download() {
    await perform(async () => {
      const url = URL.createObjectURL(await exportBackupFile());
      const link = document.createElement('a');
      link.href = url;
      link.download = `aimsinview-${today}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }, t('备份已导出', 'Backup exported'));
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setBackupError('');
    setReadingBackup(true);
    try {
      setConfirmation(await previewBackupFile(file));
    } catch {
      setBackupError(t('无法读取备份。请选择有效的 AimsInView JSON 备份文件。', 'Choose a valid AimsInView JSON backup.'));
    } finally {
      setReadingBackup(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!confirmation || busy) return;
    if (sync?.connected && (confirmation === 'reset' || (typeof confirmation !== 'string' && 'file' in confirmation))) return;
    if (confirmation === 'reset' && clearWord.trim() !== 'CLEAR') return;
    setBusy(true);
    setConfirmError('');
    try {
      if (confirmation === 'reset') {
        await resetData();
        regenerate();
      } else if (confirmation === 'clear-templates') {
        await db.templates.clear();
      } else if ('file' in confirmation) {
        await restoreBackupFile(confirmation);
        regenerate();
      } else {
        await db.templates.delete(confirmation.id);
      }
      setConfirmation(undefined);
    } catch (error) { setConfirmError(errorText(error, t)); }
    finally { setBusy(false); }
  }

  return <div className="page settings">
    <header className="page-intro"><div><h1>{t('设置', 'Settings')}</h1><p className="intro-note">{t('管理偏好、任务模板和本机数据。', 'Manage preferences, task templates, and local data.')}</p></div></header>
    <div className="settings-grid">
      <Section icon={<Cloud size={18} />} title={t('跨设备同步', 'Device sync')} sectionRef={syncSection}>
        {sync ? <SyncPanel t={t} sync={sync} settings={settings} /> : <p className="section-note">{t('此版本未配置云同步。', 'Cloud sync is not configured in this build.')}</p>}
      </Section>
      <Section icon={<Palette size={18} />} title={t('外观与偏好', 'Appearance and preferences')}>
        <div className="form-grid">
          <label>{t('软件语言', 'Language')}<select value={settings.language} onChange={(event) => apply({ language: event.target.value as Preferences['language'] })}>
            <option value="zh">中文</option><option value="en">English</option>
          </select></label>
          <label>{t('主题模式', 'Theme')}<select value={settings.theme} onChange={(event) => apply({ theme: event.target.value as Preferences['theme'] })}>
            <option value="system">{t('跟随系统', 'System')}</option><option value="light">{t('浅色', 'Light')}</option><option value="dark">{t('深色', 'Dark')}</option>
          </select></label>
          <label>{t('默认首页', 'Start page')}<select value={settings.home === 'history' ? 'today' : settings.home} onChange={(event) => apply({ home: event.target.value as Preferences['home'] })}>
            {(['dashboard', 'today'] as const).map((page) => <option key={page} value={page}>{t(...pageNames[page])}</option>)}
          </select></label>
          <label>{t('每周开始日期', 'Week starts on')}<select value={settings.weekStartsOn} onChange={(event) => apply({ weekStartsOn: event.target.value === '0' ? 0 : 1 })}>
            <option value="1">{t('星期一', 'Monday')}</option><option value="0">{t('星期日', 'Sunday')}</option>
          </select></label>
        </div>
        <form className="zone-form" onSubmit={(event) => {
          event.preventDefault();
          if (validZone(zone.trim())) apply({ zone: zone.trim() });
        }}>
          <label>{t('时区', 'Time zone')}<input list="time-zones" value={zone} onChange={(event) => setZone(event.target.value)} /></label>
          <datalist id="time-zones">{['Europe/London', 'Europe/Paris', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Singapore', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'].map((item) => <option key={item} value={item} />)}</datalist>
          <button className="secondary" disabled={!validZone(zone.trim()) || settings.zone === zone.trim()}>{t('应用', 'Apply')}</button>
        </form>
        <fieldset className="theme-picker"><legend>{t('主题色', 'Accent colour')}</legend>
          <div className="swatches">
            {themeColors.map((color) => <button type="button" key={color} className="swatch" style={{ backgroundColor: color }}
              aria-label={color} aria-pressed={settings.accent === color} onClick={() => apply({ accent: color })} />)}
            <label className="custom-color">{t('自定义颜色', 'Custom colour')}<input type="color" value={customColor}
              onChange={(event) => setCustomColor(event.target.value.toUpperCase())} /></label>
            <button className="secondary" disabled={customColor === settings.accent} onClick={() => apply({ accent: customColor })}>{t('应用颜色', 'Apply colour')}</button>
          </div>
        </fieldset>
        <label className="check-label"><input type="checkbox" checked={settings.animation} onChange={(event) => apply({ animation: event.target.checked })} />{t('显示完成动画', 'Show completion animations')}</label>
        <label className="check-label"><input type="checkbox" checked={settings.sound} onChange={(event) => apply({ sound: event.target.checked })} />{t('播放完成提示音', 'Play completion sound')}</label>
        <label className="check-label"><input type="checkbox" checked={settings.completedLast} onChange={(event) => apply({ completedLast: event.target.checked })} />{t('已完成任务移至底部', 'Move completed tasks to the bottom')}</label>
      </Section>

      <Section icon={<HardDrive size={18} />} title={t('数据与备份', 'Data and backups')}>
        <p className="section-note">{t('任务和设置保存在当前浏览器中。清除网站数据、移除应用或系统回收存储可能丢失记录。请定期导出备份并保存在安全位置。', 'Tasks and settings live in this browser. Clearing site data, removing the app, or storage eviction can erase records. Export a backup regularly and keep it somewhere safe.')}</p>
        <div className="backup-actions">
          <button className="secondary" onClick={() => void download()}><Download size={18} />{t('导出 JSON 备份', 'Export JSON backup')}</button>
          <button className="secondary" disabled={sync?.connected || readingBackup} onClick={() => fileInput.current?.click()}><Upload size={18} />{t('从 JSON 恢复', 'Restore from JSON')}</button>
          <input ref={fileInput} hidden type="file" accept=".json,application/json" aria-label={t('选择 JSON 备份', 'Choose JSON backup')} onChange={(event) => void readFile(event)} />
        </div>
        {readingBackup && <p className="section-note" role="status">{t('正在检查备份…', 'Checking backup…')}</p>}
        {backupError && <p className="field-error" role="alert">{backupError}</p>}
        <div className="settings-local"><Database size={18} /><div><strong>{t('本机存储', 'Local storage')}</strong><small>{t('可用 JSON 备份在设备之间手动迁移。', 'Use a JSON backup to transfer data between devices.')}</small></div></div>
        {sync?.connected && <p className="section-note">{t('恢复备份或清除本机数据前，请先在此设备退出账号。', 'Sign out on this device before restoring a backup or clearing local data.')}</p>}
        <button className="text-button danger-text" disabled={sync?.connected} onClick={() => { setClearWord(''); setConfirmation('reset'); }}><Trash2 size={17} />{t('清除个人数据', 'Clear personal data')}</button>
      </Section>

      <Section icon={<Layers3 size={18} />} title={t('分类管理', 'Categories')}>
        <div className="management-list">
          {categories.map((item, index) => <div className="management-row" key={item.id}>
            <CategoryIcon category={item} /><div className="management-name"><strong>{name(item)}</strong></div>
            <div className="management-actions">
              <button className="icon-button" aria-label={t(`上移 ${name(item)}`, `Move ${name(item)} up`)} disabled={!index}
                onClick={() => void perform(() => reorderCategory(item, categories[index - 1]))}><ArrowUp size={16} /></button>
              <button className="icon-button" aria-label={t(`下移 ${name(item)}`, `Move ${name(item)} down`)} disabled={index === categories.length - 1}
                onClick={() => void perform(() => reorderCategory(item, categories[index + 1]))}><ArrowDown size={16} /></button>
              <button className="icon-button" aria-label={t(`编辑 ${name(item)}`, `Edit ${name(item)}`)} onClick={() => setCategoryEditor(item)}><Pencil size={16} /></button>
              <button className="icon-button danger-text" aria-label={t(`删除分类 ${name(item)}`, `Delete category ${name(item)}`)}
                onClick={() => { setConfirmError(''); void perform(async () => setFolderRemoval({ item, ...await categoryImpact(item.id, today) })); }}><Trash2 size={16} /></button>
            </div>
          </div>)}
        </div>
        <button className="text-button" onClick={() => setCategoryEditor('new')}><Plus size={17} />{t('添加分类', 'Add category')}</button>
      </Section>

      <Section icon={<LayoutTemplate size={18} />} title={t('任务模板', 'Task templates')}>
        {!templates.length && <p className="section-note">{t('暂无模板。', 'No templates yet.')}</p>}
        {[uncategorized, ...categories].map((category) => {
          const items = templates.filter((item) => item.categoryId === category.id).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
          if (!items.length) return null;
          return <details className="settings-disclosure" key={category.id}><summary>{name(category)} <span>{items.length}</span></summary>
            {items.map((item, index) => <div className="management-row template-row" key={item.id}>
              <div className="management-name"><strong>{templateName(item)}</strong></div>
              <div className="management-actions">
                <button className="icon-button" aria-label={t('上移模板', 'Move template up')} disabled={!index}
                  onClick={() => void perform(() => reorderTemplate(item, items[index - 1]))}><ArrowUp size={16} /></button>
                <button className="icon-button" aria-label={t('下移模板', 'Move template down')} disabled={index === items.length - 1}
                  onClick={() => void perform(() => reorderTemplate(item, items[index + 1]))}><ArrowDown size={16} /></button>
                <button className="icon-button" aria-label={t('编辑模板', 'Edit template')} onClick={() => setTemplateEditor(item)}><Pencil size={16} /></button>
                <button className="icon-button danger-text" aria-label={t('删除模板', 'Delete template')} onClick={() => setConfirmation(item)}><Trash2 size={16} /></button>
                {!category.archived && <button className="text-button compact" onClick={() => useTemplate(item)}>{t('使用', 'Use')}</button>}
              </div>
            </div>)}
          </details>;
        })}
        <div className="backup-actions">
          <button className="text-button" onClick={() => setTemplateEditor('new')}><Plus size={17} />{t('添加模板', 'Add template')}</button>
          {templates.length > 0 && <button className="text-button danger-text" onClick={() => setConfirmation('clear-templates')}><Trash2 size={17} />{t('清空模板', 'Clear templates')}</button>}
        </div>
      </Section>

      <Section icon={<Repeat2 size={18} />} title={t('重复任务', 'Repeating tasks')}>
        {!series.length && <p className="section-note">{t('暂无重复任务。添加任务时可在高级设置里选择重复规则。', 'No repeating tasks. Choose a repeat rule in a new task’s advanced options.')}</p>}
        {series.map((task) => <div key={task.id} className="management-row">
          <div className="management-name"><strong>{task.title}</strong>{task.archived && <small>{t('已归档', 'Archived')}</small>}</div>
          <div className="management-actions">
            <button className="icon-button" aria-label={t(`编辑 ${task.title}`, `Edit ${task.title}`)} onClick={() => editSeries(task)}><Pencil size={16} /></button>
            <button className="text-button compact" onClick={() => void perform(async () => { await setSeriesArchived(task.id, !task.archived); if (task.archived) regenerate(); })}>
              {task.archived ? t('恢复', 'Restore') : t('归档', 'Archive')}
            </button>
          </div>
        </div>)}
      </Section>
    </div>

    {categoryEditor && <CategoryEditor item={categoryEditor === 'new' ? undefined : categoryEditor} t={t} close={() => setCategoryEditor(undefined)} />}
    {templateEditor && <TemplateEditor item={templateEditor === 'new' ? undefined : templateEditor} categories={[uncategorized, ...categories]} language={settings.language} t={t} close={() => setTemplateEditor(undefined)} />}
    {folderRemoval && <Dialog title={t('删除分类', 'Delete category')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && setFolderRemoval(undefined)}>
      <form className="dialog-form" onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setConfirmError('');
        try { await deleteCategory(folderRemoval.item.id, today); setFolderRemoval(undefined); }
        catch (error) { setConfirmError(errorText(error, t)); }
        finally { setBusy(false); }
      }}>
        <p>{t(`「${name(folderRemoval.item)}」下有 ${folderRemoval.records} 项今日或未来任务、${folderRemoval.series} 个重复规则。删除后将移到「未分类」，以往的完成记录和分类名称会保留。`,
          `“${name(folderRemoval.item)}” has ${folderRemoval.records} tasks for today or later and ${folderRemoval.series} repeating rules. They will move to Uncategorized. Past completions and folder names will be kept.`)}</p>
        {confirmError && <p className="field-error" role="alert">{confirmError}</p>}
        <footer className="dialog-actions">
          <button className="secondary" type="button" disabled={busy} onClick={() => setFolderRemoval(undefined)}>{t('取消', 'Cancel')}</button>
          <button className="danger" disabled={busy}>{t('确认删除', 'Confirm deletion')}</button>
        </footer>
      </form>
    </Dialog>}
    {confirmation && <Dialog title={confirmation === 'reset' ? t('清除个人数据', 'Clear personal data') :
      confirmation === 'clear-templates' ? t('清空模板', 'Clear templates') : 'file' in confirmation ? t('确认恢复备份', 'Confirm restore') : t('删除模板', 'Delete template')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && setConfirmation(undefined)}>
      <form className="dialog-form" onSubmit={confirm}>
        {confirmation === 'reset' ? <>
          <p>{t('这会永久删除当前浏览器的所有个人记录，并恢复默认分类和设置。请先导出备份。', 'This permanently deletes personal records in this browser and resets categories and settings. Export a backup first.')}</p>
          <label>{t('输入 CLEAR 以确认', 'Type CLEAR to confirm')}<input autoFocus autoComplete="off" value={clearWord} onChange={(event) => setClearWord(event.target.value)} /></label>
        </> : confirmation === 'clear-templates'
          ? <p>{t(`删除全部 ${templates.length} 个模板？已创建的任务和完成记录会保留。`, `Delete all ${templates.length} templates? Existing tasks and completions will be kept.`)}</p>
          : 'file' in confirmation ? <>
            <p>{t(`备份含 ${confirmation.counts.records} 条任务执行记录、${confirmation.counts.tasks} 项任务、${confirmation.counts.quickNotes ?? '—'} 条随手记和 ${confirmation.counts.countdowns ?? '—'} 个倒计时。`,
              `This backup contains ${confirmation.counts.records} task records, ${confirmation.counts.tasks} tasks, ${confirmation.counts.quickNotes ?? '—'} quick notes, and ${confirmation.counts.countdowns ?? '—'} countdowns.`)}</p>
            <p>{t('恢复将替换当前浏览器中备份所含的记录和设置。建议先导出当前数据。', 'Restoring replaces the records and settings included in this backup. Export your current data first.')}</p>
            {busy && <p role="status">{t('正在恢复备份…', 'Restoring backup…')}</p>}
          </>
          : <p>{t(`删除模板「${templateName(confirmation)}」？通过此模板创建的任务会保留。`, `Delete “${templateName(confirmation)}”? Tasks created from it will be kept.`)}</p>}
        {confirmError && <p className="field-error" role="alert">{confirmError}</p>}
        <footer className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={() => setConfirmation(undefined)}>{t('取消', 'Cancel')}</button>
          <button className="danger" disabled={busy || (confirmation === 'reset' && clearWord.trim() !== 'CLEAR')}>{t('确认', 'Confirm')}</button></footer>
      </form>
    </Dialog>}
  </div>;
}

function TemplateEditor({ item, categories, language, t, close }: {
  item?: Template; categories: Category[]; language: Preferences['language']; t: Translate; close: () => void;
}) {
  type Draft = Pick<Template, 'title' | 'englishTitle' | 'categoryId' | 'priority'>;
  const [draft, setDraft] = useState<Draft>({ title: item?.title ?? '', englishTitle: item?.englishTitle, categoryId: item?.categoryId ?? uncategorized.id, priority: item?.priority ?? 'medium' });
  const initialNote = taskNoteText(item);
  const [note, setNote] = useState(initialNote);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setField = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const noteFields = note === initialNote ? {} : taskNoteFields(note);
    if (!noteFields) {
      setError(t('备注太长，请缩短后再保存。', 'This note is too long. Shorten it before saving.'));
      return;
    }
    setBusy(true);
    setError('');
    try { await saveTemplate({ ...draft, ...noteFields }, item?.id); close(); }
    catch (error) { setError(errorText(error, t)); }
    finally { setBusy(false); }
  }
  return <Dialog title={item ? t('编辑模板', 'Edit template') : t('添加模板', 'Add template')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{t('模板名称', 'Template name')}<input autoFocus required maxLength={120} value={draft.title} onChange={(event) => setField('title', event.target.value)} /></label>
      <label>{t('英文名称（可选）', 'English name (optional)')}<input maxLength={120} value={draft.englishTitle ?? ''}
        onChange={(event) => setField('englishTitle', event.target.value || undefined)} /></label>
      <div className="form-grid">
        <label>{t('所属分类', 'Category')}<select value={draft.categoryId} onChange={(event) => setField('categoryId', event.target.value)}>
          {categories.map((category) => <option key={category.id} value={category.id}>{language === 'zh' ? category.name : category.englishName}</option>)}
        </select></label>
        <label>{t('优先级', 'Priority')}<select value={draft.priority} onChange={(event) => setField('priority', event.target.value as Template['priority'])}>
          {priorities.map((item) => <option key={item} value={item}>{t(priorityNames[item][0], priorityNames[item][1])}</option>)}
        </select></label>
      </div>
      <label>{t('备注', 'Notes')}<textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={close}>{t('取消', 'Cancel')}</button>
        <button className="primary" disabled={busy}>{t('保存', 'Save')}</button></footer>
    </form>
  </Dialog>;
}
