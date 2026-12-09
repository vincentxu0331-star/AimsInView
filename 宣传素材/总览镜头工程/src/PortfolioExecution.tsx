// The shared-center reveal adapts video-shotcraft's CircleMatchIris (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { bezier, EASE, mix, ramp } from './easing';
import { Pointer } from './PortfolioOrganize';
import layout from './execution-layout.json';

export const EXECUTION_DURATION = 697;
const V = { x: 61.28, y: 383.46, w: 957.44, h: 1353.09 };
const ACCENT = '#6253d8';
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const CENTER = { x: V.x + V.w / 2, y: V.y + V.h / 2 };
const FIRST_DONE = 104;
const UNDO = 134;
const REDO = 167;
const IRIS = 510;
const SWEEP_START = 527;
const SWEEP_END = 568;
const HEAT_START = 584;
const HEAT_END = 615;
const CATEGORY_START = 643;
const pageSrc = (name: string) => staticFile(`execution/${name}.png`);

type Camera = { x: number; y: number; scale: number };
type Box = typeof layout.mainRow;
const endOf03: Camera = { x: 543, y: 1888, scale: 1.75 };
const mainMenuView: Camera = { x: 797, y: 1960, scale: 0.93 };
const detail: Camera = { x: 550, y: 1986, scale: 1.74 };
const top: Camera = { x: 526, y: 640, scale: 0.91 };
const topWithSidebar: Camera = { x: 680, y: 640, scale: 0.704 };
const yesterday: Camera = { x: 798, y: 1760, scale: 0.934 };
const removed: Camera = { x: 574, y: 1875, scale: 1.52 };
const heat: Camera = { x: 801, y: 601, scale: 0.89 };
const category: Camera = { x: 796, y: 1641, scale: 0.912 };

function move(from: Camera, to: Camera, frame: number, start: number, duration: number, retreat = 0): Camera {
  const p = ramp(frame, start, duration, EASE.smooth);
  return { x: mix(from.x, to.x, p), y: mix(from.y, to.y, p),
    scale: mix(from.scale, to.scale, p) - retreat * Math.sin(Math.PI * p) };
}

function project(cam: Camera, x: number, y: number) {
  return { x: CENTER.x + (x - cam.x) * cam.scale, y: CENTER.y + (y - cam.y) * cam.scale };
}

function camera(frame: number): Camera {
  if (frame < 70) return move(endOf03, mainMenuView, frame, 10, 31);
  if (frame < 185) return move(mainMenuView, detail, frame, 70, 23);
  if (frame < 221) return move(detail, top, frame, 185, 29, 0.18);
  if (frame < 407) return move(top, yesterday, frame, 222, 32, 0.19);
  if (frame < 449) return move(yesterday, removed, frame, 407, 21);
  return move(removed, topWithSidebar, frame, 449, 31, 0.16);
}

const irisCenter = project(topWithSidebar,
  layout.completeDot.x + layout.completeDot.width / 2, layout.completeDot.y + layout.completeDot.height / 2);
const ringScale = 1.58;
const ring = layout.ring;
const ringCamera: Camera = {
  x: ring.x + ring.width / 2 + (CENTER.x - irisCenter.x) / ringScale,
  y: ring.y + ring.height / 2 + (CENTER.y - irisCenter.y) / ringScale,
  scale: ringScale,
};

function dashboardCamera(frame: number) {
  if (frame < CATEGORY_START) return move(ringCamera, heat, frame, HEAT_START, HEAT_END - HEAT_START);
  return move(heat, category, frame, CATEGORY_START, 26, 0.08);
}

function Plate({ page, cam }: { page: string; cam: Camera }) {
  const origin = project(cam, 0, 0);
  return (
    <div style={{
      position: 'absolute', left: origin.x - V.x, top: origin.y - V.y, transformOrigin: '0 0',
      transform: `scale(${cam.scale})`,
    }}>
      <Img src={pageSrc(page)} width={layout.page.width} height={layout.page.height} style={{ display: 'block' }} />
    </div>
  );
}

function target(box: Box, cam: Camera, fraction = 0.54) {
  return project(cam, box.x + box.width * fraction, box.y + box.height * 0.53);
}

const panels = [
  { image: 'main-actions', at: 43, tap: 69, button: layout.activate, anchor: layout.mainMenu },
  { image: 'reset-actions', at: 258, tap: 284, button: layout.reset, anchor: layout.attemptMenu },
  { image: 'skip-actions', at: 304, tap: 329, button: layout.skip, anchor: layout.attemptMenu },
  { image: 'remove-actions', at: 350, tap: 375, button: layout.remove, anchor: layout.removeMenu },
  { image: 'remove-confirm', at: 376, tap: 405, button: layout.confirm, anchor: layout.removeMenu },
] as const;

