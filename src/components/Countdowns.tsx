import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, Pencil, Plus, Timer, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { saveCountdown } from '../database/countdowns';
import { db } from '../database/db';
import type { Countdown } from '../database/schema';
import { errorText, type Translate } from '../i18n';
import { countdownDuration, countdownProgress } from '../utils/countdown';
import { dateTimeInZone, localDateTime } from '../utils/dates';
import { Dialog } from './dialog';
import type { Perform } from './TaskList';
import { ProgressBar } from './visuals';

function CountdownEditor({ event, zone, t, close }: { event?: Countdown; zone: string; t: Translate; close: () => void }) {
  const [title, setTitle] = useState(event?.title ?? '');
  const [initialStart] = useState(() => event ? new Date(event.startsAt) : new Date());
  const originalStart = localDateTime(zone, initialStart);
  const originalEnd = event ? localDateTime(zone, new Date(event.endsAt)) : '';
  const [start, setStart] = useState(originalStart);
  const [end, setEnd] = useState(originalEnd);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (busy) return;
    if (!title.trim()) return setError(t('请输入事件名称。', 'Enter an event name.'));
    const startsAt = start === originalStart ? initialStart : dateTimeInZone(start, zone);
    const endsAt = event && end === originalEnd ? new Date(event.endsAt) : dateTimeInZone(end, zone);
    if (!startsAt || !endsAt) return setError(t('此日期或时间在当前时区无效。', 'This date or time is invalid in the current time zone.'));
    if (endsAt <= startsAt) return setError(t('截止时间必须晚于开始时间。', 'The deadline must be after the start.'));
    setError('');
    setBusy(true);
    try {
      await saveCountdown({ title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() }, event);
      close();
    } catch (failure) { setError(errorText(failure, t)); }
    finally { setBusy(false); }
  }

  return <Dialog title={event ? t('编辑倒计时', 'Edit countdown') : t('添加倒计时', 'Add countdown')}
    closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{t('事件名称', 'Event name')}<input required autoFocus maxLength={120} value={title} onChange={(input) => setTitle(input.target.value)} /></label>
      <label>{t('开始日期和时间', 'Start date and time')}<input required type="datetime-local" value={start} onChange={(input) => setStart(input.target.value)} /></label>
      <label>{t('截止日期和时间', 'Deadline date and time')}<input required type="datetime-local" value={end} onChange={(input) => setEnd(input.target.value)} /></label>
      <p className="section-note">{t(`时区 ${zone}`, `Time zone ${zone}`)}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" className="secondary" disabled={busy} onClick={close}>{t('取消', 'Cancel')}</button>
        <button type="submit" className="primary" disabled={busy}>{t('保存', 'Save')}</button>
      </footer>
    </form>
  </Dialog>;
}

