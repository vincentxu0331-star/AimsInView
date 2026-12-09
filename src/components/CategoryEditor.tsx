import { useState, type FormEvent } from 'react';
import { categoryIcons, type Category } from '../database/schema';
import { saveCategory } from '../database/tasks';
import { errorText, type Translate } from '../i18n';
import { Dialog } from './dialog';

export function CategoryEditor({ item, t, close }: { item?: Category; t: Translate; close: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [english, setEnglish] = useState(item?.englishName ?? '');
  const [color, setColor] = useState(item?.color ?? '#6253D8');
  const [icon, setIcon] = useState<Category['icon']>(item?.icon ?? 'layers');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await saveCategory({ name: name.trim(), englishName: english.trim() || name.trim(), color, icon }, item?.id);
      close();
    } catch (error) { setError(errorText(error, t)); }
    finally { setBusy(false); }
  }
  const iconLabels: Record<Category['icon'], [string, string]> = {
    bolt: ['闪电', 'Bolt'], languages: ['语言', 'Languages'], graduation: ['学业', 'Study'], code: ['代码', 'Code'], users: ['人际', 'People'],
    heart: ['健康', 'Health'], sprout: ['成长', 'Growth'], layers: ['分层', 'Layers'], book: ['书本', 'Book'], target: ['目标', 'Target'],
  };
  return <Dialog title={item ? t('编辑分类', 'Edit category') : t('添加分类', 'Add category')} closeLabel={t('关闭', 'Close')} onClose={() => !busy && close()}>
    <form className="dialog-form" onSubmit={submit}>
      <label>{t('分类名称', 'Category name')}<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>{t('英文显示名称（可选）', 'English display name (optional)')}<input maxLength={120} value={english} onChange={(event) => setEnglish(event.target.value)} /></label>
      <div className="form-grid">
        <label>{t('图标', 'Icon')}<select value={icon} onChange={(event) => setIcon(event.target.value as Category['icon'])}>
          {categoryIcons.map((item) => <option key={item} value={item}>{t(...iconLabels[item])}</option>)}
        </select></label>
        <label>{t('分类颜色', 'Category colour')}<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <footer className="dialog-actions"><button className="secondary" type="button" disabled={busy} onClick={close}>{t('取消', 'Cancel')}</button>
        <button className="primary" disabled={busy}>{t('保存', 'Save')}</button></footer>
    </form>
  </Dialog>;
}

