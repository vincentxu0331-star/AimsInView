import React from 'react';
import { AbsoluteFill, Audio, Img, staticFile, useCurrentFrame } from 'remotion';
import { EASE, mix, ramp } from './easing';
import { Pointer } from './PortfolioOrganize';
import { FeatureWall, ALL_WALL_FRAMES } from './FeatureWall';
import M from './film-layout.json';
import opening from './film-opening-layout.json';

const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const PURPLE = '#6253d8';
const FILM_BACKGROUND = 'radial-gradient(ellipse at 44% 44%, #fff 19%, #f8f8fc 69%, #eeeaf9 100%)';
const SHELL = { x: 64, y: 382, width: 952, height: 1365 };
const NATIVE = M.page;
const BRAND = staticFile('opening/brand.png');
const src = (name: string) => staticFile(`film/${name}.png`);
type Box = typeof M['note-start']['card'];
type Cam = { x: number; y: number; scale: number };

const GAME = 204;
const FIVE = 348;
const OLD = 448;
const CONVERT = 494;
const ACTIONS = 542;
const MOVE = 568;
const ORGANIZED = 610;
const ADD = 640;
const DETAIL_SAVE = 690;
const ADD_FRIDAY = 716;
const DELIVERY_SAVE = 781;
const PLAN = 810;
const WORK = 897;
const EIGHTEEN = 1002;
const FILE_SENT = 1095;
const LAST_TASK = 1140;
const LAST_CHECK = 1174;
const RECAP = 1225;
const WALL_START = 1308;
const BRAND_END = WALL_START + ALL_WALL_FRAMES;
export const PORTFOLIO_FILM_DURATION = BRAND_END + 72;
const finishClick = LAST_CHECK + 1;
const workAt = [WORK, 933, 969];
const workChecks = [921, 952, 987];
const executionTransitions = [WORK, EIGHTEEN, FILE_SENT, LAST_TASK, RECAP];
const workTitles = ['整理作品集要求', '挑选 3 个代表项目', '核对配图并导出'];
const workDates = ['12 月 6 日', '12 月 7 日', '12 月 9 日'];
const completedDates = ['2026-12-06', '2026-12-07', '2026-12-09', '2026-12-11'] as const;

const cam = (x: number, y: number, scale = 1.23): Cam => ({ x, y, scale });
function shift(a: Cam, b: Cam, frame: number, start: number, length: number) {
  const p = ramp(frame, start, length, EASE.smooth);
  return cam(mix(a.x, b.x, p), mix(a.y, b.y, p), mix(a.scale, b.scale, p));
}
function fit(c: Cam) {
  const hx = SHELL.width / (2 * c.scale);
  const hy = SHELL.height / (2 * c.scale);
  return {
    x: Math.max(hx, Math.min(NATIVE.width - hx, c.x)),
    y: Math.max(hy, Math.min(NATIVE.height - hy, c.y)), scale: c.scale,
  };
}
function toScreen(c: Cam, x: number, y: number) {
  return {
    x: SHELL.x + SHELL.width / 2 + (x - c.x) * c.scale,
    y: SHELL.y + SHELL.height / 2 + (y - c.y) * c.scale,
  };
}
function destination(c: Cam, r: Box, x = 0.57) {
  return toScreen(c, r.x + r.width * x, r.y + r.height * 0.55);
}

