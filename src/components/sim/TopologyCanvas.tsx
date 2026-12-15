/* SA Labs — редактор топологии v4: SVG-канвас в стиле чертежа.
   Режимы: Л — логика, Ф — физика (кабели от портов, провис, натяжение),
   К — карта сети (площадки: провайдер→ЦОД→узлы→города→дома→квартиры),
   Р — рентген, М — маршруты, Т — трафик.
   Правый клик — меню, двойной клик — панель, прокладка кабеля через выбор порта. */
"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon, ConnectorGlyph, CableGlyph } from "./icons";
import { TopoNodeView, TopoLinkView, SiteCfg, fmtClock, siteKindLabel, siteKindLevel, SITE_KINDS } from "@/lib/sim/core";
import { CABLES, CABLE_CATEGORIES, cableById, cableShort, checkConnector, CONNECTOR_LABEL } from "@/lib/sim/hardware";

const NODE_W = 96, NODE_H = 92;
const PX_PER_M = 12;              // масштаб канваса: 12 px = 1 м (как в lengthFromCanvas)

interface View { x: number; y: number; k: number }

function linkEndpoints(nodes: TopoNodeView[], link: TopoLinkView): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = nodes.find((n) => n.id === link.fromNode);
  const b = nodes.find((n) => n.id === link.toNode);
  if (!a || !b) return null;
  if (a.guestOf || b.guestOf) return null;
  return { x1: a.position.x + NODE_W / 2, y1: a.position.y + NODE_H / 2 - 8, x2: b.position.x + NODE_W / 2, y2: b.position.y + NODE_H / 2 - 8 };
}

/* ---------- физическая геометрия кабелей ---------- */

export type Pt = { x: number; y: number };

/** сторона устройства, с которой подходит кабель к конкретному порту */
type Edge = "top" | "bottom" | "left" | "right";

const edgeOf = (a: Pt, b: Pt): Edge => {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? "bottom" : "top";
  return dx >= 0 ? "right" : "left";
};

/**
 * Точки входа кабелей в корпус: каждый физический линк получает отдельную
 * точку на стороне корпуса, обращённой к соседу (порты распределяются по краю
 * в порядке имён). Радио-линки (Wi-Fi) якорей не имеют — рисуются по центрам.
 */
function computeAnchors(
  nodes: TopoNodeView[], links: TopoLinkView[], posOf: (id: string) => Pt,
): Map<string, { a: Pt; b: Pt }> {
  const out = new Map<string, { a: Pt; b: Pt }>();
  // узел → сторона → список линков (сорт по порту — стабильный порядок)
  const per = new Map<string, Map<Edge, { link: TopoLinkView; end: "a" | "b" }[]>>();
  for (const l of links) {
    const a = nodes.find((n) => n.id === l.fromNode);
    const b = nodes.find((n) => n.id === l.toNode);
    if (!a || !b || a.guestOf || b.guestOf) continue;
    if (l.air) continue;
    const pa = posOf(a.id), pb = posOf(b.id);
    const ea = edgeOf(pa, pb), eb = edgeOf(pb, pa);
    const push = (id: string, e: Edge, link: TopoLinkView, end: "a" | "b") => {
      if (!per.has(id)) per.set(id, new Map());
      const m = per.get(id)!;
      if (!m.has(e)) m.set(e, []);
      m.get(e)!.push({ link, end });
    };
    push(a.id, ea, l, "a");
    push(b.id, eb, l, "b");
  }
  const M = 12;   // отступ края корпуса
  for (const [nodeId, edges] of per.entries()) {
    const base = posOf(nodeId);
    for (const [edge, arr] of edges.entries()) {
      arr.sort((x, y) => {
        const px = x.end === "a" ? x.link.fromPort : x.link.toPort;
        const py = y.end === "a" ? y.link.fromPort : y.link.toPort;
        return px.localeCompare(py, undefined, { numeric: true });
      });
      arr.forEach((e, i) => {
        const t = (i + 1) / (arr.length + 1);
        let p: Pt;
        if (edge === "bottom") p = { x: base.x + M + t * (NODE_W - 2 * M), y: base.y + NODE_H - 1 };
        else if (edge === "top") p = { x: base.x + M + t * (NODE_W - 2 * M), y: base.y + 1 };
        else if (edge === "left") p = { x: base.x + 1, y: base.y + 12 + t * (NODE_H - 24) };
        else p = { x: base.x + NODE_W - 1, y: base.y + 12 + t * (NODE_H - 24) };
        const entry = out.get(e.link.id) || {} as any;
        entry[e.end] = p;
        out.set(e.link.id, entry);
      });
    }
  }
  return out;
}

