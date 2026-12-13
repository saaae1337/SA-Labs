/* SA Labs — редактор топологии: SVG-канвас, drag-and-drop, соединения,
   зум/панорамирование, анимация пакетов, рентген-статусы портов. */
"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon } from "./icons";
import { TopoNodeView, TopoLinkView, fmtClock } from "@/lib/sim/core";

const NODE_W = 96, NODE_H = 92;

interface View { x: number; y: number; k: number }

function linkEndpoints(nodes: TopoNodeView[], link: TopoLinkView): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = nodes.find((n) => n.id === link.fromNode);
  const b = nodes.find((n) => n.id === link.toNode);
  if (!a || !b) return null;
  return { x1: a.position.x + NODE_W / 2, y1: a.position.y + NODE_H / 2 - 8, x2: b.position.x + NODE_W / 2, y2: b.position.y + NODE_H / 2 - 8 };
}

export default function TopologyCanvas() {
  const nodes = useSim((s) => s.nodes);
  const links = useSim((s) => s.links);
  const anims = useSim((s) => s.anims);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const selectedLinkId = useSim((s) => s.selectedLinkId);
  const linkMode = useSim((s) => s.linkMode);
  const linkFrom = useSim((s) => s.linkFrom);
  const speed = useSim((s) => s.speed);
  const paused = useSim((s) => s.paused);
  const canvasClickNode = useSim((s) => s.canvasClickNode);
  const selectNode = useSim((s) => s.selectNode);
  const selectLink = useSim((s) => s.selectLink);
  const removeSelected = useSim((s) => s.removeSelected);
  const estClock = useSim((s) => s.estClock);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [view, setView] = useState<View>({ x: 40, y: 30, k: 1 });
  const [tick, setTick] = useState(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  // синхронизация позиций из воркера
  useEffect(() => {
    setPositions((prev) => {
      const next: Record<string, { x: number; y: number }> = { ...prev };
      for (const n of nodes) {
        if (!next[n.id]) next[n.id] = { ...n.position };
      }
      // удалить исчезнувшие
      for (const id of Object.keys(next)) {
        if (!nodes.find((n) => n.id === id)) delete next[id];
      }
      return next;
    });
  }, [nodes]);

  // rAF для анимации пакетов
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last > 50) { last = t; setTick((x) => x + 1); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toWorld = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - view.x) / view.k, y: (clientY - rect.top - view.y) / view.k };
  }, [view]);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const k = Math.min(2.2, Math.max(0.35, view.k * factor));
    setView({
      k,
      x: mx - ((mx - view.x) / view.k) * k,
      y: my - ((my - view.y) / view.k) * k,
    });
  };

  const fit = () => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !nodes.length) return;
    const xs = nodes.map((n) => (positions[n.id] || n.position).x);
    const ys = nodes.map((n) => (positions[n.id] || n.position).y);
    const minX = Math.min(...xs) - 70, maxX = Math.max(...xs) + NODE_W + 70;
    const minY = Math.min(...ys) - 60, maxY = Math.max(...ys) + NODE_H + 60;
    const k = Math.min(1.4, Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY)));
    setView({ k, x: -minX * k + (rect.width - (maxX - minX) * k) / 2, y: -minY * k + (rect.height - (maxY - minY) * k) / 2 });
  };

  useEffect(() => {
    if (!nodes.length) return;
    const t1 = setTimeout(fit, 60);
    const t2 = setTimeout(fit, 400);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootedFitKey(nodes)]);

  const onPointerDownDevice = (e: React.PointerEvent, n: TopoNodeView) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    const p = positions[n.id] || n.position;
    dragRef.current = { id: n.id, dx: w.x - p.x, dy: w.y - p.y };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragRef.current) {
      const w = toWorld(e.clientX, e.clientY);
      const { id, dx, dy } = dragRef.current;
      const np = { x: Math.max(0, w.x - dx), y: Math.max(0, w.y - dy) };
      setPositions((prev) => ({ ...prev, [id]: np }));
    } else if (panRef.current) {
      const dx = e.clientX - panRef.current.x;
      const dy = e.clientY - panRef.current.y;
      setView((v) => ({ ...v, x: panRef.current!.vx + dx, y: panRef.current!.vy + dy }));
    }
  };

  const onPointerUp = () => {
    if (dragRef.current) {
      const { id } = dragRef.current;
      const p = positions[id];
      if (p) {
        useSim.setState((s) => ({ labDirty: true }));
        sendRaw({ t: "moveNode", id, x: Math.round(p.x), y: Math.round(p.y) });
      }
    }
    dragRef.current = null;
    panRef.current = null;
  };

  const nowV = estClock();
  void tick; // обновление rAF

  return (
    <div className="canvas-wrap" onWheel={onWheel}>
      <svg
        ref={svgRef}
        className="topo-svg"
        onPointerDown={(e) => {
          // пан по фону
          if ((e.target as Element).tagName === "svg" || (e.target as Element).classList.contains("grid-rect")) {
            panRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
            selectNode(null);
          }
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <defs>
          <pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M28 0H0V28" fill="none" stroke="#1b2540" strokeWidth="1" />
          </pattern>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="#475569" />
          </marker>
        </defs>
        <rect className="grid-rect" width="100%" height="100%" fill="url(#grid)" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {/* связи */}
          {links.map((l) => {
            const ep = linkEndpoints(nodes, l);
            if (!ep) return null;
            const sel = selectedLinkId === l.id;
            return (
              <g key={l.id}>
                <line
                  x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2}
                  stroke={sel ? "#f59e0b" : l.up ? "#334768" : "#7f1d1d"}
                  strokeWidth={sel ? 4 : 3}
                  strokeLinecap="round"
                  className="link-line"
                  style={{ cursor: "pointer" }}
                  onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                />
                <line x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2} stroke="transparent" strokeWidth={14}
                  style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); selectLink(l.id); }} />
                <circle cx={ep.x1} cy={ep.y1} r={4.5} fill={l.aOper ? "#10b981" : "#ef4444"} />
                <circle cx={ep.x2} cy={ep.y2} r={4.5} fill={l.bOper ? "#10b981" : "#ef4444"} />
                <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label">
                  {l.length} м
                </text>
              </g>
            );
          })}

          {/* анимация пакетов */}
          {anims.map((a) => {
            const l = links.find((x) => x.id === a.linkId);
            if (!l) return null;
            const ep = linkEndpoints(nodes, l);
            if (!ep) return null;
            const raw = (nowV - a.t0) / Math.max(1, a.dur);
            if (raw < 0 || raw > 1.2) return null;
            const t = Math.min(1, raw);
            const p = a.dir === 1
              ? { x: ep.x1 + (ep.x2 - ep.x1) * t, y: ep.y1 + (ep.y2 - ep.y1) * t }
              : { x: ep.x2 + (ep.x1 - ep.x2) * t, y: ep.y2 + (ep.y1 - ep.y2) * t };
            const color = a.kind === "arp" ? "#f59e0b" : a.kind === "icmp-reply" ? "#10b981" : a.kind === "icmp-err" ? "#ef4444" : "#38bdf8";
            return <circle key={a.id} cx={p.x} cy={p.y} r={5} fill={color} opacity={raw > 1 ? 0 : 0.95} className="pkt" />;
          })}

          {/* устройства */}
          {nodes.map((n) => {
            const p = positions[n.id] || n.position;
            const sel = selectedNodeId === n.id;
            const linkCandidate = linkMode && linkFrom === n.id;
            const allUp = n.ports.every((pt) => !pt.connected || pt.operUp);
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                className={`node ${sel ? "selected" : ""} ${linkCandidate ? "link-from" : ""}`}
                onPointerDown={(e) => onPointerDownDevice(e, n)}
                onClick={(e) => { e.stopPropagation(); canvasClickNode(n.id); }}
                style={{ cursor: linkMode ? "crosshair" : "pointer" }}
              >
                <rect width={NODE_W} height={NODE_H} rx={12} className="node-box" />
                {sel && <rect width={NODE_W} height={NODE_H} rx={12} className="node-sel" />}
                <g transform={`translate(${(NODE_W - 44) / 2}, 6)`} style={{ pointerEvents: "none" }}>
                  {deviceIcon(n.type, 44)}
                </g>
                <text x={NODE_W / 2} y={66} textAnchor="middle" className="node-label">{n.label || n.hostname}</text>
                <text x={NODE_W / 2} y={81} textAnchor="middle" className="node-host">{n.hostname}</text>
                <circle cx={12} cy={12} r={5} fill={allUp ? "#10b981" : "#f59e0b"} className="node-status" />
                {n.configDirty && <text x={NODE_W - 10} y={16} textAnchor="middle" className="node-dirty">*</text>}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="canvas-hud">
        <button className="hud-btn" onClick={fit} title="Вписать в экран">⤢</button>
        <span className="hud-clock" title="Виртуальное время симуляции">
          {linkMode ? "Режим кабеля: выберите второе устройство" : `Время: ${fmtClock(nowV)}`}
        </span>
        {selectedNodeId || selectedLinkId ? (
          <button className="hud-btn danger" onClick={removeSelected} title="Delete — удалить выбранное">✕</button>
        ) : null}
      </div>
      <div className="canvas-zoom">
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.min(2.2, v.k * 1.15) }))}>+</button>
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.max(0.35, v.k / 1.15) }))}>−</button>
      </div>
      {linkMode && (
        <div className="canvas-banner">
          Режим прокладки кабеля: кликните первое и второе устройство · Esc — отмена
        </div>
      )}
    </div>
  );
}

/* ключ для однократного автозума при первой загрузке топологии */
function bootedFitKey(nodes: TopoNodeView[]): string {
  return nodes.length ? nodes.map((n) => n.id).join(",") : "";
}