function ActionPanel({ frame, cam }: { frame: number; cam: Camera }) {
  const active = panels.filter(({ at, tap }) => frame >= at && frame < tap + 8).slice(-1);
  if (!active.length) return null;
  return (
    <>
      {active.map(({ image, at, tap, button, anchor }) => {
        const box = layout[image];
        const width = 796;
        const h = box.height * width / box.width;
        const x = (1080 - width) / 2;
        const y = image === 'remove-confirm' ? 747 : 667;
        const entering = ramp(frame, at, 10, EASE.out);
        const closing = ramp(frame, tap, 8, EASE.smooth);
        const p = entering * (1 - closing);
        const focus = target(anchor, cam);
        const controlX = x + (button.x - box.x + button.width * (image === 'remove-confirm' ? 0.54 : 0.24)) * width / box.width;
        const controlY = y + (button.y - box.y + button.height * 0.52) * width / box.width;
        return <React.Fragment key={image}>
          <div style={{
            position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h,
            opacity: 0.56 * p, background: '#e9e5f5', borderRadius: 16,
          }} />
          <div style={{
            position: 'absolute', left: x, top: y, width, height: h, opacity: entering,
            clipPath: closing ? `inset(0 0 ${closing * 100}% 0 round 28px)` : undefined,
            overflow: 'hidden', borderRadius: 28, boxShadow: '0 14px 50px #35235834',
            transformOrigin: `${focus.x - x}px ${focus.y - y}px`,
            transform: `scale(${0.9 + 0.1 * p})`, background: '#fff',
          }}>
            <Img src={pageSrc(image)} width={width} height={h} />
          </div>
          <Pointer frame={frame} at={tap} x={controlX} y={controlY} />
        </React.Fragment>;
      })}
    </>
  );
}

const irisEase = bezier(0.62, 0, 0.32, 1);
const sweepEase = bezier(0.4, 0, 0.12, 1);

function DashboardReveal({ frame }: { frame: number }) {
  if (frame < IRIS) return null;
  const cam = dashboardCamera(frame);
  const local = { x: irisCenter.x - V.x, y: irisCenter.y - V.y };
  const growth = ramp(frame, IRIS, 25, EASE.snappy);
  const diameter = ring.width * ringScale;
  const r = mix(9, diameter * 64 / 150, growth);
  const stroke = mix(18, diameter * 10 / 150, ramp(frame, IRIS + 2, 19, EASE.snappy));
  const iris = r + stroke * 0.5 + 4 + 1500 * ramp(frame, IRIS + 7, 29, irisEase);
  const growText = ramp(frame, IRIS + 10, 15, EASE.out);
  const sweep = mix(56, 67, ramp(frame, SWEEP_START, SWEEP_END - SWEEP_START, sweepEase));
  const colorIn = ramp(frame, IRIS + 3, 14, EASE.out);
  const progressAlpha = ramp(frame, IRIS + 9, 14, EASE.out);
  const focusHeat = ramp(frame, HEAT_END - 2, 8, EASE.out) * (1 - ramp(frame, CATEGORY_START - 6, 8, EASE.smooth));
  const focusCat = ramp(frame, CATEGORY_START + 21, 12, EASE.out);
  const cell = project(cam, layout.heatCell.x, layout.heatCell.y);
  const folder = project(cam, layout.category.x, layout.category.y);
  return (
    <AbsoluteFill style={{
      clipPath: frame < IRIS + 37 ? `circle(${iris}px at ${local.x}px ${local.y}px)` : undefined,
      background: '#f8f8fc',
    }}>
      <Plate page={frame < SWEEP_END ? 'dashboard-ring-base' : 'dashboard'} cam={cam} />
      {frame < SWEEP_END && <>
        <svg width={V.w} height={V.h} style={{ position: 'absolute', inset: 0 }}>
          <circle cx={local.x} cy={local.y} r={r} fill="none" strokeWidth={stroke}
            stroke={`color-mix(in srgb, #4a9c73 ${(1 - colorIn) * 100}%, #e0dbf8)`} />
          <circle cx={local.x} cy={local.y} r={r} pathLength={100} fill="none" strokeWidth={stroke}
            stroke={ACCENT} strokeDasharray={100} strokeDashoffset={100 - sweep}
            strokeLinecap="round" transform={`rotate(-90 ${local.x} ${local.y})`} opacity={progressAlpha} />
        </svg>
        <div style={{
          position: 'absolute', left: local.x - diameter / 2, top: local.y - diameter / 2,
          width: diameter, height: diameter, opacity: growText,
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 4 * ringScale,
        }}>
          <strong style={{ color: '#222238', fontSize: 53 * ringScale, fontWeight: 740, lineHeight: 1,
            letterSpacing: '-0.065em', fontVariantNumeric: 'tabular-nums' }}>
            {Math.round(sweep)}<small style={{ fontSize: '0.51em', marginLeft: 2 * ringScale }}>%</small>
          </strong>
          <span style={{ color: '#62647a', fontSize: 12 * ringScale, fontWeight: 600 }}>完成率</span>
        </div>
      </>}
      {focusHeat > 0 && <div style={{
        position: 'absolute', left: cell.x - V.x - 4, top: cell.y - V.y - 4,
        width: layout.heatCell.width * cam.scale + 8, height: layout.heatCell.height * cam.scale + 8,
        borderRadius: 7, border: '2.5px solid #6253d8', opacity: focusHeat, boxShadow: '0 0 0 5px #6253d819',
      }} />}
      {focusCat > 0 && <div style={{
        position: 'absolute', left: folder.x - V.x, top: folder.y - V.y,
        width: layout.category.width * cam.scale, height: layout.category.height * cam.scale,
        borderRadius: 9, border: '1.8px solid #9784e7', background: '#7060d811', opacity: focusCat,
      }} />}
    </AbsoluteFill>
  );
}

