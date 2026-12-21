/* SA Labs — композиция симулятора + командная палитра (Ctrl+K) */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import NextDynamic from "next/dynamic";
import { useSim, sendRaw } from "@/lib/store";
import Toolbar from "./Toolbar";
import Sidebar from "./Sidebar";
import TopologyCanvas from "./TopologyCanvas";
import RightPanel from "./RightPanel";
import TerminalWindows from "./TerminalPanel";
import ContextMenu from "./ContextMenu";
import DeviceWindow from "./DeviceWindow";
import TraceReport from "./TraceReport";

/* тяжёлые вью грузятся по требованию: PhysicalView (50 КБ) нужен только в
   режиме «Физика», RDP-клиент с Windows-десктопом, веб-окно с Proxmox-UI
   (134 КБ) и JSON-редактор открываются из действий пользователя — их код
   не должен лежать в основном чанке симулятора */
const PhysicalView = NextDynamic(() => import("./PhysicalView"), {
  ssr: false,
  loading: () => <div className="canvas-wrap" />,
});
const RdpWindow = NextDynamic(() => import("./RdpWindow"), { ssr: false });
const WebWindow = NextDynamic(() => import("./WebWindow"), { ssr: false });
const LabJsonWindow = NextDynamic(() => import("./LabJsonWindow"), { ssr: false });
import { IconCommand, IconTerminal, IconCable, IconBolt } from "./icons";
import { fmtClock } from "@/lib/sim/core";

/* переключатель рабочих режимов — общий для канваса и физического вида */
const MODE_TABS: { id: "logic" | "phys" | "geo" | "xray" | "routes" | "traffic"; label: string; title: string }[] = [
  { id: "logic", label: "Логика", title: "Логическая топология: устройства и соединения (1)" },
  { id: "phys", label: "Физика", title: "Физическая топология: города → здания → стойки → порты (2)" },
  { id: "geo", label: "Карта", title: "Карта сети: площадки провайдер → ЦОД → дом (3)" },
  { id: "xray", label: "Рентген", title: "VLAN, IP, OSPF-соседи на каждом узле (4)" },
  { id: "routes", label: "Маршруты", title: "Путь L3 к адресу с анимацией по хопам (5)" },
  { id: "traffic", label: "Трафик", title: "Загрузка каналов (6)" },
];

function ModeHud() {
  const canvasMode = useSim((s) => s.canvasMode);
  const setCanvasMode = useSim((s) => s.setCanvasMode);
  const linkMode = useSim((s) => s.linkMode);
  const clock = useSim((s) => s.clock);
  const paused = useSim((s) => s.paused);
  const speed = useSim((s) => s.speed);
  const lastClockTs = useSim((s) => s.lastClockTs);
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => forceTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);
  const estClock = paused ? clock : clock + (performance.now() - lastClockTs) * speed;
  return (
    <div className="mode-hud">
      <div className="hud-modes" role="tablist" aria-label="Режим топологии">
        {MODE_TABS.map((m) => (
          <button
            key={m.id}
            className={`hud-mode ${canvasMode === m.id ? "active" : ""}`}
            onClick={() => setCanvasMode(m.id)}
            title={m.title}
          >
            {m.label}
          </button>
        ))}
      </div>
      <span className="hud-clock" data-paused={paused} title="Виртуальное время симуляции">
        {linkMode ? "РЕЖИМ КАБЕЛЯ" : `T+${fmtClock(estClock)}${paused ? " · пауза" : ""}`}
      </span>
    </div>
  );
}

interface PaletteItem {
  id: string;
  label: string;
  group: string;
  icon?: React.ReactNode;
  run: () => void;
}

