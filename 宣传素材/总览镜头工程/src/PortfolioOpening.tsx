// Camera movement adapted from video-shotcraft's CraneRiseReveal (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { bezier, EASE, mix, ramp } from './easing';
import layout from './opening-layout.json';

export const OPENING_DURATION = 207;
const WIDTH = 1080;
const TOP = 335;
const VIEW_HEIGHT = 1450;
const HOLD = 26;
const MOVE_END = 128;
const CLICK = 174;
const SCENE_SCALE = 0.704;
const ACCENT = '#6253d8';
const { boxes, width, height } = layout;
const craneEase = bezier(0.2, 0, 0.25, 1);
const texture = (name: string) => staticFile(`opening/${name}.png`);

function camera(frame: number) {
  const p = ramp(frame, HOLD, MOVE_END - HOLD, craneEase);
  const s = mix(1.49 * (1 + 0.015 * ramp(frame, 0, HOLD, EASE.smooth)), SCENE_SCALE, p);
  const x = mix(589, width / 2, p);
  const y = mix(800, height / 2, p);
  return { s, x: WIDTH / 2 - x * s, y: VIEW_HEIGHT / 2 - y * s };
}

const reveals = [boxes.heatmap, boxes.header, boxes.countdown, boxes.categories].map((box) => {
  const last = box.y < boxes.progress.y ? box.y + box.height * 0.4 : box.y + box.height * 0.65;
  const shown = (frame: number) => {
    const cam = camera(frame);
    const y = cam.y + cam.s * last;
    return y > 3 && y < VIEW_HEIGHT - 3;
  };
  const trigger = shown(HOLD) ? -1 : Array.from({ length: MOVE_END - HOLD }, (_, i) => HOLD + i).find(shown);
  return { box, trigger };
});

export function PortfolioOpening() {
  const frame = useCurrentFrame();
  const cam = camera(frame);
  const focus = 1 - ramp(frame, HOLD, 28, EASE.out);
  const task = 1 - ramp(frame, HOLD - 2, 17, EASE.out);
  const link = ramp(frame, 141, 12, EASE.out) * (1 - ramp(frame, CLICK, 8, EASE.out));
  const next = frame >= CLICK + 5;
  const { button, progress } = boxes;
  const buttonX = cam.x + (button.x + button.width * 0.74) * cam.s;
  const buttonY = TOP + cam.y + (button.y + button.height * 0.54) * cam.s;
  const press = ramp(frame, CLICK, 12, EASE.out);
  return (
    <AbsoluteFill style={{
      background: 'radial-gradient(ellipse at 44% 44%, #ffffff 20%, #f8f8fc 70%, #eeeaf9 100%)',
      overflow: 'hidden', fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
    }}>
      <header style={{ position: 'absolute', left: 67, top: 110, color: '#222238' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, fontSize: 32, fontWeight: 650 }}>
          <Img src={texture('brand')} width={42} height={42} style={{ borderRadius: 10 }} />
          AimsInView
        </div>
        <div style={{ marginTop: 23, fontWeight: 730, fontSize: 78, letterSpacing: '-0.035em', lineHeight: 1.15 }}>
          这周五交<span style={{ color: ACCENT }}>作品集</span>
        </div>
      </header>

      <div style={{
        position: 'absolute', top: TOP, left: 0, width: WIDTH, height: VIEW_HEIGHT, overflow: 'hidden',
      }}>
        <div style={{
          position: 'absolute', top: 0, left: 0, width, height, transformOrigin: '0 0',
          transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`,
          borderRadius: 22, overflow: 'hidden', backgroundColor: '#f8f8fc',
          boxShadow: '0 0 0 1px #dcd7ed, 0 10px 36px #36246c20',
        }}>
          <Img src={texture('full')} width={width} height={height} style={{ display: 'block' }} />
          {next && <Img src={texture('today')} width={width} height={height}
            style={{ position: 'absolute', inset: 0 }} />}
          {focus > 0 && <div style={{
            position: 'absolute', left: progress.x + 1, top: progress.y + 1,
            width: progress.width - 2, height: progress.height - 2, borderRadius: 17,
            boxShadow: `0 0 0 1800px rgba(231,226,246,${0.76 * focus}), inset 0 0 0 1px rgba(98,83,216,${0.29 * focus})`,
          }} />}
          {reveals.map(({ box, trigger }) => {
            if (trigger == null || trigger < 0) return null;
            const strength = ramp(frame, trigger, 3, EASE.linear) * (1 - ramp(frame, trigger + 6, 18, EASE.out));
            if (strength === 0) return null;
            const edge = -18 + 128 * ramp(frame, trigger, 23, EASE.out);
            return <div key={box.y} style={{
              position: 'absolute', left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: 18,
              opacity: strength, boxShadow: 'inset 0 0 0 1px #6253d832',
              background: `linear-gradient(90deg, transparent ${edge - 27}%, #6253d82b ${edge}%, transparent ${edge + 22}%)`,
            }} />;
          })}
          {!next && link > 0 && <div style={{
            position: 'absolute', left: button.x - 3, top: button.y - 3, width: button.width + 6, height: button.height + 6,
            borderRadius: 12, border: '2px solid #6253d8', background: '#6253d819',
            boxShadow: '0 0 0 5px #6253d817', opacity: link,
          }} />}
        </div>
      </div>

      {task > 0 && <div style={{
        position: 'absolute', left: 98, top: 1460, width: 884, height: 152, borderRadius: 26,
        overflow: 'hidden', opacity: task, transform: `translateY(${16 * (1 - task)}px)`,
        boxShadow: '0 2px 0 #dce9e1, 0 14px 40px #382b5a28',
      }}>
        <Img src={texture('task')} width={2298} height={152} style={{ display: 'block' }} />
      </div>}

      {!next && link > 0 && <div style={{
        position: 'absolute', left: buttonX - 125, top: buttonY + 35,
        padding: '10px 17px', fontWeight: 650, fontSize: 29, color: ACCENT,
        backgroundColor: '#fff', border: '1px solid #ded9f3', borderRadius: 12,
        boxShadow: '0 5px 18px #37255e18', opacity: link, whiteSpace: 'nowrap',
      }}>查看今日任务</div>}
      {frame >= CLICK && !next && press < 1 && <div style={{
        position: 'absolute', left: buttonX - 22, top: buttonY - 22,
        width: 44, height: 44, borderRadius: '50%', border: '3px solid #6253d8',
        opacity: 1 - press, transform: `scale(${0.35 + 1.2 * press})`,
      }} />}
      {!next && link > 0 && <svg width={64} height={64} viewBox="0 0 48 48" style={{
        position: 'absolute', left: buttonX + (1 - link) * 46,
        top: buttonY + (1 - link) * 28,
        opacity: link, filter: 'drop-shadow(0 2px 3px #32275733)',
      }}>
        <path d="M8 5 L11 31 L17 24 L24 37 L29 34 L22 21 L32 20 Z"
          stroke="white" fill={ACCENT} strokeWidth="2.4" strokeLinejoin="round" />
      </svg>}
    </AbsoluteFill>
  );
}
