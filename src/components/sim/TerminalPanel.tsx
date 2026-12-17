/* SA Labs — плавающие окна терминалов (xterm.js).
   Каждое окно: перетаскивается за заголовок, растягивается, сворачивается,
   разворачивается; z-порядок = порядок в списке terminals. */
"use client";
import React, { useEffect, useRef } from "react";
import { useSim, sendCli, sendCliKey, requestComplete, requestHelp } from "@/lib/store";
import { TermGeom } from "@/lib/store";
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

/* палитра терминала — тёмный экран как код-блоки документации (#121317) */
const TERM_THEME = {
  background: "#121317",
  foreground: "#E8EAED",
  cursor: "#8AB4F8",
  cursorAccent: "#121317",
  selectionBackground: "#2E3B52",
  black: "#121317", brightBlack: "#8B909C",
  green: "#81C995", yellow: "#FDD663", red: "#F28B82", cyan: "#78D9EC",
  blue: "#8AB4F8", magenta: "#C58AF9", white: "#E8EAED",
};

function TerminalView({ nodeId }: { nodeId: string }) {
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
        theme: TERM_THEME,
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

  // реакция на смену размера шрифта из настроек
  useEffect(() => {
    try { if (termRef.current?.options) termRef.current.options.fontSize = termFont; } catch {}
    const t = setTimeout(() => { try { fitRef.current?.fit(); } catch {} }, 40);
    return () => clearTimeout(t);
  }, [termFont]);

  return <div ref={boxRef} className="term-box" data-host={hostname} />;
}

function TerminalWindow({ nodeId }: { nodeId: string }) {
  const nodes = useSim((s) => s.nodes);
  const geom = useSim((s) => s.termGeom[nodeId]);
  const terminals = useSim((s) => s.terminals);
  const closeTerminal = useSim((s) => s.closeTerminal);
  const setTermGeom = useSim((s) => s.setTermGeom);
  const toggleTermMin = useSim((s) => s.toggleTermMin);
  const toggleTermMax = useSim((s) => s.toggleTermMax);
  const focusTerminal = useSim((s) => s.focusTerminal);
  const focusWin = useSim((s) => s.focusWin);
  const zWin = useSim((s) => s.winZ[`term:${nodeId}`]);
  const zTop = useSim((s) => s.winZTop);
  const dragRef = useRef<{ mode: "move" | "resize"; dx: number; dy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const wasMinRef = useRef(false);

  const node = nodes.find((n) => n.id === nodeId);
  const isGuest = node?.guestMeta != null;
  // активное окно (последний клик) всегда получает верхний слой через winZ;
  // порядок в списке — только запасной вариант до первого фокуса
  const z = zWin ?? 400 + terminals.indexOf(nodeId);
  const zKey = `term:${nodeId}`;

  if (!geom) return null;

  const onPointerDown = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    if (geom.min) return;
    e.stopPropagation();
    try { (e.target as Element).setPointerCapture?.(e.pointerId); } catch { /* указатель уже неактивен */ }
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = mode === "move"
      ? { mode, dx: e.clientX - rect.left, dy: e.clientY - rect.top }
      : { mode, dx: rect.right - e.clientX, dy: rect.bottom - e.clientY };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.mode === "move") {
      setTermGeom(nodeId, {
        x: Math.max(0, e.clientX - d.dx),
        y: Math.max(0, e.clientY - d.dy),
      });
    } else {
      const rect = boxRef.current?.getBoundingClientRect();
      if (!rect) return;
      setTermGeom(nodeId, {
        w: Math.max(380, e.clientX + d.dx - rect.left),
        h: Math.max(200, e.clientY + d.dy - rect.top),
      });
    }
  };

  const onPointerUp = () => { dragRef.current = null; };

  // пересчёт xterm после раскрытия из минимизированного состояния
  if (geom.min !== wasMinRef.current) {
    wasMinRef.current = geom.min;
    if (!geom.min) setTimeout(() => { try { (boxRef.current?.querySelector(".xterm") as any)?.fit?.(); } catch {} }, 60);
  }

  const style: React.CSSProperties = geom.max
    ? { left: 8, top: 8, width: "calc(100vw - 16px)", height: "calc(100vh - 16px)", zIndex: z }
    : geom.min
      ? { left: geom.x, top: geom.y, width: 300, height: 34, zIndex: z }
      : { left: geom.x, top: geom.y, width: geom.w, height: geom.h, zIndex: z };

  return (
    <div
      className={`term-win ${geom.min ? "min" : ""} ${zWin != null && zWin === zTop ? "ontop" : ""}`}
      style={style}
      ref={boxRef}
      onPointerDownCapture={() => { focusTerminal(nodeId); focusWin(zKey); }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <div
        className="term-win-head"
        onPointerDown={onPointerDown("move")}
        onDoubleClick={() => toggleTermMin(nodeId)}
        title="Перетащить · двойной клик — свернуть"
      >
        <span className={`dot ${node?.type === "router" || node?.type === "firewall" ? "r" : node?.type === "switch-l2" || node?.type === "switch-l3" || node?.type === "proxmox" ? "s" : "p"}`} />
        <b>{isGuest ? `guest·${node?.guestMeta?.vmid}` : node?.hostname || nodeId}</b>
        <span className="term-win-sub">{isGuest ? node?.guestMeta?.kind.toUpperCase() : node?.type || ""}</span>
        <span className="tb-spacer" />
        <button className="term-win-btn" onClick={() => toggleTermMin(nodeId)} title="Свернуть">−</button>
        {!geom.min && (
          <button className="term-win-btn" onClick={() => toggleTermMax(nodeId)} title={geom.max ? "Вернуть размер" : "Развернуть"}>{geom.max ? "❐" : "▢"}</button>
        )}
        <button className="term-win-btn close" onClick={(e) => { e.stopPropagation(); closeTerminal(nodeId); }} title="Закрыть терминал">×</button>
      </div>
      {!geom.min && (
        <>
          <div className="term-win-view">
            <TerminalView nodeId={nodeId} />
          </div>
          <div className="term-win-foot">Tab — дополнение · ? — справка · ↑↓ — история · Ctrl+C — прервать</div>
          <div
            className="term-win-resize"
            onPointerDown={onPointerDown("resize")}
            title="Растянуть под свои нужды"
          />
        </>
      )}
    </div>
  );
}

export default function TerminalWindows() {
  const terminals = useSim((s) => s.terminals);
  return (
    <>
      {terminals.map((id) => <TerminalWindow key={id} nodeId={id} />)}
    </>
  );
}
