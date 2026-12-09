import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { EASE, mix, ramp } from './easing';
import { Pointer } from './PortfolioOrganize';
import layout from './feature-wall-layout.json';
import extraLayout from './feature-extra-layout.json';

export const WALL_FRAMES = 192;
const TILE_W = 460;
const TILE_H = 296;
const SCREEN_W = 426;
const SCREEN_H = 207;
const tiles = [
  { key: 'repeat', label: '重复任务', result: '周一、周五执行', at: 43, next: 61 },
  { key: 'template', label: '任务模板', result: '自动带入任务内容', at: 49, next: 68 },
  { key: 'dark', label: '深色模式', result: '已切到深色', at: 76 },
  { key: 'language', label: '中英切换', result: '界面切到 English', at: 85 },
  { key: 'accent', label: '自定义主题色', result: '青绿色已应用', at: 96 },
  { key: 'week', label: '每周起始日', result: '从周日开始', at: 106 },
  { key: 'export', label: '导出备份', result: 'JSON 文件', at: 119 },
  { key: 'restore', label: '恢复备份', result: '先预览备份内容', at: 133 },
] as const;

const followUps = [
  { title: '任务怎么调整', tiles: [
    { key: 'postpone', label: '任务延期', result: '原日期留记录', at: 43, next: 62 },
    { key: 'backfill', label: '历史补录', result: '补记到昨天', at: 51 },
    { key: 'states', label: '任务状态', result: '进行中 → 跳过', at: 71, next: 97 },
    { key: 'undo', label: '撤销完成', result: '回到未完成', at: 81 },
    { key: 'removed', label: '移除任务', result: '仍可查看记录', at: 99 },
    { key: 'filter', label: '按状态筛选', result: '只看已完成', at: 108 },
    { key: 'sort', label: '任务排序', result: '手动调整', at: 103, next: 140, stages: ['按优先级', '按截止时间', '手动调整'] },
    { key: 'drag', label: '拖拽换分类', result: '移到「课堂」', at: 134 },
  ] },
  { title: '安排与回顾', tiles: [
    { key: 'new-category', label: '新建分类', result: '添加「阅读计划」', at: 44 },
    { key: 'edit-category', label: '管理分类', result: '改名称、颜色和顺序', at: 53, next: 72 },
    { key: 'edit-task', label: '编辑任务', result: '加备注和优先级', at: 68 },
    { key: 'history', label: '查看历史', result: '回看指定日期', at: 81, next: 96 },
    { key: 'weekly', label: '每周统计', result: '完成率与连续打卡', at: 94 },
    { key: 'progress', label: '分类进度', result: '各分类分别统计', at: 105 },
    { key: 'timer-edit', label: '设置倒计时', result: '修改截止时间', at: 119, next: 138 },
    { key: 'timer-list', label: '多项倒计时', result: '展开已截止事件', at: 131 },
  ] },
  { title: '规则与数据', tiles: [
    { key: 'more-repeat', label: '更多重复规则', result: '每天、每月或间隔', at: 43, next: 61, stages: ['每天', '每月', '每隔几天'] },
    { key: 'archive', label: '归档重复任务', result: '结束后续安排', at: 51 },
    { key: 'template-edit', label: '管理模板', result: '创建并修改模板', at: 72 },
    { key: 'restore-all', label: '恢复备份', result: '任务已恢复', at: 84 },
    { key: 'devices', label: '跨设备同步', result: '同一条随手记', at: 92, next: 113, stages: ['Mac', 'iPad', 'iPhone'] },
    { key: 'sync-review', label: '同步预览', result: '选版本后继续', at: 101, next: 123 },
    { key: 'offline-open', label: '离线打开', result: '照样进应用', at: 119 },
    { key: 'offline-sync', label: '离线改动', result: '联网后同步', at: 136 },
  ] },
] as const;

export const ALL_WALL_FRAMES = WALL_FRAMES * (followUps.length + 1);

type Tile = {
  key: string; label: string; result: string; at: number; next?: number; stages?: readonly string[];
};

type Crop = { w: number; h: number };
type Point = { x: number; y: number };
type FeatureCapture = { before: Crop; after: Crop; middle?: Crop; pointer?: Point; nextPointer?: Point; dragTo?: Point };

function place({ w, h }: Crop) {
  const scale = Math.min(SCREEN_W / w, SCREEN_H / h);
  return { left: (SCREEN_W - w * scale) / 2, top: (SCREEN_H - h * scale) / 2,
    width: w * scale, height: h * scale, scale };
}

