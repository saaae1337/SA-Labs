/* SA Labs — плавающее окно «Отчёт трассировки».
   Полный путь пакета от источника до назначения: каждый хоп с деталями
   обработки (ARP, решение L2/L3, NAT, ACL) и вердиктом трассировки. */
"use client";
import React, { useEffect, useRef } from "react";
import { useSim } from "@/lib/store";
import { suggestWinPos, clampWinRect } from "@/lib/sim/winlayout";

const TYPE_RU: Record<string, string> = {
  pc: "ПК", server: "сервер", laptop: "ноутбук", phone: "телефон",
  "switch-l2": "коммутатор L2", "switch-l3": "коммутатор L3", router: "роутер",
  firewall: "файрвол", proxmox: "гипервизор", nas: "NAS", pdu: "PDU",
  printer: "принтер", ap: "точка доступа", cloud: "облако ISP", mikrotik: "MikroTik hEX",
};

export default function TraceReport() {
  const open = useSim((s) => s.traceReportOpen);
  const result = useSim((s) => s.pathResult);
  const running = useSim((s) => s.pathRunning);
  const pathFrom = useSim((s) => s.pathFrom);
  const pathDst = useSim((s) => s.pathDst);
  const nodes = useSim((s) => s.nodes);
  const close = useSim((s) => s.setTraceReport);
  const clearPath = useSim((s) => s.clearPath);
  const focusWin = useSim((s) => s.focusWin);
  const zWin = useSim((s) => s.winZ["trace"]);
  const zTop = useSim((s) => s.winZTop);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const posRef = useRef<{ x: number; y: number } | null>(null);
  const [, force] = React.useReducer((x) => x + 1, 0);

  // при изменении размера экрана окно возвращается в пределы видимости
  useEffect(() => {
    const onReflow = () => {
      if (posRef.current) posRef.current = clampWinRect(posRef.current.x, posRef.current.y, 430, 380);
      force();
    };
    window.addEventListener("salabs-reflow", onReflow);
    return () => window.removeEventListener("salabs-reflow", onReflow);
  }, []);

  /* закрыли отчёт — забываем позицию: при повторном открытии каскад считается
     заново относительно текущих окон, а не тех, что были в прошлый раз */
  useEffect(() => {
    if (!open) posRef.current = null;
  }, [open]);

  if (!open) return null;

  // первое открытие — каскад в безопасной зоне (не поверх палитры и других окон)
  const pos = posRef.current || (posRef.current = suggestWinPos(430, 380));
  const srcName = nodes.find((n) => n.id === pathFrom)?.hostname || "—";
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    posRef.current = clampWinRect(e.clientX - d.dx, e.clientY - d.dy, 430, 380);
    force();
  };
  const onPointerUp = () => { dragRef.current = null; };

  const hops = result?.hops || [];
  const ipHops = hops.filter((h) => h.iface || h.via).length;

  return (
    <div className={`term-win trace-win ${zWin != null && zWin === zTop ? "ontop" : ""}`} style={{ left: pos.x, top: pos.y, zIndex: zWin ?? 420 }}
      onPointerDownCapture={() => focusWin("trace")}>
      <div className="term-win-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        style={{ cursor: "grab" }} title="Перетащить">
        <span className="dot r" />
        <b>Отчёт трассировки</b>
        <span className="term-win-sub">{srcName} → {pathDst || "…"}</span>
        <span className="tb-spacer" />
        <button className="term-win-btn close" onClick={(e) => { e.stopPropagation(); close(false); }} title="Закрыть отчёт">×</button>
      </div>
      <div className="trace-win-body">
        <div className={`trace-status ${running ? "run" : result?.complete ? "ok" : "err"}`}>
          {running
            ? <span className="trace-action-live"><span className="live-dot" /> трассировка выполняется…</span>
            : result?.complete
              ? <>путь найден · {hops.length} хоп. устройств · {ipHops} L3-переходов · пакет прошёл от и до</>
              : <>путь не найден: {result?.reason || "причина неизвестна"}</>}
        </div>
        {result?.complete && (
          <div className="trace-ledger">
            {hops.map((h, i) => (
              <div key={i} className="trace-hop">
                <div className="trace-hop-row">
                  <span className="trace-hop-num">{i + 1}</span>
                  <span className="trace-hop-name">{h.hostname}</span>
                  <span className="trace-hop-type">{TYPE_RU[h.type] || h.type}</span>
                  {h.iface && <span className="mono dim">· {h.iface}</span>}
                  {h.via && <span className="mono dim">via {h.via}</span>}
                </div>
                {h.detail?.length ? (
                  <div className="trace-hop-detail">
                    {h.detail.map((d, j) => <div key={j} className="trace-detail-line">{d}</div>)}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
        {!running && !result && (
          <div className="trace-fail-note dim">
            Трассировка ещё не запускалась в этой сессии. Выберите устройство,
            укажите IP назначения и нажмите «Путь» — здесь появится полная
            цепочка обработки пакета с действиями каждого узла.
          </div>
        )}
        {!running && result && !result.complete && (
          <div className="trace-fail-note dim">
            Проверьте: включены ли интерфейсы и питание, есть ли маршрут/шлюз,
            пропускает ли ACL. Кадры, отброшенные по пути, видны в журнале «Пакеты».
          </div>
        )}
        <div className="trace-win-foot">
          <span className="dim">полная цепочка обработки: ARP → L2-коммутация → маршрут → NAT/ACL</span>
          <span className="tb-spacer" />
          <button className="btn tiny ghost" onClick={() => { clearPath(); }}>Сбросить</button>
        </div>
      </div>
    </div>
  );
}
