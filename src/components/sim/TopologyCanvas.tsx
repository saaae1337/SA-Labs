/* SA Labs — редактор топологии v4: SVG-канвас в стиле чертежа.
   Режимы: Л — логика, Ф — физика (кабели от портов, провис, натяжение),
   К — карта сети (площадки: провайдер→ЦОД→узлы→города→дома→квартиры),
   Р — рентген, М — маршруты, Т — трафик.
   Правый клик — меню, двойной клик — панель, прокладка кабеля через выбор порта. */
"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSim, sendRaw, LinkStat } from "@/lib/store";
import { deviceIcon, ConnectorGlyph, CableGlyph } from "./icons";
import { TopoNodeView, TopoLinkView, SiteCfg, siteKindLabel, siteKindLevel, SITE_KINDS } from "@/lib/sim/core";
import { CABLES, CABLE_CATEGORIES, cableById, cableShort, checkConnector, CONNECTOR_LABEL } from "@/lib/sim/hardware";
import { dodgeTop } from "@/lib/sim/winlayout";

const NODE_W = 96, NODE_H = 92;
const PX_PER_M = 12;              // масштаб канваса: 12 px = 1 м (как в lengthFromCanvas)

interface View { x: number; y: number; k: number }

function linkEndpoints(nodes: TopoNodeView[], link: TopoLinkView, posOf?: (n: TopoNodeView) => Pt): { x1: number; y1: number; x2: number; y2: number } | null {
  const a = nodes.find((n) => n.id === link.fromNode);
  const b = nodes.find((n) => n.id === link.toNode);
  if (!a || !b) return null;
  if (a.guestOf || b.guestOf) return null;
  const pa = posOf ? posOf(a) : a.position;
  const pb = posOf ? posOf(b) : b.position;
  return { x1: pa.x + NODE_W / 2, y1: pa.y + NODE_H / 2 - 8, x2: pb.x + NODE_W / 2, y2: pb.y + NODE_H / 2 - 8 };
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
  arp: "#DD7A1C",
  dhcp: "#2E7DD1",
  dns: "#8430CE",
  http: "#148A50",
  tcp: "#2E7DD1",
  "icmp-echo": "#DD7A1C",
  "icmp-reply": "#148A50",
  "icmp-err": "#E2453C",
  drop: "#E2453C",
  stp: "#565D6D",
  lldp: "#7A8499",
  ospf: "#53C7AE",
  ospf3: "#0FA98A",
  "icmp6-echo": "#4DA3FF",
  "icmp6-reply": "#7CE2A7",
  ndp: "#B07AD6",
};

/* форма и буква пакета: чтобы из зала было видно, ЧТО идёт по сети,
   а не просто «квадратик бежит» */
