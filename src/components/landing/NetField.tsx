"use client";

import { useEffect, useRef } from "react";

/* SA Labs · «Живая схема» — топология лабораторной сети в герое лендинга.
   Не абстрактные частицы, а настоящая иерархия:
   inet → gw-01 → sw-core → access-коммутаторы → серверы, хосты, Wi-Fi.
   Узлы подчиняются курсору (пружина + отталкивание), кабели натягиваются
   вслед за ними, по линкам идёт фоновый трафик, клик запускает трассировку
   пакета по реальному маршруту (BFS) с номерами хопов и честным ttl.
   Монохром: слоновая кость по графиту; янтарный — движение, зелёный — статус.
   Canvas 2D без зависимостей; слой декоративный (aria-hidden). */

type Kind = "inet" | "gw" | "sw" | "srv" | "host" | "ap";

interface Dev {
  id: string;
  label: string;
  detail: string;
  kind: Kind;
  hx: number; hy: number;      // дом в относительных координатах
  jx: number; jy: number;      // фиксированный джиттер домов
  x: number; y: number;
  vx: number; vy: number;
  phase: number;
  led: number;                 // мс горения LED
  ledNext: number;             // мс до следующего моргания
  flash: number;               // вспышка при трассировке 0..1
}

interface Pkt { a: number; b: number; t: number; dur: number; }
interface Hop { x: number; y: number; n: number; age: number; }
interface Res { x: number; y: number; text: string; age: number; }
interface Trace {
  path: number[];
  seg: number;
  t: number;
  hops: Hop[];
  res: Res | null;
  doneAge: number;             // -1, пока пакет в пути
}

interface Sim {
  devs: Dev[];
  adj: number[][];
  links: { a: number; b: number; kind: "wan" | "wire" | "wifi" }[];
  pkts: Pkt[];
  traces: Trace[];
  cursor: { x: number; y: number; active: boolean; last: number };
  w: number; h: number;
  last: number;
  nextPkt: number;
  nextAuto: number;
  statAcc: number;
  frames: number;
  raf: number;
  born: number;
}

const TOPO: { id: string; label: string; detail: string; kind: Kind; x: number; y: number }[] = [
  { id: "inet",    label: "inet",    detail: "wan · dhcp",     kind: "inet", x: 0.94, y: 0.20 },
  { id: "gw-01",   label: "gw-01",   detail: "routeros 7",     kind: "gw",   x: 0.82, y: 0.30 },
  { id: "srv-web", label: "srv-web", detail: "nginx · dmz",    kind: "srv",  x: 0.88, y: 0.45 },
  { id: "core",    label: "sw-core", detail: "ios 15 · l3",    kind: "sw",   x: 0.68, y: 0.38 },
  { id: "acc1",    label: "sw-acc-1", detail: "vlan 10,20",    kind: "sw",   x: 0.56, y: 0.24 },
  { id: "acc2",    label: "sw-acc-2", detail: "vlan 30",       kind: "sw",   x: 0.56, y: 0.58 },
  { id: "pve1",    label: "pve-01",  detail: "pve 8.2 · vm×3", kind: "srv",  x: 0.48, y: 0.11 },
  { id: "pve2",    label: "pve-02",  detail: "pve 8.2 · ct×2", kind: "srv",  x: 0.50, y: 0.26 },
  { id: "nas1",    label: "nas-01",  detail: "dsm · smb",      kind: "srv",  x: 0.50, y: 0.40 },
  { id: "srvdb",   label: "srv-db",  detail: "pg · :5432",     kind: "srv",  x: 0.49, y: 0.51 },
  { id: "ws1",     label: "ws-01",   detail: "win 11",         kind: "host", x: 0.49, y: 0.68 },
  { id: "ws2",     label: "ws-02",   detail: "debian 12",      kind: "host", x: 0.47, y: 0.80 },
  { id: "ws3",     label: "ws-03",   detail: "win 11",         kind: "host", x: 0.52, y: 0.90 },
  { id: "prn1",    label: "prn-01",  detail: "lpd · :9100",    kind: "host", x: 0.64, y: 0.93 },
  { id: "cam1",    label: "cam-01",  detail: "rtsp · :554",    kind: "host", x: 0.62, y: 0.76 },
  { id: "ap1",     label: "ap-01",   detail: "lab-wifi",       kind: "ap",   x: 0.72, y: 0.86 },
  { id: "lap1",    label: "lap-01",  detail: "wifi · wpa2",    kind: "host", x: 0.80, y: 0.95 },
];