export function Countdowns({ zone, t, perform }: { zone: string; t: Translate; perform: Perform }) {
  const [now, setNow] = useState(Date.now);
  const [editor, setEditor] = useState<Countdown | 'new'>();
  const [removal, setRemoval] = useState<Countdown>();
  const [deleting, setDeleting] = useState(false);
  const events = useLiveQuery(() => db.countdowns.toArray());

  useEffect(() => {
    const update = () => setNow(Date.now());
    const interval = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    window.addEventListener('pageshow', update);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', update);
      window.removeEventListener('pageshow', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const sorted = (events ?? []).map((event) => ({ event, ...countdownProgress(event, now) }))
    .sort((a, b) => Date.parse(a.event.endsAt) - Date.parse(b.event.endsAt));
  const active = sorted.filter(({ status }) => status !== 'expired');
  const expired = sorted.filter(({ status }) => status === 'expired').reverse();

  function renderRows(rows: typeof sorted) {
    return <ul className="countdown-list">{rows.map(({ event, status, tone, usedPercent, remainingPercent, remaining, elapsed }) => {
      const description = status === 'expired' ? t('已截止', 'Ended') : status === 'upcoming' ? t('未开始', 'Not started')
        : tone === 'green' ? t('时间充足', 'Time available') : tone === 'yellow' ? t('注意时间', 'Watch the time') : t('剩余不超过一半', 'Half the time or less');
      const percent = Number(remainingPercent.toFixed(1));
      const timeLeft = countdownDuration(remaining, t);
      const timeUsed = countdownDuration(elapsed, t);
      return <li className="countdown-row" key={event.id}>
        <div className="countdown-copy">
          <h3>{event.title}</h3>
          <p>{t(`还剩 ${timeLeft}`, `${timeLeft} left`)}<span aria-hidden="true"> · </span>{t(`已过去 ${timeUsed}`, `${timeUsed} elapsed`)}</p>
          <div className="countdown-progress" data-tone={tone}>
            <ProgressBar percent={Number(usedPercent.toFixed(2))} label={t(`${event.title} · 已用时间比例`, `${event.title} · Elapsed time proportion`)} />
          </div>
          <p>{description}<span aria-hidden="true"> · </span>{t(`剩余 ${percent}%`, `${percent}% remaining`)}</p>
        </div>
        <div className="countdown-actions">
          <button type="button" className="icon-button" aria-label={t(`编辑倒计时：${event.title}`, `Edit countdown: ${event.title}`)}
            onClick={() => setEditor(event)}><Pencil size={16} aria-hidden="true" /></button>
          <button type="button" className="icon-button danger-text" aria-label={t(`删除倒计时：${event.title}`, `Delete countdown: ${event.title}`)}
            onClick={() => setRemoval(event)}><Trash2 size={17} aria-hidden="true" /></button>
        </div>
      </li>;
    })}</ul>;
  }

  return <section className="card countdown-card" aria-label={t('截止倒计时', 'Deadline countdowns')}>
    <div className="card-heading"><span className="section-icon"><Timer size={18} aria-hidden="true" /></span>
      <h2>{t('截止倒计时', 'Deadline countdowns')}</h2>
      <button type="button" className="text-button countdown-add" onClick={() => setEditor('new')}>
        <Plus size={18} aria-hidden="true" />{t('添加倒计时', 'Add countdown')}
      </button>
    </div>
    {events?.length === 0 && <p className="section-note">{t('添加一个想追踪的截止日期。', 'Add a deadline you want to track.')}</p>}
    {active.length > 0 && renderRows(active.slice(0, 3))}
    {active.length > 3 && <details className="countdown-disclosure">
      <summary><ChevronDown className="disclosure" size={16} aria-hidden="true" />{t(`更多倒计时（${active.length - 3}）`, `More countdowns (${active.length - 3})`)}</summary>
      {renderRows(active.slice(3))}
    </details>}
    {expired.length > 0 && <details className="countdown-disclosure">
      <summary><ChevronDown className="disclosure" size={16} aria-hidden="true" />{t(`已截止（${expired.length}）`, `Ended (${expired.length})`)}</summary>
      {renderRows(expired)}
    </details>}
    {editor && <CountdownEditor event={editor === 'new' ? undefined : editor} zone={zone} t={t} close={() => { setEditor(undefined); setNow(Date.now()); }} />}
    {removal && <Dialog title={t('删除倒计时', 'Delete countdown')} closeLabel={t('关闭', 'Close')} onClose={() => !deleting && setRemoval(undefined)}>
      <div className="dialog-form">
        <p>{t(`删除「${removal.title}」后无法撤销。`, `Deleting “${removal.title}” cannot be undone.`)}</p>
        <footer className="dialog-actions">
          <button type="button" className="secondary" disabled={deleting} onClick={() => setRemoval(undefined)}>{t('取消', 'Cancel')}</button>
          <button type="button" className="danger" disabled={deleting} onClick={async () => {
            setDeleting(true);
            await perform(() => db.countdowns.delete(removal.id), t('已删除倒计时', 'Countdown deleted'));
            setRemoval(undefined);
            setDeleting(false);
          }}>{t('确认删除', 'Delete countdown')}</button>
        </footer>
      </div>
    </Dialog>}
  </section>;
}
