// Date tracking adapts the accelerate / travel / brake timing of video-shotcraft's TimelineTravel (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { EASE, mix, ramp } from './easing';
import { Pointer } from './PortfolioOrganize';
import layout from './schedule-layout.json';

export const SCHEDULE_DURATION = 543;
const V = { x: 61.28, y: 383.46, w: 957.44, h: 1353.09 };
const CENTER = { x: V.x + V.w / 2, y: V.y + V.h / 2 };
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const ACCENT = '#6253d8';
const TODAY = 53;
const ADD = 95;
const CATEGORY = 150;
const ASSIGN = 171;
const EXPAND = 200;
const DUE_DAY = 233;
const DUE_TIME = 248;
const SAVE = 287;
const LONG_TERM = 344;
const TRAVEL_START = 366;
const TRAVEL_END = 405;
const FRIDAY = 452;
const assets = (name: string) => staticFile(`schedule/${name}.png`);

type Camera = { x: number; y: number; scale: number };
type Box = typeof layout.add;
const endOf04 = { x: 796, y: 1641, scale: 0.912 };
const navigation = { x: 680, y: 640, scale: 0.704 };
const todayPage = { x: 680, y: 645, scale: 0.704 };
const addView = { x: 1037, y: 487, scale: 1.46 };
const longView = { x: 681, y: 670, scale: 0.704 };
const track = { x: 633, y: 980, scale: 1.14 };
const taskView = { x: 598, y: 1098, scale: 1.46 };
const fridayHeader = { x: 681, y: 625, scale: 0.704 };
const fridayRow = { x: 582, y: 1244, scale: 1.56 };

function blend(from: Camera, to: Camera, p: number, retreat = 0): Camera {
  return {
    x: mix(from.x, to.x, p), y: mix(from.y, to.y, p),
    scale: mix(from.scale, to.scale, p) - retreat * Math.sin(Math.PI * p),
  };
}

function travel(frame: number) {
  return interpolate(ramp(frame, TRAVEL_START, TRAVEL_END - TRAVEL_START, EASE.linear),
    [0, 0.15, 0.88, 1], [0, 0.055, 0.9, 1], { easing: Easing.inOut(Easing.quad) });
}

function intendedCamera(frame: number): Camera {
  if (frame < TODAY + 2) return blend(endOf04, navigation, ramp(frame, 11, 35, EASE.smooth), 0.1);
  if (frame < SAVE + 10) return blend(todayPage, addView, ramp(frame, TODAY + 7, 29, EASE.smooth));
  if (frame < LONG_TERM + 2) return blend(addView, navigation, ramp(frame, SAVE + 17, 34, EASE.smooth));
  if (frame < TRAVEL_END) return blend(longView, track, travel(frame));
  if (frame < FRIDAY + 2) return blend(track, taskView, ramp(frame, TRAVEL_END, 14, EASE.out));
  return blend(fridayHeader, fridayRow, ramp(frame, FRIDAY + 25, 31, EASE.smooth), 0.06);
}

function camera(frame: number): Camera {
  const cam = intendedCamera(frame);
  const halfWidth = V.w / (2 * cam.scale);
  const halfHeight = V.h / (2 * cam.scale);
  return {
    x: Math.max(halfWidth, Math.min(layout.page.width - halfWidth, cam.x)),
    y: Math.max(halfHeight, Math.min(layout.page.height - halfHeight, cam.y)),
    scale: cam.scale,
  };
}

function point(cam: Camera, x: number, y: number) {
  return { x: CENTER.x + (x - cam.x) * cam.scale, y: CENTER.y + (y - cam.y) * cam.scale };
}

function target(box: Box, cam: Camera, fraction = 0.52) {
  return point(cam, box.x + box.width * fraction, box.y + box.height * 0.54);
}

const EDITOR = { top: 420, width: 925, scale: 925 / 520 };

function formPoint(box: Box, panel: Box, x = 0.55) {
  return {
    x: (1080 - EDITOR.width) / 2 + (box.x + box.width * x - panel.x) * EDITOR.scale,
    y: EDITOR.top + (box.y + box.height * 0.55 - panel.y) * EDITOR.scale,
  };
}

