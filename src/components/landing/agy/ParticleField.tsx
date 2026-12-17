"use client";

/* Живое поле частиц — порт системы antigravity.google:
   тысячи микро-точек, органический дрейф (сумма гармоник вместо simplex),
   кольцо-курсор вытесняет частицы (smoothstep-полоса + память смещения),
   пульс размера через velocity, три цвета Google.
   Опционально частицы собираются в глиф («сервер») при появлении секции.
   CPU-симуляция в typed-массивах + WebGL POINTS, деградация в 2D-canvas. */

import { useEffect, useRef } from "react";

export type ParticleColors = [number, number, number];
/** палитра 3–4 цветов в виде 0xRRGGBB — как конфетти Google в герое antigravity.google */
export type ParticlePalette = number[];

export interface ParticleFieldProps {
  /** базовая плотность (230 — герой Antigravity, 50 — блоки solutions) */
  density?: number;
  /** масштаб размера точки (0.59 — герой) */
  particleScale?: number;
  /** радиус кольца курсора в UV-пространстве */
  ringRadius?: number;
  /** ширина внешней/внутренней полосы кольца */
  ringWidth?: number;
  ringWidth2?: number;
  /** сила вытеснения */
  ringDisplacement?: number;
  /** палитра 3–4 цветов 0xRRGGBB; по умолчанию — конфетти Google */
  colors?: ParticlePalette;
  dark?: boolean;
  /** глиф-морф: при появлении секции частицы собираются в силуэт */
  glyph?: "server" | "cube" | "cloud" | null;
  /** множитель размера для морф-блоков */
  glyphZoom?: number;
  className?: string;
}

/* конфетти Google: синий · красный · жёлтый · зелёный — как в герое Antigravity */
const CONFETTI_LIGHT: ParticlePalette = [0x2c64ed, 0xf84242, 0xffcf03, 0x188038];
const DARK_COLORS: ParticlePalette = [0x8ab4f8, 0x4285f4, 0x1a73e8];