const captures: Record<string, FeatureCapture> = { ...layout, ...extraLayout };
function FeatureTile({ tile, index, frame }: { tile: Tile; index: number; frame: number }) {
  const source = captures[tile.key];
  const dragging = tile.key === 'drag' && source.pointer && source.dragTo;
  const dragProgress = ramp(frame, tile.at - 8, 8, EASE.smooth);
  const lightAt = 19 + index * 5;
  const trace = ramp(frame, lightAt, 13, EASE.out);
  const lit = ramp(frame, lightAt + 3, 12, EASE.out);
  const glow = trace * (1 - trace) * 4;
  const completedAt = tile.next ?? tile.at;
  const state = frame <= tile.at ? 'before'
    : frame <= completedAt && source.middle ? 'middle' : 'after';
  const current = place(source[state] ?? source.after);
  const changedAt = state === 'before' ? lightAt : state === 'middle' ? tile.at : completedAt;
  const settle = state === 'before' ? 1 : ramp(frame, changedAt, 5, EASE.out);
  const outcome = tile.stages ? 1 : ramp(frame, completedAt + 2, 9, EASE.out);
  const outcomeText = tile.stages?.[state === 'before' ? 0 : state === 'middle' ? 1 : 2] ?? tile.result;
  const pointerAt = (point: Point, crop: Crop, at: number) => {
    const bounds = place(crop);
    return <Pointer x={bounds.left + point.x * bounds.scale} y={bounds.top + point.y * bounds.scale}
      at={at} frame={frame} />;
  };

  return <article style={{
    position: 'relative', height: TILE_H, borderRadius: 25, background: '#fff', overflow: 'hidden',
    border: '1px solid #dad3ed', boxShadow: `0 8px 24px #33276314, 0 0 ${22 * glow}px rgba(110,86,218,${.43 * glow})`,
    opacity: lit, boxSizing: 'border-box',
  }}>
    <svg width={TILE_W} height={TILE_H} viewBox={`0 0 ${TILE_W} ${TILE_H}`} style={{
      position: 'absolute', inset: 0, zIndex: 1, opacity: glow, pointerEvents: 'none',
    }}>
      <rect x="2" y="2" width={TILE_W - 6} height={TILE_H - 6} rx="23" fill="none" stroke="#a28bed"
        strokeWidth="2.5" pathLength="100" strokeDasharray="24 76" strokeDashoffset={-100 * trace} />
    </svg>
    <div style={{
      display: 'flex', alignItems: 'baseline', justifyContent: 'space-between',
      gap: 8, padding: '16px 17px 13px', whiteSpace: 'nowrap',
    }}>
      <strong style={{ fontSize: 34, letterSpacing: '-.045em', color: '#282239' }}>{tile.label}</strong>
      <span style={{ fontSize: 22, fontWeight: 650, color: '#5b47ba',
        opacity: outcome, transform: `translateY(${6 * (1 - outcome)}px)` }}>{outcomeText}</span>
    </div>
    <div style={{
      position: 'relative', margin: '0 auto', width: SCREEN_W, height: SCREEN_H,
      borderRadius: 14, overflow: 'hidden', backgroundColor: '#f3effb', boxShadow: '0 0 0 1px #e8e2f2',
    }}>
      <Img src={staticFile(`feature-wall/${tile.key}-${state}.png`)} style={{
        position: 'absolute', left: current.left, top: current.top, width: current.width, height: current.height,
        opacity: mix(.68, 1, settle), transform: `scale(${mix(.986, 1, settle)})`,
      }} />
      {dragging && frame >= tile.at - 8 && frame <= tile.at && (() => {
        const bounds = place(source.before);
        const start = source.pointer!;
        const end = source.dragTo!;
        return <Pointer frame={frame} at={tile.at} drag
          x={bounds.left + mix(start.x, end.x, dragProgress) * bounds.scale}
          y={bounds.top + mix(start.y, end.y, dragProgress) * bounds.scale} />;
      })()}
      {!dragging && source.pointer && pointerAt(source.pointer, source.before, tile.at)}
      {tile.next !== undefined && source.middle && source.nextPointer && pointerAt(source.nextPointer, source.middle, tile.next)}
    </div>
  </article>;
}

function WallPage({ frame, title, pageTiles }: { frame: number; title: string; pageTiles: readonly Tile[] }) {
  const reveal = ramp(frame, 14, 43, EASE.out);
  return <AbsoluteFill style={{ zIndex: 3 }}>
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 38%, #fff 3%, #f5f0fd 66%, #e9e1fa 100%)',
      opacity: ramp(frame, 9, 17, EASE.smooth),
    }} />
    <header style={{ position: 'absolute', left: 72, top: 126, opacity: ramp(frame, 19, 16, EASE.out) }}>
      <div style={{ fontSize: 32, fontWeight: 650, color: '#6253d8' }}>AimsInView</div>
      <div style={{ fontSize: 81, fontWeight: 760, letterSpacing: '-.05em', marginTop: 21 }}>{title}</div>
    </header>
    <div style={{
      position: 'absolute', inset: '363px 0 auto', display: 'grid', justifyContent: 'center',
      gridTemplateColumns: `repeat(2, ${TILE_W}px)`, gap: 24,
      transform: `translateY(${mix(22, 0, reveal)}px) scale(${mix(1.12, 1, reveal)})`, transformOrigin: '50% 46%',
    }}>
      {pageTiles.map((tile, index) => <FeatureTile key={tile.key} frame={frame} tile={tile} index={index} />)}
    </div>
  </AbsoluteFill>;
}

const pages: { title: string; tiles: readonly Tile[] }[] = [
  { title: '还有更多功能。', tiles },
  ...followUps.map((page) => ({ ...page, title: page.title })),
];

export function FeatureWall({ frame }: { frame: number }) {
  const index = Math.floor(frame / WALL_FRAMES);
  const local = frame % WALL_FRAMES;
  const page = pages[index];
  const previous = pages[index - 1];
  const fade = ramp(local, 0, 19, EASE.smooth);
  return <>
    {previous && local < 23 && <AbsoluteFill style={{
      zIndex: 3, opacity: 1 - ramp(local, 6, 17, EASE.smooth),
      transform: `scale(${mix(1, .968, fade)})`,
    }}><WallPage frame={WALL_FRAMES - 1} title={previous.title} pageTiles={previous.tiles} /></AbsoluteFill>}
    <WallPage frame={local} title={page.title} pageTiles={page.tiles} />
  </>;
}