function taskPage(frame: number) {
  if (frame < 70) return 'today-before';
  if (frame < FIRST_DONE + 1) return 'today-active';
  if (frame < UNDO + 1) return 'today-completed';
  if (frame < REDO + 1) return 'today-undo';
  if (frame < 221) return 'today-final';
  if (frame < 285) return 'yesterday-active';
  if (frame < 330) return 'yesterday-reset';
  if (frame < 406) return 'yesterday-skipped';
  if (frame < 432) return 'yesterday-removed';
  if (frame < 485) return 'yesterday-open';
  return 'today-final';
}

export function PortfolioExecution() {
  const frame = useCurrentFrame();
  const cam = camera(frame);
  const headline = frame < 34 ? <>回到<span>「作品集」</span></> :
    frame < 211 ? <>执行<span>今日任务</span></> :
      frame < 485 ? <>整理<span>昨天的任务</span></> : <>完成，<span>看得见</span></>;
  const done = (frame > FIRST_DONE && frame <= UNDO) || frame > REDO ? 6 : 5;
  const tally = frame >= 82 && frame < 184;
  const side = frame >= 285 && frame < 449;
  const strike = frame < 304 ? '设回未开始' : frame < 350 ? '跳过任务' : frame < 406 ? '移除临时提醒' : '查看已移除任务';
  const tallyLabel = frame <= FIRST_DONE ? '进行中 · ' : frame > UNDO && frame <= REDO ? '取消完成 · ' : '';
  const marker = ramp(frame, IRIS - 14, 12, EASE.out);

  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 44%, #ffffff 20%, #f8f8fc 70%, #eeeaf9 100%)',
      fontFamily: FONT, color: '#222238', overflow: 'hidden',
    }}>
      <style>{'.execution-headline span {color:#6253d8}'}</style>
      <header style={{ position: 'absolute', left: 67, top: 110, right: 26, zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
          <Img src={staticFile('opening/brand.png')} width={42} height={42} style={{ borderRadius: 10 }} />
          AimsInView
        </div>
        <div className="execution-headline" style={{
          marginTop: 23, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15,
        }}>{headline}</div>
        <div style={{ marginTop: 20, fontSize: 35, fontWeight: 660, color: ACCENT }}>
          {tally ? `${tallyLabel}已完成 ${done} / 9` : side ? strike :
            frame >= 487 && frame < HEAT_END ? '今日完成率 56% → 67%' :
            frame >= HEAT_END && frame < CATEGORY_START ? '当天完成率 67%' :
              frame >= CATEGORY_START + 25 ? '作品集 1 / 3 已完成' : ''}
        </div>
      </header>

      <div style={{
        position: 'absolute', left: V.x, top: V.y, width: V.w, height: V.h,
        overflow: 'hidden', borderRadius: 15.49, background: '#f8f8fc',
        boxShadow: '0 0 0 1px #dcd7ed, 0 8px 26px #36246c20',
      }}>
        {frame < IRIS + 37 && <Plate page={taskPage(frame)} cam={cam} />}
        {marker > 0 && frame < IRIS && <div style={{
          position: 'absolute', left: irisCenter.x - V.x - 9, top: irisCenter.y - V.y - 9,
          width: 18, height: 18, borderRadius: '50%', opacity: marker, background: '#4a9c73',
          boxShadow: `0 0 0 ${7 * marker}px #4a9c7338`,
        }} />}
        <DashboardReveal frame={frame} />
      </div>

      <ActionPanel frame={frame} cam={cam} />
      <Pointer at={43} frame={frame} {...target(layout.mainMenu, cam)} />
      <Pointer at={FIRST_DONE} frame={frame} {...target(layout.beforeCheck, cam)} />
      <Pointer at={UNDO} frame={frame} {...target(layout.completedCheck, cam)} />
      <Pointer at={REDO} frame={frame} {...target(layout.beforeCheck, cam)} />
      <Pointer at={220} frame={frame} {...target(layout.prev, cam)} />
      <Pointer at={258} frame={frame} {...target(layout.attemptMenu, cam)} />
      <Pointer at={304} frame={frame} {...target(layout.attemptMenu, cam)} />
      <Pointer at={350} frame={frame} {...target(layout.removeMenu, cam)} />
      <Pointer at={431} frame={frame} {...target(layout.removedSummary, cam, 0.12)} />
      <Pointer at={484} frame={frame} {...target(layout.back, cam)} />
      <Pointer at={IRIS - 2} frame={frame} {...target(layout.overview, cam, 0.23)} />
      <Sequence from={REDO + 1} durationInFrames={5}>
        <Audio src={staticFile('execution/complete.wav')} />
      </Sequence>
    </AbsoluteFill>
  );
}
