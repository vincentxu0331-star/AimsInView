// The drag uses video-shotcraft's contact-shadow-lift approach (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { EASE, mix, ramp } from './easing';
import layout from './organize-layout.json';

export const ORGANIZE_DURATION = 734;
const V = { x: 61.28, y: 383.46, w: 957.44, h: 1353.09 };
const PAGE = { width: 1360, height: 2380 };
const ACCENT = '#6253d8';
const GROUP_SHIFT = layout.dropTarget.y - (layout.dragDest.y - 61);
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
const INITIAL = { x: 530, y: 2013, scale: 1.75 };
const EDIT = { x: 796, y: 1000, scale: 0.92 };
const PROOF = { x: 575, y: 933, scale: 1.62 };
const DROP = { x: 543, y: 1908, scale: 1.75 };
const SORT = { x: 405, y: 914, scale: V.w / 810 };
const DESKTOP_SORT = { x: 649, y: 936, scale: SORT.scale };
const PHONE = { width: 430, height: 932 };
const END = { x: 543, y: 1888, scale: 1.75 };
const img = (name: string) => staticFile(`organize/${name}.png`);
const prior = (name: string) => staticFile(`task/${name}.png`);

type Camera = typeof INITIAL;
type Box = typeof layout.dragSource;

function move(from: Camera, to: Camera, start: number, length: number, frame: number, retreat = 0) {
  const p = ramp(frame, start, length, EASE.smooth);
  return {
    x: mix(from.x, to.x, p), y: mix(from.y, to.y, p),
    scale: mix(from.scale, to.scale, p) - Math.sin(p * Math.PI) * retreat,
  };
}

function camera(frame: number) {
  if (frame < 128) return move(INITIAL, EDIT, 14, 38, frame, 0.33);
  if (frame < 163) return move(EDIT, PROOF, 128, 28, frame);
  if (frame < 223) return move(PROOF, { ...DROP, y: DROP.y + GROUP_SHIFT }, 165, 54, frame, 0.35);
  if (frame < 244) return DROP;
  if (frame < 668) return SORT;
  return move(DESKTOP_SORT, END, 669, 25, frame, 0.17);
}

function point(cam: Camera, x: number, y: number) {
  return { x: V.x + V.w / 2 + (x - cam.x) * cam.scale, y: V.y + V.h / 2 + (y - cam.y) * cam.scale };
}

function Region({ src, box, scale, x, y, width, page = PAGE, style }: {
  src: string; box: Box; scale: number; x: number; y: number; width?: number; page?: typeof PAGE; style?: React.CSSProperties;
}) {
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: width ?? box.width * scale,
      height: box.height * scale, overflow: 'hidden', ...style }}>
      <Img src={src} width={page.width * scale} height={page.height * scale}
        style={{ position: 'absolute', left: -box.x * scale, top: -box.y * scale }} />
    </div>
  );
}

export function Pointer({ x, y, at, frame, touch = false, drag = false }: {
  x: number; y: number; at: number; frame: number; touch?: boolean; drag?: boolean;
}) {
  const approach = drag ? 1 : ramp(frame, at - 11, 9, EASE.out);
  const ripple = ramp(frame, at, 11, EASE.out);
  const opacity = drag ? 1 : approach * (1 - ramp(frame, at + 4, 9, EASE.smooth));
  if (opacity <= 0) return null;
  return (
    <div style={{
      position: 'absolute', left: x + (touch ? 0 : (1 - approach) * 69),
      top: y + (touch ? 0 : (1 - approach) * 48), opacity, pointerEvents: 'none',
    }}>
      {!drag && frame >= at && ripple < 1 && <div style={{
        position: 'absolute', left: -17, top: -17, width: 34, height: 34,
        border: '2.5px solid #7562df', borderRadius: '50%',
        opacity: 1 - ripple, transform: `scale(${0.5 + 1.6 * ripple})`,
      }} />}
      {!touch && <svg width="38" height="43" viewBox="0 0 34 42"
        style={{ position: 'absolute', left: -2, top: -2, filter: 'drop-shadow(0 2px 2px #23164d4d)' }}>
        <path d="M2 2 L6 30 L13 23 L20 37 L25 34 L18 20 L31 18 Z"
          fill={ACCENT} stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
      </svg>}
    </div>
  );
}