function Title({ eyebrow, first, accent, after, sub, noteProgress }: {
  eyebrow?: string; first?: string; accent: string; after?: string; sub?: string; noteProgress?: number;
}) {
  const previous = 1 - Math.min(1, (noteProgress ?? 0) * 2);
  const next = Math.max(0, (noteProgress ?? 0) * 2 - 1);
  return <header style={{ position: 'absolute', top: 111, left: 67, right: 43, zIndex: 2 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 31, fontWeight: 660 }}>
      <Img src={BRAND} width={42} height={42} style={{ borderRadius: 10 }} />
      AimsInView
      {eyebrow && <span style={{ marginLeft: 14, color: '#706a85', fontWeight: 560, fontSize: 27 }}>{eyebrow}</span>}
    </div>
    <div style={{ position: 'relative', fontSize: 73, fontWeight: 740, letterSpacing: '-0.035em', lineHeight: 1.15, marginTop: 24 }}>
      <div style={{ opacity: previous, transform: `translateY(${-12 * (1 - previous)}px)` }}>
        {first}<span style={{ color: PURPLE }}>{accent}</span>{after}
      </div>
      {noteProgress !== undefined && <div style={{
        position: 'absolute', top: 0, left: 0, opacity: next, transform: `translateY(${12 * (1 - next)}px)`,
      }}>先<span style={{ color: PURPLE }}>记下来</span>。</div>}
    </div>
    {sub && <div style={{ marginTop: 18, fontSize: 34, color: PURPLE, fontWeight: 650 }}>{sub}</div>}
  </header>;
}

function AppWindow({ source, view, dim = 0, prior, children }: {
  source: string; view: Cam; dim?: number; prior?: { source: string; opacity: number }; children?: React.ReactNode;
}) {
  const p = toScreen(view, 0, 0);
  return <div style={{
    position: 'absolute', left: SHELL.x, top: SHELL.y, width: SHELL.width, height: SHELL.height,
    overflow: 'hidden', borderRadius: 20, background: '#f8f8fc',
    boxShadow: '0 0 0 1px #e1dbee, 0 14px 44px #3a28641a',
  }}>
    <div style={{
      position: 'absolute', left: p.x - SHELL.x, top: p.y - SHELL.y, width: NATIVE.width,
      transform: `scale(${view.scale})`, transformOrigin: '0 0',
    }}>
      <Img src={src(source)} width={NATIVE.width} height={NATIVE.height} style={{ display: 'block' }} />
      {prior && <Img src={src(prior.source)} width={NATIVE.width} height={NATIVE.height}
        style={{ position: 'absolute', top: 0, left: 0, opacity: prior.opacity }} />}
    </div>
    {children}
    {dim > 0 && <AbsoluteFill style={{ background: '#e1daf1', opacity: 0.55 * dim, pointerEvents: 'none' }} />}
  </div>;
}

const PANELS = [
  { at: ACTIONS + 1, close: MOVE - 5, name: 'note-actions', anchor: 'menu' },
  { at: MOVE, close: 605, name: 'note-move-open', anchor: 'menu',
    states: [{ at: 587, name: 'note-move' }] },
  { at: ADD + 1, close: DETAIL_SAVE, name: 'add-empty', anchor: 'add',
    states: [{ at: 660, name: 'add-named' }, { at: 672, name: 'add-detail' }] },
  { at: ADD_FRIDAY + 1, close: DELIVERY_SAVE, name: 'delivery-basic', anchor: 'add',
    states: [{ at: 743, name: 'delivery-deadline-open' }, { at: 756, name: 'add-delivery' }] },
] as const;
type DialogKey = typeof PANELS[number]['name'] | 'note-move' | 'add-named' | 'add-detail'
  | 'delivery-deadline-open' | 'add-delivery';

function formPosition(name: DialogKey) {
  const box = M[name].box;
  const scale = 1.78;
  const delivery = name.startsWith('delivery-') || name === 'add-delivery';
  return { x: (1080 - box.width * scale) / 2, y: delivery ? 430 : 563,
    w: box.width * scale, h: box.height * scale, scale };
}
function dialogPoint(name: DialogKey, box: Box, x = 0.62) {
  const origin = M[name].box;
  const placement = formPosition(name);
  return {
    x: placement.x + placement.scale * (box.x - origin.x + box.width * x),
    y: placement.y + placement.scale * (box.y - origin.y + box.height * 0.53),
  };
}
function Panel({ name, alpha, leave, anchor, growth }: {
  name: DialogKey; alpha: number; leave: number; anchor: { x: number; y: number }; growth: number;
}) {
  const f = formPosition(name);
  const height = mix(formPosition('delivery-basic').h, f.h, growth);
  return <div style={{
    position: 'absolute', left: f.x, top: f.y, width: f.w, height, overflow: 'hidden',
    background: '#fff', borderRadius: 30, opacity: alpha * (1 - leave),
    transformOrigin: `${anchor.x - f.x}px ${anchor.y - f.y}px`,
    transform: `scale(${0.945 + alpha * 0.055 - leave * 0.02})`,
    boxShadow: '0 14px 50px #35235837',
  }}><Img src={src(name)} width={f.w} height={f.h} /></div>;
}

