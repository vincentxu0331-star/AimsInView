import type { Settings } from '../database/schema';
import type { Translate } from '../i18n';
import type { SyncStatus } from './provider';

export function syncStatusText(status: SyncStatus, lastSync: Date | undefined, settings: Settings, t: Translate): string {
  switch (status) {
    case 'local': return t('本地自动保存', 'Local autosave');
    case 'disabled': return t('本机保存 · 同步未开启', 'Saved here · Sync off');
    case 'offline': return t('离线', 'Offline');
    case 'offline-local': return t('离线 · 本机保存', 'Offline · Local autosave');
    case 'offline-pending': return t('离线 · 改动已保存', 'Offline · Changes saved');
    case 'working': return t('正在同步…', 'Syncing…');
    case 'pending': return t('已保存，等待同步', 'Saved · Waiting to sync');
    case 'synced': {
      const time = new Intl.DateTimeFormat(settings.language === 'zh' ? 'zh-CN' : 'en-GB', {
        hour: '2-digit', minute: '2-digit', timeZone: settings.zone,
      }).format(lastSync);
      return t(`已同步 · ${time}`, `Synced · ${time}`);
    }
    case 'checking': return t('等待同步检查', 'Waiting to check sync');
    case 'conflict': return t('需要选择版本', 'Choose a version');
    case 'review': return t('同步等待确认', 'Sync waiting for review');
    case 'upgrade': return t('需确认同步升级', 'Confirm sync upgrade');
    case 'error': return t('同步失败', 'Sync failed');
  }
}