const LINK_SPEC: [string, string, "wan" | "wire" | "wifi"][] = [
  ["inet", "gw-01", "wan"],
  ["gw-01", "srv-web", "wire"],
  ["gw-01", "core", "wire"],
  ["core", "acc1", "wire"],
  ["core", "acc2", "wire"],
  ["acc1", "pve1", "wire"],
  ["acc1", "pve2", "wire"],
  ["acc1", "nas1", "wire"],
  ["acc1", "srvdb", "wire"],
  ["acc2", "ws1", "wire"],
  ["acc2", "ws2", "wire"],
  ["acc2", "ws3", "wire"],
  ["acc2", "prn1", "wire"],
  ["acc2", "cam1", "wire"],
  ["acc2", "ap1", "wire"],
  ["ap1", "lap1", "wifi"],
];

const SERVERS = ["pve1", "pve2", "nas1", "srvdb", "srv-web"];
const HOSTS = ["ws1", "ws2", "ws3", "prn1", "cam1", "lap1"];

const INK = "233,235,229";
const AMBER = "242,163,60";
const GREEN = "63,206,126";

const TAU = Math.PI * 2;
const REPEL_R = 115;
const DRIFT = 4.5;

function bfsPath(adj: number[][], s: number, t: number): number[] {
  if (s === t) return [s];
  const prev = new Int32Array(adj.length).fill(-2);
  prev[s] = -1;
  const q = [s];
  for (let qi = 0; qi < q.length; qi++) {
    const u = q[qi];
    for (const v of adj[u]) {
      if (prev[v] === -2) {
        prev[v] = u;
        if (v === t) {
          const path: number[] = [t];
          let cur = t;
          while (prev[cur] !== -1) { cur = prev[cur]; path.push(cur); }
          return path.reverse();
        }
        q.push(v);
      }
    }
  }
  return [s, t];
}

