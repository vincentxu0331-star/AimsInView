import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { EASE, mix, ramp } from './easing';
import { Pointer } from './PortfolioOrganize';
import layout from './postponement-layout.json';
import schedule from './schedule-layout.json';

export const POSTPONEMENT_DURATION = 882;
export const POSTPONEMENT_BACKGROUND = 'radial-gradient(ellipse at 44% 44%, #fff 20%, #f8f8fc 70%, #eeeaf9 100%)';
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const ACCENT = '#6253d8';
const V = { x: 61.28, y: 383.46, w: 957.44, h: 1353.09 };
const CY = V.y + V.h / 2;
const FRIDAY_BACK = 53;
const MENU = 150;
const POSTPONE = 193;
const CONFIRM = 249;
const FOLLOW = 325;
const CHOOSE_DATE = 456;
const JUMP = 480;
const ADD = 528;
const CATEGORY = 591;
const SAVE = 623;
const PREVIOUS = 739;
const NEXT = 779;
const BACK = 819;
const SLIDE = 19;

type Box = typeof layout.date;
type Camera = { x: number; y: number; scale: number };
const prior = { x: 582, y: 1244, scale: 1.56 };
const dateView = { x: 531, y: 436, scale: 1.76 };
const wideHeader = { x: 795, y: 759, scale: 0.90 };
const menuView = { x: 800, y: 1855, scale: 0.91 };
const sourceView = { x: 558, y: 1920, scale: 1.75 };
const arrival = { x: 548, y: 1305, scale: 1.72 };
const historyView = { x: 551, y: 1811, scale: 1.76 };
const asset = (name: string) => name === 'friday'
  ? staticFile('schedule/friday-page.png')
  : staticFile(`postponement/${name}.png`);

function center(box: Box, fraction = 0.5) {
  return { x: box.x + box.width * fraction, y: box.y + box.height / 2 };
}

function atScreen(box: Box, scale: number, left: number, top: number): Camera {
  const p = center(box);
  return { x: p.x + (540 - left) / scale, y: p.y + (CY - top) / scale, scale };
}

const matchSource = atScreen(layout.link, 1.75, 267, 592);
const matchDestination = atScreen(layout.tomorrowHeading, 1.75, 267, 592);

// Use the date-travel card's acceleration and braking on the page surface.
function travel(frame: number, from: number, duration: number) {
  return interpolate(ramp(frame, from, duration, EASE.linear), [0, 0.15, 0.88, 1],
    [0, 0.055, 0.9, 1], { easing: Easing.inOut(Easing.quad) });
}

function cameraAt(frame: number): Camera {
  const moves: { from: number; duration: number; to: Camera; cut?: boolean }[] = [
    { from: 10, duration: 33, to: dateView },
    { from: FRIDAY_BACK + 12, duration: 19, to: wideHeader },
    { from: 99, duration: 39, to: menuView },
    { from: CONFIRM + 7, duration: 23, to: sourceView },
    { from: FOLLOW - 29, duration: 16, to: matchSource },
    { from: FOLLOW + 2, duration: 0, to: matchDestination, cut: true },
    { from: 363, duration: 21, to: arrival },
    { from: 418, duration: 25, to: dateView },
    { from: JUMP + SLIDE + 4, duration: 18, to: wideHeader },
    { from: SAVE + 7, duration: 30, to: historyView },
    { from: 705, duration: 23, to: dateView },
    { from: BACK + SLIDE + 2, duration: 19, to: wideHeader },
  ];
  let cam = prior;
  for (const move of moves) {
    if (frame < move.from) break;
    const p = move.cut ? 1 : ramp(frame, move.from, move.duration, EASE.swift);
    cam = {
      x: mix(cam.x, move.to.x, p), y: mix(cam.y, move.to.y, p),
      scale: mix(cam.scale, move.to.scale, p),
    };
  }
  const halfHeight = V.h / (cam.scale * 2);
  const halfWidth = V.w / (cam.scale * 2);
  const height = frame < FRIDAY_BACK + 2 ? schedule.page.height : layout.page.height;
  return {
    x: Math.max(halfWidth, Math.min(layout.page.width - halfWidth, cam.x)),
    y: Math.max(halfHeight, Math.min(height - halfHeight, cam.y)),
    scale: cam.scale,
  };
}

function project(cam: Camera, x: number, y: number) {
  return { x: 540 + (x - cam.x) * cam.scale, y: CY + (y - cam.y) * cam.scale };
}

function Page({ name, cam, shift = 0 }: {
  name: string; cam: Camera; shift?: number;
}) {
  const p = project(cam, 0, 0);
  const height = name === 'friday' ? schedule.page.height : layout.page.height;
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', transform: `translateX(${shift}px)` }}>
      <Img src={asset(name)} width={layout.page.width} height={height} style={{
        position: 'absolute', left: p.x - V.x, top: p.y - V.y,
        transformOrigin: '0 0', transform: `scale(${cam.scale})`,
      }} />
    </div>
  );
}

