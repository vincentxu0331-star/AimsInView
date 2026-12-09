// Adapted from video-shotcraft by Wei Yihao (Apache-2.0).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { EASE, bezier, mix, ramp } from './easing';
import layout from './layout.json';

export const WIDTH = 1080;
export const HEIGHT = 1920;
export const DURATION = 186;

const NEON_A = '#ac9aff';
const NEON_B = '#d2b5ff';
const PW = layout.width;
const PH = layout.height;
const PAD = 22;
const PERSP = 1600;
const BASE_SCALE = Math.min(970 / PW, 1610 / PH);

const alpha = (color: string, opacity: number) =>
  `color-mix(in srgb, ${color} ${opacity * 100}%, transparent)`;
const capture = (file: string) => staticFile(`dashboard/${file}`);

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeFall = bezier(0.55, 0, 0.75, 0.95); // 加速下落、末端略收（软着陆）

// ───────────── 悬浮件：真 3D 抬高 + 面板上的同形软影 ─────────────
// h = 离面板高度（px，translateZ）；lit = 页面亮度（叶子节点上做 brightness，不破坏父级 3D）
const Float: React.FC<{ x: number; y: number; w: number; h: number; lit: number; vis: number; children: React.ReactNode }> = ({ x, y, w, h, lit, vis, children }) => (
  <div style={{ position: 'absolute', left: x, top: y, width: w, transformStyle: 'preserve-3d' }}>
    {h > 0.5 && (
      <div style={{
        position: 'absolute', left: 0, top: 0, width: w,
        // 主光在左上：影子往右下偏，离得越高偏得越远、越大越虚越淡
        transform: `translate3d(${(h * 0.34).toFixed(2)}px, ${(h * 0.5).toFixed(2)}px, 0.5px) scale(${(1 + h * 0.0011).toFixed(4)})`,
        filter: `brightness(0) blur(${(2 + h * 0.12).toFixed(2)}px)`,
        opacity: (0.42 - h * 0.0016) * lit * vis, pointerEvents: 'none',
      }}>{children}</div>
    )}
    <div style={{ transform: `translateZ(${(h + 1).toFixed(2)}px)`, opacity: vis, filter: lit < 0.995 ? `brightness(${Math.max(0.04, lit).toFixed(3)})` : undefined }}>
      {children}
    </div>
  </div>
);

const PARTS = layout.parts.map((part, index) => ({
  ...part,
  land: index / (layout.parts.length - 1),
  H: index < 8 ? 125 : 150,
}));
type Part = typeof PARTS[number];

// ───────────── 霓虹框几何 ─────────────
const FW = PW + PAD * 2;
const FH = PH + PAD * 2;
// 从左缘中点出发、先向上、顺时针一圈
const FRAME_D = `M 0 ${FH / 2} L 0 0 L ${FW} 0 L ${FW} ${FH} L 0 ${FH} Z`;
const PERIM = 2 * (FW + FH);
// 周长分数 u（从左缘中点顺时针）→ 坐标
const pointAt = (u: number): [number, number] => {
  let s = (((u % 1) + 1) % 1) * PERIM;
  const segs: [number, number, number, number][] = [[0, FH / 2, 0, 0], [0, 0, FW, 0], [FW, 0, FW, FH], [FW, FH, 0, FH], [0, FH, 0, FH / 2]];
  for (const [x1, y1, x2, y2] of segs) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (s <= len) return [x1 + ((x2 - x1) * s) / len, y1 + ((y2 - y1) * s) / len];
    s -= len;
  }
  return [0, FH / 2];
};

// 荧光管启辉 / 熄灭的确定性闪烁：t = 距启动帧的帧数
const STRIKE = [0, 0.7, 0.15, 0.9, 0.35, 1];
const strike = (f: number, on: number) => (f < on ? 0 : f - on >= STRIKE.length ? 1 : STRIKE[Math.floor(f - on)]);
const FADE = [1, 0.3, 0.8, 0.12, 0.4, 0];
const quench = (f: number, off: number) => (f < off ? 1 : f - off >= FADE.length ? 0 : FADE[Math.floor(f - off)]);

