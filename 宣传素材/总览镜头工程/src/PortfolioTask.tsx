// Motion adapted from video-shotcraft's HashtagToPillMaterialize and RowEmbed (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { bezier, EASE, mix, ramp } from './easing';
import layout from './task-layout.json';

export const TASK_DURATION = 476;
const ACCENT = '#6253d8';
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const CAT_CLICK = 35;
const CAT_SAVE = 103;
const TASK_CLICK = 198;
const TASK_SAVE = 372;
const FLY = 413;
const LAND = 430;
const VIEW = { x: 61.28, y: 383.46, width: 957.44, height: 1353.09 };
const PAGE_WIDTH = 1360;
const TALL_HEIGHT = 2380;
const source = (name: string) => staticFile(`task/${name}.png`);
const opening = (name: string) => staticFile(`opening/${name}.png`);


function Photo({ name, width, height, style }: {
  name: string; width: number; height: number; style?: React.CSSProperties;
}) {
  return <Img src={source(name)} width={width} height={height} style={{ display: 'block', ...style }} />;
}

function Tap({ x, y, frame, at }: { x: number; y: number; frame: number; at: number }) {
  const on = ramp(frame, at - 10, 8, EASE.out);
  const ring = ramp(frame, at, 9, EASE.out);
  if (on <= 0 || ring >= 1) return null;
  return (
    <div style={{ position: 'absolute', left: x, top: y, opacity: on * (1 - ring) }}>
      <div style={{
        position: 'absolute', left: -24, top: -24, width: 48, height: 48, border: `3px solid ${ACCENT}`,
        borderRadius: '50%', transform: `scale(${0.45 + 1.1 * ring})`, background: '#6253d816',
      }} />
      <svg width="39" height="45" viewBox="0 0 34 42" style={{ position: 'absolute', left: 1, top: 1 }}>
        <path d="M2 2 L6 30 L13 23 L20 37 L25 34 L18 20 L31 18 Z" fill={ACCENT}
          stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

type Camera = { x: number; y: number; scale: number };

const wide = { x: 680, y: 961, scale: 0.704 };
const toolbar = { x: 1060, y: 414, scale: 1.64 };
const categoryView = { x: 526, y: 1940, scale: 1.63 };
const resultView = { x: 530, y: 1974, scale: 1.75 };

function move(from: Camera, to: Camera, p: number, retreat = 0): Camera {
  return {
    x: mix(from.x, to.x, p),
    y: mix(from.y, to.y, p),
    scale: mix(from.scale, to.scale, p) - Math.sin(Math.PI * p) * retreat,
  };
}

function cameraAt(frame: number) {
  if (frame < 113) return move(wide, toolbar, ramp(frame, 7, 26, EASE.smooth));
  if (frame < 158) return move(toolbar, categoryView, ramp(frame, 113, 34, EASE.smooth), 0.54);
  if (frame < 207) return move(categoryView, toolbar, ramp(frame, 158, 37, EASE.smooth), 0.54);
  if (frame < 378) return toolbar;
  return move(toolbar, resultView, ramp(frame, 378, 40, EASE.smooth), 0.55);
}

function project(cam: Camera, x: number, y: number) {
  return {
    x: VIEW.x + VIEW.width / 2 + (x - cam.x) * cam.scale,
    y: VIEW.y + VIEW.height / 2 + (y - cam.y) * cam.scale,
  };
}

function pointOnButton(cam: Camera, button: typeof layout.taskButton) {
  return project(cam, button.x + button.width * 0.64, button.y + button.height * 0.53);
}

function Editor({ frame, category, anchor, visibility }: {
  frame: number; category: boolean; anchor: { x: number; y: number }; visibility: number;
}) {
  const scale = 1.79;
  const x = (1080 - 520 * scale) / 2;
  const typed = category
    ? [49, 55, 62].filter((at) => frame >= at).length
    : [192, 198, 204, 209, 215, 221, 227].filter((at) => frame >= at).length;
  const name = category
    ? frame >= 73 ? 'category-ready' : `category-${typed}`
    : frame >= 270 ? 'task-advanced' : frame >= 238 ? 'task-category' : `task-${typed}`;
  const box = category ? layout['category-ready'] : frame >= 270 ? layout['task-ready'] : layout['task-category'];
  const y = category ? 580 : 392;
  const from = 1 - visibility;
  const openAt = category ? CAT_CLICK : 181;
  const opened = ramp(frame, openAt, 13, EASE.out);
  const expanded = !category && frame >= 270;
  const unfold = expanded ? ramp(frame, 270, 16, EASE.smooth) : 0;
  const collapsed = layout['task-category'].height;
  const visibleHeight = expanded ? mix(collapsed, box.height, unfold) : box.height;
  const save = category ? layout.categorySave : layout.taskSave;
  const ready = category ? layout['category-ready'] : layout['task-ready'];
  const revealHeight = frame < 289 ? 0 : frame < 307 ? 395 : frame < 323 ? 465 : ready.height;
  const chosen = !category && frame >= 238 && frame < 270;
  return (
    <div style={{
      position: 'absolute', inset: 0, opacity: visibility, pointerEvents: 'none',
      transformOrigin: `${anchor.x}px ${anchor.y}px`,
      transform: `translateY(${(1 - opened) * -12 - 12 * from}px) scale(${0.84 + 0.16 * opened - 0.07 * from})`,
    }}>
      <div style={{
        position: 'absolute', left: x, top: y, width: box.width * scale, height: visibleHeight * scale,
        overflow: 'hidden', borderRadius: 34, boxShadow: '0 16px 48px #352a5729', background: '#fff',
      }}>
        <Photo name={name} width={box.width * scale} height={box.height * scale} />
        {!category && revealHeight > 0 && <div style={{
          position: 'absolute', inset: 0, height: revealHeight * scale, overflow: 'hidden',
        }}>
          <Photo name="task-ready" width={ready.width * scale} height={ready.height * scale} />
        </div>}
        {expanded && unfold < 1 && <div style={{
          position: 'absolute', top: mix(282, 591, unfold) * scale, left: 0, right: 0, bottom: 0,
          background: 'linear-gradient(transparent, #fff 70%)', opacity: 1 - unfold,
        }} />}
        {chosen && <div style={{
          position: 'absolute', top: 142 * scale, left: 421 * scale, borderRadius: 10,
          background: '#efeafd', color: ACCENT, fontWeight: 650, padding: '5px 11px', fontSize: 27,
        }}>今天</div>}
      </div>
      <Tap frame={frame} at={category ? 103 : 349}
        x={x + (save.x - ready.x + save.width * 0.68) * scale}
        y={y + (save.y - ready.y + save.height * 0.52) * scale} />
    </div>
  );
}

function Book() {
  return <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 7v14M3 5.5c3.5-1 6-.4 9 1.6 3-2 5.5-2.6 9-1.6v13c-3.5-1-6-.4-9 1.6-3-2-5.5-2.6-9-1.6z" />
  </svg>;
}

function CategoryReveal({ frame }: { frame: number }) {
  if (frame < 110 || frame >= 149) return null;
  const p = ramp(frame, 117, 30, bezier(0.5, 0, 0.25, 1));
  const target = layout['page-empty'];
  const end = project(cameraAt(frame), target.x + 6, target.y + 15);
  const opacity = 1 - ramp(frame, 140, 9, EASE.out);
  return (
    <div style={{
      position: 'absolute', left: mix(153, end.x, p), top: mix(792, end.y, p),
      transformOrigin: '0 0', transform: `scale(${mix(1, 0.52, p)})`, opacity,
      display: 'flex', alignItems: 'center', gap: 18, borderRadius: 56, padding: '16px 28px',
      background: '#ebe6fd', color: ACCENT, fontWeight: 680, fontSize: 53,
      boxShadow: `0 ${mix(12, 0, p)}px ${mix(28, 2, p)}px #30205a25`,
    }}><Book />作品集</div>
  );
}

function TaskLanding({ frame, cam }: { frame: number; cam: Camera }) {
  if (frame < 383 || frame >= LAND + 10) return null;
  const row = layout.savedRow;
  const pos = project(cam, row.x, row.y);
  const carry = ramp(frame, 383, FLY - 383, EASE.smooth);
  const air = 1 - ramp(frame, FLY, LAND - FLY, bezier(0.5, 0, 0.8, 0.75));
  const alpha = frame < LAND ? ramp(frame, 383, 8, EASE.out) : 0;
  const width = Math.min(890, VIEW.x + VIEW.width - pos.x - 10);
  const seam = ramp(frame, LAND, 6, EASE.out);
  return (
    <>
      {alpha > 0 && <div style={{
        position: 'absolute',
        left: mix(122, pos.x, carry),
        top: mix(566, pos.y - 76 * air, carry),
        width: mix(820, Math.max(200, width), carry),
        height: mix(93, row.height * cam.scale, carry), overflow: 'hidden',
        borderRadius: mix(20, 10, carry),
        opacity: alpha, background: '#fff',
        transformOrigin: 'left top',
        transform: `perspective(900px) rotateX(${12 * air * carry}deg) scale(${1 + 0.016 * air * carry})`,
        boxShadow: `0 ${mix(12, 5, carry) * air}px ${30 * air + 2}px rgba(48,32,92,${0.17 * air})`,
      }}>
        <Photo name="row" width={layout.row.width * cam.scale} height={layout.row.height * cam.scale}
          style={{ position: 'absolute', top: mix(-5, 0, carry), left: 0 }} />
      </div>}
      {frame >= LAND && <div style={{
        position: 'absolute', left: pos.x + width * (1 - seam) / 2,
        top: pos.y + row.height * cam.scale - 3, width: width * seam,
        height: 3, opacity: 1 - ramp(frame, LAND + 3, 7, EASE.out), borderRadius: 3,
        background: 'linear-gradient(90deg, transparent, #7562df 20%, #6253d8 50%, #7562df 80%, transparent)',
      }} />}
    </>
  );
}

export function PortfolioTask() {
  const frame = useCurrentFrame();
  const cam = cameraAt(frame);
  const categoryEditor = ramp(frame, CAT_CLICK, 13, EASE.out) * (1 - ramp(frame, CAT_SAVE, 13, EASE.smooth));
  const taskEditor = ramp(frame, TASK_CLICK + 5, 13, EASE.out) * (1 - ramp(frame, TASK_SAVE, 16, EASE.smooth));
  const dim = Math.max(categoryEditor, taskEditor);
  const result = ramp(frame, LAND + 6, 12, EASE.out);
  const full = frame >= 110;
  const saved = frame >= 384;
  const origin = project(cam, 0, 0);
  const row = layout.savedRow;
  const arriving = saved && frame < LAND;
  const category = pointOnButton(cam, layout.categoryButton);
  const task = pointOnButton(cam, layout.taskButton);
  const labels = [
    { at: 0, text: <>这周五交<span>作品集</span></> },
    { at: 31, text: <>先建<span>「作品集」</span>分类</> },
    { at: 194, text: <>添加一条<span>今日任务</span></> },
    { at: LAND, text: <>任务已加入<span>「作品集」</span></> },
  ];

  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 44%, #ffffff 20%, #f8f8fc 70%, #eeeaf9 100%)',
      overflow: 'hidden', fontFamily: FONT, color: '#222238',
    }}>
      <style>{'.task-headline span { color: #6253d8; }'}</style>
      <header style={{ position: 'absolute', left: 67, top: 110, right: 26, zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
          <Img src={opening('brand')} width={42} height={42} style={{ borderRadius: 10 }} />
          AimsInView
        </div>
        <div style={{ position: 'relative', marginTop: 23, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15 }}>
          {labels.map(({ at, text }, i) => {
            const entering = i === 0 ? 1 : ramp(frame, at, 9, EASE.out);
            const leaving = i === labels.length - 1 ? 0 : ramp(frame, labels[i + 1].at - 8, 8, EASE.out);
            return <div key={at} className="task-headline" style={{
              position: 'absolute', opacity: entering * (1 - leaving),
              transform: `translateY(${9 * (1 - entering - leaving)}px)`,
            }}>{text}</div>;
          })}
        </div>
      </header>

      <div style={{
        position: 'absolute', left: VIEW.x, top: VIEW.y, width: VIEW.width, height: VIEW.height,
        borderRadius: 15.49, overflow: 'hidden', background: '#f8f8fc',
        boxShadow: '0 0 0 1px #dcd7ed, 0 8px 26px #36246c20',
      }}>
        <div style={{
          position: 'absolute', left: origin.x - VIEW.x, top: origin.y - VIEW.y,
          width: PAGE_WIDTH, transformOrigin: '0 0', transform: `scale(${cam.scale})`,
        }}>
          <Img src={full ? source(saved ? 'page-saved' : 'page-empty') : opening('today')}
            width={PAGE_WIDTH} height={full ? TALL_HEIGHT : 1922} style={{ display: 'block' }} />
          {arriving && <div style={{
            position: 'absolute', left: row.x, top: row.y - 1, width: row.width, height: row.height + 1,
            background: '#fff', borderRadius: 10,
          }}>
            <div style={{ position: 'absolute', inset: '4px 6px', border: '1px dashed #cec5f0', borderRadius: 9 }} />
          </div>}
        </div>
        <AbsoluteFill style={{
          opacity: dim * 0.64, background: '#eeebf7',
          pointerEvents: 'none',
        }} />
      </div>

      <Tap frame={frame} at={CAT_CLICK} {...category} />
      <Tap frame={frame} at={TASK_CLICK} {...task} />
      {categoryEditor > 0 && <Editor frame={frame} category anchor={category} visibility={categoryEditor} />}
      {taskEditor > 0 && <Editor frame={frame - 23} category={false} anchor={task} visibility={taskEditor} />}
      <CategoryReveal frame={frame} />
      <TaskLanding frame={frame} cam={cam} />

      {result > 0 && <div style={{
        position: 'absolute', left: 89, top: 1354, width: 902,
        opacity: result, transform: `translateY(${12 * (1 - result)}px)`,
        background: '#fff', borderRadius: 18, boxShadow: '0 8px 32px #32226015', overflow: 'hidden',
      }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, fontSize: 31, fontWeight: 650,
          color: ACCENT, padding: '19px 24px 1px' }}>
          <span>今日任务总数</span><span style={{ fontSize: 43 }}>8 → 9</span>
        </div>
        <Photo name="progress" width={902} height={layout.progress.height * 902 / layout.progress.width} />
      </div>}
    </AbsoluteFill>
  );
}