function Editor({ frame, anchor }: { frame: number; anchor: { x: number; y: number } }) {
  const entered = ramp(frame, ADD, 14, EASE.out);
  const exit = ramp(frame, SAVE, 11, EASE.smooth);
  if (entered === 0 || exit === 1) return null;
  const typed = [111, 116, 122, 127, 133, 139, 144].filter((at) => frame >= at).length;
  const panel = frame > DUE_TIME ? 'ready' : frame > DUE_DAY ? 'due-day' : frame > EXPAND ? 'advanced' :
    frame > ASSIGN ? 'friday' : frame > CATEGORY ? 'category' : `type-${typed}`;
  const box = frame > EXPAND ? layout.ready : layout.friday;
  const expanded = ramp(frame, EXPAND, 16, EASE.smooth);
  const visibleHeight = mix(layout.friday.height, layout.ready.height, expanded) * EDITOR.scale;
  const left = (1080 - EDITOR.width) / 2;
  return (
    <>
      <div style={{
        position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h, borderRadius: 16,
        opacity: entered * (1 - exit) * 0.53, background: '#e9e5f5',
      }} />
      <div style={{
        position: 'absolute', left, top: EDITOR.top, width: EDITOR.width, height: visibleHeight, borderRadius: 30,
        overflow: 'hidden', background: 'white', boxShadow: '0 14px 50px #35235830', opacity: entered,
        transformOrigin: `${anchor.x - left}px ${anchor.y - EDITOR.top}px`,
        transform: `scale(${0.89 + 0.11 * entered})`,
        clipPath: exit > 0 ? `inset(0 0 ${exit * 100}% 0 round 30px)` : undefined,
      }}>
        <Img src={assets(panel)} width={EDITOR.width} height={box.height * EDITOR.scale} />
      </div>
    </>
  );
}