// 灯管：四层描边（宽软晕 / 中晕 / 色芯 / 白热芯），不用滤镜，便宜且锐
const Tube: React.FC<{ d: string; grad: string; dash?: string; offset?: number; a: number; core?: number; w?: number }> = ({ d, grad, dash, offset, a, core = 1, w = 1 }) => (
  <g fill="none" strokeLinejoin="miter" strokeDasharray={dash} strokeDashoffset={offset}>
    <path d={d} pathLength={dash ? 1000 : undefined} stroke={grad} strokeWidth={34 * w} opacity={0.07 * a} />
    <path d={d} pathLength={dash ? 1000 : undefined} stroke={grad} strokeWidth={14 * w} opacity={0.18 * a} />
    <path d={d} pathLength={dash ? 1000 : undefined} stroke={grad} strokeWidth={5 * w} opacity={0.9 * a} />
    <path d={d} pathLength={dash ? 1000 : undefined} stroke="#fff6fd" strokeWidth={1.6 * w} opacity={0.85 * a * core} />
  </g>
);

// 隧道回声：k=1..7，z 递退、逐层放大（屏上看是一圈圈更大的同形框）
const ECHO = Array.from({ length: 5 }, (_, i) => {
  const k = i + 1;
  const z = 320 * k;
  const g = 1.13 + 0.2 * k; // 屏上表观尺寸 / 面板
  return { k, z, s: (g * (PERSP + z)) / PERSP, on: 20 + i * 4, off: 94 + [2, 1, 0, 1, 2][i] * 7 + (i % 2) * 2 };
});

