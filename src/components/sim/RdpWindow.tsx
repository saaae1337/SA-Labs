/* SA Labs — клиент удалённого рабочего стола (mstsc 1:1):
   окно входа с адресом, проверка целей (Windows + RDP + файрвол),
   полноэкранная RDP-сессия с реальным GUI целевого узла. */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { requestTables, useSim } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import WindowsDesktop from "./WindowsDesktop";
import { suggestWinPos, clampWinRect, safeWidth } from "@/lib/sim/winlayout";

type Phase = "login" | "connecting" | "session" | "error";

export default function RdpWindow() {
  const win = useSim((s) => s.rdpWin);
  const closeRdp = useSim((s) => s.closeRdp);
  const connectRdp = useSim((s) => s.connectRdp);
  const setRdpAddr = useSim((s) => s.setRdpAddr);
  const focusWin = useSim((s) => s.focusWin);
  const zWin = useSim((s) => s.winZ["rdp"]);
  const zTop = useSim((s) => s.winZTop);
  const nodes = useSim((s) => s.nodes);
  const [tables, setTables] = useState<NodeTables | null>(null);
  const [phase, setPhase] = useState<Phase>("login");
  const [err, setErr] = useState<string | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  /* позиция открытия вычисляется ОДИН РАЗ (при первом рендере открытого окна):
     на повторных рендерах suggestWinPos видел бы собственный элемент .rdp в DOM,
     считал бы место занятым самим собой и скакал бы по экрану */
  const openPosRef = useRef<{ x: number; y: number } | null>(null);

  const target = win?.connectedTo ? nodes.find((n) => n.id === win.connectedTo) : undefined;

  /* при изменении размера экрана окно возвращается в пределы видимости.
     ВАЖНО: до первого открытия окна позицию не занимаем — salabs-reflow
     срабатывает и при загрузке страницы, и позиция, вычисленная «впустую»
     (когда других окон ещё нет), запомнилась бы и открылась поверх них. */
  useEffect(() => {
    const onReflow = () => setPos((p) => (p ? clampWinRect(p.x, p.y, 720, 500) : p));
    window.addEventListener("salabs-reflow", onReflow);
    return () => window.removeEventListener("salabs-reflow", onReflow);
  }, []);

  /* закрыли окно — забываем позицию: при повторном открытии свежий каскад
     относительно текущей раскладки, а не той, что была при прошлом сеансе */
  useEffect(() => {
    if (!win) {
      openPosRef.current = null;
      setPos(null);
    }
  }, [win]);

  useEffect(() => {
    if (!target) return;
    setPhase("connecting");
    requestTables(target.id, (t) => {
      setTables(t);
      const w = t?.windows;
      if (!t?.powered || t.os?.state !== "ready") {
        setErr(`${target.hostname}: целевой компьютер недоступен (нет питания или ОС не установлена)`);
        setPhase("error");
        return;
      }
      if (w && !w.rdpEnabled) {
        setErr(`${target.hostname}: RDP отключён. Включите в Параметры → Удалённый рабочий стол (или reg add … fDenyTSConnections /d 0)`);
        setPhase("error");
        return;
      }
      if (w?.firewall?.enabled) {
        const rule = w.firewall.rules.find((r) => r.name.includes("Remote Desktop"));
        if (rule && !rule.enabled) {
          setErr(`${target.hostname}: брандмауэр Windows блокирует TCP 3389 (правило «Remote Desktop» выключено)`);
          setPhase("error");
          return;
        }
      }
      setPhase("session");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id]);

  useEffect(() => {
    setPhase("login");
    setErr(null);
    setTables(null);
  }, [win?.connectedTo]);

  if (!win) return null;

  // первое открытие — каскад в безопасной зоне; ширина подгоняется под неё же
  const boxW = Math.min(720, safeWidth() - 12);
  const p = pos || openPosRef.current || (openPosRef.current = suggestWinPos(boxW, 500));
  const geom = { left: p.x, top: p.y, width: boxW, height: 500 };

  const onDragStart = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { dx: e.clientX - p.x, dy: e.clientY - p.y };
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setPos(clampWinRect(e.clientX - dragRef.current.dx, e.clientY - dragRef.current.dy, boxW, 500));
  };
  const onDragUp = () => { dragRef.current = null; };

  return (
    <div className={`rdp ${phase === "session" ? "full" : ""} ${zWin != null && zWin === zTop ? "ontop" : ""}`}
      style={{ ...(geom as any), zIndex: zWin ?? 420 }}
      onPointerDownCapture={() => focusWin("rdp")}>
      {phase === "session" && target ? (
        <>
          <div className="rdp-bar" onPointerDown={phase === "session" ? onDragStart : undefined} onPointerMove={onDragMove} onPointerUp={onDragUp} title="Перетащите окно">
            <span className="rdp-dot ok" />
            <b>RDP — {win.addr}</b>
            <span className="dim small">{target.hostname} · {tables?.windows?.domain ? `${tables.windows.domain.netbios}\\Administrator` : "Администратор"} · подпись: SA Labs sim</span>
            <span className="tb-spacer" />
            <button className="dw-btn" onClick={() => { setPhase("login"); setErr(null); closeRdp(); }} title="Завершить сеанс">Отключиться</button>
          </div>
          <div className="rdp-session">
            <WindowsDesktop nodeId={target.id} />
          </div>
        </>
      ) : (
        <>
          <div className="rdp-head" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragUp}>
            <span className="rdp-ico">🖥</span>
            <b>Подключение к удалённому рабочему столу</b>
            <span className="tb-spacer" />
            <button className="dw-btn" onClick={closeRdp} title="Закрыть">×</button>
          </div>
          <div className="rdp-body">
            <div className="rdp-panel">
              <div className="rdp-row">
                <label>Компьютер:</label>
                <input
                  className="rdp-addr"
                  placeholder="IP-адрес узла Windows, например 192.168.1.50"
                  value={win.addr}
                  onChange={(e) => setRdpAddr(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && win.addr) connectRdp(win.addr); }}
                  spellCheck={false}
                />
              </div>
              <div className="rdp-row">
                <label>Пользователь:</label>
                <input className="rdp-addr" value="SA-Labs\\Администратор" readOnly />
              </div>
              <div className="rdp-actions">
                <button className="btn small primary" disabled={!win.addr.trim() || phase === "connecting"} onClick={() => connectRdp(win.addr)}>
                  Подключить
                </button>
                <button className="btn small ghost" onClick={closeRdp}>Отмена</button>
              </div>
              {phase === "connecting" && <div className="rdp-status">Подключение к {win.addr}…</div>}
              {phase === "error" && (
                <div className="rdp-error">
                  <b>Не удается подключиться к удаленному компьютеру</b>
                  <p>{err}</p>
                  <p className="dim">Проверьте: питание узла, включённый RDP (Параметры → Удалённый рабочий стол) и правило брандмауэра TCP 3389.</p>
                </div>
              )}
              <div className="rdp-hint">
                <b>Как это работает:</b> RDP-клиент сканирует сеть симуляции, проверяет ОС Windows, включённый
                fDenyTSConnections и правило «Remote Desktop» брандмауэра — как настоящий mstsc. В сессии доступен
                полный рабочий стол целевого узла: Параметры, Диспетчер серверов, PowerShell.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