function Outline({ cam, box, opacity, strong = false }: {
  cam: Camera; box: Box; opacity: number; strong?: boolean;
}) {
  const p = project(cam, box.x, box.y);
  return <div style={{
    position: 'absolute', left: p.x - V.x, top: p.y - V.y, width: box.width * cam.scale,
    height: box.height * cam.scale, boxSizing: 'border-box', borderRadius: 11,
    border: strong ? '2px solid #8774e4' : '1.7px solid #9784e7', background: '#6253d80d', opacity,
  }} />;
}

const panelScale = 1.71;
const panelLeft = (1080 - layout.actions.width * panelScale) / 2;
const panelTop = 596;
function panelPoint(box: Box, panel: Box, fraction?: number) {
  const p = center(box, fraction);
  return { x: panelLeft + (p.x - panel.x) * panelScale, y: panelTop + (p.y - panel.y) * panelScale };
}

function DialogPlate({ frame, historical }: { frame: number; historical?: boolean }) {
  const open = historical ? ADD : MENU;
  const close = historical ? SAVE : CONFIRM;
  const opacity = ramp(frame, open + 1, 8, EASE.out) * (1 - ramp(frame, close + 2, 8, EASE.smooth));
  if (!opacity) return null;
  const typed = [548, 552, 556, 561, 565, 570, 575].filter((at) => frame >= at).length;
  const name = historical ? frame > CATEGORY + 1 ? 'history-ready' : typed ? `history-type-${typed}` : 'history-empty'
    : frame > POSTPONE + 1 ? 'confirm' : 'actions';
  const box = historical ? layout['history-empty'] : layout[name as 'actions' | 'confirm'];
  const panel = (key: Box, fraction?: number) => panelPoint(key, box, fraction);
  return (
    <>
      <div style={{
        position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h, borderRadius: 16,
        background: '#11112566', opacity,
      }} />
      <div style={{
        position: 'absolute', left: panelLeft, top: panelTop, opacity, borderRadius: 28, overflow: 'hidden',
        boxShadow: '0 15px 52px #251a5633', transform: `translateY(${(1 - opacity) * 12}px)`,
      }}>
        <Img src={asset(name)} width={box.width * panelScale} height={box.height * panelScale} style={{ display: 'block' }} />
      </div>
      {historical ? <>
        <Pointer frame={frame} at={CATEGORY} {...panel(layout.historyCategory, 0.90)} />
        <Pointer frame={frame} at={SAVE} {...panel(layout.save)} />
      </> : <>
        <Pointer frame={frame} at={POSTPONE} {...panelPoint(layout.postpone, layout.actions, 0.12)} />
        <Pointer frame={frame} at={CONFIRM} {...panelPoint(layout.confirmButton, layout.confirm)} />
      </>}
    </>
  );
}

const changes = [
  { at: JUMP, from: 'date-focused', to: 'yesterday', direction: -1 },
  { at: PREVIOUS + 2, from: 'yesterday-saved', to: 'sunday', direction: -1 },
  { at: NEXT + 2, from: 'sunday', to: 'yesterday-saved', direction: 1 },
  { at: BACK + 2, from: 'yesterday-saved', to: 'returned', direction: 1 },
];