export const NeonFrameForerun: React.FC = () => {
  const frame = useCurrentFrame();
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const gid = `nff${uid}`;

  // 框奔画：两颗亮头 2→22 帧从左缘中点上下分头跑，在右缘中点相撞
  const trace = ramp(frame, 2, 20, EASE.swift);
  const half = trace * 500; // 每路画了多少（pathLength 1000 的一半）
  const meet = ramp(frame, 21, 14, EASE.out); // 撞点闪光 0→1 衰减
  const flash = frame >= 21 ? (1 - meet) : 0;

  // 页面点亮：框合拢后页面才从黑里浮出（vis），再由暗转亮（lit）
  const vis = ramp(frame, 16, 14, EASE.out);
  const lit = ramp(frame, 24, 60, EASE.smooth);
  // 贴落窗口 30–104：每件 land（0..1）映射到落点帧 54..104，先密后疏
  const landFrame = (u: number) => 54 + EASE.out(u) * 50;
  const liftOf = (p: Part) => {
    const lf = landFrame(p.land);
    const q = clamp01((frame - (lf - 24)) / 24);
    return (1 - easeFall(q)) * p.H;
  };

  // 机位：强透视 → 缓和；hold 段极缓续转
  const settle = ramp(frame, 0, 96, EASE.out);
  const drift = ramp(frame, 90, 50, EASE.smooth);
  const rotY = mix(-30, -10, settle) + 9 * drift;
  const rotX = mix(10, 4, settle) - 4 * drift;
  const rotZ = mix(-4.5, -1.5, settle) + 1.5 * drift;
  const scale = BASE_SCALE * (mix(0.69, 0.88, settle) + 0.12 * drift);

  // 框芯线：点亮后退成发丝；框辉光并入面板 rim
  const frameCore = mix(1, 0.35, ramp(frame, 60, 40, EASE.smooth));
  const frameA = 1 - 0.35 * ramp(frame, 96, 30, EASE.smooth);
  const rim = ramp(frame, 40, 40, EASE.out) * (1 + 0.25 * ramp(frame, 100, 30, EASE.smooth));
  const stageI = 0.55 + 0.45 * ramp(frame, 18, 30, EASE.out) - 0.3 * ramp(frame, 96, 30, EASE.smooth);

  const heads = trace < 1 ? [pointAt(trace * 0.5), pointAt(1 - trace * 0.5)] : [];

  return (
    <AbsoluteFill style={{ backgroundColor: '#11101e', overflow: 'hidden' }}>
      <AbsoluteFill style={{
        background: 'radial-gradient(ellipse at 41% 34%, #352964, transparent 64%), radial-gradient(ellipse at 77% 77%, #251b46, transparent 55%)',
        opacity: stageI,
      }} />

      <div style={{ position: 'absolute', inset: 0, perspective: PERSP, perspectiveOrigin: '50% 45%' }}>
        <div style={{
          position: 'absolute', left: (WIDTH - PW) / 2, top: (HEIGHT - PH) / 2, width: PW, height: PH,
          transform: `scale(${scale.toFixed(4)}) rotateY(${rotY.toFixed(3)}deg) rotateX(${rotX.toFixed(3)}deg) rotateZ(${rotZ.toFixed(3)}deg)`,
          transformStyle: 'preserve-3d',
        }}>
          {/* 隧道回声：同形霓虹框在纵深里递退 */}
          {ECHO.map((e) => {
            const a = strike(frame, e.on) * quench(frame, e.off) * (0.42 - e.k * 0.06) * (0.85 + 0.15 * Math.sin(frame / 7 + e.k));
            if (a <= 0.002) return null;
            return (
              <svg key={e.k} width={FW} height={FH} viewBox={`0 0 ${FW} ${FH}`} style={{
                position: 'absolute', left: -PAD, top: -PAD, overflow: 'visible',
                transform: `translateZ(${-e.z}px) scale(${e.s.toFixed(4)})`,
              }}>
                <Tube d={FRAME_D} grad={e.k % 2 ? NEON_A : NEON_B} a={a} core={0.5} w={1.2 + e.k * 0.3} />
              </svg>
            );
          })}

          {/* 面板落地影 + rim 辉光（框光最终并入它） */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 18, transform: 'translateZ(-2px)',
            boxShadow: `0 40px 120px -10px rgba(4,1,12,0.85), -30px -10px 80px 6px ${alpha(NEON_A, 0.32 * rim)}, 30px 30px 90px 10px ${alpha(NEON_B, 0.26 * rim)}`,
            opacity: clamp01(trace * 2),
          }} />

          {/* 面板底板：由暗转亮 */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 18, overflow: 'hidden', opacity: vis,
            backgroundColor: '#f8f8fc',
            filter: lit < 0.995 ? `brightness(${Math.max(0.03, lit).toFixed(3)})` : undefined,
          }}>
            <Img src={capture(frame >= 104 ? 'full.png' : 'base.png')} width={PW} height={PH} />
            {/* 霓虹从左缘把页面点亮：一层自左向右退去的冷紫暗罩 */}
            <div style={{
              position: 'absolute', inset: 0,
              background: `linear-gradient(90deg, rgba(40,20,90,0) ${mix(-40, 100, lit)}%, rgba(47,30,120,0.55) ${mix(0, 160, lit)}%)`,
            }} />
          </div>

          {/* 组件：真 3D 悬空 + 同形软影，错峰贴落 */}
          {frame >= 26 && frame < 104 && (
            <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d' }}>
              {PARTS.map((part) => (
                <Float key={part.file} x={part.x} y={part.y} w={part.width} h={liftOf(part)}
                  lit={lit} vis={vis * ramp(frame, 26, 12, EASE.smooth)}>
                  <Img src={capture(part.file)} width={part.width} height={part.height} style={{ display: 'block' }} />
                </Float>
              ))}
            </div>
          )}

          {/* 霓虹主框：左缘中点两头奔画 */}
          <svg width={FW} height={FH} viewBox={`0 0 ${FW} ${FH}`} style={{ position: 'absolute', left: -PAD, top: -PAD, overflow: 'visible', transform: 'translateZ(2px)' }}>
            <defs>
              <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={FW} y2={FH}>
                <stop offset="0" stopColor={NEON_A} />
                <stop offset="0.55" stopColor="#b6a1fb" />
                <stop offset="1" stopColor={NEON_B} />
              </linearGradient>
              <radialGradient id={`${gid}h`}>
                <stop offset="0" stopColor="#ffffff" />
                <stop offset="0.25" stopColor="#ffe6fb" stopOpacity={0.9} />
                <stop offset="1" stopColor={NEON_B} stopOpacity={0} />
              </radialGradient>
            </defs>
            {trace > 0 && (
              <>
                <Tube d={FRAME_D} grad={`url(#${gid})`} dash={`${half} 1000`} offset={0} a={frameA} core={frameCore} />
                <Tube d={FRAME_D} grad={`url(#${gid})`} dash={`${half} 1000`} offset={-(1000 - half)} a={frameA} core={frameCore} />
              </>
            )}
            {/* 起跑亮点（第 0 帧就在）与奔跑亮头 */}
            {frame < 3 && <circle cx={0} cy={FH / 2} r={34} fill={`url(#${gid}h)`} />}
            {heads.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={46} fill={`url(#${gid}h)`} />)}
            {/* 右缘中点相撞闪光 */}
            {flash > 0.01 && <circle cx={FW} cy={FH / 2} r={60 + 160 * meet} fill={`url(#${gid}h)`} opacity={flash} />}
          </svg>
        </div>
      </div>
    </AbsoluteFill>
  );
};