function Outline({ view, r, opacity = 1 }: { view: Cam; r: Box; opacity?: number }) {
  const p = toScreen(view, r.x, r.y);
  return <div style={{
    position: 'absolute', left: p.x - SHELL.x, top: p.y - SHELL.y, width: r.width * view.scale,
    height: r.height * view.scale, pointerEvents: 'none', borderRadius: 10, border: '2px solid #9c88e8',
    background: '#7562df0b', opacity,
  }} />;
}

const typingAt = [104, 111, 118, 127, 134, 140, 148, 156];

function OpeningScene({ frame }: { frame: number }) {
  const arrival = ramp(frame, 0, 15, EASE.out);
  const date = ramp(frame, 22, 14, EASE.out);
  const move = ramp(frame, 69, 29, EASE.smooth);
  const noticeOut = ramp(frame, 71, 12, EASE.smooth);
  const editorIn = ramp(frame, 80, 14, EASE.smooth);
  const saved = ramp(frame, 161, 14, EASE.smooth);
  const typed = typingAt.filter((at) => frame >= at).length;
  const name = typed ? `type-${typed}` : frame >= 98 ? 'focus' : 'idle';
  const image = (state: string) => staticFile(`film/opening/${state}.png`);

  const width = mix(908, 940, move);
  const scale = width / opening.width;
  const left = (1080 - width) / 2;
  const top = mix(487 + 35 * (1 - arrival), 621, move);
  const height = mix(650, opening.idleHeight * scale, move) + saved * (opening.savedHeight - opening.idleHeight) * scale;
  const typingHeight = opening.typingHeight * scale;

  return <>
    <Title eyebrow="一个月前" first="老师布置了" accent="作品集" noteProgress={ramp(frame, 88, 12, EASE.smooth)} />
    <div style={{
      position: 'absolute', top, left, width, height, boxSizing: 'border-box', overflow: 'hidden',
      borderRadius: mix(43, 34, move), opacity: arrival,
      background: 'linear-gradient(155deg, #ffffff, #faf8ff)',
      boxShadow: '0 18px 56px #4430691f, 0 0 0 1px #44306912',
    }}>
      <div style={{
        position: 'absolute', inset: 0, padding: '62px 74px', opacity: 1 - noticeOut,
        transform: `translateY(${-14 * noticeOut}px)`,
      }}>
        <div style={{ fontSize: 34, fontWeight: 650, color: PURPLE }}>作业通知</div>
        <div style={{ marginTop: 25, fontSize: 94, fontWeight: 770, letterSpacing: '-.055em' }}>作品集</div>
        <div style={{ width: '100%', height: 2, background: '#e4dcef', marginBlock: 34 }} />
        <div style={{ opacity: date, transform: `translateY(${(1 - date) * 17}px)` }}>
          <div style={{ fontSize: 45, fontWeight: 650 }}>12 月 11 日（周五）</div>
          <div style={{ fontSize: 79, fontWeight: 750, color: PURPLE, marginTop: 8 }}>18:00 前提交</div>
        </div>
      </div>
      <AbsoluteFill style={{ opacity: editorIn, backgroundColor: '#fff' }}>
        <Img src={image('idle')} style={{ position: 'absolute', left: 0, top: 0, width }} />
        <Img src={image(name)} style={{
          position: 'absolute', left: 0, top: 0, width,
          clipPath: `inset(0 0 calc(100% - ${typingHeight}px) 0)`,
        }} />
        <Img src={image('saved')} style={{ position: 'absolute', left: 0, top: 0, width, opacity: saved }} />
      </AbsoluteFill>
    </div>
    <Pointer frame={frame} at={98} x={left + opening.click.x * scale} y={top + opening.click.y * scale} />
  </>;
}

