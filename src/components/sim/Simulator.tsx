/* SA Labs — композиция симулятора + командная палитра (Ctrl+K) */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import Toolbar from "./Toolbar";
import Sidebar from "./Sidebar";
import TopologyCanvas from "./TopologyCanvas";
import RightPanel from "./RightPanel";
import TerminalWindows from "./TerminalPanel";
import ContextMenu from "./ContextMenu";
import DeviceWindow from "./DeviceWindow";
import WebWindow from "./WebWindow";
import TraceReport from "./TraceReport";
import { IconCommand, IconTerminal, IconCable, IconBolt } from "./icons";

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

export default function Simulator() {
  const boot = useSim((s) => s.boot);
  const booted = useSim((s) => s.booted);
  const toasts = useSim((s) => s.toasts);
  const lab = useSim((s) => s.lab);
  const rightCollapsed = useSim((s) => s.rightCollapsed);
  const deviceWindows = useSim((s) => s.deviceWindows);

  useEffect(() => {
    boot();
  }, [boot]);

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
        if (st.linkMode && st.linkMode) st.startLink();
        if (st.paletteOpen) st.setPalette(false);
        if (st.contextMenu) st.closeContextMenu();
        if (st.portPick) st.closePortPick();
      }
      if (e.key === " " && !e.ctrlKey) {
        e.preventDefault();
        useSim.getState().togglePause();
      }
      // двойная клавиша T — терминал выбранного устройства (быстрый доступ)
      if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const st = useSim.getState();
        if (st.selectedNodeId) { e.preventDefault(); st.openTerminal(st.selectedNodeId); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="sim-root">
      <Toolbar />
      <div className="sim-main">
        <Sidebar />
        <div className="canvas-area">
          {!booted && <div className="boot-overlay">Инициализация DES-ядра…</div>}
          <TopologyCanvas />
        </div>
        {!rightCollapsed && <RightPanel />}
      </div>
      <TerminalWindows />
      <CommandPalette />
      <ContextMenu />
      {deviceWindows.map((w) => <DeviceWindow key={w.nodeId} nodeId={w.nodeId} />)}
      <TraceReport />
      <WebWindow />
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>
        ))}
      </div>
      {lab && (
        <div className="sim-footer-hint">
          открытый JSON v{lab.version} · seed {lab.simulation.seed} · детерминированная симуляция
        </div>
      )}
    </div>
  );
}
