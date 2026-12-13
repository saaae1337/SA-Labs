/* SA Labs — редактор топологии v2: SVG-канвас в стиле чертежа.
   Точка-решётка, прямоугольные пластины устройств с угловыми засечками,
   порты-квадраты, янтарные пакеты, зум/панорамирование, drag-and-drop.
   Режимы канваса: Логика / Рентген (VLAN, IP, таблицы) / Маршруты (путь L3) / Трафик (загрузка линков). */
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

const PKT_COLORS: Record<string, string> = {
  arp: "#FFB224",
  dhcp: "#8FB6C0",
  dns: "#C88A4E",
  http: "#67C97C",
  tcp: "#8FB6C0",
  "icmp-echo": "#FFB224",
  "icmp-reply": "#67C97C",
  "icmp-err": "#E5584E",
};

export default function TopologyCanvas() {
  const nodes = useSim((s) => s.nodes);
  const links = useSim((s) => s.links);
  const anims = useSim((s) => s.anims);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const selectedLinkId = useSim((s) => s.selectedLinkId);
  const linkMode = useSim((s) => s.linkMode);
  const linkFrom = useSim((s) => s.linkFrom);
  const canvasClickNode = useSim((s) => s.canvasClickNode);
  const selectNode = useSim((s) => s.selectNode);
  const selectLink = useSim((s) => s.selectLink);
  const removeSelected = useSim((s) => s.removeSelected);
  const estClock = useSim((s) => s.estClock);
  const canvasMode = useSim((s) => s.canvasMode);
  const setCanvasMode = useSim((s) => s.setCanvasMode);
  const pathResult = useSim((s) => s.pathResult);
  const pathFrom = useSim((s) => s.pathFrom);
  const pathDst = useSim((s) => s.pathDst);
  const pathRunning = useSim((s) => s.pathRunning);
  const buildPath = useSim((s) => s.buildPath);
  const clearPath = useSim((s) => s.clearPath);
  const settings = useSim((s) => s.settings);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [view, setView] = useState<View>({ x: 40, y: 30, k: 1 });
  const [tick, setTick] = useState(0);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  useEffect(() => {
    setPositions((prev) => {
      const next: Record<string, { x: number; y: number }> = { ...prev };
      for (const n of nodes) if (!next[n.id]) next[n.id] = { ...n.position };
      for (const id of Object.keys(next)) if (!nodes.find((n) => n.id === id)) delete next[id];
      return next;
    });
  }, [nodes]);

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
  void tick;

  /* ---------- данные режимов ---------- */

  // рентген: описание конца линка (VLAN / IP)
  const linkEndLabel = (nodeId: string, portName: string): string => {
    const n = nodes.find((x) => x.id === nodeId);
    const p = n?.ports.find((x) => x.name === portName);
    if (!p) return "—";
    if (p.mode === "routed" && p.ip) return `${p.ip}/${p.prefix ?? 24}`;
    if (p.mode === "trunk") return `trunk ${p.allowedVlans?.length ? p.allowedVlans.join(",") : "all"}`;
    if (p.mode === "access") return `V${p.vlan ?? 1}`;
    return "—";
  };

  // трафик: интенсивность по каждому линку за последние ~3 виртуальные секунды
  const trafficByLink = (() => {
    const map = new Map<string, number>();
    if (canvasMode === "traffic") {
      for (const a of anims) {
        if (nowV - a.t0 < 3000) map.set(a.linkId, (map.get(a.linkId) || 0) + 1);
      }
    }
    return map;
  })();

  // маршруты: пары узлов пути для подсветки
  const pathLinkIds = (() => {
    const set = new Set<string>();
    if (canvasMode === "routes" && pathResult?.complete) {
      for (let i = 0; i + 1 < pathResult.hops.length; i++) {
        const a = pathResult.hops[i].node, b = pathResult.hops[i + 1].node;
        for (const l of links) {
          if ((l.fromNode === a && l.toNode === b) || (l.fromNode === b && l.toNode === a)) set.add(l.id);
        }
      }
    }
    return set;
  })();

  const [pathInput, setPathInput] = useState("");

  return (
    <div className="canvas-wrap" onWheel={onWheel}>
      <svg
        ref={svgRef}
        className="topo-svg"
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === "svg" || (e.target as Element).classList.contains("grid-rect")) {
            panRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
            selectNode(null);
          }
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <defs>
          <pattern id="dotgrid" width="26" height="26" patternUnits="userSpaceOnUse">
            <circle cx="1.2" cy="1.2" r="1.2" fill="#23271F" />
          </pattern>
        </defs>
        <rect className="grid-rect" width="100%" height="100%" fill={settings.grid ? "url(#dotgrid)" : "none"} />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {/* связи */}
          {links.map((l) => {
            const ep = linkEndpoints(nodes, l);
            if (!ep) return null;
            const sel = selectedLinkId === l.id;
            const onPath = pathLinkIds.has(l.id);
            const traffic = trafficByLink.get(l.id) || 0;
            const trafficW = Math.min(6, 2 + traffic * 0.8);
            const trafficColor = traffic === 0 ? "#3E443A" : traffic < 3 ? "#8FB6C0" : traffic < 6 ? "#FFB224" : "#E5584E";
            const stroke = onPath ? "#FFB224" : sel ? "#FFB224" : canvasMode === "traffic" ? trafficColor : l.up ? "#3E443A" : "#6E2B26";
            const width = onPath ? 3.5 : canvasMode === "traffic" ? trafficW : sel ? 3 : 2;
            const dash = onPath ? undefined : !l.up ? "5 4" : undefined;
            return (
              <g key={l.id}>
                <line
                  x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2}
                  stroke={stroke}
                  strokeWidth={width}
                  strokeDasharray={dash}
                  strokeLinecap="square"
                  className="link-line"
                  style={{ cursor: "pointer" }}
                  onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                />
                <line className="link-hit" x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2} strokeWidth={14}
                  style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); selectLink(l.id); }} />
                <rect className={`link-port ${l.aOper ? "up" : "down"}`} x={ep.x1 - 3.5} y={ep.y1 - 3.5} width={7} height={7} />
                <rect className={`link-port ${l.bOper ? "up" : "down"}`} x={ep.x2 - 3.5} y={ep.y2 - 3.5} width={7} height={7} />
                {canvasMode === "xray" ? (
                  <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label">
                    {linkEndLabel(l.fromNode, l.fromPort)} ⇄ {linkEndLabel(l.toNode, l.toPort)}
                  </text>
                ) : canvasMode === "traffic" ? (
                  <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label">
                    {traffic > 0 ? `${traffic} кадр/3с` : ""}
                  </text>
                ) : (
                  <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label">
                    {l.length} м
                  </text>
                )}
              </g>
            );
          })}

          {/* анимация пакетов (в режиме трафика — усиленная) */}
          {(settings.anims ? anims : []).map((a) => {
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
            const color = PKT_COLORS[a.kind] || "#FFB224";
            return <rect key={a.id} className="pkt" x={p.x - 3.5} y={p.y - 3.5} width={7} height={7} fill={color} opacity={raw > 1 ? 0 : 0.95} />;
          })}

          {/* устройства */}
          {nodes.map((n) => {
            const p = positions[n.id] || n.position;
            const sel = selectedNodeId === n.id;
            const linkCandidate = linkMode && linkFrom === n.id;
            const allUp = n.ports.every((pt) => !pt.connected || pt.operUp);
            const statusColor = allUp ? "#67C97C" : "#E8A13C";
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                className={`node ${sel ? "selected" : ""} ${linkCandidate ? "link-from" : ""}`}
                onPointerDown={(e) => onPointerDownDevice(e, n)}
                onClick={(e) => { e.stopPropagation(); canvasClickNode(n.id); }}
                style={{ cursor: linkMode ? "crosshair" : "pointer" }}
              >
                <rect width={NODE_W} height={NODE_H} className="node-plate" />
                {/* угловые засечки */}
                {[
                  "M0 7V0H7", `M${NODE_W - 7} 0H${NODE_W}V7`,
                  `M${NODE_W} ${NODE_H - 7}V${NODE_H}H${NODE_W - 7}`, `M7 ${NODE_H}H0V${NODE_H - 7}`,
                ].map((d, i) => (
                  <path key={i} d={d} className="node-corner" />
                ))}
                {sel && <rect width={NODE_W} height={NODE_H} fill="none" stroke="#FFB224" strokeWidth="1.4" />}
                <g transform={`translate(${(NODE_W - 44) / 2}, 5)`} style={{ pointerEvents: "none" }}>
                  {deviceIcon(n.type, 44)}
                </g>
                <text x={NODE_W / 2} y={64} textAnchor="middle" className="node-label">{n.label || n.hostname}</text>
                <text x={NODE_W / 2} y={77} textAnchor="middle" className="node-host">{n.hostname}{n.hasLease ? " · dhcp" : ""}</text>
                {canvasMode === "xray" ? (() => {
                  const ipPort = n.ports.find((pt) => pt.ip);
                  const vlanPorts = n.ports.filter((pt) => pt.mode === "trunk");
                  const macCount = n.ports.reduce((s, pt) => s + (pt.counters?.rx || 0), 0);
                  const badge = n.ospf ? `ospf·${n.ospf.neighbors}` : n.ipRouting ? "ip routing" : "";
                  return (
                    <>
                      <text x={NODE_W / 2} y={87} textAnchor="middle" className="node-xray">
                        {ipPort ? `${ipPort.ip}/${ipPort.prefix ?? 24}` : vlanPorts.length ? `trunk ${vlanPorts[0].allowedVlans?.length ? vlanPorts[0].allowedVlans.join(",") : "all"}` : `pkt ${macCount}`}
                        {badge ? ` · ${badge}` : ""}
                      </text>
                    </>
                  );
                })() : n.services && n.services.length > 0 && (
                  <text x={NODE_W / 2} y={87} textAnchor="middle" className="node-svcs">
                    {n.services.join(" ")}
                  </text>
                )}
                <rect x={8} y={8} width={6} height={6} fill={statusColor} />
                {n.configDirty && <text x={NODE_W - 12} y={16} textAnchor="middle" className="node-dirty">*</text>}
              </g>
            );
          })}
        </g>
      </svg>

      <div className="canvas-hud">
        <div className="hud-modes" role="tablist" aria-label="Режим канваса">
          <button className={`hud-mode ${canvasMode === "logic" ? "active" : ""}`} onClick={() => setCanvasMode("logic")} title="Логика: устройства и соединения">Л</button>
          <button className={`hud-mode ${canvasMode === "xray" ? "active" : ""}`} onClick={() => setCanvasMode("xray")} title="Рентген: VLAN, IP, OSPF-соседи">Р</button>
          <button className={`hud-mode ${canvasMode === "routes" ? "active" : ""}`} onClick={() => setCanvasMode("routes")} title="Маршруты: путь L3 к адресу">М</button>
          <button className={`hud-mode ${canvasMode === "traffic" ? "active" : ""}`} onClick={() => setCanvasMode("traffic")} title="Трафик: загрузка каналов">Т</button>
        </div>
        <button className="hud-btn" onClick={fit} title="Вписать в экран">⤢</button>
        <span className="hud-clock" title="Виртуальное время симуляции">
          {linkMode ? "РЕЖИМ КАБЕЛЯ" : `T+${fmtClock(nowV)}`}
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
          Прокладка кабеля: кликните первое и второе устройство · Esc — отмена
        </div>
      )}
      {canvasMode === "routes" && (
        <div className="canvas-path-panel">
          <div className="path-row">
            <span className="path-from">{pathFrom ? nodes.find((n) => n.id === pathFrom)?.hostname || "выбрано" : (nodes.find((n) => n.id === selectedNodeId)?.hostname || "клик по устройству")}</span>
            <span className="path-arrow">→</span>
            <input
              className="input small path-input"
              placeholder="IP назначения, напр. 192.168.30.10"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { buildPath(pathInput); } }}
            />
            <button className="btn small primary" disabled={pathRunning} onClick={() => buildPath(pathInput)}>Путь</button>
            {pathResult && <button className="btn small ghost" onClick={clearPath}>✕</button>}
          </div>
          {pathResult && (
            <div className={`path-result ${pathResult.complete ? "ok" : "err"}`}>
              {pathResult.complete
                ? pathResult.hops.map((h, i) => (
                    <span key={i} className="path-hop">{i > 0 ? " → " : ""}{h.hostname}{h.iface ? <small> ·{h.iface}</small> : null}</span>
                  ))
                : `Путь не найден: ${pathResult.reason}`}
            </div>
          )}
        </div>
      )}
      <div className="canvas-hint">
        колесо — масштаб · перетаскивание фона — панорама<br />
        двойной клик по устройству — терминал
      </div>
    </div>
  );
}

/* ключ для однократного автозума при первой загрузке топологии */
function bootedFitKey(nodes: TopoNodeView[]): string {
  return nodes.length ? nodes.map((n) => n.id).join(",") : "";
}
