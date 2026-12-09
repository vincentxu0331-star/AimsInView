import type { Category, TaskRecord } from './schema';

export const uncategorized: Category = {
  id: 'uncategorized', name: '未分类', englishName: 'Uncategorized', icon: 'layers',
  color: '#737373', order: 0, archived: false, createdAt: '1970-01-01T00:00:00.000Z', updatedAt: '1970-01-01T00:00:00.000Z',
};

export function categoryFields(category: Pick<Category, 'id' | 'name' | 'englishName' | 'color'>): Pick<TaskRecord, 'categoryId' | 'categoryName' | 'categoryEnglishName' | 'categoryColor'> {
  return { categoryId: category.id, categoryName: category.name, categoryEnglishName: category.englishName, categoryColor: category.color };
}