function control(box: Box, project: (x: number, y: number) => { x: number; y: number }, fraction = 0.54) {
  return project(box.x + box.width * fraction, box.y + box.height * 0.52);
}

function dialogControl(box: Box, dialog: Box, top: number, width: number, fraction = 0.54) {
  return control(box, (x, y) => ({
    x: (1080 - width) / 2 + (x - dialog.x) * width / dialog.width,
    y: top + (y - dialog.y) * width / dialog.width,
  }), fraction);
}

function Modal({ name, frame, start, end, top, width, origin, children, maskExit = false }: {
  name: keyof typeof layout; frame: number; start: number; end: number;
  top: number; width: number; origin: { x: number; y: number }; children?: React.ReactNode; maskExit?: boolean;
}) {
  const open = ramp(frame, start, 10, EASE.out);
  const close = ramp(frame, end, 10, EASE.smooth);
  const visibility = open * (1 - close);
  if (visibility <= 0) return null;
  const box = layout[name];
  if (typeof box === 'number') return null;
  const height = box.height * width / box.width;
  const left = (1080 - width) / 2;
  const travel = (1 - open) + close;
  return (
    <div style={{ position: 'absolute', left, top, width, height, opacity: maskExit ? open : visibility,
      clipPath: maskExit ? `inset(${16 * close}% ${45 * close}% ${82 * close}% round 14px)` : undefined,
      transformOrigin: `${origin.x - left}px ${origin.y - top}px`,
      transform: `translateY(${-11 * travel}px) scale(${1 - 0.1 * travel})`,
      borderRadius: 29, overflow: 'hidden', background: '#fff', boxShadow: '0 13px 54px #351d6329' }}>
      <Img src={img(String(name))} width={width} height={height} />
      {children}
    </div>
  );
}

function Drag({ frame, cam }: { frame: number; cam: Camera }) {
  if (frame < 160 || frame >= 223) return null;
  const carry = ramp(frame, 165, 55, EASE.smooth);
  const lift = ramp(frame, 160, 10, EASE.out) * (1 - ramp(frame, 212, 11, EASE.exit));
  const { dragSource: from, dragDest: to } = layout;
  const x = mix(from.x, to.x, carry);
  const y = mix(from.y, to.y + GROUP_SHIFT, carry);
  const p = point(cam, x, y);
  const height = from.height * cam.scale;
  const width = Math.min(904, (V.x + V.w - p.x) - 13);
  return (
    <>
      <div style={{
        position: 'absolute', left: p.x + 14 * lift, top: p.y + 22 * lift,
        width: Math.max(100, width), height, borderRadius: 14,
        background: '#302050', opacity: 0.24 - 0.1 * lift, filter: `blur(${4 + 19 * lift}px)`,
        transform: `scale(${1 + lift * 0.04})`,
      }} />
      <Region src={img('edited')} box={from} scale={cam.scale} x={p.x} y={p.y - 36 * lift}
        width={Math.max(100, width)} style={{
          background: '#fff', borderRadius: 12, border: `1px solid rgba(98,83,216,${lift * 0.32})`,
          transformOrigin: '0 50%', transform: `scale(${1 + lift * 0.038})`,
        }} />
      <Pointer frame={frame} at={161} drag x={p.x + 24 * cam.scale}
        y={p.y - 36 * lift + 18 * cam.scale} />
    </>
  );
}

const HEADLINES = [
  { at: 0, title: <>任务已加入<span>「作品集」</span></> },
  { at: 43, title: <>修改<span>任务备注</span></> },
  { at: 153, title: <>拖动任务，<span>换个分类</span></> },
  { at: 250, title: <>触屏上，<span>用任务菜单</span></> },
  { at: 360, title: <>调整<span>任务顺序</span></> },
  { at: 537, title: <>按<span>完成状态</span>筛选</> },
  { at: 678, title: <>回到<span>「作品集」</span></> },
];

