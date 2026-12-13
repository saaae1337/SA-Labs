/* SA Labs — терминал устройства: xterm.js, история, Tab, «?», Ctrl+C */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim, sendCli, sendCliKey, requestComplete, requestHelp } from "@/lib/store";
import { terminalBus } from "@/lib/terminal-bus";

let xtermPromise: Promise<{ Terminal: any; FitAddon: any }> | null = null;
async function loadXterm() {
  if (!xtermPromise) {
    xtermPromise = (async () => {
      const [xt, fit] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      await import("@xterm/xterm/css/xterm.css");
      return { Terminal: xt.Terminal, FitAddon: fit.FitAddon };
    })();
  }
  return xtermPromise;
}

function TerminalView({ nodeId, visible }: { nodeId: string; visible: boolean }) {
  const nodes = useSim((s) => s.nodes);
  const termFont = useSim((s) => s.settings.termFont);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<any>(null);
  const fitRef = useRef<any>(null);
  const bufferRef = useRef("");
  const historyRef = useRef<string[]>([]);
  const histIdxRef = useRef(-1);
  const promptRef = useRef("");
  const disposedRef = useRef(false);
  const inflightRef = useRef(false);
  const hostname = nodes.find((n) => n.id === nodeId)?.hostname || nodeId;

  useEffect(() => {
    disposedRef.current = false;
    let offBus: (() => void) | null = null;
    let offClear: (() => void) | null = null;
    let term: any = null;

    loadXterm().then(({ Terminal, FitAddon }) => {
      if (disposedRef.current || !boxRef.current) return;
      term = new Terminal({
        fontSize: termFont,
        fontFamily: "var(--font-mono), 'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace",
        theme: {
          background: "#0B0D0B",
          foreground: "#D9D3C3",
          cursor: "#FFB224",
          cursorAccent: "#0B0D0B",
          selectionBackground: "#3A3F34",
          black: "#0B0D0B", brightBlack: "#6E7363",
          green: "#67C97C", yellow: "#FFB224", red: "#E5584E", cyan: "#8FB6C0",
          blue: "#8FB6C0", magenta: "#C88A4E", white: "#D9D3C3",
        },
        cursorBlink: true,
        scrollback: 3000,
        convertEol: true,
      });
      termRef.current = term;
      term.open(boxRef.current);
      try {
        const fit = new FitAddon();
        term.loadAddon(fit);
        fitRef.current = fit;
        setTimeout(() => { try { fit.fit(); } catch {} }, 60);
      } catch {}

      const write = (text: string) => term.write(text);
      offBus = terminalBus.on(nodeId, (text) => {
        // трекинг prompt: сообщение без \n, не потоковый символ ping
        if (!text.includes("\n") && !/^[!.U]$/.test(text)) promptRef.current = text;
        write(text);
      });
      offClear = terminalBus.onClear(nodeId, () => { term.clear(); write(promptRef.current); });

      const reprint = () => {
        term.write("\r\x1b[K" + promptRef.current + bufferRef.current);
      };

      const submit = () => {
        const line = bufferRef.current;
        bufferRef.current = "";
        histIdxRef.current = -1;
        if (line.trim()) {
          historyRef.current.push(line);
          if (historyRef.current.length > 100) historyRef.current.shift();
          useSim.getState().journalPush(nodeId, line);
        }
        term.write("\r\n");
        sendCli(nodeId, line);
      };

      term.onData((data: string) => {
        const b = bufferRef.current;
        if (data === "\r") { submit(); return; }
        if (data === "\u007f") {
          if (b.length) { bufferRef.current = b.slice(0, -1); term.write("\b \b"); }
          return;
        }
        if (data === "\u0003") {
          sendCliKey(nodeId, "ctrlc");
          bufferRef.current = "";
          return;
        }
        if (data === "\u0004") {
          sendCli(nodeId, "exit");
          return;
        }
        if (data === "\t") {
          if (inflightRef.current) return;
          inflightRef.current = true;
          requestComplete(nodeId, bufferRef.current, (r) => {
            inflightRef.current = false;
            if (r.completed) {
              bufferRef.current = r.completed;
              term.write("\r\x1b[K" + promptRef.current + bufferRef.current);
            } else if (r.lines && r.lines.length) {
              term.write("\r\n");
              for (const l of r.lines) term.write(l + "\r\n");
              term.write(promptRef.current + bufferRef.current);
            }
          });
          return;
        }
        if (data === "?") {
          if (inflightRef.current) return;
          inflightRef.current = true;
          requestHelp(nodeId, bufferRef.current + "?", (lines) => {
            inflightRef.current = false;
            if (lines.length) {
              term.write("\r\n");
              for (const l of lines) term.write(l + "\r\n");
            }
            term.write(promptRef.current + bufferRef.current);
          });
          return;
        }
        if (data === "\x1b[A") {
          const h = historyRef.current;
          if (h.length) {
            if (histIdxRef.current === -1) histIdxRef.current = h.length - 1;
            else histIdxRef.current = Math.max(0, histIdxRef.current - 1);
            bufferRef.current = h[histIdxRef.current] || "";
            reprint();
          }
          return;
        }
        if (data === "\x1b[B") {
          const h = historyRef.current;
          if (histIdxRef.current >= 0) {
            histIdxRef.current += 1;
            if (histIdxRef.current >= h.length) { histIdxRef.current = -1; bufferRef.current = ""; }
            else bufferRef.current = h[histIdxRef.current];
            reprint();
          }
          return;
        }
        if (data === "\x1b[C" || data === "\x1b[D") return;
        if (data === "\x0c") { term.clear(); return; }
        if (data >= " " && data !== "\u007f") {
          bufferRef.current += data;
          term.write(data);
        }
      });

      // старт: запрашиваем prompt пустой командой
      sendCli(nodeId, "");
      setTimeout(() => { try { fitRef.current?.fit(); } catch {} }, 200);
    });

    return () => {
      disposedRef.current = true;
      offBus?.();
      offClear?.();
      try { term?.dispose(); } catch {}
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  // при активации вкладки пересчитать размеры (терминал мог монтироваться скрытым)
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => { try { fitRef.current?.fit(); } catch {} }, 60);
    return () => clearTimeout(t);
  }, [visible]);

  // реакция на смену размера шрифта из настроек
  useEffect(() => {
    try { if (termRef.current?.options) termRef.current.options.fontSize = termFont; } catch {}
    const t = setTimeout(() => { try { fitRef.current?.fit(); } catch {} }, 40);
    return () => clearTimeout(t);
  }, [termFont]);

  return <div ref={boxRef} className="term-box" data-host={hostname} />;
}