const PKT_SHAPES: Record<string, { shape: "diamond" | "circle" | "square" | "tri" | "cross"; ch: string; title: string }> = {
  arp: { shape: "diamond", ch: "A", title: "ARP-запрос/ответ" },
  dhcp: { shape: "circle", ch: "D", title: "DHCP (DORA)" },
  dns: { shape: "circle", ch: "N", title: "DNS-запрос/ответ" },
  tcp: { shape: "square", ch: "T", title: "TCP (SYN/ACK/FIN)" },
  http: { shape: "square", ch: "H", title: "HTTP-запрос/ответ" },
  "icmp-echo": { shape: "tri", ch: "E", title: "ICMP echo request (ping)" },
  ospf: { shape: "diamond", ch: "O", title: "OSPF (hello/LSA)" },
  ospf3: { shape: "diamond", ch: "V", title: "OSPFv3 (IPv6 hello/LSA)" },
  "icmp6-echo": { shape: "tri", ch: "6", title: "ICMPv6 echo request (ping6)" },
  "icmp6-reply": { shape: "tri", ch: "6", title: "ICMPv6 echo reply" },
  ndp: { shape: "diamond", ch: "D", title: "NDP: neighbor solicitation / advertisement" },
  "icmp-reply": { shape: "tri", ch: "R", title: "ICMP echo reply (ответ на ping)" },
  "icmp-err": { shape: "cross", ch: "!", title: "ICMP unreachable / time-exceeded" },
  drop: { shape: "cross", ch: "✕", title: "Кадр отброшен (линк/VLAN/ACL/порт down)" },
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
  const pingMode = useSim((s) => s.pingMode);
  const runPingNodes = useSim((s) => s.runPingNodes);
  const cancelPingMode = useSim((s) => s.cancelPingMode);
  const nodeFx = useSim((s) => s.nodeFx);
  const pingResult = useSim((s) => s.pingResult);
  const linkStats = useSim((s) => s.linkStats);
  const pathAt = useSim((s) => s.pathAt);
  const lab = useSim((s) => s.lab);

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

  /* панели режимов не должны прятаться за окнами: при входе в режим
     считается отступ сверху, обходящий открытые окна устройств/терминалов */
  const [panelTops, setPanelTops] = useState<{ path: number; traffic: number; geo: number; legend: number }>({
    path: 86, traffic: 52, geo: 12, legend: 12,
  });
  useEffect(() => {
    const wrap = svgRef.current?.parentElement?.getBoundingClientRect();
    const W = wrap?.width ?? 900, H = wrap?.height ?? 600;
    const canvasLeft = wrap?.left ?? 260;
    setPanelTops({
      path: dodgeTop(86, canvasLeft, canvasLeft + 364, 300, H - 220),
      traffic: dodgeTop(52, canvasLeft + W - 350, canvasLeft + W, 280, H - 200),
      geo: dodgeTop(12, canvasLeft + 48, canvasLeft + 330, 420, H - 160),
      legend: dodgeTop(12, canvasLeft + 48, canvasLeft + 300, 240, H - 140),
    });
  }, [canvasMode]);

  /* гости Proxmox не рисуются на канвасе */
  const visibleNodes = nodes.filter((n) => !n.guestOf);

  /* позиция узла с учётом локального перетаскивания */
  const posOfNode = useCallback((id: string): Pt => {
    const n = visibleNodes.find((x) => x.id === id);
    const p = (n && (positions[n.id] || n.position)) || { x: 0, y: 0 };
    return p;
  }, [visibleNodes, positions]);

  /* геометрия площадки: размер зоны по числу участников.
     Сетка 3 колонки × N рядов, слоты 122×124 — ровно те же константы,
     что и в tidyCityLab() (раскладка городской лабы), чтобы устройства
     вставали в слоты, а зоны не давили друг на друга. */
  const siteGeom = useCallback((site: SiteCfg): { x: number; y: number; w: number; h: number } => {
    const members = visibleNodes.filter((n) => n.site === site.id);
    const cols = Math.min(3, Math.max(1, members.length));
    const rows = Math.max(1, Math.ceil(members.length / cols));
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
    /* тикаем только когда есть что анимировать: пакеты, режим маршрутов
       или активное взаимодействие. На статичной топологии рендеров нет —
       раньше цикл гонял 20 перерисовок/с всегда */
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last <= 50) return;
      last = t;
      const st = useSim.getState();
      const busy =
        (st.settings.anims && (st.anims.length > 0 || st.nodeFx.length > 0)) ||
        st.canvasMode === "routes" || st.canvasMode === "traffic" ||
        !!dragRef.current || !!siteDragRef.current || !!panRef.current;
      if (busy) setTick((x) => x + 1);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toWorld = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - view.x) / view.k, y: (clientY - rect.top - view.y) / view.k };
  }, [view]);

  /* зум колесом: нативный non-passive слушатель — React вешает onWheel пассивно,
     и e.preventDefault() в нём вызывает console-ошибку.
     Над панелями поверх канваса (маршруты/карта/легенда) колесо отдаём скроллу. */
  const onWheel = useCallback((e: WheelEvent) => {
    const target = e.target as Element | null;
    if (target?.closest?.(".path-panel,.geo-panel,.phys-legend,.canvas-legend,.mode-hud,.link-banner,.port-pick")) return;
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    setView((v) => {
      const k = Math.min(2.6, Math.max(0.3, v.k * factor));
      return {
        k,
        x: mx - ((mx - v.x) / v.k) * k,
        y: my - ((my - v.y) / v.k) * k,
      };
    });
  }, []);

  useEffect(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return;
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onWheel]);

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

  /* свежее замыкание fit для эффектов (иначе эффекты видят старый список узлов) */
  const fitRef = useRef<() => void>(() => {});
  useEffect(() => { fitRef.current = fit; });

  /* автозум: один раз, когда топология впервые появилась (или сменилась лаба).
     Не сбрасывает вью пользователя при каждом добавлении узла. */
  const didFitRef = useRef("");
  useEffect(() => {
    if (!visibleNodes.length) return;
    const key = visibleNodes.length ? "has-nodes" : "";
    if (didFitRef.current === key) return;
    didFitRef.current = key;
    const t1 = setTimeout(() => fitRef.current(), 60);
    const t2 = setTimeout(() => fitRef.current(), 400);
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNodes.length > 0]);

  /* смена лаборатории — вписать её целиком (карта города не влезает в прошлый масштаб) */
  const labMetaId = useSim((s) => s.lab?.meta.id);
  const lastLabFitRef = useRef(labMetaId);
  useEffect(() => {
    if (!labMetaId || lastLabFitRef.current === labMetaId) return;
    lastLabFitRef.current = labMetaId;
    const t1 = setTimeout(() => fitRef.current(), 250);
    const t2 = setTimeout(() => fitRef.current(), 1100);
    const t3 = setTimeout(() => fitRef.current(), 2400);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labMetaId]);

  // при входе в режим карты — вписать площадки целиком
  useEffect(() => {
    if (canvasMode === "geo") {
      const t = setTimeout(fit, 80);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasMode]);

  // F — вписать топологию (если курсор не в поле ввода); 1..6 обрабатывает Simulator
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.classList?.contains("xterm-helper-textarea")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "f") { e.preventDefault(); fit(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleNodes, positions]);

  const onPointerDownDevice = (e: React.PointerEvent, n: TopoNodeView) => {
    e.stopPropagation();
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* указатель уже неактивен */ }
    const w = toWorld(e.clientX, e.clientY);
    const p = positions[n.id] || n.position;
    dragRef.current = { id: n.id, dx: w.x - p.x, dy: w.y - p.y };
  };

  const onPointerDownSite = (e: React.PointerEvent, site: SiteCfg) => {
    e.stopPropagation();
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* указатель уже неактивен */ }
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
      // фикс краша: setView выполняется отложенно, а panRef.current к тому моменту
      // может быть уже обнулён в onPointerUp — захватываем значения в локальные константы
      const pan = panRef.current;
      const dx = e.clientX - pan.x;
      const dy = e.clientY - pan.y;
      setView((v) => ({ ...v, x: pan.vx + dx, y: pan.vy + dy }));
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

  /* утилизация линка из движка (окно 5 с): кадр/с, Мбит/с, доля полосы */
  const statOf = (linkId: string): LinkStat => linkStats[linkId] || { fps: 0, mbps: 0, util: 0 };
  const fmtMbps = (m: number): string =>
    m >= 1000 ? `${(m / 1000).toFixed(1)} Гбит/с`
    : m >= 10 ? `${Math.round(m)} Мбит/с`
    : m >= 1 ? `${m.toFixed(1)} Мбит/с`
    : `${Math.round(m * 1000)} кбит/с`;

  const linkEndLabel = (nodeId: string, portName: string): string => {
    const n = nodes.find((x) => x.id === nodeId);
    const p = n?.ports.find((x) => x.name === portName);
    if (!p) return "—";
    if (p.mode === "routed" && p.ip) return `${p.ip}/${p.prefix ?? 24}`;
    if (p.mode === "trunk") return `trunk ${p.allowedVlans?.length ? p.allowedVlans.join(",") : "all"}`;
    if (p.mode === "access") return `V${p.vlan ?? 1}`;
    return "—";
  };

  /* ---------- данные «Рентгена»: что устройство знает о сети ----------
     VLAN-домены (цвет = широковещательный домен), корневой мост STP,
     заблокированные порты и OSPF-соседства — то, что не видно в «Логике». */
  const XRAY_VLAN_PALETTE = ["#0B7D67", "#2E7DD1", "#DD7A1C", "#8430CE", "#B0692B", "#148A50", "#4B5BAB", "#C2483F"];
  const xrayData = (() => {
    if (canvasMode !== "xray") return null;
    const vlanSet = new Set<number>();
    for (const n of visibleNodes) for (const p of n.ports) if (p.mode === "access" && p.vlan) vlanSet.add(p.vlan);
    const vlanColor = new Map<number, string>();
    [...vlanSet].sort((x, y) => x - y).forEach((v, i) => vlanColor.set(v, XRAY_VLAN_PALETTE[i % XRAY_VLAN_PALETTE.length]));
    // основной VLAN узла = VLAN access-портов (доминирующий)
    const nodeVlan = new Map<string, number>();
    for (const n of visibleNodes) {
      const cnt = new Map<number, number>();
      for (const p of n.ports) if (p.mode === "access" && p.vlan) cnt.set(p.vlan, (cnt.get(p.vlan) || 0) + 1);
      const top = [...cnt.entries()].sort((x, y) => y[1] - x[1])[0];
      if (top) nodeVlan.set(n.id, top[0]);
    }
    // корневой мост STP: коммутатор без единого root-порта (все — designated/disabled)
    let rootId: string | null = null;
    for (const n of visibleNodes) {
      if (n.type !== "switch-l2" && n.type !== "switch-l3") continue;
      const stpPorts = n.ports.filter((p) => p.stpRole && p.stpRole !== "disabled" && (p.operUp || p.stpState === "forwarding"));
      if (!stpPorts.length) continue;
      if (!stpPorts.some((p) => p.stpRole === "root")) { rootId = n.id; break; }
    }
    return { vlanColor, nodeVlan, rootId };
  })();

  /** суффикс подписи линка в рентгене: VLAN-домен, блокировка STP, OSPF-соседство */
  const xrayLinkSuffix = (l: TopoLinkView): string => {
    if (!xrayData) return "";
    const pa = nodes.find((n) => n.id === l.fromNode)?.ports.find((x) => x.name === l.fromPort);
    const pb = nodes.find((n) => n.id === l.toNode)?.ports.find((x) => x.name === l.toPort);
    const blocked = [pa, pb].some((p) => p?.stpRole === "alternate" || p?.stpState === "blocking");
    const na = nodes.find((n) => n.id === l.fromNode), nb = nodes.find((n) => n.id === l.toNode);
    const ospf = !!(na?.ospf && nb?.ospf);
    const sameAccess = pa?.mode === "access" && pb?.mode === "access" && pa.vlan != null && pa.vlan === pb.vlan;
    const parts: string[] = [];
    if (sameAccess) parts.push(`VLAN ${pa!.vlan}`);
    if (ospf) parts.push("OSPF");
    if (blocked) parts.push("⛔ STP");
    return parts.length ? ` · ${parts.join(" · ")}` : "";
  };

  /* ---------- магистрали между площадками (режим «Карта») ----------
     Считается один раз на рендер: и отрисовка, и анимация пакетов используют
      ОДНИ И ТЕ ЖЕ кривые — иначе кадры летят мимо нарисованной магистрали. */
  const backboneData = (() => {
    if (canvasMode !== "geo") return { groups: [], curveByLink: new Map<string, { p1: Pt; c: Pt; p2: Pt; flip: boolean }>() };
    const groups = new Map<string, { key: string; a: SiteCfg; b: SiteCfg; links: TopoLinkView[] }>();
    for (const l of links) {
      const na = nodes.find((n) => n.id === l.fromNode), nb = nodes.find((n) => n.id === l.toNode);
      if (!na || !nb || na.guestOf || nb.guestOf) continue;
      const sa = sites.find((s) => s.id === na.site), sb = sites.find((s) => s.id === nb.site);
      if (!sa || !sb || sa.id === sb.id) continue;
      const key = sa.id < sb.id ? `${sa.id}|${sb.id}` : `${sb.id}|${sa.id}`;
      const e0 = groups.get(key);
      if (e0) e0.links.push(l);
      else groups.set(key, { key, a: sa, b: sb, links: [l] });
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
    const curveByLink = new Map<string, { p1: Pt; c: Pt; p2: Pt; flip: boolean }>();
    const out: { key: string; a: SiteCfg; b: SiteCfg; links: TopoLinkView[]; p1: Pt; p2: Pt; c: Pt }[] = [];
    for (const g of groups.values()) {
      const ga = siteGeom(g.a), gb = siteGeom(g.b);
      const ca = { x: ga.x + ga.w / 2, y: ga.y + ga.h / 2 };
      const cb = { x: gb.x + gb.w / 2, y: gb.y + gb.h / 2 };
      const p1 = rectEdgePoint(ga, cb), p2 = rectEdgePoint(gb, ca);
      const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
      const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
      const nx = -(cb.y - ca.y) / (dist || 1), ny = (cb.x - ca.x) / (dist || 1);
      const bow = Math.min(52, dist * 0.09);
      const c = { x: mx + nx * bow, y: my + ny * bow };
      for (const l of g.links) {
        const fromSite = nodes.find((n) => n.id === l.fromNode)?.site;
        curveByLink.set(l.id, { p1, p2, c, flip: fromSite !== g.a.id });
      }
      out.push({ key: g.key, a: g.a, b: g.b, links: g.links, p1, p2, c });
    }
    return { groups: out, curveByLink };
  })();

  /* активный ping-инструмент: подсветка линков, по которым сейчас идут кадры
     (echo/reply/ARP) — путь виден даже без режима «Маршруты» */
  const pingActive = !!pingResult && (pingResult.running || (pingResult.finishedAt ?? 0) > performance.now() - 5000);
  const pingGlowLinks = (() => {
    const set = new Set<string>();
    if (!pingActive) return set;
    for (const a of anims) {
      if (nowV - a.t0 < 1800 && ["icmp-echo", "icmp-reply", "arp", "icmp-err"].includes(a.kind)) set.add(a.linkId);
    }
    return set;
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
  /* легенда: выбор пользователя переживает перезагрузку; на незнакомой большой топологии
     сворачиваем по умолчанию, чтобы панель не перекрывала устройства после автозума */
  const [legendOpen, setLegendOpenRaw] = useState<boolean>(() => {
    try { const v = localStorage.getItem("salabs-legend"); return v == null ? true : v === "1"; } catch { return true; }
  });
  const legendAutoRef = useRef(false);
  useEffect(() => {
    if (legendAutoRef.current || nodes.length <= 12) return;
    legendAutoRef.current = true;
    let saved: string | null = null;
    try { saved = localStorage.getItem("salabs-legend"); } catch { /* приватный режим */ }
    if (saved == null) setLegendOpenRaw(false);
  }, [nodes.length]);
  const setLegendOpen = (v: boolean) => {
    setLegendOpenRaw(v);
    try { localStorage.setItem("salabs-legend", v ? "1" : "0"); } catch { /* приватный режим */ }
  };

  /* ---------- физическая геометрия (режимы «Ф» и «К») ---------- */

  /* кабельная геометрия (провис, натяжение) используется режимом карты */
  const physMode = canvasMode === "geo";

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
    const ep = linkEndpoints(visibleNodes, l, renderPos);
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
    // режим «ping отсюда»: ЛКМ по цели запускает ping от выбранного источника
    if (pingMode) {
      if (n.id === pingMode.fromId) {
        useSim.getState().toast("Это устройство-источник — выберите цель", "info");
        return;
      }
      runPingNodes(pingMode.fromId, n.id);
      return;
    }
    // режим «Маршруты»: источник уже выбран → клик по цели строит путь L3 между ними
    if (canvasMode === "routes" && !linkMode) {
      const sel = selectedNodeId;
      if (sel && sel !== n.id) {
        const dstIp = n.ports.find((pt) => pt.ip)?.ip;
        if (dstIp) { buildPath(dstIp, sel); return; }
        useSim.getState().toast(`У ${n.hostname} нет IP-адреса — путь L3 не построить`, "warning");
        return;
      }
    }
    if (linkMode) {
      // открытие выбора порта в экранных координатах
      const rect = svgRef.current?.getBoundingClientRect();
      const p = positions[n.id] || n.position;
      if (rect) {
        const sx = rect.left + view.x + (p.x + NODE_W / 2) * view.k;
        const sy = rect.top + view.y + (p.y + NODE_H) * view.k;
        if (!linkFrom) {
          // первый конец кабеля
          linkPortPick(n.id, sx, sy);
          return;
        }
        if (linkFrom === n.id) {
          if (!linkFromPort) {
            // источник предвыбран («Кабель отсюда»), но порт ещё не выбран — выбираем порт
            linkPortPick(n.id, sx, sy);
          } else {
            selectNode(n.id);
          }
          return;
        }
        if (!linkFromPort) {
          // источник задан без порта — сначала нужен порт ИСТОЧНИКА, не приёмника
          useSim.getState().toast(`Сначала выберите порт источника — кликните подсвеченное устройство`, "info");
          return;
        }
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
    // в режиме ping ПКМ отменяет выбор источника, меню не открываем
    if (pingMode) { cancelPingMode(); return; }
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
    if (pingMode) { cancelPingMode(); return; }
    if ((e.target as Element).tagName !== "svg" && !(e.target as Element).classList?.contains("grid-rect")) return;
    openContextMenu(e.clientX, e.clientY, "canvas");
  };

  /* ---------- стили кабелей ---------- */

  const cableStyleOf = (l: TopoLinkView): { stroke: string; width: number; dash?: string } => {
    const spec = cableById(l.cable || "utp-cat5e");
    if (!l.up) return { stroke: "#D93025", width: 2, dash: "5 4" };
    if (l.air) return { stroke: "#2E7DD1", width: 1.8, dash: "3 5" };
    switch (spec?.style) {
      case "fiber": return { stroke: "#0B7D67", width: 2.4, dash: "10 3" };
      case "twinax": return { stroke: "#2E7DD1", width: 4 };
      case "console": return { stroke: "#8430CE", width: 1.4, dash: "2 3" };
      case "power": return { stroke: "#E2453C", width: 1.8, dash: "9 2 2 2" };
      default: return { stroke: "#565D6D", width: 2 };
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
    <div className="canvas-wrap">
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
            <circle cx="1.25" cy="1.25" r="1.25" fill="#C9D2E0" />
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

          {/* магистрали между площадками (режим «К») — те же кривые, по которым летят кадры */}
          {canvasMode === "geo" && backboneData.groups.map((g) => {
            const { a, b, links: bls, p1, p2, c } = g;
            const up = bls.some((l) => l.up);
            const best = Math.max(...bls.map((l) => l.speedMbps || 0));
            const fib = bls.some((l) => cableById(l.cable || "")?.style === "fiber");
            const selB = bls.some((l) => selectedLinkId === l.id);
            const onPathB = bls.some((l) => pathLinkIds.has(l.id));
            const glowB = bls.some((l) => pingGlowLinks.has(l.id));
            const fpsB = bls.reduce((s, l) => s + statOf(l.id).fps, 0);
            const mbpsB = bls.reduce((s, l) => s + statOf(l.id).mbps, 0);
            const km = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y) / PX_PER_M);
            const lenTxt = km >= 1000 ? `${(km / 1000).toFixed(1)} км` : `${km} м`;
            return (
              <g key={`bb-${g.key}`}>
                <path
                  d={`M${p1.x},${p1.y} Q${c.x},${c.y} ${p2.x},${p2.y}`}
                  className={`backbone ${up ? "up" : "down"} ${selB ? "selected" : ""}`}
                  stroke={glowB ? "#DD7A1C" : onPathB ? "#0B7D67" : selB ? "#0B7D67" : undefined}
                  strokeWidth={glowB ? 4.2 : onPathB || selB ? 3.4 : undefined}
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
                  {bls.length}× {fib ? "оптика" : "медь"}{best ? ` · ${best >= 1000 ? `${best / 1000}G` : `${best}M`}` : ""} · {lenTxt}
                  {fpsB > 0 ? ` · ${Math.round(fpsB)} к/с${mbpsB >= 0.05 ? ` · ${fmtMbps(mbpsB)}` : ""}` : ""}
                </text>
              </g>
            );
          })}

          {/* связи */}
          {links.map((l) => {
            const ep = linkEndpoints(visibleNodes, l, renderPos);
            if (!ep) return null;
            const sel = selectedLinkId === l.id;
            const onPath = pathLinkIds.has(l.id);
            const pingGlow = pingGlowLinks.has(l.id);
            const lst = statOf(l.id);
            const traffic = lst.fps;
            // цвет/толщина по РЕАЛЬНОЙ утилизации полосы (окно 5 с): как «load» на коммутаторе
            const util = lst.util;
            const trafficW = Math.min(6.5, 2 + util * 16);
            const trafficColor = util === 0 ? "#9AA0AC" : util < 0.1 ? "#2E7DD1" : util < 0.4 ? "#DD7A1C" : "#E2453C";
            const base = cableStyleOf(l);
            const stroke = pingGlow ? "#DD7A1C" : onPath ? "#0B7D67" : sel ? "#0B7D67" : canvasMode === "traffic" ? trafficColor : base.stroke;
            const width = pingGlow ? 3.8 : onPath ? 3.5 : canvasMode === "traffic" ? trafficW : sel ? 3 : base.width;
            const dash = pingGlow || onPath ? undefined : !l.up ? "5 4" : base.dash;
            const isConsole = l.cable === "console";
            const isAir = !!(l as any).air;
            const spec = cableById(l.cable || "utp-cat5e");
            // режим портов: trunk рисуем двумя параллельными линиями, access — бейджем VLAN
            const portA = nodes.find((n) => n.id === l.fromNode)?.ports.find((x) => x.name === l.fromPort);
            const portB = nodes.find((n) => n.id === l.toNode)?.ports.find((x) => x.name === l.toPort);
            const isTrunk = portA?.mode === "trunk" || portB?.mode === "trunk";
            const accessVlan = portA?.mode === "access" && portB?.mode === "access" && portA.vlan === portB.vlan ? `VLAN ${portA.vlan ?? 1}` : null;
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
                      stroke={geo.taut && !sel && !onPath && !pingGlow && canvasMode !== "traffic" ? "#E2453C" : stroke}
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
                    {(() => {
                      // trunk = два реальных кабеля параллельно; access — одна линия
                      const off = isTrunk ? 2.3 : 0;
                      const dx = ep.x2 - ep.x1, dy = ep.y2 - ep.y1;
                      const len = Math.hypot(dx, dy) || 1;
                      const ox = (-dy / len) * off, oy = (dx / len) * off;
                      const line = (o: number) => (
                        <line
                          x1={ep.x1 + ox * o} y1={ep.y1 + oy * o} x2={ep.x2 + ox * o} y2={ep.y2 + oy * o}
                          stroke={stroke}
                          strokeWidth={width}
                          strokeDasharray={dash}
                          strokeLinecap="square"
                          className={isAir ? "link-line link-air" : "link-line"}
                          style={{ cursor: "pointer" }}
                          onClick={(e) => { e.stopPropagation(); selectLink(l.id); }}
                          onContextMenu={(e) => linkContext(e, l)}
                        />
                      );
                      return (
                        <>
                          {off ? line(1) : line(0)}
                          {off ? line(-1) : null}
                        </>
                      );
                    })()}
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
                      <path d={`M${mx - 3.6},${my + 1.4} a5.2 5.2 0 0 1 7.2 0`} stroke="#2E7DD1" strokeWidth="1.1" fill="none" transform={`rotate(180 ${mx} ${my + 1.4})`} />
                      <circle cx={mx} cy={my + 2.4} r={1.15} fill="#2E7DD1" />
                    </g>
                  );
                })()}
                {!isConsole && (
                  <text x={mid.x} y={labelY} textAnchor="middle" className={`link-label ${geo?.taut ? "taut" : ""}`}>
                    {isAir
                      ? (canvasMode === "traffic"
                          ? (traffic > 0 ? `${Math.round(traffic)} к/с${lst.mbps >= 0.01 ? ` · ${fmtMbps(lst.mbps)}` : ""}` : "wi-fi")
                          : "wi-fi")
                      : geo?.taut
                        ? `⚠ натянут: нужно ${geo.needM} м, проложено ${l.length} м`
                        : canvasMode === "xray"
                          ? `${linkEndLabel(l.fromNode, l.fromPort)} ⇄ ${linkEndLabel(l.toNode, l.toPort)}${xrayLinkSuffix(l)}`
                          : canvasMode === "traffic"
                            ? (traffic > 0
                                ? `${Math.round(traffic)} к/с · ${fmtMbps(lst.mbps)} · ${(util * 100).toFixed(util < 0.1 ? 1 : 0)}%`
                                : "")
                            : `${cableShort(l.cable || "utp-cat5e")} · ${l.length} м${l.speedMbps ? ` · ${l.speedMbps >= 1000 ? `${l.speedMbps / 1000}G` : `${l.speedMbps}M`}` : ""}${isTrunk ? " · TRUNK" : accessVlan ? ` · ${accessVlan}` : ""}`}
                  </text>
                )}
                {isConsole && (
                  <text x={mid.x} y={labelY} textAnchor="middle" className="link-label console">
                    console → {spec ? `${l.length} м` : ""}
                  </text>
                )}
                {/* рентген: красный крест на конце с заблокированным STP-портом (резервный линк) */}
                {canvasMode === "xray" && [portA, portB].map((p, i) => {
                  if (!p || (p.stpRole !== "alternate" && p.stpState !== "blocking")) return null;
                  const pt = i === 0 ? { x: ep.x1, y: ep.y1 } : { x: ep.x2, y: ep.y2 };
                  return (
                    <g key={`stpx-${i}`} style={{ pointerEvents: "none" }} stroke="#E2453C" strokeWidth={1.8} strokeLinecap="round">
                      <line x1={pt.x - 4.5} y1={pt.y - 4.5} x2={pt.x + 4.5} y2={pt.y + 4.5} />
                      <line x1={pt.x - 4.5} y1={pt.y + 4.5} x2={pt.x + 4.5} y2={pt.y - 4.5} />
                      <title>Порт заблокирован STP — линк резервный, трафик не ходит</title>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* анимация пакетов: цвет = протокол, форма/буква = тип кадра,
              крест — кадр отброшен (доезжает до ~45% линка и гаснет).
              Геометрия совпадает с нарисованной линией: на «Карте» межплощадочные
              кадры летят по дуге магистрали, внутри площадки — по проводу с провисом. */}
          {(settings.anims ? anims : []).map((a) => {
            const l = links.find((x) => x.id === a.linkId);
            if (!l) return null;
            const raw = (nowV - a.t0) / Math.max(1, a.dur);
            if (raw < 0 || raw > 1.2) return null;
            const isDrop = a.kind === "drop";
            const t = Math.min(1, raw) * (isDrop ? 0.45 : 1);
            const bb = canvasMode === "geo" ? backboneData.curveByLink.get(a.linkId) : undefined;
            const g = !bb && physMode ? linkGeom.get(a.linkId) : undefined;
            let p: Pt;
            if (bb) {
              // межплощадочный линк на карте: по дуге магистрали между зонами (той же, что нарисована)
              const q1 = bb.flip ? bb.p2 : bb.p1;
              const q2 = bb.flip ? bb.p1 : bb.p2;
              p = bezierAt(q1, bb.c, q2, a.dir === 1 ? t : 1 - t);
            } else if (g) {
              // по кривой кабеля (в физическом режиме пакет идёт по проводу)
              p = bezierAt(g.a, g.c, g.b, a.dir === 1 ? t : 1 - t);
            } else {
              const ep = linkEndpoints(visibleNodes, l, renderPos);
              if (!ep) return null;
              p = a.dir === 1
                ? { x: ep.x1 + (ep.x2 - ep.x1) * t, y: ep.y1 + (ep.y2 - ep.y1) * t }
                : { x: ep.x2 + (ep.x1 - ep.x2) * t, y: ep.y2 + (ep.y1 - ep.y2) * t };
            }
            const color = PKT_COLORS[a.kind] || "#DD7A1C";
            const ps = PKT_SHAPES[a.kind] || { shape: "square" as const, ch: "?", title: a.kind };
            const S = ps.shape === "cross" ? 4 : 4.8;
            const opacity = isDrop
              ? raw < 0.4 ? 0.95 : Math.max(0, 1 - (raw - 0.4) / 0.3)
              : raw > 1 ? 0 : 0.95;
            return (
              <g key={a.id} className="pkt" transform={`translate(${p.x},${p.y})`} opacity={opacity}>
                <title>{ps.title}</title>
                {ps.shape === "diamond" && <rect x={-S} y={-S} width={S * 2} height={S * 2} fill={color} transform="rotate(45)" rx={1.4} />}
                {ps.shape === "circle" && <circle r={S} fill={color} />}
                {ps.shape === "square" && <rect x={-S} y={-S} width={S * 2} height={S * 2} fill={color} rx={1.4} />}
                {ps.shape === "tri" && <path d={`M0,${-S - 1.2} L${S + 1.2},${S} L${-S - 1.2},${S} Z`} fill={color} rx={1} />}
                {ps.shape === "cross" && (
                  <g stroke={color} strokeWidth={2.2} strokeLinecap="round">
                    <line x1={-S} y1={-S} x2={S} y2={S} />
                    <line x1={-S} y1={S} x2={S} y2={-S} />
                  </g>
                )}
                {ps.shape !== "cross" && (
                  <text y={2} textAnchor="middle" fontSize={6.2} fontWeight={700} fill="#FFFFFF" fontFamily="var(--mono, monospace)">{ps.ch}</text>
                )}
              </g>
            );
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
            // разовое проигрывание: 2 полных цикла (туда-обратно) от момента завершения
            // трассы, затем бегущий кадр исчезает — остаются подсветка пути и бейджи хопов.
            // До построения пути бегущего кадра нет — раньше цикл крутился вечно, даже без трассы.
            const startedAt = pathAt;
            if (startedAt == null) return null;
            const elapsed = nowV - startedAt;
            if (elapsed < 0 || elapsed >= cycle * 2) return null;
            // текущая фаза по ВИРТУАЛЬНОМУ времени — пауза симуляции реально останавливает анимацию
            let t = elapsed % cycle;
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
            const pktColor = fwd ? "#DD7A1C" : "#148A50";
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

          {/* FX обработки на устройствах: кадр прибыл → пульс-кольцо в цвете протокола
              + подпись действия («маршрутизация: TTL 64→63», «ARP: who-has?» и т.д.) */}
          {(settings.anims ? nodeFx : []).map((fx) => {
            const n = visibleNodes.find((x) => x.id === fx.node);
            if (!n) return null;
            const p = renderPos(n);
            const cx = p.x + NODE_W / 2, cy = p.y + NODE_H / 2 - 6;
            const t = (nowV - fx.t0) / Math.max(1, fx.dur);
            if (t < 0 || t > 1.15) return null;
            const color = PKT_COLORS[fx.kind] || "#DD7A1C";
            const ringR = 12 + 22 * Math.min(1, t);
            const ringOp = t > 0.9 ? Math.max(0, 1 - (t - 0.9) / 0.25) : 0.75 * (1 - t * 0.6);
            const labelOp = t < 0.75 ? Math.min(1, t * 8) : Math.max(0, 1 - (t - 0.75) / 0.3);
            return (
              <g key={fx.id} style={{ pointerEvents: "none" }}>
                <circle cx={cx} cy={cy} r={ringR} fill="none" stroke={color} strokeWidth={1.6} opacity={ringOp} />
                <circle cx={cx} cy={cy} r={Math.max(3, 26 * (1 - t))} fill={color} opacity={0.14 * (1 - t)} />
                {fx.label && labelOp > 0.02 && (
                  <text x={cx} y={cy - 30} textAnchor="middle" className="fx-action-label" opacity={labelOp}>
                    {fx.label.length > 44 ? fx.label.slice(0, 43) + "…" : fx.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* устройства */}
          {visibleNodes.map((n) => {
            const p = renderPos(n);
            const sel = selectedNodeId === n.id;
            const linkCandidate = linkMode && linkFrom === n.id;
            const allUp = n.ports.every((pt) => !pt.connected || pt.operUp);
            const statusColor = !n.powered ? "#9AA0AC" : allUp ? "#148A50" : "#DD7A1C";
            const isBare = n.osState !== undefined && n.osState !== "ready";
            const noSite = canvasMode === "geo" && !n.site;
            const hopIdx = canvasMode === "routes" && pathResult?.complete
              ? pathResult.hops.findIndex((h) => h.node === n.id)
              : -1;
            const pingBadge = pingActive
              ? pingResult!.fromId === n.id ? "SRC" : pingResult!.toId === n.id ? "DST" : null
              : null;
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                className={`node ${sel ? "selected" : ""} ${linkCandidate ? "link-from" : ""} ${pingMode?.fromId === n.id ? "ping-from" : ""} ${!n.powered ? "unpowered" : ""} ${noSite ? "no-site" : ""}`}
                onPointerDown={(e) => onPointerDownDevice(e, n)}
                onClick={(e) => deviceClick(e, n)}
                onDoubleClick={(e) => deviceDoubleClick(e, n)}
                onContextMenu={(e) => deviceContext(e, n)}
                style={{ cursor: linkMode || pingMode ? "crosshair" : "pointer" }}
              >
                <rect width={NODE_W} height={NODE_H} className="node-plate" />
                {[
                  "M0 7V0H7", `M${NODE_W - 7} 0H${NODE_W}V7`,
                  `M${NODE_W} ${NODE_H - 7}V${NODE_H}H${NODE_W - 7}`, `M7 ${NODE_H}H0V${NODE_H - 7}`,
                ].map((d, i) => (
                  <path key={i} d={d} className="node-corner" />
                ))}
                {sel && <rect width={NODE_W} height={NODE_H} fill="none" stroke="#0B7D67" strokeWidth="1.4" />}
                {/* рентген: цвет VLAN-домена + корона корневого моста STP */}
                {xrayData && (() => {
                  const v = xrayData.nodeVlan.get(n.id);
                  const vc = v != null ? xrayData.vlanColor.get(v) : undefined;
                  const isRoot = xrayData.rootId === n.id;
                  return (
                    <>
                      {vc && (
                        <g style={{ pointerEvents: "none" }}>
                          <rect x={0} y={0} width={4.5} height={NODE_H} fill={vc} />
                          <rect x={0.5} y={0.5} width={NODE_W - 1} height={NODE_H - 1} fill="none" stroke={vc} strokeWidth={1} opacity={0.5} />
                          <title>VLAN {v} — широковещательный домен</title>
                        </g>
                      )}
                      {isRoot && (
                        <g style={{ pointerEvents: "none" }}>
                          <circle cx={NODE_W - 10} cy={10} r={7.2} fill="#B8860B" />
                          <text x={NODE_W - 10} y={13.2} textAnchor="middle" fontSize={8.6} fontWeight={800} fill="#FFFFFF" fontFamily="var(--mono, monospace)">R</text>
                          <title>Корневой мост STP</title>
                        </g>
                      )}
                    </>
                  );
                })()}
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
                {pingBadge && (
                  <g style={{ pointerEvents: "none" }}>
                    <rect x={NODE_W - 34} y={9} width={26} height={13} rx={2.6} fill={pingBadge === "SRC" ? "#DD7A1C" : "#148A50"} />
                    <text x={NODE_W - 21} y={18.6} textAnchor="middle" fontSize={8.2} fontWeight={800} fill="#FFFFFF" fontFamily="var(--mono, monospace)">{pingBadge}</text>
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
                        const led = !n.powered ? "#D6CFBB"
                          : pt.operUp ? "#148A50"
                          : pt.connected ? "#DD7A1C"
                          : pt.adminUp ? "#A79F8A" : "#D6CFBB";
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
        <button className="hud-btn" onClick={fit} title="F — вписать в экран">⤢</button>
        {selectedNodeId || selectedLinkId ? (
          <button className="hud-btn danger" onClick={removeSelected} title="Delete — удалить выбранное">✕</button>
        ) : null}
      </div>
      <div className="canvas-zoom">
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.min(2.6, v.k * 1.15) }))}>+</button>
        <button className="hud-btn" onClick={() => setView((v) => ({ ...v, k: Math.max(0.3, v.k / 1.15) }))}>−</button>
      </div>

      {/* баннер режима ping: источник выбран, ждём ЛКМ по цели */}
      {pingMode && (() => {
        const src = nodes.find((n) => n.id === pingMode.fromId);
        return (
          <div className="canvas-banner ping">
            <span className="pb-ico">◎</span>
            <b>Ping из {src?.hostname || "…"}</b>
            <span className="cb-hint">кликните (ЛКМ) устройство-цель · ПКМ или Esc — отмена</span>
            <button className="btn tiny ghost" onClick={cancelPingMode}>Отмена</button>
          </div>
        );
      })()}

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
        <div className="canvas-path-panel" style={{ top: panelTops.path, maxHeight: `calc(100% - ${panelTops.path + 244}px)` }}>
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
          <div className="path-hint">выберите источник кликом → клик по цели строит путь · или введите IP и Enter</div>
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
        <div className={`geo-panel ${geoPanelCollapsed ? "collapsed" : ""}`} style={{ top: panelTops.geo, maxHeight: `calc(100% - ${panelTops.geo + 40}px)` }}>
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
        <div className="phys-legend" style={{ top: panelTops.legend }}>
          <span className="microlabel">Физика каналов</span>
          <div className="phys-legend-row"><span className="lg-sag" /> запас кабеля — провис</div>
          <div className="phys-legend-row"><span className="lg-taut" /> натянут — не хватает длины</div>
          <div className="phys-legend-note">
            Масштаб 12 px = 1 м. Переносите устройства — провода тянутся, провис меняется.
            Правый клик по кабелю → «Переложить по факту».
          </div>
        </div>
      )}

      {/* легенда рентгена: VLAN-домены, корневой мост, блокировки */}
      {canvasMode === "xray" && xrayData && (
        <div className="phys-legend xray-legend" style={{ top: panelTops.legend }}>
          <span className="microlabel">Рентген: протоколы и домены</span>
          {[...xrayData.vlanColor.entries()].slice(0, 6).map(([v, c]) => (
            <div key={v} className="phys-legend-row"><span className="lg-swatch" style={{ background: c }} /> VLAN {v} — широковещательный домен</div>
          ))}
          {xrayData.rootId && (
            <div className="phys-legend-row">
              <span className="lg-root">R</span> корневой мост STP: {nodes.find((n) => n.id === xrayData.rootId)?.hostname}
            </div>
          )}
          <div className="phys-legend-row"><span className="lg-block">✕</span> порт заблокирован STP — резервный линк</div>
          <div className="phys-legend-note">
            Подписи кабелей: IP интерфейсов · VLAN · OSPF-соседство · блокировка STP.
            Клик по устройству — таблицы в правой панели.
          </div>
        </div>
      )}

      {/* панель трафика: суммарная загрузка + топ каналов за окно 5 с */}
      {canvasMode === "traffic" && (() => {
        const rows = links
          .map((l) => ({ l, st: statOf(l.id) }))
          .filter((r) => r.st.fps > 0)
          .sort((x, y) => y.st.mbps - x.st.mbps);
        const top = rows.slice(0, 6);
        const totFps = rows.reduce((s, r) => s + r.st.fps, 0);
        const totMbps = rows.reduce((s, r) => s + r.st.mbps, 0);
        const endName = (l: TopoLinkView) => `${nodes.find((n) => n.id === l.fromNode)?.hostname || "?"}:${l.fromPort} ⇄ ${nodes.find((n) => n.id === l.toNode)?.hostname || "?"}:${l.toPort}`;
        return (
          <div className="traffic-panel" style={{ top: panelTops.traffic }}>
            <span className="microlabel">Трафик · окно 5 с</span>
            <div className="tp-total mono">
              Σ {fmtMbps(totMbps)} · {Math.round(totFps)} кадр/с · активных каналов {rows.length} из {links.length}
            </div>
            {top.length === 0 && <div className="tp-empty">Трафика нет — запустите ping (P или ПКМ) или DHCP/DNS-активность</div>}
            {top.map(({ l, st }) => (
              <div key={l.id} className="tp-row" title={endName(l)}>
                <span className={`tp-bar`} style={{
                  background: st.util < 0.1 ? "#2E7DD1" : st.util < 0.4 ? "#DD7A1C" : "#E2453C",
                  width: `${Math.max(6, Math.min(100, Math.sqrt(st.util) * 100))}%`,
                }} />
                <span className="tp-name">{endName(l)}</span>
                <span className="tp-val mono">{fmtMbps(st.mbps)} · {(st.util * 100).toFixed(st.util < 0.1 ? 1 : 0)}%</span>
              </div>
            ))}
            <div className="tp-legend">
              <span><i style={{ background: "#9AA0AC" }} /> простой</span>
              <span><i style={{ background: "#2E7DD1" }} /> &lt;10%</span>
              <span><i style={{ background: "#DD7A1C" }} /> 10–40%</span>
              <span><i style={{ background: "#E2453C" }} /> &gt;40%</span>
            </div>
          </div>
        );
      })()}

      {/* легенда: цвета кабелей и типы пакетов — чтобы управление было понятным без догадок */}
      {canvasMode !== "geo" && (
        <div className={`canvas-legend${legendOpen ? "" : " closed"}`}>
          <button type="button" className="cl-head" onClick={() => setLegendOpen(!legendOpen)}>
            <span style={{ fontSize: 12, width: 14 }}>{legendOpen ? "▾" : "▸"}</span>
            Легенда сети
          </button>
          {legendOpen && (
            <div className="cl-body">
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#565D6D" strokeWidth="2.2" /></svg>медь · Ethernet</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#0B7D67" strokeWidth="2.6" strokeDasharray="10 3" /></svg>оптика</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#2E7DD1" strokeWidth="4" /></svg>DAC/AOC</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="3.5" x2="34" y2="3.5" stroke="#565D6D" strokeWidth="1.6" /><line x1="2" y1="7.5" x2="34" y2="7.5" stroke="#565D6D" strokeWidth="1.6" /></svg>trunk — два кабеля</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#8430CE" strokeWidth="1.5" strokeDasharray="2 3" /></svg>console</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#E2453C" strokeWidth="1.8" strokeDasharray="9 2 2 2" /></svg>питание 220В</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#2E7DD1" strokeWidth="1.8" strokeDasharray="3 5" /></svg>Wi-Fi</div>
              <div className="cl-row"><svg width="36" height="10"><line x1="2" y1="5" x2="34" y2="5" stroke="#E2453C" strokeWidth="2" strokeDasharray="5 4" /></svg>down / натянут</div>
              <div className="cl-sep">пакеты</div>
              <div className="cl-row cl-pkts">
                <span className="cl-pkt" title="ARP"><svg width="14" height="14"><rect x="2.2" y="2.2" width="9.6" height="9.6" transform="rotate(45 7 7)" fill="#DD7A1C" rx="1.5" /></svg>ARP</span>
                <span className="cl-pkt" title="DHCP"><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="#2E7DD1" /></svg>DHCP</span>
                <span className="cl-pkt" title="DNS"><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="#8430CE" /></svg>DNS</span>
                <span className="cl-pkt" title="TCP"><svg width="14" height="14"><rect x="2.2" y="2.2" width="9.6" height="9.6" fill="#2E7DD1" rx="1.5" /></svg>TCP</span>
                <span className="cl-pkt" title="HTTP"><svg width="14" height="14"><rect x="2.2" y="2.2" width="9.6" height="9.6" fill="#148A50" rx="1.5" /></svg>HTTP</span>
                <span className="cl-pkt" title="ICMP echo"><svg width="14" height="14"><path d="M7,1.4 L12.6,12 L1.4,12 Z" fill="#DD7A1C" /></svg>ping</span>
                <span className="cl-pkt" title="ICMP reply"><svg width="14" height="14"><path d="M7,12.6 L1.4,2 L12.6,2 Z" fill="#148A50" /></svg>reply</span>
                <span className="cl-pkt" title="Кадр отброшен"><svg width="14" height="14"><g stroke="#E2453C" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="3" x2="11" y2="11" /><line x1="3" y1="11" x2="11" y2="3" /></g></svg>дроп</span>
              </div>
            </div>
          )}
        </div>
      )}

      {!linkMode && !pingMode && (
        <div className="canvas-hint">
          колесо — масштаб · перетаскивание фона — панорама · правый клик — меню · двойной клик — панель устройства · F — вписать · P — ping из выбранного · 1–6 — режимы (физика — вид «стойки и здания»)
          {lab && <div className="hint-seed">открытый JSON v{lab.version} · seed {lab.simulation.seed} · детерминированная симуляция</div>}
        </div>
      )}
    </div>
  );
}

/* ключ для однократного автозума при первой загрузке топологии */
function bootedFitKey(nodes: TopoNodeView[]): string {
  return nodes.length ? "has-nodes" : "";
}
void bootedFitKey;
