/* SA Labs — лёгкий интерактивный терминал (строчный, без xterm) для встраивания:
   консоль PVE (Shell / noVNC-консоль ВМ / терминал CT), PowerShell в Windows GUI,
   удалённые сессии. Живёт на terminalBus — как xterm-панель. */
"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { sendCli, sendCliKey, useSim } from "@/lib/store";
import { terminalBus } from "@/lib/terminal-bus";

const MAX_LINES = 500;

export default function MiniTerm({
  nodeId,
  extraListen,
  title,
  className,
  onInputPrefix,
  fontSize = 12,
}: {
  nodeId: string;
  /** дополнительные узлы, вывод которых показывать в этом терминале (гости PVE: <host>-v<vmid>) */
  extraListen?: string[];
  title?: string;
  className?: string;
  onInputPrefix?: () => string;
  fontSize?: number;
}) {
  const [, force] = useState(0);
  const [input, setInput] = useState("");
  const [hist, setHist] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const linesRef = useRef<{ text: string; open?: boolean; dim?: boolean }[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const node = useSim((s) => s.nodes.find((n) => n.id === nodeId));

  useEffect(() => {
    const offs: (() => void)[] = [];
    const handle = (text: string) => {
      const arr = linesRef.current;
      const push = (t: string, open: boolean) => arr.push({ text: t, open });
      if (text.endsWith("\n")) {
        for (const seg of text.slice(0, -1).split("\n")) push(seg, false);
      } else if (text.includes("\n")) {
        const segs = text.split("\n");
        for (let i = 0; i < segs.length - 1; i++) push(segs[i], false);
        const tail = segs[segs.length - 1];
        if (tail) {
          if (arr.length && arr[arr.length - 1].open) { arr[arr.length - 1].text += tail; }
          else push(tail, true);
        }
      } else {
        if (arr.length && arr[arr.length - 1].open) arr[arr.length - 1].text += text;
        else push(text, true);
      }
      if (arr.length > MAX_LINES) arr.splice(0, arr.length - MAX_LINES);
      force((x) => x + 1);
      requestAnimationFrame(() => { if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight; });
    };
    for (const id of [nodeId, ...(extraListen || [])]) {
      offs.push(terminalBus.on(id, handle));
      offs.push(terminalBus.onClear(id, () => { linesRef.current = []; force((x) => x + 1); }));
    }
    return () => offs.forEach((f) => f());
  }, [nodeId, extraListen?.join("|")]);

  const submit = useCallback((line: string) => {
    linesRef.current.push({ text: line, open: false });
    if (line.trim()) setHist((h) => [...h.slice(-40), line]);
    setHistIdx(-1);
    setInput("");
    sendCli(nodeId, line);
    requestAnimationFrame(() => { if (boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight; });
  }, [nodeId]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit(input);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const idx = histIdx < 0 ? hist.length - 1 : Math.max(0, histIdx - 1);
      if (hist[idx] != null) { setHistIdx(idx); setInput(hist[idx]); }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (histIdx >= 0 && histIdx < hist.length - 1) { setHistIdx(histIdx + 1); setInput(hist[histIdx + 1]); }
      else { setHistIdx(-1); setInput(""); }
    } else if (e.key === "c" && e.ctrlKey) {
      e.preventDefault();
      sendCliKey(nodeId, "ctrlc");
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      linesRef.current = [];
      force((x) => x + 1);
    }
  };

  const prefix = onInputPrefix ? onInputPrefix() : node?.hostname ? `${node.hostname}> ` : "> ";

  return (
    <div className={`miniterm ${className || ""}`} onClick={() => inputRef.current?.focus()}>
      {title && <div className="miniterm-title">{title}</div>}
      <div className="miniterm-out" ref={boxRef} style={{ fontSize }}>
        {linesRef.current.map((l, i) => (
          <div key={i} className={`miniterm-line ${l.dim ? "dim" : ""}`}>{l.text || " "}</div>
        ))}
        {/* если последняя строка вывода уже оканчивается приглашением — ввод продолжаем на ней,
            без дублирования префикса */}
        {(() => {
          const arr = linesRef.current;
          const last = arr.length ? arr[arr.length - 1].text : "";
          const lastIsPrompt = /(PS\s+[^>]*>|[#>$])\s*$/.test(last.trimEnd());
          return (
            <div className="miniterm-inrow">
              {!lastIsPrompt && <span className="miniterm-ps1">{prefix}</span>}
              <input
                ref={inputRef}
                className="miniterm-input"
                value={input}
                spellCheck={false}
                autoFocus
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKey}
              />
            </div>
          );
        })()}
      </div>
    </div>
  );
}