export default function TerminalDock() {
  const terminals = useSim((s) => s.terminals);
  const nodes = useSim((s) => s.nodes);
  const closeTerminal = useSim((s) => s.closeTerminal);
  const termHeight = useSim((s) => s.termHeight);
  const setTermHeight = useSim((s) => s.setTermHeight);
  const termCollapsed = useSim((s) => s.termCollapsed);
  const setTermCollapsed = useSim((s) => s.setTermCollapsed);
  const [active, setActive] = useState<string | null>(null);
  const prevRef = useRef<string[]>([]);
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);

  useEffect(() => {
    const added = terminals.find((t) => !prevRef.current.includes(t));
    prevRef.current = terminals;
    if (added) { setActive(added); if (termCollapsed) setTermCollapsed(false); return; }
    if (!active && terminals.length) setActive(terminals[0]);
    if (active && !terminals.includes(active)) setActive(terminals[0] || null);
  }, [terminals, active, termCollapsed, setTermCollapsed]);

  const onDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setTermHeight(d.startH - (e.clientY - d.startY));
  };

  if (!terminals.length) return null;

  return (
    <div className="term-dock" style={{ height: termCollapsed ? 34 : termHeight }}>
      <div
        className="term-resize"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          dragRef.current = { startY: e.clientY, startH: termHeight };
        }}
        onPointerMove={onDragMove}
        onPointerUp={() => { dragRef.current = null; }}
        onDoubleClick={() => setTermCollapsed(!termCollapsed)}
        title="Потянуть для изменения высоты · двойной клик — свернуть"
      />
      <div className="term-tabs">
        {terminals.map((id) => {
          const n = nodes.find((x) => x.id === id);
          const isGuest = n?.guestMeta != null;
          return (
            <div
              key={id}
              className={`term-tab ${active === id ? "active" : ""}`}
              onClick={() => setActive(id)}
            >
              <span className={`dot ${n?.type === "router" || n?.type === "firewall" ? "r" : n?.type === "switch-l2" || n?.type === "switch-l3" || n?.type === "proxmox" ? "s" : "p"}`} />
              {isGuest ? `guest·${n?.guestMeta?.vmid}` : n?.hostname || id}
              <button
                className="term-close"
                onClick={(e) => { e.stopPropagation(); closeTerminal(id); }}
                title="Закрыть терминал"
              >×</button>
            </div>
          );
        })}
        <div className="term-tabs-hint">Tab — автодополнение · ? — справка · ↑↓ — история · Ctrl+C — прервать ping</div>
        <button className={`term-fold ${termCollapsed ? "closed" : ""}`} onClick={() => setTermCollapsed(!termCollapsed)} title="Свернуть/развернуть док-панель">
          {termCollapsed ? "▲" : "▼"}
        </button>
      </div>
      {!termCollapsed && (
        <div className="term-views">
          {terminals.map((id) => (
            <div key={id} className="term-view" style={{ display: active === id ? "block" : "none" }}>
              <TerminalView nodeId={id} visible={active === id} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
