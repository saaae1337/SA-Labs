/* SA Labs — верхняя панель: лаборатория, сохранение, скорость симуляции, часы */
"use client";
import React from "react";
import Link from "next/link";
import { useSim } from "@/lib/store";
import { fmtClock } from "@/lib/sim/core";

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
  const clock = useSim((s) => s.clock);
  const estClock = useSim((s) => s.estClock);

  return (
    <header className="toolbar">
      <Link href="/" className="logo-mini">
        <span className="logo-dot" />
        SA Labs
      </Link>
      <input
        className="lab-title"
        value={lab?.meta.title || ""}
        onChange={(e) => setLabTitle(e.target.value)}
        placeholder="Название лаборатории"
        spellCheck={false}
      />
      <div className="tb-group">
        <button className="btn small primary" onClick={saveCurrent}>Сохранить</button>
        <button className="btn small ghost" onClick={resetLab} title="Вернуть исходное состояние лаборатории">Сброс</button>
      </div>
      <div className="tb-sep" />
      <div className="tb-group sim-controls">
        <button className={`btn small ${paused ? "success" : "ghost"}`} onClick={togglePause}>
          {paused ? "▶ Пуск" : "⏸ Пауза"}
        </button>
        <button className="btn small ghost" onClick={step} title="Шаг вперёд (200 мс)">Шаг</button>
        <div className="speed-group">
          {[1, 5, 10].map((s) => (
            <button key={s} className={`speed-btn ${speed === s ? "active" : ""}`} onClick={() => setSpeed(s)}>{s}x</button>
          ))}
        </div>
        <span className="sim-clock" data-paused={paused}>{fmtClock(estClock())}{paused ? " · пауза" : ""}</span>
      </div>
      <div className="tb-spacer" />
      <Link href="/docs" className="btn small ghost">Документация</Link>
    </header>
  );
}
