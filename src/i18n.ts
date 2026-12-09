import type { Page, Settings, TaskRecord } from './database/schema';

export type Language = Settings['language'];
export type Translate = (chinese: string, english: string) => string;
export const translate = (language: Language): Translate => (zh, en) => language === 'zh' ? zh : en;

export const pageNames: Record<Page, [string, string]> = {
  dashboard: ['总览', 'Dashboard'], today: ['今日任务', 'Today'], 'long-term': ['长期任务', 'Long-term tasks'], settings: ['设置', 'Settings'],
};

export const statusNames: Record<TaskRecord['status'], [string, string]> = {
  pending: ['未开始', 'Not started'], active: ['进行中', 'In progress'], completed: ['已完成', 'Completed'],
  skipped: ['已跳过', 'Skipped'], deferred: ['已延期', 'Postponed'], removed: ['已移除', 'Removed'],
};

export const priorityNames = { high: ['高', 'High'], medium: ['中', 'Medium'], low: ['低', 'Low'] } as const;

export function errorText(error: unknown, t: Translate): string {
  const messages: Record<string, string> = {
    REPEAT_DAY: t('首日未安排执行。请调整起始日或重复规则后再填写执行数据。', 'Nothing is scheduled on the first day. Adjust the start date or repeat rule before adding execution details.'),
    REPEAT_KIND: t('要停止后续重复，请通过任务菜单归档系列。', 'Archive the series from the task menu to stop future repeats.'),
    INVALID_DATES: t('日期范围无效。请检查起止日期。', 'Invalid date range. Check the start and end dates.'),
    INVALID_BACKUP: t('备份格式、版本或数据关系无效。', 'The backup format, version, or data relationships are invalid.'),
    MISSING: t('任务或分类已变更。请关闭窗口后重试。', 'The task or category changed. Close the dialog and try again.'),
    COUNTDOWN_MISSING: t('倒计时已删除。请关闭窗口后重试。', 'The countdown was deleted. Close the dialog and try again.'),
    NOTE_MISSING: t('随手记已删除。请关闭窗口后重试。', 'The note was deleted. Close the dialog and try again.'),
  };
  return (error instanceof Error ? messages[error.message] : undefined) ?? t('保存失败，请检查输入和浏览器存储空间后重试。', 'Could not save. Check your inputs and browser storage, then try again.');
}