function CommandPalette() {
  const open = useSim((s) => s.paletteOpen);
  const setPalette = useSim((s) => s.setPalette);
  const nodes = useSim((s) => s.nodes);
  const labsList = useSim((s) => s.labsList);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    for (const n of nodes) {
      out.push({
        id: `term-${n.id}`,
        label: `Терминал: ${n.hostname}`,
        group: "устройства",
        icon: <IconTerminal />,
        run: () => useSim.getState().openTerminal(n.id),
      });
    }
    out.push(
      {id: "webui", label: "Открыть веб-интерфейс устройства", group: "устройства", run: () => { const st = useSim.getState(); const sel = st.selectedNodeId; if (sel) st.openWebUi(sel); }},
      { id: "rdp", label: "RDP-подключение к удалённому рабочему столу (Windows)", group: "устройства", run: () => useSim.getState().openRdp("") },
      { id: "add-pc", label: "Добавить ПК (без ОС)", group: "сеть", run: () => useSim.getState().addNode("pc") },
      { id: "add-laptop", label: "Добавить ноутбук (без ОС)", group: "сеть", run: () => useSim.getState().addNode("laptop") },
      { id: "add-phone", label: "Добавить телефон (без ОС)", group: "сеть", run: () => useSim.getState().addNode("phone") },
      { id: "add-srv", label: "Добавить сервер (без ОС)", group: "сеть", run: () => useSim.getState().addNode("server") },
      { id: "add-nas", label: "Добавить NAS-хранилище (DSM 7.2)", group: "сеть", run: () => useSim.getState().addNode("nas") },
      { id: "add-cam", label: "Добавить IP-камеру (RTSP/ONVIF)", group: "сеть", run: () => useSim.getState().addNode("camera") },
      { id: "add-pi", label: "Добавить Raspberry Pi 5", group: "сеть", run: () => useSim.getState().addNode("pi") },
      { id: "add-pve", label: "Добавить сервер с Proxmox VE", group: "сеть", run: () => useSim.getState().addNode("server", "proxmox") },
      { id: "add-sw", label: "Добавить коммутатор L2", group: "сеть", run: () => useSim.getState().addNode("switch-l2") },
      { id: "add-sw3", label: "Добавить коммутатор L3 (SVI, ip routing)", group: "сеть", run: () => useSim.getState().addNode("switch-l3") },
      { id: "add-r", label: "Добавить роутер", group: "сеть", run: () => useSim.getState().addNode("router") },
      { id: "add-mt", label: "Добавить MikroTik hEX (RouterOS 7)", group: "сеть", run: () => useSim.getState().addNode("mikrotik") },
      { id: "add-fw", label: "Добавить файрвол (WAN/LAN/DMZ)", group: "сеть", run: () => useSim.getState().addNode("firewall") },
      { id: "add-prn", label: "Добавить сетевой принтер", group: "сеть", run: () => useSim.getState().addNode("printer") },
      { id: "add-ap", label: "Добавить точку доступа Wi-Fi", group: "сеть", run: () => useSim.getState().addNode("ap") },
      { id: "add-cloud", label: "Добавить облако провайдера (ISP)", group: "сеть", run: () => useSim.getState().addNode("cloud") },
      { id: "add-pdu", label: "Добавить PDU стойки (розетки питания)", group: "сеть", run: () => useSim.getState().addNode("pdu") },
      { id: "cable", label: "Проложить кабель", group: "сеть", icon: <IconCable />, run: () => useSim.getState().startLink() },
      { id: "fault", label: "Сломать сеть (случайная неисправность)", group: "диагностика", icon: <IconBolt />, run: () => useSim.getState().injectFaults(1) },
      { id: "missions", label: "Проверить миссии", group: "диагностика", run: () => { useSim.getState().setRightTab("missions"); useSim.getState().runMissions(); } },
      { id: "journal", label: "Открыть журнал и снимки", group: "диагностика", run: () => useSim.getState().setRightTab("journal") },
      { id: "snapshot", label: "Сделать снимок состояния (журнал)", group: "диагностика", run: () => { useSim.getState().takeSnapshot(); useSim.getState().setRightTab("journal"); } },
      { id: "exam", label: "Начать экзамен", group: "диагностика", run: () => { useSim.getState().setRightTab("missions"); useSim.getState().startExam(); } },
      { id: "save", label: "Сохранить лабораторию", group: "файл", run: () => useSim.getState().saveCurrent() },
      { id: "export-json", label: "Экспорт лаборатории в JSON (файл)", group: "файл", run: () => useSim.getState().exportLabJson() },
      { id: "lab-json", label: "Конфигурация лаборатории: просмотр/редактирование JSON", group: "файл", run: () => useSim.getState().openLabJson() },
      { id: "export-cfg", label: "Экспорт running-config всех устройств (txt)", group: "файл", run: () => useSim.getState().exportConfigsTxt() },
      { id: "reset", label: "Сбросить лабораторию к исходному состоянию", group: "файл", run: () => useSim.getState().resetLab() },
      { id: "new", label: "Новая лаборатория", group: "файл", run: () => useSim.getState().newBlankLab() },
      { id: "mode-xray", label: "Режим канваса: Рентген (VLAN/IP)", group: "канвас", run: () => useSim.getState().setCanvasMode("xray") },
      { id: "mode-routes", label: "Режим канваса: Маршруты (путь L3)", group: "канвас", run: () => useSim.getState().setCanvasMode("routes") },
      { id: "mode-traffic", label: "Режим канваса: Трафик", group: "канвас", run: () => useSim.getState().setCanvasMode("traffic") },
      { id: "mode-logic", label: "Режим канваса: Логика", group: "канвас", run: () => useSim.getState().setCanvasMode("logic") },
    );
    for (const l of labsList) {
      out.push({
        id: `lab-${l.id}`,
        label: `Открыть: ${l.title}`,
        group: "лаборатории",
        run: () => useSim.getState().loadLab(l.id),
      });
    }
    return out;
  }, [nodes, labsList]);

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return items;
    return items.filter((it) => it.label.toLowerCase().includes(query));
  }, [items, q]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  useEffect(() => {
    if (!open) setQ("");
  }, [open]);

  if (!open) return null;

  const runIdx = (i: number) => {
    const it = filtered[i];
    if (!it) return;
    it.run();
    setPalette(false);
  };

  return (
    <div className="palette-overlay" onClick={() => setPalette(false)}>
      <div className="palette-box" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <span className="prompt">&gt;</span>
          <input
            autoFocus
            className="palette-input"
            placeholder="Команда, устройство, лаборатория…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setIdx((x) => Math.min(filtered.length - 1, x + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((x) => Math.max(0, x - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); runIdx(idx); }
              else if (e.key === "Escape") { setPalette(false); }
            }}
          />
        </div>
        <div className="palette-list" ref={listRef}>
          {filtered.length === 0 && <div className="palette-empty">Ничего не найдено</div>}
          {filtered.map((it, i) => (
            <div
              key={it.id}
              className={`palette-item-row ${i === idx ? "active" : ""}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => runIdx(i)}
            >
              <span className="p-icon">{it.icon || <IconCommand />}</span>
              {it.label}
              <span className="p-group">{it.group}</span>
            </div>
          ))}
        </div>
        <div className="palette-footer">
          <span><span className="kbd">↑↓</span> выбор</span>
          <span><span className="kbd">Enter</span> выполнить</span>
          <span><span className="kbd">Esc</span> закрыть</span>
        </div>
      </div>
    </div>
  );
}

/* плавающая карточка результата быстрого ping (ПКМ → «Ping отсюда» → ЛКМ по цели).
   Карточку можно перетащить за заголовок — если она встала поверх окна устройства. */
function PingResultCard() {
  const pingResult = useSim((s) => s.pingResult);
  const clearPingResult = useSim((s) => s.clearPingResult);
  const runPingNodes = useSim((s) => s.runPingNodes);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [off, setOff] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const onReflow = () => setOff((p) => p ? { x: Math.max(-innerWidth / 2 + 60, Math.min(innerWidth / 2 - 60, p.x)), y: Math.max(-innerHeight / 2 + 40, Math.min(innerHeight / 2 - 40, p.y)) } : p);
    window.addEventListener("salabs-reflow", onReflow);
    return () => window.removeEventListener("salabs-reflow", onReflow);
  }, []);
  if (!pingResult) return null;
  const onHeadDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const base = off || { x: 0, y: 0 };
    dragRef.current = { dx: e.clientX - base.x, dy: e.clientY - base.y };
  };
  const onHeadMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setOff({ x: e.clientX - dragRef.current.dx, y: e.clientY - dragRef.current.dy });
  };
  const done = !pingResult.running;
  const sent = pingResult.sent ?? 0;
  const recv = pingResult.received ?? 0;
  const rtt = pingResult.lastRttMs;
  const ok = done && sent > 0 && recv === sent;
  // живая полоса прогресса: 4 эхо-запроса, закрашиваем по мере ответов/таймаутов
  const total = 4;
  const steps = Array.from({ length: total }, (_, i) => i < Math.max(sent, done ? sent : 0) ? (i < recv ? "ok" : "fail") : "wait");
  return (
    <div
      className={`ping-card ${done ? (ok ? "ok" : "err") : "run"}`}
      style={off ? { transform: `translate(${off.x}px, ${off.y}px)` } : undefined}
    >
      <div
        className="ping-card-head"
        onPointerDown={onHeadDown}
        onPointerMove={onHeadMove}
        onPointerUp={() => { dragRef.current = null; }}
        style={{ cursor: "grab", touchAction: "none" }}
        title="Перетащить карточку"
      >
        <span className="ping-card-title">Ping-инструмент</span>
        <span className="tb-spacer" />
        {done && (
          <button className="btn tiny ghost" onClick={() => runPingNodes(pingResult.fromId, pingResult.toId)} title="Повторить ping">⟳ Повторить</button>
        )}
        <button className="ping-card-close" onClick={clearPingResult} title="Закрыть">×</button>
      </div>
      <div className="ping-card-body">
        <span className="ping-card-host from">{pingResult.fromName}</span>
        <span className="ping-card-arrow">{done ? (ok ? "→" : "⇏") : "→"}</span>
        <span className="ping-card-host to">{pingResult.toName}</span>
        <span className="ping-card-ip mono">{pingResult.dst}</span>
      </div>
      {!done && (
        <div className="ping-card-live" title="echo-запросы по сети — пакеты видны на канвасе">
          {steps.map((s, i) => (
            <span key={i} className={`ping-step ${s}`} />
          ))}
          <span className="ping-live-text mono">
            {sent} отправлено · {recv} ответов{rtt != null ? ` · ${rtt} мс` : ""}
          </span>
        </div>
      )}
      <div className="ping-card-verdict">
        {!done ? (
          <><span className="ping-spin" /> ICMP echo идёт по сети — пакеты анимируются на канвасе…</>
        ) : ok ? (
          <>✓ {recv}/{sent} ответов{rtt != null ? ` · RTT ${rtt} мс` : ""} — узел доступен</>
        ) : sent === 0 ? (
          <>✕ ни один запрос не отправлен (нет адреса/маршрута, или устройство не умеет ping)</>
        ) : (
          <>✕ {recv}/{sent} ответов — узел не отвечает (проверьте путь и NAT)</>
        )}
      </div>
    </div>
  );
}

export default function Simulator() {
  const boot = useSim((s) => s.boot);
  const booted = useSim((s) => s.booted);
  const toasts = useSim((s) => s.toasts);
  const rightCollapsed = useSim((s) => s.rightCollapsed);
  const deviceWindows = useSim((s) => s.deviceWindows);
  const canvasModePhys = useSim((s) => s.canvasMode === "phys");
  /* окна не должны ловить клики, предназначенные канвасу, пока прокладывается кабель */
  const linkMode = useSim((s) => s.linkMode);

  useEffect(() => {
    boot();
  }, [boot]);

  /* зона уведомлений не должна наезжать на кнопки «вписать/удалить» (canvas-hud):
     кнопки живут внутри канваса, а тосты — на уровне canvas-area, и высота
     HUD-режимов между ними варьируется. Поэтому верх стека уведомлений
     вычисляем по фактической геометрии DOM, а не по константе. */
  const [toastTop, setToastTop] = useState(56);
  useEffect(() => {
    const measure = () => {
      const area = document.querySelector(".canvas-area");
      const hud = area?.querySelector(".canvas-hud");
      if (area && hud) {
        const top = Math.round(hud.getBoundingClientRect().bottom - area.getBoundingClientRect().top + 8);
        setToastTop((p) => (Math.abs(p - top) < 2 ? p : Math.max(20, top)));
      } else {
        setToastTop((p) => (p === 56 ? p : 56));
      }
    };
    measure();
    const t = window.setTimeout(measure, 220);
    window.addEventListener("salabs-reflow", measure);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("salabs-reflow", measure);
      window.removeEventListener("resize", measure);
    };
  }, [canvasModePhys]);

  /* изменение размера окна: (1) плавающие окна возвращаются на экран,
     (2) на узких экранах панели сворачиваются сами — канвасу нужен воздух.
     Ручные действия пользователя не перетираем: авто-сворачивание запоминается
     и отменяется при возврате к широкому экрану.
     Reflow запускается дважды: сразу и после ре-рендера React — панели
     монтируются асинхронно, а safeBounds читает их геометрию из DOM. */
  useEffect(() => {
    let raf = 0;
    let late = 0;
    let autoCollapsedRight = false;
    let autoRailedSidebar = false;
    const apply = () => {
      const st = useSim.getState();
      const w = window.innerWidth;
      if (w < 1120 && !st.rightCollapsed) {
        st.setRightCollapsed(true); autoCollapsedRight = true;
      } else if (w >= 1120 && autoCollapsedRight && st.rightCollapsed) {
        st.setRightCollapsed(false); autoCollapsedRight = false;
      }
      if (w < 940 && !st.sidebarRail) {
        st.setSidebarRail(true); autoRailedSidebar = true;
      } else if (w >= 940 && autoRailedSidebar && st.sidebarRail) {
        st.setSidebarRail(false); autoRailedSidebar = false;
      }
      st.reflowWindows();
    };
    const runTwice = () => {
      apply();
      late = window.setTimeout(apply, 160);
    };
    const onResize = () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
      raf = requestAnimationFrame(runTwice);
    };
    runTwice();
    window.addEventListener("resize", onResize);
    return () => { cancelAnimationFrame(raf); clearTimeout(late); window.removeEventListener("resize", onResize); };
  }, []);

  // горячие клавиши
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.classList?.contains("xterm-helper-textarea");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useSim.getState().setPalette(!useSim.getState().paletteOpen);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        useSim.getState().saveCurrent();
        return;
      }
      if (inInput) return;
      if (e.key === "Delete") {
        const st = useSim.getState();
        if (st.selectedNodeId || st.selectedLinkId) { e.preventDefault(); st.removeSelected(); }
      }
      if (e.key === "Escape") {
        const st = useSim.getState();
        if (st.linkMode) st.startLink();
        if (st.pingMode) st.cancelPingMode();
        if (st.paletteOpen) st.setPalette(false);
        if (st.contextMenu) st.closeContextMenu();
        if (st.portPick) st.closePortPick();
      }
      // P — ping из выбранного устройства (потом ЛКМ по цели)
      if (e.key.toLowerCase() === "p" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const st = useSim.getState();
        if (st.selectedNodeId) { e.preventDefault(); st.startPingFrom(st.selectedNodeId); }
      }
      // пробел — пауза; но не мешаем кнопкам в фокусе (иначе двойное срабатывание)
      if (e.key === " " && !e.ctrlKey && (e.target as HTMLElement)?.tagName !== "BUTTON") {
        e.preventDefault();
        useSim.getState().togglePause();
      }
      // двойная клавиша T — терминал выбранного устройства (быстрый доступ)
      if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const st = useSim.getState();
        if (st.selectedNodeId) { e.preventDefault(); st.openTerminal(st.selectedNodeId); }
      }
      // 1–6 — режимы топологии (логика / физика / карта / рентген / маршруты / трафик)
      const idx = parseInt(e.key, 10);
      if (idx >= 1 && idx <= MODE_TABS.length) {
        e.preventDefault();
        useSim.getState().setCanvasMode(MODE_TABS[idx - 1].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={`sim-root${linkMode ? " cable-mode" : ""}`}>
      <Toolbar />
      <div className="sim-main">
        <Sidebar />
        <div className="canvas-area">
          {!booted && <div className="boot-overlay">Инициализация DES-ядра…</div>}
          <ModeHud />
          {canvasModePhys ? <PhysicalView /> : <TopologyCanvas />}
          {/* обратная связь инструментов живёт внутри канваса и не наезжает на панели */}
          <PingResultCard />
          <div className="toast-stack" style={{ top: toastTop }}>
            {toasts.map((t) => (
              <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>
            ))}
          </div>
        </div>
        {!rightCollapsed && <RightPanel />}
      </div>
      <TerminalWindows />
      <CommandPalette />
      <ContextMenu />
      {deviceWindows.map((w) => <DeviceWindow key={w.nodeId} nodeId={w.nodeId} />)}
      <TraceReport />
      <WebWindow />
      <RdpWindow />
      <LabJsonWindow />
    </div>
  );
}
