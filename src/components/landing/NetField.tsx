"use client";

import { useEffect, useRef } from "react";

/* ─────────────────────────────────────────────────────────────
   SA Labs · «Живая сеть» — интерактивная топология в герое.
   Вдохновлено google.com/antigravity: поле живых фигур реагирует
   на пользователя. Наша версия — для сисадминов: узлы-устройства
   с хостнеймами медленно дрейфуют, разбегаются от курсора и
   пружиной возвращаются, по линкам ходят пакеты, клик — ping-волна,
   которая «будит» узлы и подсвечивает их имена.
   Canvas 2D без зависимостей; слой декоративный (aria-hidden).
   ───────────────────────────────────────────────────────────── */

type Kind = "router" | "switch" | "server" | "host" | "wifi";

interface SimNode {
  bx: number; by: number;   // базовая точка дрейфа
  x: number; y: number;     // текущая позиция
  vx: number; vy: number;   // скорость
  r: number;                // радиус
  kind: Kind;
  label: string;
  phase: number;            // фаза дыхания
  amp: number;              // амплитуда дрейфа
  flash: number;            // вспышка LED 0..1, затухает
}

interface Packet { a: number; b: number; t: number; v: number; lx: number; ly: number; }
interface Ripple { x: number; y: number; r: number; auto: boolean; }
interface Link { i: number; j: number; d: number; }

interface Sim {
  nodes: SimNode[];
  packets: Packet[];
  ripples: Ripple[];
  links: Link[];
  cursor: { x: number; y: number; active: boolean; lastMove: number };
  w: number; h: number;
  last: number;
  nextPacket: number;
  nextAuto: number;
  statAcc: number;
  packetTotal: number;
  raf: number;
  born: number;
}

const LINK_D = 150;
const REPEL_R = 150;
const TAU = Math.PI * 2;

const LABEL_POOL: Record<Kind, string[]> = {
  router: ["rt-edge", "rt-branch", "mt-hex", "gw-01", "rt-dmz"],
  switch: ["sw-core", "sw-acc-1", "sw-acc-2", "sw-mgmt", "sw-branch"],
  server: ["pve-01", "pve-02", "nas-01", "srv-web", "srv-db"],
  host: ["ws-01", "ws-02", "ws-03", "lap-01", "cam-01", "prn-01", "ws-04", "lap-02"],
  wifi: ["ap-lab", "ap-office", "ap-2", "ap-roof"],
};

const KIND_COLOR: Record<Kind, string> = {
  router: "61,220,132",
  switch: "105,201,255",
  server: "61,220,132",
  host: "148,163,184",
  wifi: "105,201,255",
};

const KIND_R: Record<Kind, number> = { router: 3.3, switch: 2.7, server: 3.6, host: 2.1, wifi: 2.4 };

function pickKind(i: number): Kind {
  const x = i % 10;
  if (x < 4) return "host";
  if (x < 6) return "switch";
  if (x < 8) return "server";
  if (x < 9) return "router";
  return "wifi";
}

function buildNodes(w: number, h: number): SimNode[] {
  const count = Math.max(40, Math.min(110, Math.round((w * h) / 12000)));
  const nodes: SimNode[] = [];
  let guard = 0;
  while (nodes.length < count && guard < count * 40) {
    guard++;
    const x = 40 + Math.random() * (w - 80);
    const y = 40 + Math.random() * (h - 80);
    // рыхлая сетка: не даём узлам слипаться в кляксы
    let ok = true;
    for (const n of nodes) {
      if (Math.abs(n.bx - x) < 58 && Math.abs(n.by - y) < 58) { ok = false; break; }
    }
    if (!ok) continue;
    const i = nodes.length;
    const kind = pickKind(i);
    const pool = LABEL_POOL[kind];
    nodes.push({
      bx: x, by: y, x, y, vx: 0, vy: 0,
      r: KIND_R[kind],
      kind,
      label: pool[i % pool.length],
      phase: Math.random() * TAU,
      amp: 6 + Math.random() * 14,
      flash: 0,
    });
  }
  return nodes;
}

function fmtUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return hh > 0 ? `${hh}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}

export default function NetField() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesStatRef = useRef<HTMLSpanElement>(null);
  const linksStatRef = useRef<HTMLSpanElement>(null);
  const packetsStatRef = useRef<HTMLSpanElement>(null);
  const uptimeStatRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const sim: Sim = {
      nodes: [], packets: [], ripples: [], links: [],
      cursor: { x: -9999, y: -9999, active: false, lastMove: 0 },
      w: 0, h: 0, last: 0,
      nextPacket: 400, nextAuto: 3000, statAcc: 0,
      packetTotal: 0, raf: 0, born: performance.now(),
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, sim.w, sim.h);
      for (let i = 0; i < sim.nodes.length; i++) {
        for (let j = i + 1; j < sim.nodes.length; j++) {
          const a = sim.nodes[i], b = sim.nodes[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < LINK_D) {
            ctx.strokeStyle = `rgba(148,163,184,${0.16 * (1 - d / LINK_D)})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }
      for (const n of sim.nodes) {
        const c = KIND_COLOR[n.kind];
        if (n.kind === "server") {
          ctx.fillStyle = `rgba(${c},0.6)`;
          ctx.fillRect(n.x - 2.6, n.y - 2.6, 5.2, 5.2);
        } else {
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, TAU);
          ctx.fillStyle = `rgba(${c},0.55)`; ctx.fill();
        }
      }
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(now - sim.last, 50) || 16.7;
      const k = dt / 16.7;
      const t = now * 0.001;
      const c = sim.cursor;

      // ── физика узлов: дрейф по «дому» + пружина + отталкивание от курсора
      for (const n of sim.nodes) {
        const hx = n.bx + Math.cos(t * 0.32 + n.phase) * n.amp;
        const hy = n.by + Math.sin(t * 0.26 + n.phase * 1.7) * n.amp;
        n.vx += (hx - n.x) * 0.018 * k;
        n.vy += (hy - n.y) * 0.018 * k;
        if (c.active) {
          const dx = n.x - c.x, dy = n.y - c.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < REPEL_R * REPEL_R) {
            const d = Math.sqrt(d2) || 1;
            const f = Math.pow(1 - d / REPEL_R, 2) * 3.2 * k;
            n.vx += (dx / d) * f;
            n.vy += (dy / d) * f;
          }
        }
        n.vx *= 0.86; n.vy *= 0.86;
        n.x += n.vx * k; n.y += n.vy * k;
        if (n.flash > 0) n.flash = Math.max(0, n.flash - 0.02 * k);
      }

      // ── пересборка линков
      sim.links.length = 0;
      for (let i = 0; i < sim.nodes.length; i++) {
        for (let j = i + 1; j < sim.nodes.length; j++) {
          const a = sim.nodes[i], b = sim.nodes[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < LINK_D) sim.links.push({ i, j, d });
        }
      }

      // ── пакеты
      sim.nextPacket -= dt;
      if (sim.nextPacket <= 0 && sim.packets.length < 18 && sim.links.length > 0) {
        const l = sim.links[(Math.random() * sim.links.length) | 0];
        const rev = Math.random() < 0.5;
        const from = rev ? l.j : l.i;
        sim.packets.push({
          a: from, b: rev ? l.i : l.j,
          t: 0, v: 0.010 + Math.random() * 0.014,
          lx: sim.nodes[from].x, ly: sim.nodes[from].y,
        });
        sim.packetTotal++;
        sim.nextPacket = 300 + Math.random() * 450;
      }
      for (let p = sim.packets.length - 1; p >= 0; p--) {
        const pk = sim.packets[p];
        pk.t += pk.v * dt;
        if (pk.t >= 1) {
          sim.nodes[pk.b].flash = 1;
          sim.packets.splice(p, 1);
        }
      }

      // ── авто-скан сети (поддерживает «жизнь» без пользователя)
      sim.nextAuto -= dt;
      if (sim.nextAuto <= 0 && sim.nodes.length > 0) {
        const n = sim.nodes[(Math.random() * sim.nodes.length) | 0];
        sim.ripples.push({ x: n.x, y: n.y, r: 0, auto: true });
        n.flash = Math.max(n.flash, 0.5);
        sim.nextAuto = 6500 + Math.random() * 3800;
      }

      // ── ping-волны
      for (let r = sim.ripples.length - 1; r >= 0; r--) {
        const rp = sim.ripples[r];
        rp.r += 5.4 * k;
        for (const n of sim.nodes) {
          if (Math.abs(Math.hypot(n.x - rp.x, n.y - rp.y) - rp.r) < 16) {
            n.flash = Math.max(n.flash, rp.auto ? 0.55 : 1);
          }
        }
        if (rp.r > 360) sim.ripples.splice(r, 1);
      }

      // ── отрисовка
      ctx.clearRect(0, 0, sim.w, sim.h);

      for (const l of sim.links) {
        const a = sim.nodes[l.i], b = sim.nodes[l.j];
        let alpha = 0.17 * (1 - l.d / LINK_D);
        let color = "148,163,184";
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (c.active) {
          const dc = Math.hypot(mx - c.x, my - c.y);
          if (dc < 170) alpha += (1 - dc / 170) * 0.3;
        }
        if (a.flash > 0.05 && b.flash > 0.05) { color = "61,220,132"; alpha = Math.min(0.5, alpha + 0.25); }
        ctx.strokeStyle = `rgba(${color},${alpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }

      for (const pk of sim.packets) {
        const a = sim.nodes[pk.a], b = sim.nodes[pk.b];
        const x = a.x + (b.x - a.x) * pk.t;
        const y = a.y + (b.y - a.y) * pk.t;
        ctx.strokeStyle = "rgba(61,220,132,0.5)";
        ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.moveTo(pk.lx, pk.ly); ctx.lineTo(x, y); ctx.stroke();
        pk.lx = x; pk.ly = y;
        ctx.beginPath(); ctx.arc(x, y, 2.3, 0, TAU);
        ctx.fillStyle = "rgba(61,220,132,0.95)"; ctx.fill();
      }

      ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = "left";
      for (const n of sim.nodes) {
        const pulse = 0.72 + 0.28 * Math.sin(t * 2.1 + n.phase);
        const col = KIND_COLOR[n.kind];
        // скорость движения подсвечивает узел — реакция на курсор читается сразу
        const speed = Math.min(0.42, Math.hypot(n.vx, n.vy) * 0.09);
        const alpha = Math.min(1, (n.kind === "host" ? 0.65 : 0.88) * pulse + n.flash * 0.5 + speed);
        if (n.kind === "server") {
          ctx.fillStyle = `rgba(${col},${alpha})`;
          ctx.fillRect(n.x - 2.7, n.y - 2.7, 5.4, 5.4);
        } else {
          ctx.beginPath(); ctx.arc(n.x, n.y, n.r + n.flash * 1.4, 0, TAU);
          ctx.fillStyle = `rgba(${col},${alpha})`; ctx.fill();
        }
        if (n.flash > 0.03) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r + (1 - n.flash) * 17 + 2, 0, TAU);
          ctx.strokeStyle = `rgba(61,220,132,${n.flash * 0.4})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        // подписи: рядом с курсором или у «проснувшихся» узлов
        let la = n.flash;
        if (c.active) {
          const dc = Math.hypot(n.x - c.x, n.y - c.y);
          la = Math.max(la, Math.max(0, 1 - dc / 135));
        }
        if (la > 0.09) {
          ctx.fillStyle = `rgba(216,228,240,${0.95 * la})`;
          ctx.fillText(n.label, n.x + 7, n.y + 3.5);
        }
      }

      for (const rp of sim.ripples) {
        const a = Math.max(0, 1 - rp.r / 360) * (rp.auto ? 0.3 : 0.62);
        if (a <= 0.01) continue;
        ctx.strokeStyle = `rgba(61,220,132,${a})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(rp.x, rp.y, rp.r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = `rgba(61,220,132,${a * 0.4})`;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(rp.x, rp.y, rp.r * 0.66, 0, TAU); ctx.stroke();
      }

      // прицел-курсор в стиле NOC
      if (c.active) {
        const idle = now - c.lastMove > 2200;
        const rr = idle ? 15 + Math.sin(now * 0.004) * 3 : 14;
        ctx.strokeStyle = "rgba(61,220,132,0.42)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(c.x, c.y, rr, 0, TAU); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c.x - rr - 6, c.y); ctx.lineTo(c.x - rr + 2, c.y);
        ctx.moveTo(c.x + rr - 2, c.y); ctx.lineTo(c.x + rr + 6, c.y);
        ctx.moveTo(c.x, c.y - rr - 6); ctx.lineTo(c.x, c.y - rr + 2);
        ctx.moveTo(c.x, c.y + rr - 2); ctx.lineTo(c.x, c.y + rr + 6);
        ctx.stroke();
      }

      // ── тикер статистики (без re-render React)
      sim.statAcc += dt;
      if (sim.statAcc > 500) {
        sim.statAcc = 0;
        if (nodesStatRef.current) nodesStatRef.current.textContent = `узлы ${sim.nodes.length}`;
        if (linksStatRef.current) linksStatRef.current.textContent = `линки ${sim.links.length}`;
        if (packetsStatRef.current) packetsStatRef.current.textContent = `пакеты ${sim.packetTotal.toLocaleString("ru-RU")}`;
        if (uptimeStatRef.current) uptimeStatRef.current.textContent = `uptime ${fmtUptime(now - sim.born)}`;
      }
    };

    const loop = (now: number) => {
      sim.raf = requestAnimationFrame(loop);
      if (document.hidden) { sim.last = now; return; }
      if (sim.last === 0) sim.last = now;
      renderFrame(now);
      sim.last = now;
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      sim.w = Math.max(1, Math.round(rect.width));
      sim.h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(sim.w * dpr);
      canvas.height = Math.round(sim.h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sim.nodes = buildNodes(sim.w, sim.h);
      sim.packets = [];
      sim.ripples = [];
      if (reduced) drawStatic();
    };

    const cursorFromPoint = (cx: number, cy: number) => {
      const rect = canvas.getBoundingClientRect();
      sim.cursor.x = cx - rect.left;
      sim.cursor.y = cy - rect.top;
      sim.cursor.active = true;
      sim.cursor.lastMove = performance.now();
    };

    const onMouseMove = (e: MouseEvent) => cursorFromPoint(e.clientX, e.clientY);
    const onLeave = () => { sim.cursor.active = false; sim.cursor.x = -9999; sim.cursor.y = -9999; };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) cursorFromPoint(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onTouchEnd = () => { window.setTimeout(onLeave, 1400); };

    const pingAt = (cx: number, cy: number, target: EventTarget | null) => {
      if (target instanceof HTMLElement && target.closest("a,button,input,textarea,select,label")) return;
      const rect = canvas.getBoundingClientRect();
      const x = cx - rect.left, y = cy - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      sim.ripples.push({ x, y, r: 0, auto: false });
    };
    const onClick = (e: MouseEvent) => pingAt(e.clientX, e.clientY, e.target);
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        cursorFromPoint(e.touches[0].clientX, e.touches[0].clientY);
        pingAt(e.touches[0].clientX, e.touches[0].clientY, e.target);
      }
    };

    resize();
    if (!reduced) sim.raf = requestAnimationFrame(loop);

    const host = wrap.parentElement ?? wrap;
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const io = new IntersectionObserver((es) => {
      const inView = es[0]?.isIntersecting ?? true;
      if (!reduced) {
        if (inView && !sim.raf) { sim.last = 0; sim.raf = requestAnimationFrame(loop); }
        else if (!inView && sim.raf) { cancelAnimationFrame(sim.raf); sim.raf = 0; }
      }
    });
    io.observe(wrap);

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("mouseleave", onLeave);
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    host.addEventListener("click", onClick);
    host.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    if (document.fonts?.load) document.fonts.load('10px "IBM Plex Mono"').catch(() => {});

    return () => {
      if (sim.raf) cancelAnimationFrame(sim.raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("touchmove", onTouchMove);
      host.removeEventListener("click", onClick);
      host.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  return (
    <div className="nl-field" ref={wrapRef} aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="nl-ticker">
        <span className="nl-live"><i className="nl-dot" />live</span>
        <span ref={nodesStatRef}>узлы —</span>
        <span ref={linksStatRef}>линки —</span>
        <span ref={packetsStatRef}>пакеты —</span>
        <span ref={uptimeStatRef}>uptime 00:00</span>
      </div>
    </div>
  );
}