function DateTrack({ frame, cam }: { frame: number; cam: Camera }) {
  if (frame < TRAVEL_START || frame >= FRIDAY + 2) return null;
  const first = layout.dates[0];
  const last = layout.fridayButton;
  const axisX = 278;
  const from = point(cam, axisX, first.y + 21);
  const to = point(cam, axisX, mix(first.y + 21, last.y + 22, travel(frame)));
  const final = ramp(frame, TRAVEL_END + 6, 11, EASE.out);
  const label = point(cam, last.x, last.y);
  const task = point(cam, layout.fridayTask.x, layout.fridayTask.y);
  return (
    <svg width={V.w} height={V.h} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <path d={`M ${from.x - V.x} ${from.y - V.y} V ${to.y - V.y}`}
        fill="none" stroke="#d0c5f2" strokeWidth={2.3} strokeLinecap="round" />
      {layout.dates.map((mark, index) => {
        const p = point(cam, axisX, mark.y + 22);
        const position = (mark.y - first.y) / (last.y - first.y);
        const opacity = index === 0 ? 1 : interpolate(travel(frame), [Math.max(position - 0.16, 0), position], [0, 1],
          { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        return <circle key={mark.y} cx={p.x - V.x} cy={p.y - V.y} r={4 + (index === 3 ? 2 * final : 0)}
          fill={ACCENT} opacity={opacity} />;
      })}
      {final > 0 && <>
        <rect x={label.x - V.x - 3} y={label.y - V.y} width={last.width * cam.scale + 7}
          height={last.height * cam.scale} rx={13} fill="#6253d810" stroke="#9885e7" strokeWidth={1.5} opacity={final} />
        <path d={`M ${task.x - V.x} ${task.y - V.y + layout.fridayTask.height * cam.scale} h ${Math.min(layout.fridayTask.width * cam.scale, 467)}`}
          fill="none" stroke="#8b78e8" strokeWidth={2} strokeLinecap="round" opacity={0.65 * final} />
      </>}
    </svg>
  );
}

const HEADLINES = [
  { at: 0, text: <>完成，<span>看得见</span></> },
  { at: 64, text: <>先把<span>周五的任务</span>排好</> },
  { at: 306, text: <>任务已安排在<span>周五</span></> },
  { at: 351, text: <>在<span>长期任务</span>里找到它</> },
  { at: 463, text: <>打开<span>周五的任务</span></> },
];

export function PortfolioSchedule() {
  const frame = useCurrentFrame();
  const cam = camera(frame);
  const origin = point(cam, 0, 0);
  const page = frame < TODAY + 2 ? 'overview' : frame < SAVE + 4 ? 'today' :
    frame < LONG_TERM + 2 ? 'today-saved' : frame < FRIDAY + 2 ? 'long-term' : 'friday-page';
  const tab = target(layout.todayLink, cam, 0.28);
  const add = target(layout.add, cam, 0.61);
  const longTerm = target(layout.longTerm, cam, 0.28);
  const friday = target(layout.fridayButton, cam, 0.86);
  const row = point(cam, layout.destination.x, layout.destination.y);
  const dayInput = point(cam, layout.dayInput.x, layout.dayInput.y);
  const inputHint = ramp(frame, FRIDAY + 7, 8, EASE.out) * (1 - ramp(frame, FRIDAY + 23, 8, EASE.smooth));
  const taskHint = ramp(frame, FRIDAY + 54, 12, EASE.out);
  const initial = 1 - ramp(frame, 13, 12, EASE.smooth);
  const priorCategory = point(cam, 288, 1860);
  const footer = frame < 24 ? '作品集 1 / 3 已完成'
    : frame > ASSIGN + 1 && frame < EXPAND ? '安排日期 · 12 月 11 日，周五'
      : frame >= SAVE + 9 && frame < LONG_TERM ? '今日任务仍是 9 项'
        : frame >= TRAVEL_END + 12 ? '12 月 11 日（周五） · 18:00 截止' : '';

  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 44%, #ffffff 20%, #f8f8fc 70%, #eeeaf9 100%)',
      fontFamily: FONT, color: '#222238', overflow: 'hidden',
    }}>
      <style>{'.schedule-headline span {color:#6253d8}'}</style>
      <header style={{ position: 'absolute', left: 67, top: 110, right: 26, zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
          <Img src={staticFile('opening/brand.png')} width={42} height={42} style={{ borderRadius: 10 }} />
          AimsInView
        </div>
        <div style={{ position: 'relative', marginTop: 23, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15 }}>
          {HEADLINES.map(({ at, text }, i) => {
            const entering = i === 0 ? 1 : ramp(frame, at, 9, EASE.out);
            const following = HEADLINES[i + 1];
            const leaving = following ? ramp(frame, following.at - 8, 8, EASE.out) : 0;
            return <div key={at} className="schedule-headline" style={{
              position: 'absolute', opacity: entering * (1 - leaving),
              transform: `translateY(${9 * (1 - entering - leaving)}px)`, whiteSpace: 'nowrap',
            }}>{text}</div>;
          })}
        </div>
        <div style={{ position: 'absolute', top: 171, fontSize: 32, fontWeight: 650, color: ACCENT }}>{footer}</div>
      </header>

      <div style={{
        position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h, borderRadius: 15.49,
        overflow: 'hidden', background: '#f8f8fc', boxShadow: '0 0 0 1px #dcd7ed, 0 8px 26px #36246c20',
      }}>
        <div style={{
          position: 'absolute', left: origin.x - V.x, top: origin.y - V.y,
          width: layout.page.width, transformOrigin: '0 0', transform: `scale(${cam.scale})`,
        }}>
          <Img src={assets(page)} width={layout.page.width} height={layout.page.height} style={{ display: 'block' }} />
        </div>
        {initial > 0 && <div style={{
          position: 'absolute', left: priorCategory.x - V.x, top: priorCategory.y - V.y,
          width: 1017 * cam.scale, height: 61 * cam.scale,
          borderRadius: 9, border: '1.8px solid #9784e7', background: '#7060d811', opacity: initial,
        }} />}
        <DateTrack frame={frame} cam={cam} />
        {inputHint > 0 && <div style={{
          position: 'absolute', left: dayInput.x - V.x - 3, top: dayInput.y - V.y - 3,
          width: layout.dayInput.width * cam.scale + 6, height: layout.dayInput.height * cam.scale + 6,
          borderRadius: 10, border: '2px solid #7562df', opacity: inputHint,
        }} />}
        {taskHint > 0 && <div style={{
          position: 'absolute', left: row.x - V.x + 2, top: row.y - V.y,
          width: layout.destination.width * cam.scale, height: layout.destination.height * cam.scale,
          borderRadius: 11, border: '1.7px solid #9784e7', background: '#6253d80d', opacity: taskHint,
        }} />}
      </div>

      <Editor frame={frame} anchor={add} />
      <Pointer frame={frame} at={TODAY} {...tab} />
      <Pointer frame={frame} at={ADD} {...add} />
      <Pointer frame={frame} at={CATEGORY} {...formPoint(layout.categoryField, layout.category, 0.86)} />
      <Pointer frame={frame} at={ASSIGN} {...formPoint(layout.dateField, layout.friday, 0.85)} />
      <Pointer frame={frame} at={EXPAND} {...formPoint(layout.details, layout.friday, 0.91)} />
      <Pointer frame={frame} at={DUE_DAY} {...formPoint(layout.dueDate, layout.ready, 0.82)} />
      <Pointer frame={frame} at={DUE_TIME} {...formPoint(layout.dueTime, layout.ready, 0.72)} />
      <Pointer frame={frame} at={SAVE} {...formPoint(layout.save, layout.ready, 0.67)} />
      <Pointer frame={frame} at={LONG_TERM} {...longTerm} />
      <Pointer frame={frame} at={FRIDAY} {...friday} />
    </AbsoluteFill>
  );
}
