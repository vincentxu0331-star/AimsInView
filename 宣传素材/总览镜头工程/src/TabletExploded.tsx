// Adapted from video-shotcraft's ExplodedView by Wei Yihao (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Img, spring, staticFile, useCurrentFrame } from 'remotion';
import { EASE, mix, ramp } from './easing';
import layout from './tablet-layout.json';

export const TABLET_DURATION = 188;
const WIDTH = 1080;
const HEIGHT = 1920;
const PERSPECTIVE = 2400;
const EXPLODE = 24;
const ASSEMBLE = 109;
const CONVERGE = 135;
const ACCENT = '#6253d8';
const { width: W, height: H } = layout;
const layers = layout.parts.map((part, index) => ({
  ...part,
  depth: [145, 280, 405, 540, 665][index],
  radius: [12, 18, 18, 18, 12][index],
}));
const texture = (file: string) => staticFile(`tablet/${file}`);

function camera(frame: number) {
  const orbit = ramp(frame, 30, 74, EASE.smooth);
  const spread = ramp(frame, 22, 40, EASE.smooth) * (1 - ramp(frame, 106, 30, EASE.smooth));
  const settle = ramp(frame, 133, 23, EASE.smooth);
  return {
    rx: 54 - 4 * orbit - 32 * settle,
    rz: -32 + 10 * orbit + 19 * settle,
    scale: mix(0.555, 0.49, spread) + 0.115 * settle,
    y: 90 + 70 * spread + 31 * settle,
  };
}

function heightAt(frame: number, index: number) {
  const lift = spring({
    frame: Math.max(0, frame - EXPLODE - index * 5),
    fps: 30, config: { damping: 15, stiffness: 120 },
  });
  const close = ramp(frame, ASSEMBLE + (layers.length - 1 - index) * 3, 14, EASE.exit);
  return layers[index].depth * lift * (1 - close);
}

function project(cam: ReturnType<typeof camera>, px: number, py: number, z: number) {
  const x = px - W / 2;
  const y = py - H / 2;
  const a = cam.rz * Math.PI / 180;
  const b = cam.rx * Math.PI / 180;
  const u = x * Math.cos(a) - y * Math.sin(a);
  const v = x * Math.sin(a) + y * Math.cos(a);
  const k = PERSPECTIVE / (PERSPECTIVE - cam.scale * (v * Math.sin(b) + z * Math.cos(b)));
  return {
    x: WIDTH / 2 + k * cam.scale * u,
    y: HEIGHT / 2 + k * (cam.y + cam.scale * (v * Math.cos(b) - z * Math.sin(b))),
  };
}

const labels = [
  { index: 1, text: '今日进度', x: 69, y: 875, side: 'left' },
  { index: 2, text: '随手记', x: 1009, y: 865, side: 'right' },
  { index: 3, text: '任务完成热力图', x: 69, y: 735, side: 'left' },
] as const;