export function PortfolioOrganize() {
  const time = useCurrentFrame();
  const frame = time < 365 ? time : time < 385 ? 364 : time - 20;
  const cam = camera(frame);
  const origin = point(cam, 0, 0);
  const onPage = (x: number, y: number) => point(cam, x, y);
  const sourceFocus = control(layout.sourceMenu, onPage);
  const listFocus = control(layout.manualRowMenu, onPage);
  const mobile = frame >= 244 && frame < 337;
  const compact = frame >= 337 && frame < 668;
  const enterPhone = ramp(frame, 244, 12, EASE.smooth);
  const leavingPhone = ramp(frame, 329, 16, EASE.smooth);
  const phoneScale = V.h / PHONE.height;
  const viewportWidth = mix(V.w, PHONE.width * phoneScale, enterPhone * (1 - leavingPhone));
  const viewportX = (1080 - viewportWidth) / 2;
  const mobileContent = frame < 262 ? 'touch-page-before' : frame < 277 ? 'touch-page-actions'
    : frame < 289 ? 'touch-page-choose' : frame < 304 ? 'touch-page-selected' : 'touch-page-result';
  const onPhone = (x: number, y: number) => ({
    x: (1080 - PHONE.width * phoneScale) / 2 + x * phoneScale,
    y: V.y + y * phoneScale,
  });
  const pageName = frame < 133 ? 'before' : frame < 223 ? 'edited' : frame < 302 ? 'dropped'
    : frame < 365 ? 'compact-category' : frame < 443 ? 'manual' : frame < 471 ? 'reordered'
      : frame < 511 ? 'priority' : frame < 537 ? 'time' : frame < 555 ? 'priority'
        : frame < 604 ? 'completed' : frame < 646 ? 'open' : frame < 668 ? 'priority' : 'returned';
  const menu = ramp(frame, 55, 10, EASE.out) * (1 - ramp(frame, 74, 8, EASE.smooth));
  const editor = ramp(frame, 81, 10, EASE.out) * (1 - ramp(frame, 129, 9, EASE.smooth));
  const manualMenu = ramp(frame, 395, 10, EASE.out) * (1 - ramp(frame, 420, 10, EASE.smooth));
  const dim = Math.max(menu, editor, manualMenu);
  const priorStats = 1 - ramp(frame, 10, 14, EASE.smooth);
  const swap = ramp(frame, 430, 13, EASE.smooth);
  const swapping = frame >= 430 && frame < 443;
  const editedOutline = ramp(frame, 136, 8, EASE.out) * (1 - ramp(frame, 152, 8, EASE.smooth));

  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 44%, #ffffff 20%, #f8f8fc 70%, #eeeaf9 100%)',
      fontFamily: FONT, color: '#222238', overflow: 'hidden',
    }}>
      <style>{'.organize-headline span {color:#6253d8}'}</style>
      <header style={{ position: 'absolute', left: 67, top: 110, right: 26, zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
          <Img src={staticFile('opening/brand.png')} width={42} height={42} style={{ borderRadius: 10 }} />
          AimsInView
        </div>
        <div style={{ position: 'relative', marginTop: 23, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15 }}>
          {HEADLINES.map(({ at, title }, index) => {
            const entering = index === 0 ? 1 : ramp(frame, at, 9, EASE.out);
            const next = HEADLINES[index + 1];
            const leaving = next ? ramp(frame, next.at - 8, 8, EASE.out) : 0;
            return <div key={at} className="organize-headline" style={{
              position: 'absolute', opacity: entering * (1 - leaving),
              transform: `translateY(${9 * (1 - entering - leaving)}px)`,
            }}>{title}</div>;
          })}
        </div>
      </header>

      <div style={{
        position: 'absolute', left: viewportX, top: V.y, width: viewportWidth, height: V.h, borderRadius: 15.49,
        overflow: 'hidden', background: '#f8f8fc', boxShadow: '0 0 0 1px #dcd7ed, 0 8px 26px #36246c20',
      }}>
        {mobile ? <Img src={img(mobileContent)} width={PHONE.width * phoneScale} height={V.h}
          style={{ position: 'absolute', left: (viewportWidth - PHONE.width * phoneScale) / 2, top: 0 }} /> : <div style={{
          position: 'absolute', left: origin.x - viewportX, top: origin.y - V.y,
          width: compact ? 810 : PAGE.width, transformOrigin: '0 0', transform: `scale(${cam.scale})`,
        }}>
          <Img src={img(pageName)} width={compact ? 810 : PAGE.width}
            height={compact ? 2200 : PAGE.height} style={{ display: 'block' }} />
          {editedOutline > 0 && <div style={{
            position: 'absolute', left: layout.dragSource.x, top: layout.dragSource.y,
            width: layout.dragSource.width, height: layout.dragSource.height,
            borderRadius: 8, border: '1px solid #8474dc', background: '#6752db0b', opacity: editedOutline,
          }} />}
          {frame >= 160 && frame < 223 && <div style={{
            position: 'absolute', left: layout.dragSource.x, top: layout.dragSource.y,
            width: layout.dragSource.width, height: layout.dragSource.height,
            borderRadius: 8, border: '1px dashed #cfc8f2', background: '#fbf9fe',
          }} />}
          {swapping && <div style={{
            position: 'absolute', left: layout.manualFirst.x, top: layout.manualFirst.y,
            width: layout.manualFirst.width, height: layout.manualFirst.height + layout.manualSecond.height,
            background: 'white',
          }} />}
          {swapping && [layout.manualFirst, layout.manualSecond].map((box, i) => {
            const lift = Math.sin(Math.PI * swap) * i;
            return <Region key={i} src={img('manual')} box={box} scale={1} page={{ width: 810, height: 2200 }}
              x={box.x + 203 * lift} width={box.width - 205 * lift}
              y={i === 0 ? mix(box.y, box.y + layout.manualSecond.height, swap)
                : mix(box.y, layout.manualFirst.y, swap)}
              style={{ borderRadius: 9 * lift, boxShadow: `0 ${6 * lift}px ${15 * lift}px #32275f20` }} />;
          })}
        </div>}
        {!mobile && <AbsoluteFill style={{ opacity: dim * 0.6, background: '#eeebf7', pointerEvents: 'none' }} />}
      </div>

      {priorStats > 0 && <div style={{
        position: 'absolute', left: 89, top: 1354, width: 902, opacity: priorStats,
        background: '#fff', borderRadius: 18, boxShadow: '0 8px 32px #32226015', overflow: 'hidden',
      }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, fontSize: 31, fontWeight: 650,
          color: ACCENT, padding: '19px 24px 1px' }}>
          <span>今日任务总数</span><span style={{ fontSize: 43 }}>8 → 9</span>
        </div>
        <Img src={prior('progress')} width={902} height={163} />
      </div>}

      <Modal name="actions" frame={frame} start={55} end={74} top={608} width={780} origin={sourceFocus} />
      <Modal name={frame < 106 ? 'edit-before' : 'edit-ready'} frame={frame} start={81} end={129}
        top={544} width={862} origin={sourceFocus} />
      <Drag frame={frame} cam={cam} />
      <Modal name="manual-menu" frame={frame} start={395} end={420} top={655} width={780} origin={listFocus} />

      <Pointer frame={frame} at={55} {...sourceFocus} />
      <Pointer frame={frame} at={74} {...dialogControl(layout.editButton, layout.actions, 608, 780, 0.2)} />
      <Pointer frame={frame} at={104} {...dialogControl(layout.noteField, layout['edit-ready'], 544, 862, 0.17)} />
      <Pointer frame={frame} at={129} {...dialogControl(layout.editSave, layout['edit-ready'], 544, 862)} />
      {mobile && <>
        <Pointer frame={frame} at={261} touch {...control(layout.touchMenu, onPhone)} />
        <Pointer frame={frame} at={276} touch {...control(layout.touchMove, onPhone, 0.22)} />
        <Pointer frame={frame} at={289} touch {...control(layout.touchSelect, onPhone, 0.84)} />
        <Pointer frame={frame} at={303} touch {...control(layout.touchConfirm, onPhone)} />
      </>}
      {compact && <>
        <Pointer frame={time} at={385} {...control(layout.sortSelect, onPage, 0.78)} />
        <Pointer frame={frame} at={395} {...listFocus} />
        <Pointer frame={frame} at={420} {...dialogControl(layout.moveUp, layout['manual-menu'], 655, 780, 0.2)} />
        <Pointer frame={frame} at={471} {...control(layout.sortSelect, onPage, 0.78)} />
        <Pointer frame={frame} at={511} {...control(layout.sortSelect, onPage, 0.78)} />
        <Pointer frame={frame} at={555} {...control(layout.filterCompleted, onPage)} />
        <Pointer frame={frame} at={604} {...control(layout.filterOpen, onPage)} />
        <Pointer frame={frame} at={646} {...control(layout.filterAll, onPage)} />
      </>}
    </AbsoluteFill>
  );
}