const gameDates = ['11 月 11 日', '11 月 23 日', '12 月 5 日'];
const replayBeats = [53, 97];

function GameScene({ frame }: { frame: number }) {
  const local = frame - GAME;
  const enter = ramp(local, 9, 16, EASE.smooth);
  const darkness = ramp(local, 0, 12, EASE.smooth);
  const exit = ramp(frame, FIVE - 12, 22, EASE.smooth);
  const night = ramp(local, 12, 112, EASE.smooth);
  const stop = ramp(local, 123, 10, EASE.smooth);
  const play = Math.min(local, 132);
  const travel = play * Math.PI / 24;
  const x = 50 + 32 * Math.sin(travel * .84);
  const y = 18 + 68 * (1 - Math.cos(travel)) / 2;
  const paddle = 50 + 32 * Math.sin(travel * .84 - .15);
  const press = Math.max(...replayBeats.map((at) =>
    ramp(local, at - 6, 6, EASE.out) * (1 - ramp(local, at, 8, EASE.out)),
  ));
  const dateWeight = (i: number) => {
    const previous = i ? replayBeats[i - 1] : 0;
    const next = replayBeats[i];
    return (i ? ramp(local, previous, 6, EASE.smooth) : 1)
      * (next ? 1 - ramp(local, next - 5, 5, EASE.smooth) : 1);
  };

  return <AbsoluteFill style={{ opacity: 1 - exit, color: '#f8f4ff' }}>
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 71% 19%, #312553, #171323 74%)', opacity: darkness,
    }} />
    <div style={{
      position: 'absolute', left: 72, top: 144, opacity: enter * (1 - stop), width: 500, height: 65,
      fontSize: 53, fontWeight: 700, letterSpacing: '-.03em', color: '#e5d9ff',
    }}>
      {gameDates.map((day, i) => <span key={day} style={{
        position: 'absolute', left: 0, top: 0, opacity: dateWeight(i),
        transform: `translateY(${(1 - dateWeight(i)) * 8}px)`,
      }}>{day}</span>)}
    </div>
    <div style={{
      position: 'absolute', left: mix(70, SHELL.x, exit), right: mix(70, SHELL.x, exit),
      top: mix(mix(621, SHELL.y + 36, enter), SHELL.y, exit),
      height: mix(mix(599, 953, enter), SHELL.height, exit),
      overflow: 'hidden', border: '2px solid #ab8bff55', borderRadius: mix(34, 20, exit), opacity: enter,
      background: 'repeating-linear-gradient(0deg,#ffffff0b 0px,#ffffff0b 1px, transparent 1px,transparent 61px), linear-gradient(155deg,#2b214a,#17132b)',
      boxShadow: '0 22px 75px #0c091c80', boxSizing: 'border-box',
    }}>
      <AbsoluteFill style={{ opacity: (1 - .25 * night) * (1 - .93 * stop) }}>
        <div style={{ position: 'absolute', top: '8%', left: '8%', right: '8%', display: 'grid',
          gridTemplateColumns: 'repeat(7,1fr)', gap: 14 }}>
          {Array.from({ length: 21 }, (_, i) => <div key={i} style={{
            height: 35, borderRadius: 8, opacity: mix(.7, .055, ramp(local, 16 + (20 - i) * 9, 6, EASE.out)),
            background: ['#b69cf5', '#8a72d1', '#655688'][Math.floor(i / 7)],
          }} />)}
        </div>
        <div style={{
          position: 'absolute', left: `${x}%`, top: `${y}%`, transform: 'translate(-50%, -50%)',
          width: 23, height: 23, borderRadius: '50%', background: '#f5efff', boxShadow: '0 0 32px #ab83ff',
        }} />
        <div style={{
          position: 'absolute', left: `${paddle}%`, top: '87.5%', transform: 'translateX(-50%)',
          width: 135, height: 16, borderRadius: 10, background: '#bc9bff', boxShadow: '0 0 28px #b384ff80',
        }} />
      </AbsoluteFill>
    </div>
    <div style={{
      position: 'absolute', top: 1444, left: 325, right: 325, textAlign: 'center',
      padding: '24px 16px', borderRadius: 24, fontSize: 54, fontWeight: 730,
      opacity: enter * (1 - stop), border: '1px solid #bb9bff70',
      background: `rgba(153,108,253,${0.20 + 0.41 * press})`,
      transform: `scale(${1 - 0.035 * press})`,
    }}>再来一局</div>
  </AbsoluteFill>;
}