export function PostponementPicture() {
  const frame = useCurrentFrame();
  const cam = cameraAt(frame);
  const page = frame < FRIDAY_BACK + 2 ? 'friday' : frame < CONFIRM + 2 ? 'today' :
    frame < FOLLOW + 2 ? 'deferred' : frame < CHOOSE_DATE + 2 ? 'tomorrow' :
    frame < JUMP ? 'date-focused' : frame < SAVE + 2 ? 'yesterday' :
    frame < PREVIOUS + 2 ? 'yesterday-saved' : frame < NEXT + 2 ? 'sunday' :
    frame < BACK + 2 ? 'yesterday-saved' : 'returned';
  const sliding = changes.find(({ at }) => frame >= at && frame < at + SLIDE);
  const slide = sliding ? travel(frame, sliding.at, SLIDE) : 0;
  const click = (box: Box, fraction?: number) => {
    const p = center(box, fraction);
    return project(cam, p.x, p.y);
  };
  const hint = (from: number, to: number) => ramp(frame, from, 8, EASE.out) * (1 - ramp(frame, to, 9, EASE.smooth));
  const fridayRow = { ...schedule.destination, x: schedule.destination.x + 2 / prior.scale };

  return (
    <AbsoluteFill>
      <div style={{
        position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h, borderRadius: 15.49,
        overflow: 'hidden', background: '#f8f8fc', boxShadow: '0 0 0 1px #dcd7ed, 0 8px 26px #36246c20',
      }}>
        {sliding ? <>
          <Page name={sliding.from} cam={cam} shift={-sliding.direction * V.w * slide} />
          <Page name={sliding.to} cam={cam} shift={sliding.direction * V.w * (1 - slide)} />
        </> : <Page name={page} cam={cam} />}
        {page === 'friday' && <Outline cam={cam} box={fridayRow} opacity={1 - ramp(frame, 12, 14, EASE.smooth)} />}
        {page === 'today' && <Outline cam={cam} box={layout.original} opacity={hint(133, MENU + 2)} />}
        {page === 'deferred' && <>
          <Outline cam={cam} box={layout.deferred} opacity={hint(270, 298)} />
          <Outline cam={cam} box={layout.link} opacity={hint(286, FOLLOW + 2)} strong />
        </>}
        {page === 'tomorrow' && <>
          <Outline cam={cam} box={layout.tomorrowHeading} opacity={1 - ramp(frame, 352, 9, EASE.smooth)} strong />
          <Outline cam={cam} box={layout.tomorrow} opacity={hint(380, 418)} />
        </>}
        {page === 'date-focused' && <Outline cam={cam} box={layout.date} opacity={hint(CHOOSE_DATE, JUMP)} strong />}
        {page === 'yesterday-saved' && frame < PREVIOUS &&
          <Outline cam={cam} box={layout.historical} opacity={hint(653, 705)} />}
      </div>
      <Pointer frame={frame} at={FRIDAY_BACK} {...click(layout.back)} />
      <Pointer frame={frame} at={MENU} {...click(layout.menu)} />
      <DialogPlate frame={frame} />
      {frame < FOLLOW + 2 && <Pointer frame={frame} at={FOLLOW} {...click(layout.link, 0.57)} />}
      <Pointer frame={frame} at={CHOOSE_DATE} {...click(layout.date, 0.56)} />
      <Pointer frame={frame} at={ADD} {...click(layout.add, 0.68)} />
      <DialogPlate frame={frame} historical />
      {frame < PREVIOUS + 2 && <Pointer frame={frame} at={PREVIOUS} {...click(layout.prev)} />}
      {frame < NEXT + 2 && <Pointer frame={frame} at={NEXT} {...click(layout.next)} />}
      {frame < BACK + 2 && <Pointer frame={frame} at={BACK} {...click(layout.back)} />}
    </AbsoluteFill>
  );
}

const titles = [
  { at: 0, before: '打开', accent: '周五的任务', detail: '12 月 11 日（周五） · 18:00 截止' },
  { at: 62, before: '回到', accent: '今天', detail: '12 月 8 日（周二） · 已完成 6 / 9' },
  { at: 106, before: '复查', accent: '导出文件', detail: '打开这条任务的操作菜单' },
  { at: 205, before: '延期', accent: '到明天', detail: '新的安排日期 · 12 月 9 日（周三）' },
  { at: 265, before: '今天', accent: '留有原记录', detail: '已延期 · 点「延期至」查看新安排' },
  { at: FOLLOW + 2, before: '明天', accent: '接着做', detail: '12 月 9 日（周三） · 复查导出文件' },
  { at: 440, before: '切到', accent: '昨天', detail: '在日期选择器里改选 12 月 7 日' },
  { at: 503, before: '补录', accent: '昨天的任务', detail: '安排日期 · 12 月 7 日（周一）' },
  { at: 650, before: '补录', accent: '已保存', detail: '12 月 7 日（周一） · 核对作品集页码' },
  { at: 724, before: '按天', accent: '查看记录', detail: '前一天 ←　→ 后一天' },
  { at: 836, before: '回到', accent: '今天', detail: '12 月 8 日（周二） · 已完成 6 / 8' },
];

export const titleDefaults = Object.fromEntries(titles.map(({ detail }, i) => [`detail${i}`, detail]));

export function PostponementTitles(props: Record<string, string>) {
  const frame = useCurrentFrame();
  return (
    <header style={{ position: 'absolute', left: 67, top: 110, right: 26, fontFamily: FONT, color: '#222238' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
        <Img src={staticFile('opening/brand.png')} width={42} height={42} style={{ borderRadius: 10 }} />
        AimsInView
      </div>
      {titles.map(({ at, before, accent, detail }, i) => {
        const enter = i ? ramp(frame, at, 9, EASE.out) : 1;
        const leave = titles[i + 1] ? ramp(frame, titles[i + 1].at - 8, 8, EASE.out) : 0;
        const opacity = enter * (1 - leave);
        if (!opacity) return null;
        return (
          <div key={at} style={{ position: 'absolute', inset: 0, opacity, transform: `translateY(${9 * (1 - enter - leave)}px)` }}>
            <div style={{ position: 'absolute', top: 65, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15, whiteSpace: 'nowrap' }}>
              {before}<span style={{ color: ACCENT }}>{accent}</span>
            </div>
            <div style={{ position: 'absolute', top: 171, fontSize: 32, fontWeight: 650, color: ACCENT }}>
              {props[`detail${i}`] ?? detail}
            </div>
          </div>
        );
      })}
    </header>
  );
}

export function PortfolioPostponement() {
  return (
    <AbsoluteFill style={{ background: POSTPONEMENT_BACKGROUND }}>
      <PostponementPicture />
      <PostponementTitles />
    </AbsoluteFill>
  );
}
