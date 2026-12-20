"use client";

/* «Демо-стенд» — живая топология вместо статичного скриншота:
   тёмный «плеер» в палитре Workbench. Настоящая иерархия сети:
   inet → gw-01 → sw-core → доступные коммутаторы → конечные устройства.
   Пакеты светятся фирменными цветами SA, узлы притягиваются к курсору,
   клик — ping-волна. */

import { useEffect, useRef, useState } from "react";

interface Node {
  id: string;
  label: string;
  kind: "inet" | "router" | "switch" | "server" | "pc" | "wifi" | "nas";
  x: number; // 0..1
  y: number;
  ox: number; // смещение от курсора (пружина)
  oy: number;
  vx: number;
  vy: number;
}

interface Packet {
  a: number; // индекс узла-источника
  b: number; // индекс узла-приёмника
  t: number; // 0..1 прогресс
  speed: number;
  color: string;
  size: number;
}

interface Burst {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

/* цвета ролей — в фирменной палитре Workbench: бирюза · зелёный · янтарь · коралл */
const KIND_COLOR: Record<Node["kind"], string> = {
  inet: "#8A94A6",
  router: "#0B7D67",
  switch: "#148A50",
  server: "#F5B81C",
  pc: "#E5484D",
  wifi: "#53C7AE",
  nas: "#9aa0a6",
};

const PACKET_COLORS = ["#0B7D67", "#E5484D", "#F5B81C", "#148A50"];

function buildTopology(): { nodes: Node[]; links: [number, number][] } {
  const defs: Array<[string, Node["kind"], number, number]> = [
    ["inet", "inet", 0.5, 0.1],
    ["gw-01", "router", 0.5, 0.28],
    ["sw-core", "switch", 0.5, 0.47],
    ["sw-off-01", "switch", 0.24, 0.68],
    ["sw-off-02", "switch", 0.76, 0.68],
    ["srv-web", "server", 0.38, 0.36],
    ["srv-db", "server", 0.62, 0.36],
    ["nas-01", "nas", 0.85, 0.5],
    ["pc-01", "pc", 0.1, 0.88],
    ["pc-02", "pc", 0.24, 0.9],
    ["pc-03", "pc", 0.38, 0.88],
    ["prn-01", "pc", 0.52, 0.92],
    ["ap-01", "wifi", 0.66, 0.86],
    ["cam-01", "pc", 0.8, 0.9],
    ["phone", "pc", 0.92, 0.86],
  ];
  const nodes: Node[] = defs.map(([label, kind, x, y]) => ({
    id: label,
    label,
    kind,
    x,
    y,
    ox: 0,
    oy: 0,
    vx: 0,
    vy: 0,
  }));
  const byId = new Map(nodes.map((n, i) => [n.id, i]));
  const linkDefs: Array<[string, string]> = [
    ["inet", "gw-01"],
    ["gw-01", "sw-core"],
    ["sw-core", "sw-off-01"],
    ["sw-core", "sw-off-02"],
    ["gw-01", "srv-web"],
    ["gw-01", "srv-db"],
    ["sw-core", "nas-01"],
    ["sw-off-01", "pc-01"],
    ["sw-off-01", "pc-02"],
    ["sw-off-01", "pc-03"],
    ["sw-off-01", "prn-01"],
    ["sw-off-02", "ap-01"],
    ["sw-off-02", "cam-01"],
    ["sw-off-02", "phone"],
  ];
  const links: [number, number][] = linkDefs.map(([a, b]) => [byId.get(a)!, byId.get(b)!]);
  return { nodes, links };
}

export default function TopologyDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { nodes, links } = buildTopology();
    const packets: Packet[] = [];
    const bursts: Burst[] = [];
    let W = 0;
    let H = 0;
    let dpr = 1;
    let raf = 0;
    let running = false;
    let disposed = false;
    let t = 0;
    let mouse = { x: -1, y: -1, in: false };
    const spawnTimer = 0;
    void spawnTimer;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      W = Math.max(1, rect.width);
      H = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    };

    const nodePx = (n: Node) => ({
      x: (n.x + n.ox) * W,
      y: (n.y + n.oy) * H,
    });

    const spawnPacket = () => {
      const [ai, bi] = links[Math.floor(Math.random() * links.length)];
      const dir = Math.random() < 0.5;
      packets.push({
        a: dir ? ai : bi,
        b: dir ? bi : ai,
        t: 0,
        speed: 0.25 + Math.random() * 0.5,
        color: PACKET_COLORS[Math.floor(Math.random() * PACKET_COLORS.length)],
        size: 2 + Math.random() * 1.6,
      });
      if (packets.length > 26) packets.shift();
    };

    const drawNode = (n: Node) => {
      const { x, y } = nodePx(n);
      const w = Math.max(74, Math.min(118, W * 0.075));
      const h = 30;
      const r = 10;
      // тёмная чип-подложка на чёрном канвасе
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
      ctx.fillStyle = "rgba(23,24,28,0.92)";
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 4;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(228, 233, 241,0.18)";
      ctx.stroke();
      // LED роли
      ctx.beginPath();
      ctx.arc(x - w / 2 + 14, y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = KIND_COLOR[n.kind];
      ctx.shadowColor = KIND_COLOR[n.kind];
      ctx.shadowBlur = 6;
      ctx.fill();
      ctx.shadowColor = "transparent";
      // подпись
      ctx.font = `500 ${Math.max(11, Math.min(12.5, W * 0.0085))}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = "rgba(228, 233, 241,0.92)";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(n.label, x - w / 2 + 24, y + 0.5);
    };

    const frame = () => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      t += 1 / 60;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);

      // фон: едва заметная сетка стойки на чёрном
      ctx.strokeStyle = "rgba(228, 233, 241,0.045)";
      ctx.lineWidth = 1;
      const gridStep = 56;
      ctx.beginPath();
      for (let gx = gridStep; gx < W; gx += gridStep) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
      }
      for (let gy = gridStep; gy < H; gy += gridStep) {
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      ctx.stroke();

      // пружины курсора
      if (mouse.in && !reduced) {
        for (const n of nodes) {
          const p = nodePx(n);
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          const d2 = dx * dx + dy * dy;
          const R = 150;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1;
            const f = ((R - d) / R) * 0.05;
            n.vx += (dx / d) * f;
            n.vy += (dy / d) * f;
          }
        }
      }
      for (const n of nodes) {
        n.vx += -n.ox * 0.012;
        n.vy += -n.oy * 0.012;
        n.vx *= 0.9;
        n.vy *= 0.9;
        n.ox += n.vx;
        n.oy += n.vy;
        n.ox = Math.max(-0.04, Math.min(0.04, n.ox));
        n.oy = Math.max(-0.04, Math.min(0.04, n.oy));
      }

      // линки
      ctx.lineWidth = 1.2;
      for (const [ai, bi] of links) {
        const a = nodePx(nodes[ai]);
        const b = nodePx(nodes[bi]);
        ctx.strokeStyle = "rgba(228, 233, 241,0.15)";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // пакеты
      if (!reduced && playing) {
        if (Math.random() < 0.22) spawnPacket();
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        if (playing && !reduced) p.t += p.speed / 60;
        if (p.t >= 1) {
          packets.splice(i, 1);
          continue;
        }
        const a = nodePx(nodes[p.a]);
        const b = nodePx(nodes[p.b]);
        const ease = p.t < 0.5 ? 2 * p.t * p.t : 1 - Math.pow(-2 * p.t + 2, 2) / 2;
        const x = a.x + (b.x - a.x) * ease;
        const y = a.y + (b.y - a.y) * ease;
        // светящийся пакет на чёрном полотне демо-плеера
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 9;
        ctx.globalAlpha = 0.95;
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.globalAlpha = 1;
      }

      // узлы поверх
      for (const n of nodes) drawNode(n);

      // ping-волны
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.r += 3.4;
        b.alpha *= 0.94;
        if (b.alpha < 0.02) {
          bursts.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(83, 199, 174,${b.alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    };

    const onMove = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      mouse = { x: e.clientX - rect.left, y: e.clientY - rect.top, in: true };
    };
    const onLeave = () => {
      mouse.in = false;
    };
    const onClick = (e: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      bursts.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, r: 6, alpha: 0.55 });
      // всплеск пакетов из ближайшего узла
      let best = 0;
      let bestD = Infinity;
      nodes.forEach((n, i) => {
        const p = nodePx(n);
        const d = (p.x - (e.clientX - rect.left)) ** 2 + (p.y - (e.clientY - rect.top)) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      links.forEach(([ai, bi], k) => {
        if (ai === best || bi === best) {
          const dir = ai === best;
          packets.push({
            a: dir ? ai : bi,
            b: dir ? bi : ai,
            t: 0,
            speed: 0.5,
            color: "#53C7AE",
            size: 3,
          });
          void k;
        }
      });
    };

    resize();
    if (reduced) {
      // статичный кадр
      running = false;
    }

    const start = () => {
      if (running || reduced) return;
      running = true;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !document.hidden) start();
        else stop();
      },
      { threshold: 0.25 }, // стартуем, когда плеер реально виден
    );
    io.observe(wrap);
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    wrap.addEventListener("pointermove", onMove, { passive: true });
    wrap.addEventListener("pointerleave", onLeave, { passive: true });
    wrap.addEventListener("pointerdown", onClick, { passive: true });
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);

    /* сам не стартуем: решение за IntersectionObserver (виден — значит работаем) */
    return () => {
      disposed = true;
      stop();
      io.disconnect();
      ro.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("pointerdown", onClick);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [playing]);

  return (
    <div className="sa-demo-player" ref={wrapRef}>
      <canvas ref={canvasRef} className="sa-demo-canvas" />
      <div className="sa-demo-hud">
        <span className="sa-demo-live">
          <i /> live-демо · пакеты идут по сети
        </span>
        <span className="sa-demo-hint">курсор отклоняет узлы · клик — ping</span>
      </div>
      <button
        type="button"
        className={`sa-demo-play${playing ? " is-playing" : ""}`}
        aria-label={playing ? "Пауза" : "Продолжить"}
        onClick={() => setPlaying(!playing)}
      >
        <span className="material-symbols-rounded">{playing ? "pause" : "play_arrow"}</span>
      </button>
    </div>
  );
}