function hexToRGB(hex: number): ParticleColors {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

/* --- GLSL --- */
const VERT = `
attribute vec2 aPos;      // позиция в UV (-aspect..aspect, -1..1)
attribute vec2 aSeed;     // случайные семена
attribute float aMix;     // 0..1 для смешивания цветов
attribute float aVel;     // скорость (пульс)
uniform float uDPR;
uniform float uScale;
uniform float uZoom;
uniform float uMorph;
varying float vMix;
varying float vVel;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vMix = aMix;
  vVel = aVel;
  float s = (1.1 + min(aVel, 1.25) * 3.1) * uScale * uZoom * uDPR * (1.0 - uMorph * 0.55);
  gl_PointSize = max(s, 0.75);
}
`;

const FRAG = `
precision mediump float;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uC4;
uniform float uAlpha;
varying float vMix;
varying float vVel;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float d = length(pc);
  float a = smoothstep(0.5, 0.32, d) * uAlpha;
  vec3 c = vMix < 0.34 ? mix(uC1, uC2, vMix / 0.34)
         : vMix < 0.67 ? mix(uC2, uC3, (vMix - 0.34) / 0.33)
         : mix(uC3, uC4, (vMix - 0.67) / 0.33);
  c += vVel * 0.12;
  gl_FragColor = vec4(c, a);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/* Силуэт глифа для морфа: рисуем на offscreen-канвасе, собираем точки */
function sampleGlyph(kind: NonNullable<ParticleFieldProps["glyph"]>): Float32Array {
  const N = 120;
  const cv = document.createElement("canvas");
  cv.width = N;
  cv.height = N;
  const ctx = cv.getContext("2d");
  if (!ctx) return new Float32Array(0);
  ctx.fillStyle = "#000";
  if (kind === "server") {
    // трёхблочная стойка с LED
    const unit = (y: number) => {
      ctx.beginPath();
      const r = 9;
      const x = 18,
        w = 84,
        h = 26,
        yy = y;
      ctx.moveTo(x + r, yy);
      ctx.arcTo(x + w, yy, x + w, yy + h, r);
      ctx.arcTo(x + w, yy + h, x, yy + h, r);
      ctx.arcTo(x, yy + h, x, yy, r);
      ctx.arcTo(x, yy, x + w, yy, r);
      ctx.fill();
    };
    unit(12);
    unit(47);
    unit(82);
    ctx.fillStyle = "#fff";
    [25, 60, 95].forEach((y) => {
      ctx.beginPath();
      ctx.arc(88, y + 13, 3.4, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (kind === "cube") {
    // изометрический куб
    ctx.beginPath();
    ctx.moveTo(60, 10);
    ctx.lineTo(104, 35);
    ctx.lineTo(104, 85);
    ctx.lineTo(60, 110);
    ctx.lineTo(16, 85);
    ctx.lineTo(16, 35);
    ctx.closePath();
    ctx.fill();
  } else {
    // облако
    ctx.beginPath();
    ctx.arc(42, 68, 24, 0, Math.PI * 2);
    ctx.arc(66, 52, 28, 0, Math.PI * 2);
    ctx.arc(88, 70, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(30, 62, 62, 28);
  }
  const data = ctx.getImageData(0, 0, N, N).data;
  const pts: number[] = [];
  for (let y = 0; y < N; y += 2) {
    for (let x = 0; x < N; x += 2) {
      if (data[(y * N + x) * 4 + 3] > 120) {
        pts.push((x / N - 0.5) * 1.15, -(y / N - 0.5) * 1.15);
      }
    }
  }
  return new Float32Array(pts);
}

export default function ParticleField({
  density = 230,
  particleScale = 0.59,
  ringRadius = 0.2,
  ringWidth = 0.006,
  ringWidth2 = 0.107,
  ringDisplacement = 0.62,
  colors,
  dark = false,
  glyph = null,
  glyphZoom = 1,
  className,
}: ParticleFieldProps) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const holder = holderRef.current;
    const canvas = canvasRef.current;
    if (!holder || !canvas) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /* палитра: 3–4 цвета 0xRRGGBB; c2/c3 раньше были жёсткими — теперь весь список настраиваемый */
    const palette: number[] = colors && colors.length >= 3 ? colors : dark ? DARK_COLORS : CONFETTI_LIGHT;
    const c1 = hexToRGB(palette[0]);
    const c2 = hexToRGB(palette[1] ?? palette[0]);
    const c3 = hexToRGB(palette[2] ?? palette[0]);
    const c4 = hexToRGB(palette[3] ?? palette[2] ?? palette[0]);

    let raf = 0;
    let running = false;
    let disposed = false;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let t = Math.random() * 100;

    // состояние симуляции
    let count = 0;
    let refX!: Float32Array;
    let refY!: Float32Array;
    let pos!: Float32Array; // чередованные пары [x0,y0,x1,y1,…] для aPos vec2
    let memX!: Float32Array;
    let memY!: Float32Array;
    let scl!: Float32Array;
    let vel!: Float32Array;
    let seedA!: Float32Array;
    let seedB!: Float32Array;
    let mixv!: Float32Array;

    // курсор
    let ringTX = 0;
    let ringTY = 0;
    let ringX = 0;
    let ringY = 0;
    let idleAt = 0;

    let glyphTargets = new Float32Array(0);
    let morph = 0; // 0..1
    let morphOn = false;

    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: false });
    let glOK = false;
    let prog: WebGLProgram | null = null;
    let bufPos: WebGLBuffer | null = null;
    let bufSeed: WebGLBuffer | null = null;
    let bufMix: WebGLBuffer | null = null;
    let bufVel: WebGLBuffer | null = null;
    let locPos = -1;
    let locVel = -1;
    const uni: Record<string, WebGLUniformLocation | null> = {};

    if (gl) {
      const vs = compile(gl, gl.VERTEX_SHADER, VERT);
      const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      if (vs && fs) {
        prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          glOK = !!gl.getProgramParameter(prog, gl.LINK_STATUS);
          if (glOK) gl.useProgram(prog);
        }
      }
    }

    if (glOK && gl && prog) {
      bufPos = gl.createBuffer();
      bufSeed = gl.createBuffer();
      bufMix = gl.createBuffer();
      bufVel = gl.createBuffer();
      for (const name of ["uDPR", "uScale", "uZoom", "uMorph", "uC1", "uC2", "uC3", "uC4", "uAlpha"]) {
        uni[name] = gl.getUniformLocation(prog, name);
      }
      gl.enable(gl.BLEND);
      // на светлой теме — обычное альфа-смешение (аддитивное даёт муар на белом),
      // на тёмной — аддитивное свечение как в Antigravity download-секции
      if (dark) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
    }

    const bindAttr = (buf: WebGLBuffer | null, arr: Float32Array, name: string, size: number) => {
      if (!gl || !prog) return;
      const loc = gl.getAttribLocation(prog, name);
      if (loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };

    const alloc = () => {
      const rect = holder.getBoundingClientRect();
      W = Math.max(1, rect.width);
      H = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      count = Math.min(14000, Math.max(500, Math.round((W * H * (density / 230) * 0.0102) / 4) * 4));
      refX = new Float32Array(count);
      refY = new Float32Array(count);
      pos = new Float32Array(count * 2);
      memX = new Float32Array(count);
      memY = new Float32Array(count);
      scl = new Float32Array(count);
      vel = new Float32Array(count);
      seedA = new Float32Array(count);
      seedB = new Float32Array(count);
      mixv = new Float32Array(count);
      const aspect = W / H;
      // распределение best-candidate (Митчелл): случайно, но без решёточного муара —
      // визуально близко к blue-noise/Пуассону из Antigravity
      const cand = 3;
      for (let i = 0; i < count; i++) {
        let bx = 0;
        let by = 0;
        let bestD = -1;
        for (let c = 0; c < cand; c++) {
          const cx = (Math.random() * 2 - 1) * aspect;
          const cy = Math.random() * 2 - 1;
          // расстояние до ближайшего из уже размещённых (проверяем подвыборку)
          let dMin = 1e9;
          const step = Math.max(1, Math.floor(i / 24));
          for (let j = 0; j < i; j += step) {
            const dxj = refX[j] - cx;
            const dyj = refY[j] - cy;
            const d2 = dxj * dxj + dyj * dyj;
            if (d2 < dMin) dMin = d2;
          }
          if (dMin > bestD) {
            bestD = dMin;
            bx = cx;
            by = cy;
          }
        }
        refX[i] = bx;
        refY[i] = by;
      }
      for (let i = 0; i < count; i++) {
        seedA[i] = Math.random() * Math.PI * 2;
        seedB[i] = Math.random() * Math.PI * 2;
        // кластеры цвета: два независимых поля — без диагональных полос
        const f1 = Math.sin(refX[i] * 1.6 + refY[i] * 2.3);
        const f2 = Math.sin((refX[i] - refY[i]) * 2.7);
        mixv[i] = Math.min(0.999, Math.max(0, 0.5 + 0.26 * f1 + 0.16 * f2 + (Math.random() - 0.5) * 0.3));
      }
      if (glyphTargets.length === 0 && glyph) glyphTargets = sampleGlyph(glyph);

      if (glOK && gl && prog) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        if (uni.uDPR) gl.uniform1f(uni.uDPR, dpr);
        if (uni.uScale) gl.uniform1f(uni.uScale, particleScale);
        if (uni.uZoom) gl.uniform1f(uni.uZoom, glyphZoom);
        if (uni.uC1) gl.uniform3fv(uni.uC1, c1);
        if (uni.uC2) gl.uniform3fv(uni.uC2, c2);
        if (uni.uC3) gl.uniform3fv(uni.uC3, c3);
        if (uni.uC4) gl.uniform3fv(uni.uC4, c4);
        if (uni.uAlpha) gl.uniform1f(uni.uAlpha, dark ? 0.9 : 0.95);
        bindAttr(bufPos, pos, "aPos", 2);
        bindAttr(bufSeed, seedA, "aSeed", 2);
        bindAttr(bufMix, mixv, "aMix", 1);
        bindAttr(bufVel, vel, "aVel", 1);
        locPos = gl.getAttribLocation(prog, "aPos");
        locVel = gl.getAttribLocation(prog, "aVel");
      }
    };

    /* 2D-фолбэк */
    const draw2D = () => {
      const ctx2 = canvas.getContext("2d");
      if (!ctx2) return;
      ctx2.clearRect(0, 0, canvas.width, canvas.height);
      const aspect = W / H;
      const cols = palette.map((h) => {
        const [r, g, b] = hexToRGB(h);
        const ch = (f: number) => Math.round(f * 255);
        return `${ch(r)},${ch(g)},${ch(b)}`;
      });
      for (let i = 0; i < count; i += 2) {
        ctx2.fillStyle = `rgba(${cols[i % cols.length]},0.9)`;
        const x = ((refX[i] / aspect) * 0.5 + 0.5) * canvas.width;
        const y = (refY[i] * 0.5 + 0.5) * canvas.height;
        ctx2.fillRect(x, y, 1.6 * dpr, 1.6 * dpr);
      }
    };

    const smooth = (e0: number, e1: number, x: number) => {
      const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1e-6)));
      return k * k * (3 - 2 * k);
    };

    let last = performance.now();
    const frame = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt * 0.5;

      // кольцо: плавное следование; в простое — медленный дрейф по Лиссажу
      if (now - idleAt > 2600) {
        ringTX = Math.cos(t * 0.42) * 0.55;
        ringTY = Math.sin(t * 0.31) * 0.4;
      }
      ringX += (ringTX - ringX) * 0.075;
      ringY += (ringTY - ringY) * 0.075;

      const aspect = W / H;
      morph += ((morphOn ? 1 : 0) - morph) * 0.045;
      const useMorph = glyph && glyphTargets.length > 0 && morph > 0.005;

      for (let i = 0; i < count; i++) {
        const rx = refX[i];
        const ry = refY[i];
        const sA = seedA[i];
        const sB = seedB[i];

        // органический дрейф (две октавы гармоник)
        const dx = Math.sin(ry * 4.1 + t * 0.7 + sA) * 0.006 + Math.sin(rx * 2.3 - t * 0.33 + sB) * 0.012;
        const dy = Math.cos(rx * 3.7 - t * 0.6 + sB) * 0.006 + Math.cos(ry * 2.1 + t * 0.28 + sA) * 0.012;

        // кольцо курсора: полоса вытеснения
        const ddx = rx - ringX;
        const ddy = ry - ringY;
        const dist = Math.sqrt(ddx * ddx + ddy * ddy);
        const band1 = smooth(ringRadius - ringWidth * 2, ringRadius, dist) - smooth(ringRadius, ringRadius + ringWidth, dist);
        const band2 = smooth(ringRadius - ringWidth2 * 2, ringRadius, dist) - smooth(ringRadius, ringRadius + ringWidth2, dist);
        const inside = smooth(ringRadius + ringWidth2, ringRadius, dist);
        const b1 = band1 * band1;
        const b2 = band2 * band2 * band2;

        // память смещения: направленный наружу толчок с инерцией
        const invD = 1 / (dist + 0.02);
        const kick = b2 * 0.016;
        memX[i] = memX[i] * 0.9 + ddx * invD * kick;
        memY[i] = memY[i] * 0.9 + ddy * invD * kick;

        // итоговая позиция (+морф)
        let tx = rx + dx + memX[i] * 1.9;
        let ty = ry + dy + memY[i] * 1.9;
        if (useMorph) {
          /* равномерно распределяем частицы по всему силуэту:
             без этого при count << N/2 все точки брались с верхушки глифа */
          const gi = (((i * 2654435761) >>> 0) % Math.floor(glyphTargets.length / 2)) * 2;
          const w = morph * morph * (3 - 2 * morph);
          tx = tx * (1 - w) + (glyphTargets[gi] + Math.sin(t * 1.3 + sA) * 0.004) * w;
          ty = ty * (1 - w) + (glyphTargets[gi + 1] + Math.cos(t * 1.1 + sB) * 0.004) * w;
        }
        pos[i * 2] = tx;
        pos[i * 2 + 1] = ty;

        // пульс: масштаб стремится к цели, скорость — к масштабу
        const target = b1 + b2 * 3 + inside * 0.4 + Math.pow((Math.sin(rx * 2 + t * 0.5 + sA) + 1.5) * 0.5, 2) * 0.55;
        scl[i] += (target - scl[i]) * 0.2;
        vel[i] = vel[i] * 0.5 + scl[i] * 0.25;
      }
      void aspect;

      if (glOK && gl && prog) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (uni.uMorph) gl.uniform1f(uni.uMorph, useMorph ? morph : 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, bufVel);
        gl.bufferData(gl.ARRAY_BUFFER, vel, gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(locVel, 1, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, count);
      } else {
        draw2D();
      }
    };

    const start = () => {
      if (running || disposed || reduced) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const onMove = (e: PointerEvent) => {
      const rect = holder.getBoundingClientRect();
      const aspect = rect.width / Math.max(1, rect.height);
      ringTX = (((e.clientX - rect.left) / rect.width) * 2 - 1) * aspect;
      ringTY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      idleAt = performance.now();
    };
    const onLeave = () => {
      idleAt = performance.now() - 4000;
    };

    alloc();

    const cleanups: Array<() => void> = [];

    if (reduced) {
      draw2D(); // статичный кадр
    } else {
      let inView = true;
      const sync = () => {
        if (inView && !document.hidden) start();
        else stop();
      };
      const io = new IntersectionObserver(
        (entries) => {
          inView = entries[0]?.isIntersecting ?? false;
          sync();
        },
        { threshold: 0.02 },
      );
      io.observe(holder);
      cleanups.push(() => io.disconnect());

      document.addEventListener("visibilitychange", sync);
      cleanups.push(() => document.removeEventListener("visibilitychange", sync));

      const ro = new ResizeObserver(() => {
        alloc();
      });
      ro.observe(holder);
      cleanups.push(() => ro.disconnect());

      holder.addEventListener("pointermove", onMove, { passive: true });
      holder.addEventListener("pointerleave", onLeave, { passive: true });
      cleanups.push(() => {
        holder.removeEventListener("pointermove", onMove);
        holder.removeEventListener("pointerleave", onLeave);
      });

      if (glyph) {
        const mio = new IntersectionObserver(
          (entries) => {
            morphOn = entries[0]?.isIntersecting ?? false;
          },
          { threshold: 0.3 },
        );
        mio.observe(holder);
        cleanups.push(() => mio.disconnect());
      }

      start();
    }

    return () => {
      disposed = true;
      stop();
      cleanups.forEach((fn) => fn());
    };
  }, [density, particleScale, ringRadius, ringWidth, ringWidth2, ringDisplacement, glyph, glyphZoom, dark, colors]);

  return (
    <div ref={holderRef} className={`agy-particles ${className ?? ""}`} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
