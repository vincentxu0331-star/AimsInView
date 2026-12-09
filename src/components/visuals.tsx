import {
  Activity, BookOpen, Code2, GraduationCap, HeartPulse, Languages, Layers3, Sprout, Target, UsersRound, Zap,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Category } from '../database/schema';
import type { Translate } from '../i18n';
import { progress } from '../utils/progress';

export const icons = {
  bolt: Zap, languages: Languages, graduation: GraduationCap, code: Code2, users: UsersRound,
  heart: HeartPulse, sprout: Sprout, layers: Layers3, book: BookOpen, target: Target,
};

export function Brand() {
  return <span className="brand-mark"><Activity size={23} strokeWidth={2.35} aria-hidden="true" /></span>;
}

export function categoryStyle(color: string): CSSProperties {
  return { '--category-color': color } as CSSProperties;
}

export function CategoryIcon({ category }: { category: Pick<Category, 'icon' | 'color'> }) {
  const Icon = icons[category.icon];
  return <span className="category-icon" style={categoryStyle(category.color)}><Icon size={18} aria-hidden="true" /></span>;
}

export function ProgressBar({ percent, label }: { percent: number | null; label: string }) {
  if (percent == null) return <div className="progress-track" aria-hidden="true" />;
  return <div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={percent}>
    <div className="progress-fill" style={{ width: `${percent}%` }} />
  </div>;
}

export function ProgressRing({ percent, t }: { percent: number | null; t: Translate }) {
  return <div className="ring" role="img" aria-label={percent == null ? t('暂无有效任务', 'No eligible tasks') : t(`完成率 ${percent}%`, `${percent}% complete`)}>
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle className="ring-track" cx="75" cy="75" r="64" />
      <circle className="ring-fill" cx="75" cy="75" r="64" pathLength="100" strokeDasharray="100" strokeDashoffset={100 - (percent ?? 0)} />
    </svg>
    <div className="ring-copy" aria-hidden="true">
      <strong>{percent == null ? '—' : <>{percent}<small>%</small></>}</strong>
      <span>{percent == null ? t('暂无任务', 'No tasks') : t('完成率', 'Complete')}</span>
    </div>
  </div>;
}

export function Counts({ values, t }: { values: ReturnType<typeof progress>; t: Translate }) {
  return <dl className="counts">
    <div><dt><i className="count-dot total" />{t('任务总数', 'Total tasks')}</dt><dd>{values.total}</dd></div>
    <div><dt><i className="count-dot complete" />{t('已完成', 'Completed')}</dt><dd>{values.completed}</dd></div>
    <div><dt><i className="count-dot remaining" />{t('待完成', 'Remaining')}</dt><dd>{values.left}</dd></div>
  </dl>;
}
