/* SA Labs — редактор топологии v3: SVG-канвас в стиле чертежа.
   Новое: правый клик — контекстное меню, двойной клик — плавающая панель,
   прокладка кабеля через выбор конкретного порта и типа кабеля,
   разные стили линий по типу кабеля, гостевые узлы Proxmox скрыты на канвасе. */
"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon, ConnectorGlyph, CableGlyph } from "./icons";
import { TopoNodeView, TopoLinkView, fmtClock } from "@/lib/sim/core";
import { CABLES, CABLE_CATEGORIES, cableById, cableShort, checkConnector, CONNECTOR_LABEL } from "@/lib/sim/hardware";

const NODE_W = 96, NODE_H = 92;

interface View { x: number; y: number; k: number }

function linkEndpoints(nodes: TopoNodeView[], link: TopoLinkView): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = nodes.find((n) => n.id === link.fromNode);
  const b = nodes.find((n) => n.id === link.toNode);
  if (!a || !b) return null;
  if (a.guestOf || b.guestOf) return null;
  return { x1: a.position.x + NODE_W / 2, y1: a.position.y + NODE_H / 2 - 8, x2: b.position.x + NODE_W / 2, y2: b.position.y + NODE_H / 2 - 8 };
}

const PKT_COLORS: Record<string, string> = {
  arp: "#E9AC62",
  dhcp: "#A7BDCF",
  dns: "#CFA183",
  http: "#96C294",
  tcp: "#A7BDCF",
  "icmp-echo": "#E9AC62",
  "icmp-reply": "#96C294",
  "icmp-err": "#DC8471",
};

const OS_BADGE: Record<string, string> = {
  linux: "Linux", windows: "Win", proxmox: "PVE", android: "And",
};

