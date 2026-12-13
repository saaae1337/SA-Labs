/* SA Labs — композиция симулятора */
"use client";
import React, { useEffect } from "react";
import { useSim } from "@/lib/store";
import Toolbar from "./Toolbar";
import Sidebar from "./Sidebar";
import TopologyCanvas from "./TopologyCanvas";
import RightPanel from "./RightPanel";
import TerminalDock from "./TerminalPanel";

export default function Simulator() {
  const boot = useSim((s) => s.boot);
  const booted = useSim((s) => s.booted);
  const toasts = useSim((s) => s.toasts);
  const lab = useSim((s) => s.lab);

  useEffect(() => {
    boot();
  }, [boot]);

  // горячие клавиши
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.classList?.contains("xterm-helper-textarea");
      if (inInput) return;
      if (e.key === "Delete") {
        const st = useSim.getState();
        if (st.selectedNodeId || st.selectedLinkId) { e.preventDefault(); st.removeSelected(); }
      }
      if (e.key === "Escape") {
        const st = useSim.getState();
        if (st.linkMode) st.startLink();
      }
      if (e.key === " " && !e.ctrlKey) {
        e.preventDefault();
        useSim.getState().togglePause();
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
          {!booted && <div className="boot-overlay">Загрузка DES-ядра…</div>}
          <TopologyCanvas />
        </div>
        <RightPanel />
      </div>
      <TerminalDock />
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>{t.text}</div>
        ))}
      </div>
      {lab && (
        <div className="sim-footer-hint">
          Формат лаборатории — открытый JSON v{lab.version} · seed {lab.simulation.seed} · симуляция детерминирована
        </div>
      )}
    </div>
  );
}