function Callouts({ frame, cam }: { frame: number; cam: ReturnType<typeof camera> }) {
  return (
    <AbsoluteFill>
      {labels.map(({ index, text, x, y, side }) => {
        const start = 55 + (index - 1) * 7;
        const draw = ramp(frame, start, 9, EASE.out);
        const rise = ramp(frame, start + 4, 12, EASE.out);
        const fade = 1 - ramp(frame, 102 + (3 - index) * 2, 8, EASE.exit);
        if (draw === 0 || fade === 0) return null;
        const part = layers[index];
        const left = side === 'left';
        const a = project(cam, left ? part.x + 7 : part.x + part.width - 7,
          part.y + part.height * 0.38, heightAt(frame, index) + 4);
        const bend = left ? x + 48 : x - 48;
        return (
          <React.Fragment key={text}>
            <svg width={WIDTH} height={HEIGHT} style={{ position: 'absolute', opacity: fade }}>
              <path d={`M ${a.x} ${a.y} L ${bend} ${y} H ${x}`} pathLength={1}
                fill="none" stroke={ACCENT} strokeWidth={2} strokeDasharray={1} strokeDashoffset={1 - draw} />
              <circle cx={a.x} cy={a.y} r={5 * draw} fill={ACCENT} stroke="#fff" strokeWidth={2} />
            </svg>
            <div style={{
              position: 'absolute', top: y - 58, ...(left ? { left: x } : { right: WIDTH - x }),
              display: 'flex', alignItems: 'baseline', gap: 11, opacity: rise * fade,
              transform: `translateY(${13 * (1 - rise)}px)`, whiteSpace: 'nowrap',
            }}>
              <span style={{ color: ACCENT, fontSize: 22, fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>
                {String(index).padStart(2, '0')}
              </span>
              <span style={{ fontSize: 31, fontWeight: 680, color: '#222238' }}>{text}</span>
            </div>
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
}

export function TabletExploded() {
  const frame = useCurrentFrame();
  const cam = camera(frame);
  const floating = frame >= EXPLODE && frame < CONVERGE;
  const spread = ramp(frame, 26, 24, EASE.out) * (1 - ramp(frame, ASSEMBLE, 26, EASE.exit));
  const down = frame - CONVERGE;
  const thud = down >= 0 ? 8 * Math.exp(-down / 3) * Math.cos(down * 0.9) : 0;
  const sheen = ramp(frame, CONVERGE + 3, 22, EASE.swift);
  const title = ramp(frame, CONVERGE + 4, 15, EASE.out);
  const crouch = 5 * ramp(frame, 18, 6, EASE.out) * (1 - ramp(frame, 24, 6, EASE.out));

  return (
    <AbsoluteFill style={{
      overflow: 'hidden',
      background: 'radial-gradient(ellipse at 50% 55%, #ffffff 0%, #f3f0fc 55%, #e1dcf0 100%)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
    }}>
      <AbsoluteFill style={{ perspective: PERSPECTIVE }}>
        <div style={{
          position: 'absolute', left: (WIDTH - W) / 2, top: (HEIGHT - H) / 2,
          width: W, height: H, transformStyle: 'preserve-3d',
          transform: `translateY(${cam.y + thud + crouch}px) scale(${cam.scale}) rotateX(${cam.rx}deg) rotateZ(${cam.rz}deg)`,
        }}>
          <div style={{
            position: 'absolute', inset: -26, borderRadius: 59, background: '#443863',
            opacity: 0.31 - 0.08 * spread + Math.max(0, thud) * 0.007,
            filter: `blur(${37 - Math.max(0, thud)}px)`, transform: 'translate3d(13px, 55px, -50px)',
          }} />
          <div style={{
            position: 'absolute', inset: -30, borderRadius: 63, background: '#706a7d',
            transform: 'translateZ(-14px)', boxShadow: 'inset 0 0 0 3px #a4a0b0',
          }} />
          <div style={{
            position: 'absolute', inset: -28, borderRadius: 60, background: '#1b1a24',
            boxShadow: 'inset 0 0 0 2px #ababb6, inset 0 0 0 5px #363440',
            transform: 'translateZ(-1px)',
          }}>
            <div style={{
              position: 'absolute', top: 11, left: '50%', width: 7, height: 7,
              borderRadius: '50%', background: '#454859', boxShadow: 'inset 0 0 0 2px #2a2c37',
            }} />
          </div>
          <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', borderRadius: 36 }}>
            <Img width={W} height={H} src={texture(floating ? 'base.png' : 'full.png')} />
            {floating && layers.map((layer) => (
              <div key={layer.file} style={{
                position: 'absolute', left: layer.x + 8, top: layer.y + 8, width: layer.width - 16,
                height: layer.height - 16, borderRadius: layer.radius, boxSizing: 'border-box',
                border: '2px dashed #8475df', backgroundColor: '#8271f018', opacity: spread * 0.6,
              }} />
            ))}
            {sheen > 0 && sheen < 1 && <div style={{
              position: 'absolute', inset: 0,
              background: `linear-gradient(108deg, transparent ${sheen * 175 - 45}%, #ffffff54 ${sheen * 175 - 27}%, transparent ${sheen * 175 - 9}%)`,
            }} />}
          </div>
          {floating && layers.map((layer, index) => {
            const height = heightAt(frame, index);
            const part = {
              position: 'absolute', left: layer.x, top: layer.y,
              width: layer.width, height: layer.height, borderRadius: layer.radius,
            } as const;
            const lifted = Math.min(1, height / 30);
            return (
              <React.Fragment key={layer.file}>
                <div style={{
                  ...part, background: '#514076', filter: `blur(${8 + height * 0.055}px)`,
                  opacity: lifted * (0.24 - height / 4000),
                  transform: `translate3d(${height * 0.14}px, ${height * 0.25}px, 1px)`,
                }} />
                <div style={{
                  ...part, background: '#cac3e2', opacity: lifted,
                  transform: `translateZ(${Math.max(2, height - 8)}px)`,
                }} />
                <div style={{
                  ...part, overflow: 'hidden',
                  transform: `translateZ(${height + 4}px)`,
                  boxShadow: lifted > 0 ? `0 0 0 1px rgba(131,119,174,${lifted * 0.45})` : undefined,
                }}>
                  <Img src={texture(layer.file)} width={layer.width} height={layer.height} />
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </AbsoluteFill>
      <Callouts frame={frame} cam={cam} />
      <div style={{
        position: 'absolute', top: 423, left: 0, right: 0, textAlign: 'center', opacity: title,
        transform: `translateY(${(1 - title) * 24}px)`,
      }}>
        <div style={{ color: ACCENT, fontWeight: 650, fontSize: 28, letterSpacing: '-0.5px' }}>AimsInView</div>
        <div style={{ color: '#222238', fontSize: 60, fontWeight: 730, marginTop: 14 }}>成长进度，一目了然</div>
      </div>
    </AbsoluteFill>
  );
}