function StoryFile({ frame }: { frame: number }) {
  const ready = ramp(frame, FILE_SENT + 8, 10, EASE.out);
  const sent = ramp(frame, FILE_SENT + 18, 10, EASE.out);
  return <>
    <div style={{ opacity: ramp(frame, FILE_SENT + 9, 8, EASE.smooth) }}>
      <Title eyebrow="12 月 11 日 · 周五" first="赶在截止前，" accent="提交" />
    </div>
    <div style={{
      position: 'absolute', left: 76, right: 76, top: 745, height: 582, borderRadius: 42,
      background: 'linear-gradient(140deg, #fff, #f1ecfc)', border: '1px solid #e6ddf5',
      boxShadow: '0 20px 62px #37245522', opacity: ready,
      transform: `translateY(${(1 - ready) * 22}px) scale(${mix(.975, 1, ready)})`,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{ width: 112, height: 112, borderRadius: 18, background: '#eae2fc', display: 'grid',
        placeItems: 'center', color: PURPLE, fontSize: 34, fontWeight: 740, border: '1px solid #d7c9f8' }}>PDF</div>
      <div style={{ fontWeight: 710, fontSize: 60, marginTop: 23 }}>作品集.pdf</div>
      <div style={{
        color: '#237653', fontWeight: 690, fontSize: 41, marginTop: 20, opacity: sent,
        transform: `translateY(${(1 - sent) * 10}px)`,
      }}>✓ 已提交</div>
    </div>
  </>;
}

function UI({ frame }: { frame: number }) {
  let source: string;
  let view: Cam;
  let header: React.ReactNode;
  let outline: Box | undefined;
  let outlineAlpha = 1;
  let cursor: { at: number; x: number; y: number } | undefined;
  let prior: { source: string; opacity: number } | undefined;

  if (frame < OLD) {
    source = 'five-days';
    header = <Title eyebrow="12 月 6 日" first="只剩 " accent="5 天" after="。" />;
    view = shift(cam(397, 1004, 1.19), cam(306, 1017, 1.62), frame, FIVE + 1, 25);
    view = shift(view, cam(420, 1238, 1.17), frame, OLD - 30, 22);
    outline = M['five-days'].countdown;
    cursor = { at: OLD - 3, ...destination(fit(view), M['five-days'].today, 0.5) };
  } else if (frame < ORGANIZED) {
    header = <Title first="把笔记变成" accent="今日任务" sub="整理作品集要求" />;
    source = frame <= CONVERT ? 'old-note' : 'converted';
    view = shift(cam(420, 1238, 1.17), cam(420, 619, 1.17), frame, OLD + 6, 25);
    view = shift(view, cam(420, 760, 1.23), frame, CONVERT + 1, 24);
    if (frame > CONVERT) {
      outline = M.converted.row;
      outlineAlpha = ramp(frame, CONVERT + 3, 12, EASE.smooth);
      if (frame < CONVERT + 8) prior = { source: 'old-note', opacity: 1 - ramp(frame, CONVERT, 8, EASE.smooth) };
    }
    if (frame < CONVERT + 14) cursor = { at: CONVERT, ...destination(fit(view), M['old-note'].convert, 0.63) };
    else if (frame < ACTIONS + 13) cursor = { at: ACTIONS, ...destination(fit(view), M.converted.menu) };
    else if (frame < MOVE + 9) cursor = { at: MOVE, ...dialogPoint('note-actions', M['note-actions'].move, 0.22) };
    else if (frame < 596) cursor = { at: 587, ...dialogPoint('note-move-open', M['note-move-open'].category, 0.81) };
    else cursor = { at: 605, ...dialogPoint('note-move', M['note-move'].move) };
  } else if (frame < PLAN) {
    header = frame < 647
      ? <Title first="归到" accent="作品集" sub="原来的笔记已在今日任务里" />
      : <Title first="把作业" accent="拆开做"
        sub={frame > 755 ? '周五 18:00 截止' : frame > DETAIL_SAVE && frame < ADD_FRIDAY ? '挑选项目 · 已安排到周一' : ''} />;
    source = frame <= DETAIL_SAVE ? 'organized' : frame <= DELIVERY_SAVE ? 'today-planned' : 'today-saved';
    view = shift(cam(420, 760, 1.23), cam(426, 565, 1.19), frame, ORGANIZED + 12, 18);
    if (frame < 637) {
      const folder = M.organized.folder;
      outline = { ...folder, height: M.organized.row.y + M.organized.row.height - folder.y };
      outlineAlpha = ramp(frame, ORGANIZED, 7, EASE.smooth) * (1 - ramp(frame, 628, 9, EASE.smooth));
    }
    if (frame >= DELIVERY_SAVE + 4) view = shift(view, cam(420, 1238, 1.17), frame, DELIVERY_SAVE + 4, 18);
    if (frame < 653) cursor = { at: ADD, ...destination(fit(view), M.organized.add) };
    else if (frame < 704) cursor = { at: DETAIL_SAVE, ...dialogPoint('add-detail', M['add-detail'].save) };
    else if (frame < 730) cursor = { at: ADD_FRIDAY, ...destination(fit(view), M['today-planned'].add) };
    else if (frame < 756) cursor = { at: 743, ...dialogPoint('delivery-basic', M['delivery-basic'].advanced, 0.42) };
    else if (frame < DELIVERY_SAVE + 12) cursor = { at: DELIVERY_SAVE, ...dialogPoint('add-delivery', M['add-delivery'].save) };
    else cursor = { at: PLAN - 3, ...destination(fit(view), M['today-saved'].long) };
  } else if (frame < WORK) {
    header = <Title first="交付安排在" accent="周五" sub="12 月 11 日 · 18:00 截止" />;
    source = 'planned';
    view = shift(cam(420, 600, 1.16), cam(359, 550, 1.43), frame, PLAN + 11, 30);
    outline = M.planned.row;
    outlineAlpha = ramp(frame, PLAN + 31, 13, EASE.smooth);
  } else if (frame < EIGHTEEN) {
    const i = frame < workAt[1] ? 0 : frame < workAt[2] ? 1 : 2;
    const at = workChecks[i];
    const open = (`work-${i}-open`) as 'work-0-open' | 'work-1-open' | 'work-2-open';
    const done = (`work-${i}-done`) as 'work-0-done' | 'work-1-done' | 'work-2-done';
    const checked = frame > at;
    source = checked ? done : open;
    outline = M[checked ? done : open].row;
    view = cam(335, outline.y + outline.height * .47, 1.46);
    outlineAlpha = .5 + .44 * ramp(frame, at, 7, EASE.out);
    header = <Title eyebrow={workDates[i]} accent={workTitles[i]}
      sub={`本次交付 · ${i + (checked ? 1 : 0)} / 4`} />;
    cursor = { at, ...destination(fit(cam(335, M[open].row.y + M[open].row.height * .47, 1.46)), M[open].check) };
  } else if (frame < FILE_SENT) {
    header = <Title eyebrow="周五 · 17:42" first="只剩 " accent="18 分钟" after="。" />;
    source = 'eighteen';
    view = shift(cam(412, 987, 1.17), cam(313, 1017, 1.62), frame, EIGHTEEN + 9, 27);
    outline = M.eighteen.countdown;
    outlineAlpha = .78 * ramp(frame, EIGHTEEN + 11, 17, EASE.smooth);
  } else if (frame < RECAP) {
    const finished = frame > LAST_CHECK;
    header = <Title first={finished ? '这次交付，' : ''} accent={finished ? '做完了' : '勾掉最后一项'}
      sub={finished ? '本次交付 · 4 / 4' : '本次交付 · 3 / 4'} />;
    source = finished ? 'delivery-done' : 'delivery-open';
    const row = M[finished ? 'delivery-done' : 'delivery-open'].row;
    view = cam(335, row.y + row.height * .47, 1.46);
    view = shift(view, cam(420, 1238, 1.17), frame, RECAP - 29, 20);
    outline = row;
    outlineAlpha = .82 * (1 - ramp(frame, RECAP - 37, 15, EASE.smooth));
    const before = M['delivery-open'].row;
    const check = destination(fit(cam(335, before.y + before.height * .47, 1.46)), M['delivery-open'].check);
    cursor = frame < RECAP - 17
      ? { at: LAST_CHECK, ...check }
      : { at: RECAP - 3, ...destination(fit(view), M['delivery-done'].overview, 0.49) };
  } else {
    header = <Title first="做过的事，" accent="都看得见" sub="周五完成率 · 100%" />;
    source = 'final';
    view = shift(cam(420, 605, 1.16), cam(420, 631, 1.18), frame, RECAP + 16, 30);
  }

  const c = fit(view);
  const panel = PANELS.filter(({ at, close }) => frame >= at && frame < close + 7).at(-1);
  const panelName = panel && ('states' in panel
    ? panel.states.filter(({ at }) => frame >= at).at(-1)?.name ?? panel.name : panel.name);
  const inPanel = panel ? ramp(frame, panel.at, 10, EASE.out) : 0;
  const outPanel = panel ? ramp(frame, panel.close, 7, EASE.smooth) : 0;
  const dim = panel && frame >= MOVE - 5 && frame < MOVE + 10 ? 1 : inPanel * (1 - outPanel);
  const titleStart = [OLD, ...executionTransitions].find((start) => frame >= start && frame < start + 17);
  const titleOpacity = titleStart === undefined ? 1 : ramp(frame, titleStart + 9, 8, EASE.smooth);
  return <>
    <div style={{ opacity: titleOpacity }}>{header}</div>
    <AppWindow source={source} view={c} dim={dim} prior={prior}>
      {outline && <Outline view={c} r={outline} opacity={frame < OLD
        ? .72 * ramp(frame, FIVE + 8, 14, EASE.smooth) * (1 - ramp(frame, OLD - 34, 14, EASE.smooth))
        : outlineAlpha} />}
      {frame >= RECAP && completedDates.map((date, i) => (
        <Outline key={date} view={c} r={M.final[date]} opacity={ramp(frame, RECAP + 24 + 6 * i, 9, EASE.out)} />
      ))}
    </AppWindow>
    {panel && panelName && <Panel name={panelName} alpha={inPanel} leave={outPanel}
      growth={panelName === 'delivery-deadline-open' ? ramp(frame, 743, 12, EASE.smooth) : 1}
      anchor={panel.anchor === 'add' ? destination(c, M.organized.add) : destination(c, M.converted.menu)} />}
    {cursor && <Pointer frame={frame} {...cursor} />}
  </>;
}

function Closing({ frame }: { frame: number }) {
  const local = frame - BRAND_END;
  const clearWall = ramp(local, 0, 14, EASE.smooth);
  const icon = ramp(local, 10, 10, EASE.out);
  const name = ramp(local, 15, 11, EASE.out);
  const line = ramp(local, 22, 12, EASE.out);
  return <AbsoluteFill style={{
    background: 'radial-gradient(ellipse at 44% 42%, #fff 12%, #f7f5fd 62%, #eee8fb 100%)',
    opacity: clearWall, zIndex: 5, justifyContent: 'center', alignItems: 'center',
  }}>
    <div style={{ textAlign: 'center', transform: 'translateY(-46px)', padding: '0 60px' }}>
      <Img src={BRAND} width={116} height={116} style={{
        borderRadius: 28, boxShadow: '0 14px 38px #39268825', opacity: icon,
        transform: `scale(${mix(.94, 1, icon)}) translateY(${(1 - icon) * 10}px)`,
      }} />
      <div style={{
        fontWeight: 750, fontSize: 84, letterSpacing: '-.042em', marginTop: 28,
        opacity: name, transform: `translateY(${(1 - name) * 10}px)`,
      }}>AimsInView</div>
      <div style={{
        fontSize: 51, lineHeight: 1.47, color: PURPLE, fontWeight: 650, marginTop: 35,
        opacity: line, transform: `translateY(${(1 - line) * 10}px)`,
      }}>把脑子里的事，<br />变成今天能做的一步。</div>
    </div>
  </AbsoluteFill>;
}

export function PortfolioFilm() {
  const frame = useCurrentFrame();
  const previousScene = [OLD, ...executionTransitions].find((start) => frame >= start && frame < start + (start === OLD ? 11 : 10));
  const wallFrame = Math.min(frame - WALL_START, ALL_WALL_FRAMES - 1);
  const pullBack = ramp(wallFrame, 0, 29, EASE.smooth);
  return <AbsoluteFill style={{
    fontFamily: FONT, color: '#222238', overflow: 'hidden',
    background: FILM_BACKGROUND,
  }}>
    {frame < GAME + 12 ? <OpeningScene frame={Math.min(frame, GAME - 1)} /> : null}
    {frame >= FIVE - 12 && frame < WALL_START && (frame >= FILE_SENT && frame < LAST_TASK
      ? <StoryFile frame={frame} />
      : <UI frame={Math.min(frame, WALL_START - 1)} />)}
    {previousScene === LAST_TASK
      ? <AbsoluteFill style={{ background: FILM_BACKGROUND, opacity: 1 - ramp(frame, LAST_TASK + 4, 6, EASE.smooth), zIndex: 2 }}>
        <AbsoluteFill style={{ opacity: 1 - ramp(frame, LAST_TASK, 5, EASE.smooth) }}><StoryFile frame={LAST_TASK - 1} /></AbsoluteFill>
      </AbsoluteFill>
      : previousScene !== undefined && <AbsoluteFill style={{ opacity: 1 - ramp(frame, previousScene, previousScene === OLD ? 11 : 10, EASE.smooth), zIndex: 2 }}>
        <UI frame={previousScene - 1} />
      </AbsoluteFill>}
    {frame >= GAME && frame < FIVE + 10 && <GameScene frame={frame} />}
    {wallFrame >= 0 && wallFrame < 28 && <AbsoluteFill style={{
      transform: `scale(${mix(1, .62, pullBack)})`,
      opacity: 1 - ramp(wallFrame, 8, 19, EASE.smooth),
    }}><UI frame={WALL_START - 1} /></AbsoluteFill>}
    {wallFrame >= 0 && <FeatureWall frame={wallFrame} />}
    {frame >= BRAND_END && <Closing frame={frame} />}
    <Audio src={staticFile('film/soundtrack.wav')} />
  </AbsoluteFill>;
}