export default function TopologyCanvas() {
  const nodes = useSim((s) => s.nodes);
  const links = useSim((s) => s.links);
  const anims = useSim((s) => s.anims);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const selectedLinkId = useSim((s) => s.selectedLinkId);
  const linkMode = useSim((s) => s.linkMode);
  const linkFrom = useSim((s) => s.linkFrom);
  const linkFromPort = useSim((s) => s.linkFromPort);
  const cableId = useSim((s) => s.cableId);
  const setLinkCable = useSim((s) => s.setLinkCable);
  const portPick = useSim((s) => s.portPick);
  const linkPortPick = useSim((s) => s.linkPortPick);
  const closePortPick = useSim((s) => s.closePortPick);
  const pickPort = useSim((s) => s.pickPort);
  const selectNode = useSim((s) => s.selectNode);
  const selectLink = useSim((s) => s.selectLink);
  const removeSelected = useSim((s) => s.removeSelected);
  const estClock = useSim((s) => s.estClock);
  const canvasMode = useSim((s) => s.canvasMode);
  const setCanvasMode = useSim((s) => s.setCanvasMode);
  const openContextMenu = useSim((s) => s.openContextMenu);
  const openDeviceWindow = useSim((s) => s.openDeviceWindow);
  const pathResult = useSim((s) => s.pathResult);
  const pathFrom = useSim((s) => s.pathFrom);
  const pathRunning = useSim((s) => s.pathRunning);
  const buildPath = useSim((s) => s.buildPath);
  const clearPath = useSim((s) => s.clearPath);
  const setTraceReport = useSim((s) => s.setTraceReport);
  const settings = useSim((s) => s.settings);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [view, setView] = useState<View>({ x: 40, y: 30, k: 1 });
  const [tick, setTick] = useState(0);
  const [cableMenuOpen, setCableMenuOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  /* гости Proxmox не рисуются на канвасе */
  const visibleNodes = nodes.filter((n) => !n.guestOf);

  useEffect(() => {
    setPositions((prev) => {
      const next: Record<string, { x: number; y: number }> = { ...prev };
      for (const n of visibleNodes) if (!next[n.id]) next[n.id] = { ...n.position };
      for (const id of Object.keys(next)) if (!visibleNodes.find((n) => n.id === id)) delete next[id];
      return next;
    });
  }, [visibleNodes.map((n) => `${n.id}:${n.position.x},${n.position.y}`).join("|")]);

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
    const k = Math.min(2.6, Math.max(0.3, view.k * factor));
    setView({
      k,
      x: mx - ((mx - view.x) / view.k) * k,
      y: my - ((my - view.y) / view.k) * k,
    });
  };

  const fit = () => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !visibleNodes.length) return;
    const xs = visibleNodes.map((n) => (positions[n.id] || n.position).x);
    const ys = visibleNodes.map((n) => (positions[n.id] || n.position).y);
    const minX = Math.min(...xs) - 70, maxX = Math.max(...xs) + NODE_W + 70;
    const minY = Math.min(...ys) - 60, maxY = Math.max(...ys) + NODE_H + 60;
    const k = Math.min(1.4, Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY)));
    setView({ k, x: -minX * k + (rect.width - (maxX - minX) * k) / 2, y: -minY * k + (rect.height - (maxY - minY) * k) / 2 });
  };

  useEffect(() => {
    if (!visibleNodes.length) return;
    const t1 = setTimeout(fit, 60);
    const t2 = setTimeout(fit, 400);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootedFitKey(visibleNodes)]);

  // F — вписать топологию в экран (если курсор не в поле ввода)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "f" || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.classList?.contains("xterm-helper-textarea")) return;
      e.preventDefault();
      fit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNodes, positions]);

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

  const linkEndLabel = (nodeId: string, portName: string): string => {
    const n = nodes.find((x) => x.id === nodeId);
    const p = n?.ports.find((x) => x.name === portName);
    if (!p) return "—";
    if (p.mode === "routed" && p.ip) return `${p.ip}/${p.prefix ?? 24}`;
    if (p.mode === "trunk") return `trunk ${p.allowedVlans?.length ? p.allowedVlans.join(",") : "all"}`;
    if (p.mode === "access") return `V${p.vlan ?? 1}`;
    return "—";
  };

  const trafficByLink = (() => {
    const map = new Map<string, number>();
    if (canvasMode === "traffic") {
      for (const a of anims) {
        if (nowV - a.t0 < 3000) map.set(a.linkId, (map.get(a.linkId) || 0) + 1);
      }
    }
    return map;
  })();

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

  /* ---------- кабель: клик по устройству в режиме прокладки ---------- */

  const deviceClick = (e: React.MouseEvent, n: TopoNodeView) => {
    e.stopPropagation();
    if (linkMode) {
      // открытие выбора порта в экранных координатах
      const rect = svgRef.current?.getBoundingClientRect();
      const p = positions[n.id] || n.position;
      if (rect) {
        const sx = rect.left + view.x + (p.x + NODE_W / 2) * view.k;
        const sy = rect.top + view.y + (p.y + NODE_H) * view.k;
        if (!linkFrom || (linkFrom && linkFrom !== n.id && linkFromPort)) {
          linkPortPick(n.id, sx, sy);
          return;
        }
        if (linkFrom === n.id) { selectNode(n.id); return; }
        // второй конец — тоже через выбор порта
        linkPortPick(n.id, sx, sy);
        return;
      }
    }
    selectNode(n.id);
  };

  const deviceDoubleClick = (e: React.MouseEvent, n: TopoNodeView) => {
    e.stopPropagation();
    openDeviceWindow(n.id);
  };

  const deviceContext = (e: React.MouseEvent, n: TopoNodeView) => {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(e.clientX, e.clientY, "node", n.id);
  };

  const linkContext = (e: React.MouseEvent, l: TopoLinkView) => {
    e.preventDefault();
    e.stopPropagation();
    selectLink(l.id);
    openContextMenu(e.clientX, e.clientY, "link", l.id);
  };

  const canvasContext = (e: React.MouseEvent) => {
    e.preventDefault();
    if ((e.target as Element).tagName !== "svg" && !(e.target as Element).classList?.contains("grid-rect")) return;
    openContextMenu(e.clientX, e.clientY, "canvas");
  };

  /* ---------- стили кабелей ---------- */

  const cableStyleOf = (l: TopoLinkView): { stroke: string; width: number; dash?: string } => {
    const spec = cableById(l.cable || "utp-cat5e");
    if (!l.up) return { stroke: "#8A6053", width: 2, dash: "5 4" };
    if (l.air) return { stroke: "#A7BDCF", width: 1.8, dash: "3 5" };
    switch (spec?.style) {
      case "fiber": return { stroke: "#CFA183", width: 2.4, dash: "10 3" };
      case "twinax": return { stroke: "#A7BDCF", width: 4 };
      case "console": return { stroke: "#CFA183", width: 1.4, dash: "2 3" };
      case "power": return { stroke: "#DC8471", width: 1.8, dash: "9 2 2 2" };
      default: return { stroke: "#5C5340", width: 2 };
    }
  };

  /* ---------- выбор порта ---------- */

  const pickNode = portPick ? nodes.find((n) => n.id === portPick.nodeId) : undefined;
  const pickCable = cableById(cableId);
  // все физические порты (данные + управление + питание); виртуальные tap/vmbr не для кабелей
  const allPickPorts = pickNode
    ? pickNode.ports.filter((p) => p.connector !== "virtual" && !p.name.startsWith("tap") && !p.name.startsWith("vmbr"))
    : [];
  // соединяем ли мы второй конец (первый уже выбран)
  const pickingSecond = !!linkFrom && !!linkFromPort && pickNode != null && linkFrom !== pickNode.id;
  const firstPortConn = pickingSecond
    ? nodes.find((n) => n.id === linkFrom)?.ports.find((p) => p.name === linkFromPort)?.connector
    : undefined;

  /** совместим ли порт с текущим кабелем (учитываем, что шнур можно втыкать любым концом) */
  const portCompat = (p: { connector?: string }): { ok: boolean; reason?: string } => {
    if (!pickCable || !p.connector) return { ok: true };
    const endA = pickCable.a, endB = pickCable.b;
    if (firstPortConn) {
      const dir1 = checkConnector(firstPortConn as any, endA) && checkConnector(p.connector as any, endB);
      const dir2 = checkConnector(firstPortConn as any, endB) && checkConnector(p.connector as any, endA);
      if (!dir1 && !dir2) {
        return { ok: false, reason: `разъём не подходит: у порта ${CONNECTOR_LABEL[p.connector as keyof typeof CONNECTOR_LABEL] || p.connector}, у кабеля ${CONNECTOR_LABEL[firstPortConn as keyof typeof CONNECTOR_LABEL] || firstPortConn} → ${pickCable.name}` };
      }
      return { ok: true };
    }
    if (!checkConnector(p.connector as any, endA) && !checkConnector(p.connector as any, endB)) {
      return { ok: false, reason: `${CONNECTOR_LABEL[p.connector as keyof typeof CONNECTOR_LABEL] || p.connector} не подходит к ${pickCable.name} (${CONNECTOR_LABEL[endA]} / ${CONNECTOR_LABEL[endB]}) — смените кабель в баннере` };
    }
    return { ok: true };
  };

  return (
    <div className="canvas-wrap" onWheel={onWheel}>
      <svg
        ref={svgRef}
        className="topo-svg"
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === "svg" || (e.target as Element).classList.contains("grid-rect")) {
            panRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
            selectNode(null);
            closePortPick();
          }
        }}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={canvasContext}
      >
        <defs>
          <pattern id="dotgrid" width="26" height="26" patternUnits="userSpaceOnUse">
            <circle cx="1.25" cy="1.25" r="1.25" fill="#3A301E" />
          </pattern>
        </defs>
        <rect className="grid-rect" width="100%" height="100%" fill={settings.grid ? "url(#dotgrid)" : "none"} />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {/* связи */}
          {links.map((l) => {
            const ep = linkEndpoints(visibleNodes, l);
            if (!ep) return null;
            const sel = selectedLinkId === l.id;
            const onPath = pathLinkIds.has(l.id);
            const traffic = trafficByLink.get(l.id) || 0;
            const trafficW = Math.min(6, 2 + traffic * 0.8);
            const trafficColor = traffic === 0 ? "#5C5340" : traffic < 3 ? "#A7BDCF" : traffic < 6 ? "#E9AC62" : "#DC8471";
            const base = cableStyleOf(l);
            const stroke = onPath ? "#E9AC62" : sel ? "#E9AC62" : canvasMode === "traffic" ? trafficColor : base.stroke;
            const width = onPath ? 3.5 : canvasMode === "traffic" ? trafficW : sel ? 3 : base.width;
            const dash = onPath ? undefined : !l.up ? "5 4" : base.dash;
            const isConsole = l.cable === "console";
            const isAir = !!(l as any).air;
            const spec = cableById(l.cable || "utp-cat5e");
            return (
              <g key={l.id}>
                <line
                  x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2}
                  stroke={stroke}
                  strokeWidth={width}
                  strokeDasharray={dash}
                  strokeLinecap="square"
                  className={isAir ? "link-line link-air" : "link-line"}
                  style={{ cursor: "pointer" }}
                  onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                  onContextMenu={(e) => linkContext(e, l)}
                />
                <line className="link-hit" x1={ep.x1} y1={ep.y1} x2={ep.x2} y2={ep.y2} strokeWidth={14}
                  style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                  onContextMenu={(e) => linkContext(e, l)} />
                {!isAir && <rect className={`link-port ${l.aOper ? "up" : "down"}`} x={ep.x1 - 3.5} y={ep.y1 - 3.5} width={7} height={7} />}
                {!isAir && <rect className={`link-port ${l.bOper ? "up" : "down"}`} x={ep.x2 - 3.5} y={ep.y2 - 3.5} width={7} height={7} />}
                {isAir && (() => {
                  // радио-глиф в середине воздух-линка + SSID
                  const mx = (ep.x1 + ep.x2) / 2, my = (ep.y1 + ep.y2) / 2;
                  const apNode = links.find((x) => x.id === l.id);
                  const ssid = apNode ? undefined : undefined;
                  void ssid;
                  return (
                    <g style={{ pointerEvents: "none" }}>
                      <circle cx={mx} cy={my} r={5.5} className="air-glyph" />
                      <path d={`M${mx - 3.6},${my + 1.4} a5.2 5.2 0 0 1 7.2 0`} stroke="#A7BDCF" strokeWidth="1.1" fill="none" transform={`rotate(180 ${mx} ${my + 1.4})`} />
                      <circle cx={mx} cy={my + 2.4} r={1.15} fill="#A7BDCF" />
                    </g>
                  );
                })()}
                {!isConsole && (
                  <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label">
                    {isAir
                      ? (canvasMode === "traffic" ? (traffic > 0 ? `${traffic} кадр/3с` : "wi-fi") : "wi-fi")
                      : canvasMode === "xray"
                        ? `${linkEndLabel(l.fromNode, l.fromPort)} ⇄ ${linkEndLabel(l.toNode, l.toPort)}`
                        : canvasMode === "traffic"
                          ? (traffic > 0 ? `${traffic} кадр/3с` : "")
                          : `${cableShort(l.cable || "utp-cat5e")} · ${l.length} м${l.speedMbps ? ` · ${l.speedMbps >= 1000 ? `${l.speedMbps / 1000}G` : `${l.speedMbps}M`}` : ""}`}
                  </text>
                )}
                {isConsole && (
                  <text x={(ep.x1 + ep.x2) / 2} y={(ep.y1 + ep.y2) / 2 - 7} textAnchor="middle" className="link-label console">
                    console → {l.toNode === l.fromNode ? "" : ""}
                    {spec ? `${l.length} м` : ""}
                  </text>
                )}
              </g>
            );
          })}

          {/* анимация пакетов */}
          {(settings.anims ? anims : []).map((a) => {
            const l = links.find((x) => x.id === a.linkId);
            if (!l) return null;
            const ep = linkEndpoints(visibleNodes, l);
            if (!ep) return null;
            const raw = (nowV - a.t0) / Math.max(1, a.dur);
            if (raw < 0 || raw > 1.2) return null;
            const t = Math.min(1, raw);
            const p = a.dir === 1
              ? { x: ep.x1 + (ep.x2 - ep.x1) * t, y: ep.y1 + (ep.y2 - ep.y1) * t }
              : { x: ep.x2 + (ep.x1 - ep.x2) * t, y: ep.y2 + (ep.y1 - ep.y2) * t };
            const color = PKT_COLORS[a.kind] || "#E9AC62";
            return <rect key={a.id} className="pkt" x={p.x - 3.5} y={p.y - 3.5} width={7} height={7} fill={color} opacity={raw > 1 ? 0 : 0.95} />;
          })}

          {/* анимация трассировки пути: пакет идёт по маршруту хоп за хопом,
              на каждом узле «обработка» (пауза + пульс + подпись действия),
              в конце — ICMP reply возвращается обратно к источнику */}
          {canvasMode === "routes" && pathResult?.complete && settings.anims && (() => {
            const hopsPts: { x: number; y: number; id: string; action: string }[] = [];
            for (const h of pathResult.hops) {
              const n = visibleNodes.find((x) => x.id === h.node);
              const p = n ? (positions[n.id] || n.position) : null;
              if (p) hopsPts.push({
                x: p.x + NODE_W / 2, y: p.y + NODE_H / 2 - 8, id: h.node,
                action: h.detail?.length ? h.detail[0] : "коммутация L2",
              });
            }
            if (hopsPts.length < 2) return null;
            // фазы цикла: dwell на узле + движение по сегменту; затем reply назад
            type Phase =
              | { kind: "dwell"; dur: number; at: number; fwd: boolean; action: string }
              | { kind: "move"; dur: number; i: number; fwd: boolean };
            const SPEED = 165; // px/сек — примерно гигабитный линк «на глаз»
            const phases: Phase[] = [];
            const pushDwell = (at: number, fwd: boolean, action: string, dur = 850) =>
              phases.push({ kind: "dwell", dur, at, fwd, action });
            pushDwell(0, true, "инкапсуляция: ARP-запрос → ICMP echo", 1100);
            for (let i = 0; i + 1 < hopsPts.length; i++) {
              const d = Math.hypot(hopsPts[i + 1].x - hopsPts[i].x, hopsPts[i + 1].y - hopsPts[i].y);
              phases.push({ kind: "move", dur: Math.max(220, (d / SPEED) * 1000), i, fwd: true });
              const last = i + 2 === hopsPts.length;
              pushDwell(i + 1, true, last
                ? "destination: echo-reply инкапсулирован обратно"
                : hopsPts[i + 1].action);
            }
            for (let i = hopsPts.length - 1; i > 0; i--) {
              const d = Math.hypot(hopsPts[i - 1].x - hopsPts[i].x, hopsPts[i].y - hopsPts[i - 1].y);
              phases.push({ kind: "move", dur: Math.max(220, (d / SPEED) * 1000), i, fwd: false });
            }
            pushDwell(0, false, "source: reply получен — RTT закрыт", 1400);
            const cycle = phases.reduce((s, p) => s + p.dur, 0);
            // текущая фаза по времени цикла
            let t = performance.now() % cycle;
            let cur: { x: number; y: number } = hopsPts[0];
            let curPhase: Phase = phases[0];
            let curAction = "";
            for (const ph of phases) {
              if (t < ph.dur) { curPhase = ph; break; }
              t -= ph.dur;
              curPhase = ph;
            }
            if (curPhase.kind === "dwell") curAction = curPhase.action;
            const fwd = curPhase.fwd;
            let progress = t / curPhase.dur; // 0..1 внутри фазы
            if (curPhase.kind === "move") {
              const i = curPhase.i;
              // fwd: сегмент i → i+1; reply: сегмент i → i-1
              const a = hopsPts[i];
              const b = hopsPts[fwd ? i + 1 : i - 1];
              cur = { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress };
            } else {
              progress = Math.min(1, progress);
              cur = hopsPts[curPhase.at];
            }
            const atNode = curPhase.kind === "dwell" ? hopsPts[curPhase.at] : null;
            const pktColor = fwd ? "#E9AC62" : "#96C294";
            return (
              <g style={{ pointerEvents: "none" }}>
                {/* трейл за пакетом */}
                <circle cx={cur.x} cy={cur.y} r={7} fill={pktColor} opacity={0.16} />
                <circle cx={cur.x} cy={cur.y} r={3.5} fill={pktColor} opacity={0.35} />
                <rect x={cur.x - 4.5} y={cur.y - 4.5} width={9} height={9} fill={pktColor} opacity={0.95} rx={1}
                  style={{ transform: `rotate(${fwd ? 0 : 45}deg)`, transformOrigin: `${cur.x}px ${cur.y}px` }} />
                {/* обработка на текущем узле: пульс-кольцо + подпись действия */}
                {atNode && (
                  <>
                    <circle cx={atNode.x} cy={atNode.y} r={26} className="hop-pulse" stroke={pktColor} fill="none" strokeWidth={1.2} />
                    <circle cx={atNode.x} cy={atNode.y} r={17} fill="none" stroke={pktColor} strokeWidth={0.8} opacity={0.45} />
                    <text x={atNode.x} y={atNode.y - 34} textAnchor="middle" className="hop-action-label">
                      {curAction.length > 46 ? curAction.slice(0, 45) + "…" : curAction}
                    </text>
                  </>
                )}
              </g>
            );
          })()}

          {/* устройства */}
          {visibleNodes.map((n) => {
            const p = positions[n.id] || n.position;
            const sel = selectedNodeId === n.id;
            const linkCandidate = linkMode && linkFrom === n.id;
            const allUp = n.ports.every((pt) => !pt.connected || pt.operUp);
            const statusColor = !n.powered ? "#867A61" : allUp ? "#96C294" : "#DBA84E";
            const isBare = n.osState !== undefined && n.osState !== "ready";
            const hopIdx = canvasMode === "routes" && pathResult?.complete
              ? pathResult.hops.findIndex((h) => h.node === n.id)
              : -1;
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                className={`node ${sel ? "selected" : ""} ${linkCandidate ? "link-from" : ""} ${!n.powered ? "unpowered" : ""}`}
                onPointerDown={(e) => onPointerDownDevice(e, n)}
                onClick={(e) => deviceClick(e, n)}
                onDoubleClick={(e) => deviceDoubleClick(e, n)}
                onContextMenu={(e) => deviceContext(e, n)}
                style={{ cursor: linkMode ? "crosshair" : "pointer" }}
              >
                <rect width={NODE_W} height={NODE_H} className="node-plate" />
                {[
                  "M0 7V0H7", `M${NODE_W - 7} 0H${NODE_W}V7`,
                  `M${NODE_W} ${NODE_H - 7}V${NODE_H}H${NODE_W - 7}`, `M7 ${NODE_H}H0V${NODE_H - 7}`,
                ].map((d, i) => (
                  <path key={i} d={d} className="node-corner" />
                ))}
                {sel && <rect width={NODE_W} height={NODE_H} fill="none" stroke="#E9AC62" strokeWidth="1.4" />}
                <g transform={`translate(${(NODE_W - 44) / 2}, 5)`} style={{ pointerEvents: "none" }}>
                  {deviceIcon(n.type, 44)}
                </g>
                <text x={NODE_W / 2} y={62} textAnchor="middle" className="node-label">{n.label || n.hostname}</text>
                <text x={NODE_W / 2} y={75} textAnchor="middle" className="node-host">{n.hostname}{n.hasLease ? " · dhcp" : ""}</text>
                {canvasMode === "xray" ? (() => {
                  const ipPort = n.ports.find((pt) => pt.ip);
                  const vlanPorts = n.ports.filter((pt) => pt.mode === "trunk");
                  const macCount = n.ports.reduce((s, pt) => s + (pt.counters?.rx || 0), 0);
                  const badge = n.ospf ? `ospf·${n.ospf.neighbors}` : n.ipRouting ? "ip routing" : "";
                  return (
                    <text x={NODE_W / 2} y={86} textAnchor="middle" className="node-xray">
                      {ipPort ? `${ipPort.ip}/${ipPort.prefix ?? 24}` : vlanPorts.length ? `trunk ${vlanPorts[0].allowedVlans?.length ? vlanPorts[0].allowedVlans.join(",") : "all"}` : `pkt ${macCount}`}
                      {badge ? ` · ${badge}` : ""}
                    </text>
                  );
                })() : (
                  <text x={NODE_W / 2} y={86} textAnchor="middle" className={`node-osbadge ${isBare ? "bare" : ""}`}>
                    {isBare
                      ? (n.osState === "installing" ? "установка ОС…" : "нет ОС — двойной клик")
                      : n.type === "proxmox"
                        ? `PVE${n.guests?.length ? ` · ${n.guests.filter((g) => g.state === "running").length}/${n.guests.length} гост.` : ""}`
                        : n.type === "nas"
                          ? (n.os.toLowerCase().includes("openmedia") ? "NAS · OMV" : "NAS · DSM")
                          : n.type === "camera"
                            ? "IP-CAM · RTSP"
                            : n.type === "pi"
                              ? n.services && n.services.length > 0 ? n.services.join(" ") : "Pi · Linux"
                              : n.services && n.services.length > 0
                            ? n.services.join(" ")
                            : OS_BADGE[n.osKind || "linux"]}
                  </text>
                )}
                <rect x={8} y={8} width={6} height={6} fill={statusColor} />
                {n.configDirty && <text x={NODE_W - 12} y={16} textAnchor="middle" className="node-dirty">*</text>}
                {hopIdx >= 0 && (
                  <g style={{ pointerEvents: "none" }}>
                    <circle cx={NODE_W - 9} cy={NODE_H - 9} r={8} className="trace-badge" />
                    <text x={NODE_W - 9} y={NODE_H - 5.5} textAnchor="middle" className="trace-badge-num">{hopIdx + 1}</text>
                  </g>
                )}
                {/* LED-полоска физических портов: зелёный — link up, янтарный — кабель без линка, серый — свободен */}
                {(() => {
                  const phys = n.ports.filter((pt) => pt.connector && pt.connector !== "virtual" && !pt.name.startsWith("tap") && !pt.name.startsWith("vmbr"));
                  if (phys.length < 2 || phys.length > 12) return null;
                  const step = (NODE_W - 12) / phys.length;
                  return (
                    <g style={{ pointerEvents: "none" }}>
                      {phys.map((pt, i) => {
                        const led = !n.powered ? "#42382A"
                          : pt.operUp ? "#96C294"
                          : pt.connected ? "#E9AC62"
                          : pt.adminUp ? "#645944" : "#42382A";
                        return <rect key={i} x={6 + i * step} y={NODE_H - 5.5} width={Math.max(2.4, step - 1.6)} height={2.6} rx={0.6} fill={led} />;
                      })}
                    </g>
                  );
                })()}
              </g>
            );
          })}
        </g>
      </svg>

      {/* выбор порта при прокладке кабеля: группы разъёмов + серые несовместимые */}
      {portPick && pickNode && (
        <div className="port-pick" style={{ left: Math.max(10, portPick.screenX - 140), top: Math.max(10, portPick.screenY - 30) }}>
          <div className="pp-head">
            <b>{pickNode.hostname}</b>
            <span className="dim">выберите разъём</span>
            <button className="pp-close" onClick={closePortPick}>×</button>
          </div>
          {pickingSecond && (
            <div className="pp-from mono">от {nodes.find((n) => n.id === linkFrom)?.hostname}:{linkFromPort} · {pickCable?.name}</div>
          )}
          {([
            ["Сеть (Ethernet)", "eth"],
            ["Управление (console/USB)", "mgmt"],
            ["Питание", "power"],
          ] as const).map(([label, kind]) => {
            const ports = allPickPorts.filter((p) => p.portKind === kind);
            if (!ports.length) return null;
            return (
              <div key={kind} className="pp-group">
                <div className="pp-group-label">{label}</div>
                <div className="pp-ports">
                  {ports.map((p) => {
                    const occupied = !!p.connected;
                    const compat = portCompat(p);
                    const blocked = occupied || !compat.ok;
                    return (
                      <button
                        key={p.name}
                        className={`pp-port ${occupied ? "occ" : ""} ${!compat.ok && !occupied ? "incompat" : ""}`}
                        disabled={blocked}
                        onClick={() => { pickPort(p.name); }}
                        title={occupied
                          ? `занят: ${p.connected}`
                          : !compat.ok
                            ? compat.reason
                            : `${CONNECTOR_LABEL[(p.connector || "rj45") as keyof typeof CONNECTOR_LABEL]}, до ${p.speedMbps ? `${p.speedMbps >= 1000 ? `${p.speedMbps / 1000} Гбит/с` : `${p.speedMbps} Мбит/с`}` : "—"}`}
                      >
                        <ConnectorGlyph connector={p.connector} />
                        <span className="mono">{p.name}</span>
                        <small className="dim">{CONNECTOR_LABEL[(p.connector || "rj45") as keyof typeof CONNECTOR_LABEL]?.split(" (")[0] || p.connector}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {allPickPorts.length === 0 && <div className="empty">Нет физических портов</div>}
          <div className="pp-note dim">
            Провод встаёт только в подходящий разъём. Серые порты — не тот коннектор; смените кабель в баннере снизу.
          </div>
        </div>
      )}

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
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.min(2.6, v.k * 1.15) }))}>+</button>
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.max(0.3, v.k / 1.15) }))}>−</button>
      </div>

      {/* баннер режима кабеля + выбор кабеля */}
      {linkMode && (
        <div className="canvas-banner cable">
          <CableGlyph cable={cableId} />
          <b>{cableById(cableId)?.name}</b>
          <span className="dim">{cableById(cableId)?.note}</span>
          <button className="btn tiny ghost" onClick={() => setCableMenuOpen((x) => !x)}>Сменить кабель ▾</button>
          {cableMenuOpen && (
            <div className="cable-menu">
              {CABLE_CATEGORIES.map((cat) => (
                <div key={cat}>
                  <div className="cable-cat">{cat}</div>
                  {CABLES.filter((c) => c.category === cat).map((c) => (
                    <button key={c.id} className={`cable-item ${c.id === cableId ? "sel" : ""}`} onClick={() => { setLinkCable(c.id); setCableMenuOpen(false); }} title={c.note}>
                      <CableGlyph cable={c.id} />
                      <span className="cable-item-name">{c.name}</span>
                      <small className="dim">{c.maxMbps === 0 ? (c.id === "power" ? "220В" : "управление") : `${c.maxMbps >= 1000 ? `${c.maxMbps / 1000} Гбит/с` : `${c.maxMbps} Мбит/с`} · до ${c.maxLen >= 1000 ? `${c.maxLen / 1000} км` : `${c.maxLen} м`}`}</small>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
          <span className="cb-hint">
            {!linkFrom ? "кликните устройство и выберите порт" : linkFromPort ? "кликните второе устройство и выберите порт" : "выберите порт первого устройства"}
            {" · Esc — отмена"}
          </span>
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
            {pathResult && <button className="btn small ghost" onClick={() => setTraceReport(true)} title="Открыть плавающий отчёт трассировки">Отчёт</button>}
            {pathResult && <button className="btn small ghost" onClick={clearPath}>✕</button>}
          </div>
          {pathResult && (
            <div className={`path-result ${pathResult.complete ? "ok" : "err"}`}>
              {pathResult.complete
                ? pathResult.hops.map((h, i) => (
                    <div key={i} className={`trace-hop ${h.detail?.length ? "expandable" : ""}`}>
                      <div className="trace-hop-row">
                        <span className="trace-hop-num">{i + 1}</span>
                        <span className="trace-hop-name">{h.hostname}</span>
                        {h.iface && <span className="mono dim"> · {h.iface}</span>}
                        {h.via && <span className="mono dim"> via {h.via}</span>}
                      </div>
                      {h.detail?.length ? (
                        <div className="trace-hop-detail">
                          {h.detail.map((d, j) => <div key={j} className="trace-detail-line">{d}</div>)}
                        </div>
                      ) : null}
                    </div>
                  ))
                : `Путь не найден: ${pathResult.reason}`}
            </div>
          )}
        </div>
      )}
      <div className="canvas-hint">
        колесо — масштаб · перетаскивание фона — панорама · правый клик — меню · двойной клик — панель устройства · F — вписать
      </div>
    </div>
  );
}

/* ключ для однократного автозума при первой загрузке топологии */
function bootedFitKey(nodes: TopoNodeView[]): string {
  return nodes.length ? nodes.map((n) => n.id).join(",") : "";
}