export default function NetField() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<HTMLSpanElement>(null);
  const linksRef = useRef<HTMLSpanElement>(null);
  const framesRef = useRef<HTMLSpanElement>(null);
  const upRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const idx = new Map(TOPO.map((d, i) => [d.id, i]));
    const adj: number[][] = TOPO.map(() => []);
    const links = LINK_SPEC.map(([a, b, kind]) => {
      const ia = idx.get(a)!;
      const ib = idx.get(b)!;
      adj[ia].push(ib);
      adj[ib].push(ia);
      return { a: ia, b: ib, kind };
    });

    const sim: Sim = {
      devs: TOPO.map((d, i) => ({
        ...d,
        hx: d.x, hy: d.y,
        jx: (Math.sin(i * 12.9898) * 43758.5453) % 1 * 0.012,
        jy: (Math.sin(i * 78.233 + 4) * 12543.123) % 1 * 0.012,
        x: 0, y: 0, vx: 0, vy: 0,
        phase: (i * 1.7) % TAU,
        led: 0, ledNext: 1200 + ((i * 977) % 4200),
        flash: 0,
      })),
      adj, links,
      pkts: [], traces: [],
      cursor: { x: -9999, y: -9999, active: false, last: 0 },
      w: 0, h: 0, last: 0,
      nextPkt: 300, nextAuto: 2200, statAcc: 0,
      frames: 0, raf: 0, born: performance.now(),
    };

    /* дом узла: на десктопе топология правее текста, на мобиле — ниже */
    const homeX = (d: Dev) =>
      sim.w < 900
        ? (0.06 + (d.hx - 0.42) * 1.69 + d.jx) * sim.w
        : (d.hx + d.jx) * sim.w;
    const homeY = (d: Dev) =>
      sim.w < 900
        ? (0.48 + (d.hy - 0.11) * 0.56 + d.jy) * sim.h
        : (d.hy + d.jy) * sim.h;

    /* ── отрисовка устройства ── */
    const drawDev = (d: Dev, near: number) => {
      const flash = d.flash;
      const base = d.kind === "host" || d.kind === "ap" ? 0.5 : 0.62;
      const strokeA = Math.min(1, base + near * 0.35 + flash * 0.4);
      ctx.lineWidth = 1;
      ctx.strokeStyle = flash > 0.04
        ? `rgba(${GREEN},${0.45 + 0.55 * flash})`
        : `rgba(${INK},${strokeA})`;
      // подсветка наведения — лёгкая заливка (прозрачная = без изменений)
      ctx.fillStyle = near > 0.35 && flash <= 0.04
        ? `rgba(${INK},${(near - 0.35) * 0.22})`
        : "rgba(0,0,0,0)";

      if (d.kind === "inet") {
        ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.arc(d.x, d.y, 9, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      } else if (d.kind === "gw") {
        const r = 5.2;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - r); ctx.lineTo(d.x + r, d.y);
        ctx.lineTo(d.x, d.y + r); ctx.lineTo(d.x - r, d.y);
        ctx.closePath(); ctx.stroke();
      } else if (d.kind === "sw") {
        ctx.fillRect(d.x - 5.5, d.y - 3.5, 11, 7);
        ctx.strokeRect(d.x - 5.5, d.y - 3.5, 11, 7);
      } else if (d.kind === "srv") {
        ctx.fillRect(d.x - 3.5, d.y - 6, 7, 12);
        ctx.strokeRect(d.x - 3.5, d.y - 6, 7, 12);
        // «юниты» стойки
        ctx.beginPath();
        ctx.moveTo(d.x - 3.5, d.y - 2); ctx.lineTo(d.x + 3.5, d.y - 2);
        ctx.moveTo(d.x - 3.5, d.y + 2); ctx.lineTo(d.x + 3.5, d.y + 2);
        ctx.stroke();
      } else if (d.kind === "ap") {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y - 4.5); ctx.lineTo(d.x + 4.5, d.y + 3);
        ctx.lineTo(d.x - 4.5, d.y + 3);
        ctx.closePath(); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(d.x, d.y, 2.2, 0, TAU);
        ctx.fillStyle = `rgba(${INK},${strokeA})`; ctx.fill();
      }

      // LED питания/активности
      const ledOn = d.led > 0 || flash > 0.2;
      ctx.fillStyle = `rgba(${GREEN},${ledOn ? 0.95 : 0.3})`;
      ctx.fillRect(d.x + 5, d.y - 7, 2, 2);

      // кольцо вспышки трассировки
      if (flash > 0.03) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, 8 + (1 - flash) * 14, 0, TAU);
        ctx.strokeStyle = `rgba(${GREEN},${flash * 0.5})`;
        ctx.stroke();
      }

      // подпись + деталь
      const la = Math.min(0.95, (d.kind === "host" || d.kind === "ap" ? 0.42 : 0.58) + near * 0.5 + flash * 0.35);
      const flip = d.x > sim.w - 120;
      ctx.textAlign = flip ? "right" : "left";
      const lx = flip ? d.x - 9 : d.x + 9;
      ctx.font = '9.5px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = flash > 0.1 ? `rgba(${GREEN},${la})` : `rgba(${INK},${la})`;
      ctx.fillText(d.label, lx, d.y + 3);
      if (near > 0.2 || flash > 0.1) {
        ctx.font = '8.5px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillStyle = `rgba(${AMBER},${0.85 * Math.max(near, flash)})`;
        ctx.fillText(d.detail, lx, d.y + 14.5);
      }
      ctx.textAlign = "left";
    };

    const drawStatic = () => {
      ctx.clearRect(0, 0, sim.w, sim.h);
      for (const l of sim.links) {
        const a = sim.devs[l.a], b = sim.devs[l.b];
        ctx.strokeStyle = `rgba(${INK},0.16)`;
        if (l.kind !== "wire") ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const d of sim.devs) drawDev(d, 0);
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(now - sim.last, 50) || 16.7;
      const k = dt / 16.7;
      const t = now * 0.001;
      const c = sim.cursor;

      // физика: дом + медленный дрейф + пружина + отталкивание курсором
      for (const d of sim.devs) {
        const hx = homeX(d) + Math.cos(t * 0.24 + d.phase) * DRIFT;
        const hy = homeY(d) + Math.sin(t * 0.19 + d.phase * 1.6) * DRIFT;
        d.vx += (hx - d.x) * 0.02 * k;
        d.vy += (hy - d.y) * 0.02 * k;
        if (c.active) {
          const dx = d.x - c.x, dy = d.y - c.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < REPEL_R * REPEL_R) {
            const dd = Math.sqrt(d2) || 1;
            const f = Math.pow(1 - dd / REPEL_R, 2) * 2.6 * k;
            d.vx += (dx / dd) * f;
            d.vy += (dy / dd) * f;
          }
        }
        d.vx *= 0.86; d.vy *= 0.86;
        d.x += d.vx * k; d.y += d.vy * k;
        if (d.flash > 0) d.flash = Math.max(0, d.flash - 0.018 * k);
        if (d.led > 0) d.led -= dt;
        else { d.ledNext -= dt; if (d.ledNext <= 0) { d.led = 130; d.ledNext = 1800 + Math.random() * 4200; } }
      }

      // фоновый трафик
      sim.nextPkt -= dt;
      if (sim.nextPkt <= 0 && sim.pkts.length < 9) {
        const l = sim.links[(Math.random() * sim.links.length) | 0];
        const rev = Math.random() < 0.5;
        sim.pkts.push({ a: rev ? l.b : l.a, b: rev ? l.a : l.b, t: 0, dur: 620 + Math.random() * 480 });
        sim.frames++;
        sim.nextPkt = 240 + Math.random() * 380;
      }
      for (let i = sim.pkts.length - 1; i >= 0; i--) {
        const p = sim.pkts[i];
        p.t += dt / p.dur;
        if (p.t >= 1) { sim.devs[p.b].led = Math.max(sim.devs[p.b].led, 90); sim.pkts.splice(i, 1); }
      }

      // авто-трассировка, когда пользователь спит
      sim.nextAuto -= dt;
      if (sim.nextAuto <= 0 && sim.traces.length === 0 && now - c.last > 4500) {
        const s = idx.get(HOSTS[(Math.random() * HOSTS.length) | 0])!;
        const d = idx.get(SERVERS[(Math.random() * SERVERS.length) | 0])!;
        sim.traces.push({ path: bfsPath(sim.adj, s, d), seg: 0, t: 0, hops: [], res: null, doneAge: -1 });
        sim.nextAuto = 7000 + Math.random() * 4500;
      }

      // трассировки
      const HOP_MS = 330;
      for (let i = sim.traces.length - 1; i >= 0; i--) {
        const tr = sim.traces[i];
        if (tr.doneAge < 0) {
          tr.t += dt / HOP_MS;
          if (tr.t >= 1) {
            tr.seg++; tr.t = 0;
            const node = sim.devs[tr.path[tr.seg]];
            node.flash = 1;
            if (tr.seg < tr.path.length - 1) {
              tr.hops.push({ x: node.x, y: node.y, n: tr.seg, age: 0 });
            } else {
              const hops = tr.path.length - 1;
              const time = (0.3 + hops * 0.38 + Math.random() * 0.2).toFixed(1);
              tr.res = { x: node.x, y: node.y, text: `ttl=${64 - hops} · ${time} ms`, age: 0 };
              tr.doneAge = 0;
            }
          }
        } else {
          tr.doneAge += dt;
          if (tr.doneAge > 1900) sim.traces.splice(i, 1);
        }
        for (let j = tr.hops.length - 1; j >= 0; j--) {
          tr.hops[j].age += dt;
          if (tr.hops[j].age > 2000) tr.hops.splice(j, 1);
        }
        if (tr.res) { tr.res.age += dt; tr.res.x = sim.devs[tr.path[tr.path.length - 1]].x; tr.res.y = sim.devs[tr.path[tr.path.length - 1]].y; }
      }

      /* ── отрисовка ── */
      ctx.clearRect(0, 0, sim.w, sim.h);

      // кабели
      const busy = new Set<string>();
      for (const p of sim.pkts) busy.add(`${Math.min(p.a, p.b)}-${Math.max(p.a, p.b)}`);
      for (const l of sim.links) {
        const a = sim.devs[l.a], b = sim.devs[l.b];
        const key = `${Math.min(l.a, l.b)}-${Math.max(l.a, l.b)}`;
        ctx.strokeStyle = `rgba(${INK},${busy.has(key) ? 0.3 : 0.15})`;
        if (l.kind !== "wire") ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.setLineDash([]);
      }

      // маршрут активной трассировки
      for (const tr of sim.traces) {
        const alpha = tr.doneAge < 0 ? 0.5 : 0.5 * Math.max(0, 1 - tr.doneAge / 1600);
        ctx.strokeStyle = `rgba(${GREEN},${alpha})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < tr.path.length; i++) {
          const d = sim.devs[tr.path[i]];
          if (i === 0) ctx.moveTo(d.x, d.y); else ctx.lineTo(d.x, d.y);
        }
        ctx.stroke();
        ctx.lineWidth = 1;
        if (tr.doneAge < 0) {
          const a = sim.devs[tr.path[tr.seg]];
          const b = sim.devs[tr.path[tr.seg + 1]];
          const px = a.x + (b.x - a.x) * tr.t;
          const py = a.y + (b.y - a.y) * tr.t;
          ctx.strokeStyle = `rgba(${GREEN},0.5)`;
          ctx.beginPath();
          ctx.moveTo(px - (b.x - a.x) * 0.06, py - (b.y - a.y) * 0.06);
          ctx.lineTo(px, py); ctx.stroke();
          ctx.fillStyle = `rgba(${GREEN},0.95)`;
          ctx.fillRect(px - 1.6, py - 1.6, 3.2, 3.2);
        }
      }

      // фоновые пакеты
      for (const p of sim.pkts) {
        const a = sim.devs[p.a], b = sim.devs[p.b];
        const x = a.x + (b.x - a.x) * p.t;
        const y = a.y + (b.y - a.y) * p.t;
        ctx.fillStyle = `rgba(${AMBER},0.9)`;
        ctx.fillRect(x - 1.2, y - 1.2, 2.4, 2.4);
      }

      // устройства + подписи
      ctx.font = '9.5px "IBM Plex Mono", ui-monospace, monospace';
      for (const d of sim.devs) {
        let near = 0;
        if (c.active) near = Math.max(0, 1 - Math.hypot(d.x - c.x, d.y - c.y) / 130);
        drawDev(d, near);
      }

      // номера хопов — с подложкой, читаются на любом фоне
      for (const tr of sim.traces) {
        for (const hop of tr.hops) {
          const ha = Math.max(0, 1 - hop.age / 2000);
          ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
          const s = String(hop.n + 1);
          const hw = ctx.measureText(s).width;
          ctx.fillStyle = `rgba(11,12,14,${0.92 * ha})`;
          ctx.fillRect(hop.x + 8, hop.y - 18, hw + 6, 13);
          ctx.strokeStyle = `rgba(${GREEN},${0.55 * ha})`;
          ctx.strokeRect(hop.x + 8.5, hop.y - 17.5, hw + 5, 12);
          ctx.fillStyle = `rgba(${GREEN},${Math.min(1, ha * 1.4)})`;
          ctx.fillText(s, hop.x + 11, hop.y - 8);
        }
        if (tr.res) {
          const a = Math.max(0, 1 - tr.res.age / 1900);
          ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
          const tw = ctx.measureText(tr.res.text).width;
          const flip = tr.res.x > sim.w - 170;
          const bx = flip ? tr.res.x - 13 - tw : tr.res.x + 13;
          // плашка над узлом — не задевает подпись и деталь снизу
          ctx.fillStyle = `rgba(11,12,14,${0.92 * a})`;
          ctx.fillRect(bx - 5, tr.res.y - 36, tw + 10, 15);
          ctx.strokeStyle = `rgba(${GREEN},${0.55 * a})`;
          ctx.strokeRect(bx - 4.5, tr.res.y - 35.5, tw + 9, 14);
          ctx.fillStyle = `rgba(${GREEN},${a})`;
          ctx.fillText(tr.res.text, bx, tr.res.y - 25);
        }
      }

      // тикер
      sim.statAcc += dt;
      if (sim.statAcc > 500) {
        sim.statAcc = 0;
        const s = Math.floor((now - sim.born) / 1000);
        const mm = String(Math.floor(s / 60)).padStart(2, "0");
        const ss = String(s % 60).padStart(2, "0");
        if (nodesRef.current) nodesRef.current.textContent = `узлы ${sim.devs.length}`;
        if (linksRef.current) linksRef.current.textContent = `линки ${sim.links.length}`;
        if (framesRef.current) framesRef.current.textContent = `кадры ${sim.frames}`;
        if (upRef.current) upRef.current.textContent = `uptime ${mm}:${ss}`;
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
      for (const d of sim.devs) { d.x = homeX(d); d.y = homeY(d); d.vx = 0; d.vy = 0; }
      sim.pkts = [];
      sim.traces = [];
      if (reduced) drawStatic();
    };

    const setCursor = (cx: number, cy: number) => {
      const rect = canvas.getBoundingClientRect();
      sim.cursor.x = cx - rect.left;
      sim.cursor.y = cy - rect.top;
      sim.cursor.active = true;
      sim.cursor.last = performance.now();
    };
    const onMouseMove = (e: MouseEvent) => setCursor(e.clientX, e.clientY);
    const onLeave = () => { sim.cursor.active = false; sim.cursor.x = -9999; sim.cursor.y = -9999; };
    const onTouchMove = (e: TouchEvent) => { if (e.touches.length > 0) setCursor(e.touches[0].clientX, e.touches[0].clientY); };
    const onTouchEnd = () => { window.setTimeout(onLeave, 1200); };

    const onClick = (e: MouseEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("a,button,input,textarea,select,label")) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      if (sim.traces.length >= 3) return;
      // ближайший узел — источник трассировки
      let src = -1, best = 150;
      for (let i = 0; i < sim.devs.length; i++) {
        const d = sim.devs[i];
        if (d.kind === "inet") continue;
        const dd = Math.hypot(d.x - x, d.y - y);
        if (dd < best) { best = dd; src = i; }
      }
      if (src < 0) src = idx.get(HOSTS[(Math.random() * HOSTS.length) | 0])!;
      const srcKind = sim.devs[src].kind;
      let dst: number;
      if (srcKind === "srv") dst = idx.get(HOSTS[(Math.random() * HOSTS.length) | 0])!;
      else if (Math.random() < 0.22) dst = idx.get("inet")!;
      else dst = idx.get(SERVERS[(Math.random() * SERVERS.length) | 0])!;
      sim.traces.push({ path: bfsPath(sim.adj, src, dst), seg: 0, t: 0, hops: [], res: null, doneAge: -1 });
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length > 0) setCursor(e.touches[0].clientX, e.touches[0].clientY);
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
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    host.addEventListener("click", onClick);
    host.addEventListener("touchstart", onTouchStart, { passive: true });
    if (document.fonts?.load) document.fonts.load('9.5px "IBM Plex Mono"').catch(() => {});

    return () => {
      if (sim.raf) cancelAnimationFrame(sim.raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      host.removeEventListener("click", onClick);
      host.removeEventListener("touchstart", onTouchStart);
    };
  }, []);

  return (
    <div className="nl-field" ref={wrapRef} aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="nl-ticker">
        <span className="nl-live"><i className="nl-dot" />live</span>
        <span ref={nodesRef}>узлы 17</span>
        <span ref={linksRef}>линки 16</span>
        <span ref={framesRef}>кадры 0</span>
        <span ref={upRef}>uptime 00:00</span>
      </div>
    </div>
  );
}
