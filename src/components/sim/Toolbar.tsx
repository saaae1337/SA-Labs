/* SA Labs — верхняя панель: лаборатория, сохранение, управление временем, палитра, настройки */
"use client";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSim } from "@/lib/store";
import { fmtClock } from "@/lib/sim/core";
import { IconCommand, IconCog, IconFile } from "./icons";

function SettingsPopover({ onClose }: { onClose: () => void }) {
  const settings = useSim((s) => s.settings);
  const setSetting = useSim((s) => s.setSetting);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [onClose]);

  return (
    <div className="settings-pop" ref={ref}>
      <h4>Настройки</h4>
      <div className="set-row">
        <span>Шрифт терминала</span>
        <div className="set-ctl">
          <button className="btn tiny ghost" onClick={() => setSetting("termFont", Math.max(10, settings.termFont - 1))}>−</button>
          <code>{settings.termFont}px</code>
          <button className="btn tiny ghost" onClick={() => setSetting("termFont", Math.min(22, settings.termFont + 1))}>+</button>
        </div>
      </div>
      <label className="set-row check">
        <input type="checkbox" checked={settings.grid} onChange={(e) => setSetting("grid", e.target.checked)} />
        <span>Точечная решётка канваса</span>
      </label>
      <label className="set-row check">
        <input type="checkbox" checked={settings.anims} onChange={(e) => setSetting("anims", e.target.checked)} />
        <span>Анимация пакетов</span>
      </label>
      <div className="dim set-note">Настройки сохраняются в браузере (localStorage) и применяются сразу.</div>
    </div>
  );
}

export default function Toolbar() {
  const lab = useSim((s) => s.lab);
  const setLabTitle = useSim((s) => s.setLabTitle);
  const saveCurrent = useSim((s) => s.saveCurrent);
  const resetLab = useSim((s) => s.resetLab);
  const paused = useSim((s) => s.paused);
  const togglePause = useSim((s) => s.togglePause);
  const speed = useSim((s) => s.speed);
  const setSpeed = useSim((s) => s.setSpeed);
  const step = useSim((s) => s.step);
  const estClock = useSim((s) => s.estClock);
  const setPalette = useSim((s) => s.setPalette);
  const exportConfigsTxt = useSim((s) => s.exportConfigsTxt);
  const sidebarRail = useSim((s) => s.sidebarRail);
  const setSidebarRail = useSim((s) => s.setSidebarRail);
  const rightCollapsed = useSim((s) => s.rightCollapsed);
  const setRightCollapsed = useSim((s) => s.setRightCollapsed);
  const [showSettings, setShowSettings] = useState(false);

  return (
    <header className="toolbar">
      <Link href="/" className="logo-mini">
        <span className="logo-mark">SA</span>
        <span className="tb-sm-hide">SA Labs</span>
      </Link>
      <input
        className="lab-title"
        value={lab?.meta.title || ""}
        onChange={(e) => setLabTitle(e.target.value)}
        placeholder="Название лаборатории"
        spellCheck={false}
      />
      <div className="tb-group">
        <button className="btn small primary" onClick={saveCurrent} title="Ctrl+S — сохранить в облако браузера">Сохранить</button>
        <button className="btn small ghost" onClick={resetLab} title="Вернуть исходное состояние лаборатории">Сброс</button>
        <button className="btn small ghost" onClick={exportConfigsTxt} title="Running-config всех устройств одним файлом">
          <IconFile /> <span className="tb-lg-hide">Конфиги</span>
        </button>
      </div>
      <div className="tb-sep" />
      <div className="tb-group sim-controls">
        <button className={`btn small ${paused ? "success" : "ghost"}`} onClick={togglePause} title="Пробел">
          {paused ? "▶ Пуск" : "⏸ Пауза"}
        </button>
        <button className="btn small ghost tb-lg-hide" onClick={step} title="Шаг вперёд (200 мс)">Шаг</button>
        <div className="speed-group">
          {[1, 5, 10].map((s) => (
            <button key={s} className={`speed-btn ${speed === s ? "active" : ""}`} onClick={() => setSpeed(s)}>{s}x</button>
          ))}
        </div>
        <span className="sim-clock" data-paused={paused}>T+{fmtClock(estClock())}{paused ? " · пауза" : ""}</span>
      </div>
      <div className="tb-spacer" />
      <div className="tb-group layout-toggles">
        <button className="btn small ghost tb-md-hide" onClick={() => useSim.getState().openRdp("")} title="RDP-подключение к Windows-узлам (mstsc)">
          RDP
        </button>
        <button className={`btn small ${sidebarRail ? "" : "ghost"} ${sidebarRail ? "primary" : ""}`} onClick={() => setSidebarRail(!sidebarRail)} title="Панель устройств: рельса / полная">
          {sidebarRail ? "▸" : "◂"} <span className="tb-sm-hide">Устройства</span>
        </button>
        <button className={`btn small ${rightCollapsed ? "" : "ghost"} ${rightCollapsed ? "primary" : ""}`} onClick={() => setRightCollapsed(!rightCollapsed)} title="Правая панель (пакеты, таблицы, миссии)">
          {rightCollapsed ? "◂" : "▸"} <span className="tb-sm-hide">Пакеты</span>
        </button>
      </div>
      <div className="tb-sep" />
      <button className="btn small ghost" onClick={() => setPalette(true)} title="Ctrl+K — командная палитра">
        <IconCommand /> <span className="tb-lg-hide">Палитра</span>
      </button>
      <div style={{ position: "relative" }}>
        <button className="btn small ghost" onClick={() => setShowSettings((x) => !x)} title="Настройки интерфейса">
          <IconCog /> <span className="tb-lg-hide">Настройки</span>
        </button>
        {showSettings && <SettingsPopover onClose={() => setShowSettings(false)} />}
      </div>
      <Link href="/documentation" className="btn small ghost tb-lg-hide">Документация</Link>
    </header>
  );
}