/** квадратичная Безье с провисом: контрольная точка опущена ниже середины */
function cableCurve(a: Pt, b: Pt, sag: number): { c: Pt; len: number } {
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag };
  // длина кривой — выборкой
  let len = 0, prev = a;
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    const p = { x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y };
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return { c, len };
}

const bezierAt = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
  x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
});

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
  const sites = useSim((s) => s.sites);
  const siteMove = useSim((s) => s.siteMove);
  const siteAutoLayout = useSim((s) => s.siteAutoLayout);
  const siteAdd = useSim((s) => s.siteAdd);

  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [view, setView] = useState<View>({ x: 40, y: 30, k: 1 });
  const [tick, setTick] = useState(0);
  const [cableMenuOpen, setCableMenuOpen] = useState(false);
  const [selSite, setSelSite] = useState<string | null>(null);
  const [geoPanelCollapsed, setGeoPanelCollapsed] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const panRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const siteDragRef = useRef<{ id: string; grabX: number; grabY: number; dx: number; dy: number } | null>(null);

  /* гости Proxmox не рисуются на канвасе */
  const visibleNodes = nodes.filter((n) => !n.guestOf);

  /* позиция узла с учётом локального перетаскивания */
  const posOfNode = useCallback((id: string): Pt => {
    const n = visibleNodes.find((x) => x.id === id);
    const p = (n && (positions[n.id] || n.position)) || { x: 0, y: 0 };
    return p;
  }, [visibleNodes, positions]);

  /* геометрия площадки: размер зоны по числу участников */
  const siteGeom = useCallback((site: SiteCfg): { x: number; y: number; w: number; h: number } => {
    const members = visibleNodes.filter((n) => n.site === site.id);
    const cols = Math.min(3, Math.max(1, Math.ceil(members.length / 3) || 1));
    const rows = Math.max(1, Math.ceil(members.length / 3) || 1);
    const w = Math.max(252, 36 + cols * 122);
    const h = Math.max(176, 86 + rows * 124);
    const sd = siteDragRef.current;
    const dx = sd?.id === site.id ? sd.dx : 0;
    const dy = sd?.id === site.id ? sd.dy : 0;
    return { x: site.x + dx, y: site.y + dy, w, h };
  }, [visibleNodes]);

  useEffect(() => {
    setPositions((prev) => {
      const next: Record<string, { x: number; y: number }> = { ...prev };
      for (const n of visibleNodes) {
        // догоняем позицию из стора, если узел перенесли программно (площадка, слот)
        // и он сейчас не перетаскивается мышью
        const dragging = dragRef.current?.id === n.id;
        const cur = next[n.id];
        if (!cur) next[n.id] = { ...n.position };
        else if (!dragging && (cur.x !== n.position.x || cur.y !== n.position.y)) next[n.id] = { ...n.position };
      }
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
    if (!rect || (!visibleNodes.length && !sites.length)) return;
    const pts: { x: number; y: number }[] = visibleNodes.map((n) => (positions[n.id] || n.position));
    if (canvasMode === "geo") {
      for (const s of sites) {
        const g = siteGeom(s);
        pts.push({ x: g.x, y: g.y }, { x: g.x + g.w, y: g.y + g.h });
      }
    }
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs) - 70, maxX = Math.max(...xs) + NODE_W + 150;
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

  // при входе в режим карты — вписать площадки целиком
  useEffect(() => {
    if (canvasMode === "geo") {
      const t = setTimeout(fit, 80);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasMode]);

  // F — вписать топологию, 1..6 — режимы канваса (если курсор не в поле ввода)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.classList?.contains("xterm-helper-textarea")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "f") { e.preventDefault(); fit(); return; }
      const modes = ["logic", "phys", "geo", "xray", "routes", "traffic"] as const;
      const idx = parseInt(e.key, 10);
      if (idx >= 1 && idx <= modes.length) { e.preventDefault(); useSim.getState().setCanvasMode(modes[idx - 1]); }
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

  const onPointerDownSite = (e: React.PointerEvent, site: SiteCfg) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    const g = siteGeom(site);
    siteDragRef.current = { id: site.id, grabX: w.x - g.x, grabY: w.y - g.y, dx: 0, dy: 0 };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragRef.current) {
      const w = toWorld(e.clientX, e.clientY);
      const { id, dx, dy } = dragRef.current;
      const np = { x: Math.max(0, w.x - dx), y: Math.max(0, w.y - dy) };
      setPositions((prev) => ({ ...prev, [id]: np }));
    } else if (siteDragRef.current) {
      const w = toWorld(e.clientX, e.clientY);
      const sd = siteDragRef.current;
      const site = useSim.getState().sites.find((s) => s.id === sd.id);
      if (!site) { siteDragRef.current = null; return; }
      siteDragRef.current = { ...sd, dx: w.x - sd.grabX - site.x, dy: w.y - sd.grabY - site.y };
      setTick((x) => x + 1);   // перерисовать зону и её участников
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
    if (siteDragRef.current) {
      const sd = siteDragRef.current;
      const site = useSim.getState().sites.find((s) => s.id === sd.id);
      if (site) siteMove(site.id, site.x + sd.dx, site.y + sd.dy, true);
      siteDragRef.current = null;
      setTick((x) => x + 1);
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

  /* ---------- физическая геометрия (режимы «Ф» и «К») ---------- */

  const physMode = canvasMode === "phys" || canvasMode === "geo";

  /** позиция узла при отрисовке: локальный drag + сдвиг зоны при перетаскивании площадки */
  const renderPos = (n: TopoNodeView): Pt => {
    const base = positions[n.id] || n.position;
    const sd = siteDragRef.current;
    if (sd && n.site === sd.id && (sd.dx || sd.dy)) return { x: base.x + sd.dx, y: base.y + sd.dy };
    return base;
  };

  const anchorMap = physMode ? computeAnchors(visibleNodes, links, (id) => {
    const n = visibleNodes.find((x) => x.id === id);
    return n ? renderPos(n) : { x: 0, y: 0 };
  }) : new Map<string, { a: Pt; b: Pt }>();

  /** геометрия кабеля: точки крепления, контрольная точка, натяжение */
  const cableGeomOf = (l: TopoLinkView): {
    a: Pt; b: Pt; c: Pt; taut: boolean; needM: number; overM: number | null;
  } | null => {
    const an = anchorMap.get(l.id);
    const ep = linkEndpoints(visibleNodes, l);
    let A: Pt, B: Pt;
    if (an && an.a && an.b) { A = an.a; B = an.b; }
    else if (ep) { A = { x: ep.x1, y: ep.y1 }; B = { x: ep.x2, y: ep.y2 }; }
    else return null;
    const direct = Math.hypot(B.x - A.x, B.y - A.y);
    const needM = direct / PX_PER_M;
    const lenM = l.length || Math.max(1, Math.round(needM));
    const taut = !l.air && needM > lenM * 1.04;         // кабель натянут — не хватает длины
    const overM = needM > lenM * 1.04 ? Math.round(needM - lenM) : null;
    // провис: запас кабеля (чем длиннее шнур относительно расстояния, тем сильнее висит)
    const spec = cableById(l.cable || "utp-cat5e");
    const stiff = spec?.style === "fiber" ? 0.5 : spec?.style === "twinax" ? 0.18 : spec?.style === "power" ? 0.85 : 1;
    const slack = Math.max(0.15, lenM / Math.max(needM, 0.5));
    const sag = taut ? 3 : Math.min(120, Math.max(8, (slack - 0.85) * 64)) * stiff;
    const { c } = cableCurve(A, B, sag);
    return { a: A, b: B, c, taut, needM, overM };
  };

  /** готовая геометрия всех кабелей (режимы Ф/К) */
  const linkGeom = new Map<string, ReturnType<typeof cableGeomOf>>();
  if (physMode) for (const l of links) linkGeom.set(l.id, cableGeomOf(l));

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
          {/* зоны площадок — под всем остальным (режим «К») */}
          {canvasMode === "geo" && sites.map((site) => {
            const g = siteGeom(site);
            const members = visibleNodes.filter((n) => n.site === site.id);
            const parent = sites.find((s) => s.id === site.parent);
            const sel = selSite === site.id;
            return (
              <g key={site.id} className={`site-zone kind-${site.kind} ${sel ? "selected" : ""}`}>
                <rect x={g.x} y={g.y} width={g.w} height={g.h} className="site-rect" />
                <rect x={g.x} y={g.y} width={g.w} height={30} className="site-head" />
                <g className="site-head-grab"
                  onPointerDown={(e) => onPointerDownSite(e, site)}
                  onClick={(e) => { e.stopPropagation(); setSelSite(site.id); selectNode(null); }}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSelSite(site.id); openContextMenu(e.clientX, e.clientY, "site", site.id); }}
                  style={{ cursor: "grab" }}
                >
                  <rect x={g.x} y={g.y} width={g.w} height={30} fill="transparent" />
                  <text x={g.x + 12} y={g.y + 20} className="site-title">{site.name}</text>
                  <text x={g.x + g.w - 12} y={g.y + 20} textAnchor="end" className="site-kind">{siteKindLabel(site.kind)}{members.length ? ` · ${members.length}` : ""}</text>
                  {site.address && <text x={g.x + 12} y={g.y + 44} className="site-addr">{site.address}</text>}
                  {parent && (
                    <text x={g.x + g.w - 12} y={g.y + 44} textAnchor="end" className="site-addr">↑ {parent.name}</text>
                  )}
                </g>
                {!members.length && (
                  <text x={g.x + g.w / 2} y={g.y + g.h / 2 + 4} textAnchor="middle" className="site-empty">
                    пусто — правый клик по устройству → «Разместить на площадке»
                  </text>
                )}
              </g>
            );
          })}

          {/* магистрали между площадками (режим «К») */}
          {canvasMode === "geo" && (() => {
            const groups = new Map<string, { a: SiteCfg; b: SiteCfg; links: TopoLinkView[] }>();
            for (const l of links) {
              const na = nodes.find((n) => n.id === l.fromNode), nb = nodes.find((n) => n.id === l.toNode);
              if (!na || !nb || na.guestOf || nb.guestOf) continue;
              const sa = sites.find((s) => s.id === na.site), sb = sites.find((s) => s.id === nb.site);
              if (!sa || !sb || sa.id === sb.id) continue;
              const key = sa.id < sb.id ? `${sa.id}|${sb.id}` : `${sb.id}|${sa.id}`;
              const e0 = groups.get(key);
              if (e0) e0.links.push(l);
              else groups.set(key, { a: sa, b: sb, links: [l] });
            }
            const rectEdgePoint = (r: { x: number; y: number; w: number; h: number }, towards: Pt): Pt => {
              const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
              const dx = towards.x - cx, dy = towards.y - cy;
              if (!dx && !dy) return { x: cx, y: cy };
              let t = Infinity;
              if (dx > 0) t = Math.min(t, (r.x + r.w - cx) / dx); else if (dx < 0) t = Math.min(t, (r.x - cx) / dx);
              if (dy > 0) t = Math.min(t, (r.y + r.h - cy) / dy); else if (dy < 0) t = Math.min(t, (r.y - cy) / dy);
              return { x: cx + dx * t, y: cy + dy * t };
            };
            return [...groups.values()].map(({ a, b, links: bls }) => {
              const ga = siteGeom(a), gb = siteGeom(b);
              const ca = { x: ga.x + ga.w / 2, y: ga.y + ga.h / 2 };
              const cb = { x: gb.x + gb.w / 2, y: gb.y + gb.h / 2 };
              const p1 = rectEdgePoint(ga, cb), p2 = rectEdgePoint(gb, ca);
              const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
              const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
              const nx = -(cb.y - ca.y) / (dist || 1), ny = (cb.x - ca.x) / (dist || 1);
              const bow = Math.min(52, dist * 0.09);
              const c = { x: mx + nx * bow, y: my + ny * bow };
              const up = bls.some((l) => l.up);
              const best = Math.max(...bls.map((l) => l.speedMbps || 0));
              const fib = bls.some((l) => cableById(l.cable || "")?.style === "fiber");
              const selB = bls.some((l) => selectedLinkId === l.id);
              const traffic = bls.reduce((s, l) => s + (trafficByLink.get(l.id) || 0), 0);
              const km = Math.round(dist / PX_PER_M);
              const lenTxt = km >= 1000 ? `${(km / 1000).toFixed(1)} км` : `${km} м`;
              return (
                <g key={`bb-${a.id}-${b.id}`}>
                  <path
                    d={`M${p1.x},${p1.y} Q${c.x},${c.y} ${p2.x},${p2.y}`}
                    className={`backbone ${up ? "up" : "down"} ${selB ? "selected" : ""}`}
                    style={{ cursor: "pointer" }}
                    onClick={(e) => { e.stopPropagation(); selectLink(bls[0].id); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); selectLink(bls[0].id); openContextMenu(e.clientX, e.clientY, "link", bls[0].id); }}
                  />
                  <path d={`M${p1.x},${p1.y} Q${c.x},${c.y} ${p2.x},${p2.y}`} strokeWidth={16} fill="none" stroke="transparent"
                    style={{ cursor: "pointer" }}
                    onClick={(e) => { e.stopPropagation(); selectLink(bls[0].id); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); selectLink(bls[0].id); openContextMenu(e.clientX, e.clientY, "link", bls[0].id); }}
                  />
                  <circle cx={p1.x} cy={p1.y} r={3.2} className={`bb-dot ${up ? "up" : "down"}`} />
                  <circle cx={p2.x} cy={p2.y} r={3.2} className={`bb-dot ${up ? "up" : "down"}`} />
                  <text x={c.x} y={c.y - 7} textAnchor="middle" className="bb-label">
                    {a.name} ⇄ {b.name}
                  </text>
                  <text x={c.x} y={c.y + 11} textAnchor="middle" className="bb-sub">
                    {bls.length}× {fib ? "оптика" : "медь"}{best ? ` · ${best >= 1000 ? `${best / 1000}G` : `${best}M`}` : ""} · {lenTxt}{traffic ? ` · ${traffic} кадр/3с` : ""}
                  </text>
                </g>
              );
            });
          })()}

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
            const geo = physMode ? linkGeom.get(l.id) : undefined;
            // гео-режим: межплощадочная магистраль уже нарисована выше на уровне зон
            if (canvasMode === "geo" && !isAir) {
              const na = nodes.find((n) => n.id === l.fromNode), nb = nodes.find((n) => n.id === l.toNode);
              const sa = sites.find((s) => s.id === na?.site), sb = sites.find((s) => s.id === nb?.site);
              if (sa && sb && sa.id !== sb.id) return null;
            }
            const mid = geo ? bezierAt(geo.a, geo.c, geo.b, 0.5) : { x: (ep.x1 + ep.x2) / 2, y: (ep.y1 + ep.y2) / 2 };
            const labelY = mid.y - 7;
            return (
              <g key={l.id}>
                {geo && !isAir ? (
                  <>
                    <path
                      d={`M${geo.a.x},${geo.a.y} Q${geo.c.x},${geo.c.y} ${geo.b.x},${geo.b.y}`}
                      fill="none"
                      stroke={geo.taut && !sel && !onPath && canvasMode !== "traffic" ? "#DC8471" : stroke}
                      strokeWidth={width}
                      strokeDasharray={dash}
                      strokeLinecap="round"
                      className="link-line"
                      style={{ cursor: "pointer" }}
                      onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                      onContextMenu={(e) => linkContext(e, l)}
                    />
                    <path d={`M${geo.a.x},${geo.a.y} Q${geo.c.x},${geo.c.y} ${geo.b.x},${geo.b.y}`} strokeWidth={14} fill="none" stroke="transparent"
                      style={{ cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                      onContextMenu={(e) => linkContext(e, l)} />
                    {/* вилки кабелей в корпусах */}
                    {([geo.a, geo.b] as Pt[]).map((pt, idx) => {
                      const ang = Math.atan2(geo.c.y - pt.y, geo.c.x - pt.x) * 180 / Math.PI;
                      const oper = idx === 0 ? l.aOper : l.bOper;
                      return (
                        <g key={idx} style={{ pointerEvents: "none" }} transform={`translate(${pt.x},${pt.y}) rotate(${ang})`}>
                          <rect x={-5.2} y={-2.6} width={7.4} height={5.2} rx={1.1}
                            className={`plug ${oper && l.up ? "up" : "down"}`} />
                          <circle cx={-6.4} cy={0} r={1.3} className={`plug-pin ${oper && l.up ? "up" : "down"}`} />
                        </g>
                      );
                    })}
                  </>
                ) : (
                  <>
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
                  </>
                )}
                {!isAir && (!geo || !geo.taut) && (
                  <>
                    <rect className={`link-port ${l.aOper ? "up" : "down"}`} x={(geo ? geo.a.x : ep.x1) - 3.5} y={(geo ? geo.a.y : ep.y1) - 3.5} width={7} height={7} />
                    <rect className={`link-port ${l.bOper ? "up" : "down"}`} x={(geo ? geo.b.x : ep.x2) - 3.5} y={(geo ? geo.b.y : ep.y2) - 3.5} width={7} height={7} />
                  </>
                )}
                {isAir && (() => {
                  // радио-глиф в середине воздух-линка + SSID
                  const mx = (ep.x1 + ep.x2) / 2, my = (ep.y1 + ep.y2) / 2;
                  return (
                    <g style={{ pointerEvents: "none" }}>
                      <circle cx={mx} cy={my} r={5.5} className="air-glyph" />
                      <path d={`M${mx - 3.6},${my + 1.4} a5.2 5.2 0 0 1 7.2 0`} stroke="#A7BDCF" strokeWidth="1.1" fill="none" transform={`rotate(180 ${mx} ${my + 1.4})`} />
                      <circle cx={mx} cy={my + 2.4} r={1.15} fill="#A7BDCF" />
                    </g>
                  );
                })()}
                {!isConsole && (
                  <text x={mid.x} y={labelY} textAnchor="middle" className={`link-label ${geo?.taut ? "taut" : ""}`}>
                    {isAir
                      ? (canvasMode === "traffic" ? (traffic > 0 ? `${traffic} кадр/3с` : "wi-fi") : "wi-fi")
                      : geo?.taut
                        ? `⚠ натянут: нужно ${geo.needM} м, проложено ${l.length} м`
                        : canvasMode === "xray"
                          ? `${linkEndLabel(l.fromNode, l.fromPort)} ⇄ ${linkEndLabel(l.toNode, l.toPort)}`
                          : canvasMode === "traffic"
                            ? (traffic > 0 ? `${traffic} кадр/3с` : "")
                            : `${cableShort(l.cable || "utp-cat5e")} · ${l.length} м${l.speedMbps ? ` · ${l.speedMbps >= 1000 ? `${l.speedMbps / 1000}G` : `${l.speedMbps}M`}` : ""}`}
                  </text>
                )}
                {isConsole && (
                  <text x={mid.x} y={labelY} textAnchor="middle" className="link-label console">
                    console → {spec ? `${l.length} м` : ""}
                  </text>
                )}
              </g>
            );
          })}

          {/* анимация пакетов */}
          {(settings.anims ? anims : []).map((a) => {
            const l = links.find((x) => x.id === a.linkId);
            if (!l) return null;
            const raw = (nowV - a.t0) / Math.max(1, a.dur);
            if (raw < 0 || raw > 1.2) return null;
            const t = Math.min(1, raw);
            const g = physMode ? linkGeom.get(a.linkId) : undefined;
            let p: Pt;
            if (g) {
              // по кривой кабеля (в физическом режиме пакет идёт по проводу)
              p = bezierAt(g.a, g.c, g.b, a.dir === 1 ? t : 1 - t);
            } else {
              const ep = linkEndpoints(visibleNodes, l);
              if (!ep) return null;
              p = a.dir === 1
                ? { x: ep.x1 + (ep.x2 - ep.x1) * t, y: ep.y1 + (ep.y2 - ep.y1) * t }
                : { x: ep.x2 + (ep.x1 - ep.x2) * t, y: ep.y2 + (ep.y1 - ep.y2) * t };
            }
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
            const p = renderPos(n);
            const sel = selectedNodeId === n.id;
            const linkCandidate = linkMode && linkFrom === n.id;
            const allUp = n.ports.every((pt) => !pt.connected || pt.operUp);
            const statusColor = !n.powered ? "#867A61" : allUp ? "#96C294" : "#DBA84E";
            const isBare = n.osState !== undefined && n.osState !== "ready";
            const noSite = canvasMode === "geo" && !n.site;
            const hopIdx = canvasMode === "routes" && pathResult?.complete
              ? pathResult.hops.findIndex((h) => h.node === n.id)
              : -1;
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                className={`node ${sel ? "selected" : ""} ${linkCandidate ? "link-from" : ""} ${!n.powered ? "unpowered" : ""} ${noSite ? "no-site" : ""}`}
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
          <button className={`hud-mode ${canvasMode === "logic" ? "active" : ""}`} onClick={() => setCanvasMode("logic")} title="Логика: устройства и соединения (1)">Л</button>
          <button className={`hud-mode ${canvasMode === "phys" ? "active" : ""}`} onClick={() => setCanvasMode("phys")} title="Физика: кабели от портов, провис и натяжение (2)">Ф</button>
          <button className={`hud-mode ${canvasMode === "geo" ? "active" : ""}`} onClick={() => setCanvasMode("geo")} title="Карта сети: площадки — провайдер → ЦОД → узлы → города → дома (3)">К</button>
          <button className={`hud-mode ${canvasMode === "xray" ? "active" : ""}`} onClick={() => setCanvasMode("xray")} title="Рентген: VLAN, IP, OSPF-соседи (4)">Р</button>
          <button className={`hud-mode ${canvasMode === "routes" ? "active" : ""}`} onClick={() => setCanvasMode("routes")} title="Маршруты: путь L3 к адресу (5)">М</button>
          <button className={`hud-mode ${canvasMode === "traffic" ? "active" : ""}`} onClick={() => setCanvasMode("traffic")} title="Трафик: загрузка каналов (6)">Т</button>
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
      {/* панель карты сети: иерархия площадок (режим «К») */}
      {canvasMode === "geo" && (
        <div className={`geo-panel ${geoPanelCollapsed ? "collapsed" : ""}`}>
          <div className="geo-panel-head">
            <span className="microlabel">Карта сети</span>
            {!geoPanelCollapsed && <span className="geo-count">{sites.length} площадок · {visibleNodes.length} устройств</span>}
            <button className="geo-collapse" onClick={() => setGeoPanelCollapsed((x) => !x)} title={geoPanelCollapsed ? "Развернуть панель" : "Свернуть панель"}>{geoPanelCollapsed ? "▸" : "◂"}</button>
          </div>
          {!geoPanelCollapsed && (<>
          <div className="geo-tree">
            {SITE_KINDS.map((k) => {
              const arr = sites.filter((s) => s.kind === k.kind);
              if (!arr.length) return null;
              return (
                <div key={k.kind} className="geo-level">
                  <div className="geo-level-label">{k.label}</div>
                  {arr.map((s) => {
                    const members = visibleNodes.filter((n) => n.site === s.id);
                    const parent = sites.find((x) => x.id === s.parent);
                    return (
                      <button
                        key={s.id}
                        className={`geo-site ${selSite === s.id ? "sel" : ""}`}
                        onClick={() => setSelSite(s.id)}
                        onDoubleClick={() => {
                          const g = siteGeom(s);
                          setView((v) => ({ ...v, x: 160 - (g.x + g.w / 2) * v.k, y: 120 - (g.y + g.h / 2) * v.k }));
                        }}
                        onContextMenu={(e) => { e.preventDefault(); setSelSite(s.id); openContextMenu(e.clientX, e.clientY, "site", s.id); }}
                        title={`${k.hint}${parent ? `\nвходит в: ${parent.name}` : ""}\nдвойной клик — приблизить`}
                      >
                        <span className="geo-site-name">{s.name}</span>
                        <span className="geo-site-meta">{members.length ? `${members.length} устр.` : "пусто"}{parent ? ` · ↑ ${parent.name}` : ""}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {!sites.length && (
              <div className="geo-empty">
                Площадок пока нет. Правый клик по канвасу → «Добавить площадку».
                Схема: провайдер → дата-центр → узлы агрегации → города → дома → квартиры.
              </div>
            )}
          </div>
          <div className="geo-panel-actions">
            <button className="btn tiny ghost" onClick={() => siteAutoLayout()} title="Расставить площадки по уровням иерархии">Автораскладка</button>
            <button className="btn tiny ghost" onClick={fit}>Вписать</button>
          </div>
          </>)}
        </div>
      )}

      {/* легенда физического режима */}
      {canvasMode === "phys" && (
        <div className="phys-legend">
          <span className="microlabel">Физика каналов</span>
          <div className="phys-legend-row"><span className="lg-sag" /> запас кабеля — провис</div>
          <div className="phys-legend-row"><span className="lg-taut" /> натянут — не хватает длины</div>
          <div className="phys-legend-note">
            Масштаб 12 px = 1 м. Переносите устройства — провода тянутся, провис меняется.
            Правый клик по кабелю → «Переложить по факту».
          </div>
        </div>
      )}

      <div className="canvas-hint">
        колесо — масштаб · перетаскивание фона — панорама · правый клик — меню · двойной клик — панель устройства · F — вписать · 1–6 — режимы
      </div>
    </div>
  );
}

/* ключ для однократного автозума при первой загрузке топологии */
function bootedFitKey(nodes: TopoNodeView[]): string {
  return nodes.length ? nodes.map((n) => n.id).join(",") : "";
}
