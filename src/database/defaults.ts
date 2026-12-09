import type { Category, Settings, Template } from './schema';

const seeds = [
  ['execution', '执行力', 'Execution', 'bolt', '#8B62D5'],
  ['english', '英语能力', 'English Mastery', 'languages', '#397FC4'],
  ['university', '大学学习', 'University Study', 'graduation', '#5974BD'],
  ['technical', '技术能力', 'Technical Skills', 'code', '#198382'],
  ['people', '人际交往', 'People Skills', 'users', '#B75C86'],
  ['health', '身体健康', 'Physical Health', 'heart', '#B05F4F'],
  ['development', '个人发展', 'Personal Development', 'sprout', '#50864D'],
] as const;

export function defaultCategories(now: string): Category[] {
  return seeds.map(([id, name, englishName, icon, color], order) => ({
    id, name, englishName, icon, color, order, archived: false, createdAt: now, updatedAt: now,
  }));
}

const templates: Record<string, ReadonlyArray<readonly [string, string, number?]>> = {
  execution: [
    ['起床后45分钟不碰手机', 'Avoid the phone for 45 minutes after waking'],
    ['确定今日最重要的三件事', 'Choose today’s three priorities'],
    ['优先执行最重要的任务', 'Start with the most important task'],
    ['不刷短视频干扰学习', 'Avoid short videos while studying'],
    ['遇到困难先独立尝试解决', 'Try solving a problem independently first'],
    ['不随意增加新的学习计划', 'Stick to the current study plan'],
    ['睡前进行5分钟复盘', 'Reflect for five minutes before bed', 5],
  ],
  english: [['阅读', 'Reading', 15], ['听力', 'Listening', 15], ['口语', 'Speaking', 15], ['写作', 'Writing', 10], ['词汇', 'Vocabulary', 5]],
  university: [['微观经济学', 'Microeconomics'], ['高等数学', 'Advanced Mathematics'], ['线性代数', 'Linear Algebra'], ['统计学', 'Statistics'], ['R 编程', 'R Programming'], ['课程作业', 'Coursework'], ['课堂复习', 'Lecture Review']],
  technical: [['计算思维', 'Computational Thinking'], ['Python', 'Python'], ['数据结构', 'Data Structures'], ['算法', 'Algorithms'], ['SQL', 'SQL'], ['NumPy', 'NumPy'], ['Pandas', 'Pandas'], ['机器学习', 'Machine Learning'], ['独立项目', 'Independent Projects']],
  people: [['主动开启一次对话', 'Start a conversation'], ['练习表达观点', 'Practise expressing a point of view'], ['练习主动倾听', 'Practise active listening'], ['练习提问', 'Practise asking questions'], ['复盘一次社交互动', 'Reflect on a social interaction']],
  health: [['体态训练', 'Posture training'], ['适量运动', 'Moderate exercise'], ['户外活动', 'Spend time outdoors'], ['保证充足睡眠', 'Get enough sleep']],
  development: [['独立阅读', 'Read independently'], ['深度思考', 'Think deeply'], ['阅读理解训练', 'Practise reading comprehension'], ['信息整合训练', 'Practise synthesising information'], ['每日反思', 'Daily reflection']],
};

export function defaultTemplates(now: string): Template[] {
  return Object.entries(templates).flatMap(([categoryId, items]) => items.map(([title, englishTitle, plannedMinutes], order) => ({
    id: `seed-${categoryId}-${order}`, title, englishTitle, plannedMinutes, categoryId, order,
    description: '', notes: '', priority: 'medium', archived: false, createdAt: now, updatedAt: now,
  })));
}

export function defaultSettings(now: string): Settings {
  return {
    id: 'preferences', language: 'zh', theme: 'system', accent: '#6253D8', home: 'dashboard',
    zone: 'Europe/London', weekStartsOn: 1, animation: true, sound: false, completedLast: true,
    createdAt: now, updatedAt: now,
  };
}

const legacyTemplates = new Map(defaultTemplates('1970-01-01T00:00:00.000Z').map((template) => [template.id, template]));

export function isLegacyTemplate(template: Template): boolean {
  const preset = legacyTemplates.get(template.id);
  return Boolean(preset && preset.title === template.title && preset.englishTitle === template.englishTitle &&
    preset.categoryId === template.categoryId && preset.priority === template.priority &&
    preset.plannedMinutes === template.plannedMinutes && !template.description && !template.notes &&
    !template.dueDate && !template.dueTime);
}
