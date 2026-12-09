import { useId, useState, type FormEvent } from 'react';
import type { Settings } from '../database/schema';
import type { Translate } from '../i18n';
import { needsContentConsent, reviewSync, type SyncPlan } from './engine';
import type { DeferralChoices, Resolution } from './merge';
import type { useSync } from './provider';
import { syncStatusText } from './status';

const preferenceLabels: Record<string, [string, string]> = {
  language: ['软件语言', 'Language'], theme: ['主题模式', 'Theme'], accent: ['主题色', 'Accent colour'],
  zone: ['时区', 'Time zone'], weekStartsOn: ['每周开始日期', 'Week starts on'], home: ['默认首页', 'Start page'],
  animation: ['完成动画', 'Completion animations'], sound: ['提示音', 'Completion sound'], completedLast: ['已完成任务排序', 'Completed task order'],
};

export function SyncPanel({ sync, settings, t }: { sync: NonNullable<ReturnType<typeof useSync>>; settings: Settings; t: Translate }) {
  const [choice, setChoice] = useState<{ plan: SyncPlan; resolution?: Resolution; deferrals?: DeferralChoices }>();
  const selection = choice?.plan === sync.plan ? choice : undefined;
  const resolution = selection?.resolution;
  const versionId = useId();
  const plan = sync.plan;
  const review = plan && reviewSync(plan, resolution, selection?.deferrals);
  const deferrals = review?.conflicts.filter((item) => 'deviceDate' in item) ?? [];
  const versions = review?.conflicts.filter((item) => !('deviceDate' in item)) ?? [];
  const errors: Record<string, string> = {
    SYNC_LOGIN: t('登录失败，请检查邮箱和密码。', 'Sign-in failed. Check your email and password.'),
    SYNC_ACCOUNT: t('本机已关联另一个账号。请使用原账号。', 'This device belongs to another account. Use the original account.'),
    SYNC_CLOUD_MISSING: t('云端版本找不到或已回退。已暂停同步，请先导出本机备份。', 'The cloud version is missing or older than expected. Sync is paused. Export a local backup.'),
    SYNC_RETRY: sync.plan ? t('记录已更新。请核对新的预览后重试。', 'Records changed. Review the updated preview and retry.')
      : t('同步期间有新改动，将在下次同步时继续处理。', 'Changes were made during sync. They will be checked on the next sync.'),
    SYNC_CONSENT: t('请先预览并确认完整内容同步。', 'Preview and confirm all-content sync first.'),
    SYNC_SERVER_UPGRADE: t('云端尚未启用新版同步。本机内容已保留。', 'The server has not enabled the new sync version. Your device still holds your data.'),
    INVALID_BACKUP: t('合并结果包含不一致的关联，尚未应用。请保留备份。', 'The merged records have inconsistent links. Changes were held back. Keep a backup.'),
  };
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await sync.signIn(String(values.get('email')).trim(), String(values.get('password')));
    form.reset();
  }

  return <>
    <p className="section-note">{t('用同一账号在 Mac、iPhone 和 iPad 同步任务、历史、分类、模板、随手记原文、倒计时和偏好。', 'Use the same account on your Mac, iPhone and iPad to sync tasks, history, categories, templates, full notes, countdowns and preferences.')}</p>
    {!sync.session ? <form onSubmit={(event) => void signIn(event)}>
      <div className="form-grid">
        <label>{t('邮箱', 'Email')}<input type="email" name="email" autoComplete="username" required /></label>
        <label>{t('密码', 'Password')}<input type="password" name="password" autoComplete="current-password" required /></label>
      </div>
      <button className="secondary" disabled={sync.busy || sync.offline}>{t('登录', 'Sign in')}</button>
    </form> : <>
      <p role="status">{syncStatusText(sync.status, sync.lastSync, settings, t)}</p>
      <p className="section-note">{sync.session.user.email}</p>
      {!sync.plan && <>
        {(!sync.connected || sync.upgradeRequired) && <p className="section-note">{t('先看本机和账号里的内容合在一起会是什么样。预览不会上传或修改记录。', 'See what your device and account data would look like together. Previewing does not upload or change records.')}</p>}
        {sync.upgradeRequired && <p className="section-note">{t('确认后恢复自动同步。', 'Confirm to resume automatic sync.')}</p>}
        <div className="backup-actions">
          {sync.connected && !sync.upgradeRequired
            ? <button className="primary" disabled={sync.busy || sync.offline} onClick={() => void sync.syncNow()}>{t('立即同步', 'Sync now')}</button>
            : <button className="primary" disabled={sync.busy || sync.offline} onClick={() => void sync.preview()}>{t('预览同步', 'Preview sync')}</button>}
          <button className="secondary" disabled={sync.busy} onClick={() => void sync.signOut()}>{t('在本机退出', 'Sign out on this device')}</button>
        </div>
      </>}
    </>}
    {sync.plan && review && <div className="settings-local sync-preview">
        <strong>{t('同步预览', 'Sync preview')}</strong>
        <p className="section-note">{t('预览不会上传或修改记录。确认后才会把合并结果保存到这台设备和账号里，之后会自动同步。', 'Previewing does not upload or change records. Confirm to save the merged result to this device and account and turn on automatic sync.')}</p>
        <p className="section-note">{t(
          `本机 ${sync.plan.device.records.length} 条任务记录 · 云端 ${sync.plan.cloud?.snapshot.records.length ?? 0} 条 · 合并后 ${review.snapshot.records.length} 条`,
          `Device ${sync.plan.device.records.length} task records · Cloud ${sync.plan.cloud?.snapshot.records.length ?? 0} · Merged ${review.snapshot.records.length}`,
        )}</p>
        {needsContentConsent(sync.plan) && <>
          <p>{t(
            `本次会同步本机 ${sync.plan.device.quickNotes?.length ?? 0} 条随手记原文（含转换关系）及 ${sync.plan.device.countdowns?.length ?? 0} 条倒计时。`,
            `This includes the full text and task links of ${sync.plan.device.quickNotes?.length ?? 0} local notes and ${sync.plan.device.countdowns?.length ?? 0} local countdowns.`,
          )}</p>
          <p className="section-note">{sync.plan.cloud?.snapshot.contentV2
            ? t('本机会采用账号里的偏好。', 'This device will use the account’s preferences.')
            : t('账号会采用这台设备的偏好。', 'The account will use this device’s preferences.')}</p>
        </>}
        {plan && deferrals.length > 0 && <section className="sync-conflicts" aria-labelledby={`${versionId}-deferrals`}>
          <h3 id={`${versionId}-deferrals`}>{t('选择要保留的延期日期', 'Choose which postponed dates to keep')}</h3>
          {deferrals.map((item) => <label key={item.id}>
            {item.label}
            <select value={selection?.deferrals?.[item.id] ?? ''} onChange={(event) => {
              const value = event.target.value as Resolution | '';
              setChoice({ ...selection, plan, deferrals: { ...selection?.deferrals, [item.id]: value || undefined } });
            }}>
              <option value="">{t('选择要保留的日期', 'Choose the date to keep')}</option>
              <option value="device">{t(`${item.deviceDate}（本机）`, `${item.deviceDate} (this device)`)}</option>
              <option value="cloud">{t(`${item.cloudDate}（云端）`, `${item.cloudDate} (cloud)`)}</option>
            </select>
          </label>)}
        </section>}
        {versions.length > 0 && <section className="sync-conflicts" aria-labelledby={`${versionId}-title`}>
          <h3 id={`${versionId}-title`}>{t(`有 ${versions.length} 条记录需要你选择`, versions.length === 1 ? '1 record needs your choice' : `${versions.length} records need your choice`)}</h3>
          <p>{t('这台设备和账号里有不同的修改。以下记录会使用同一个选择。', 'This device and your account have different changes. Your choice applies to all the records below.')}</p>
          <ul>{versions.slice(0, 8).map((item) => <li key={item.table + '/' + item.id}>
            {item.table === 'preferences' && preferenceLabels[item.id] ? t(...preferenceLabels[item.id]) : item.label}
          </li>)}</ul>
          {versions.length > 8 && <p>{t(`另有 ${versions.length - 8} 条也会使用此选择。`, `${versions.length - 8} more also use this choice.`)}</p>}
          <label htmlFor={versionId}>{t('保留哪个版本？', 'Which version do you want to keep?')}</label>
          <select id={versionId} aria-describedby={resolution ? undefined : `${versionId}-hint`} value={resolution ?? ''} onChange={(event) => {
            const value = event.target.value as Resolution | '';
            if (plan) setChoice({ ...selection, plan, resolution: value || undefined });
          }}>
            <option value="">{t('选择要保留的版本', 'Choose the version to keep')}</option>
            <option value="device">{t('保留这台设备上的版本', 'Keep the version on this device')}</option>
            <option value="cloud">{t('保留账号里的版本', 'Keep the version in your account')}</option>
          </select>
          {!resolution && <p id={`${versionId}-hint`} className="section-note">{t('选好后即可继续同步', 'Choose a version to continue syncing.')}</p>}
        </section>}
        <div className="backup-actions sync-preview-actions">
          <button className="primary" disabled={sync.busy || sync.offline || review.needsResolution}
            onClick={() => void sync.confirm(resolution, selection?.deferrals)}>{t('确认并开始同步', 'Confirm and start syncing')}</button>
          <button className="secondary" disabled={sync.busy} onClick={() => { setChoice(undefined); sync.cancel(); }}>{t('关闭预览', 'Close preview')}</button>
        </div>
    </div>}
    {sync.error && <p role="alert" className="field-error">{errors[sync.error] ?? t('同步暂不可用。请检查网络后重试。', 'Sync is unavailable. Check your connection and retry.')}</p>}
  </>;
}
