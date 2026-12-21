"use client";

/* «Путь пакета» — разбор обработки пакета на каждом устройстве:
   pc-01 → sw-office → gw-01 → inet и обратно. На каждом хопе
   подсвечиваются реальные шаги (ARP, MAC-таблица, маршрут, NAT/PAT, TTL),
   в терминальной полосе копится журнал.
   Интерактив: клик по плееру — повтор пути; клик по конкретному хопу —
   «перемотка» к моменту его обработки. Параллакс-глубина: цепочка узлов
   и фоновая сетка чуть разъезжаются за указателем (мышь, без reduce-motion). */

import { useEffect, useRef, useState } from "react";
import Ico from "./Ico";

interface HopStep { at: number; text: string }
interface Hop { id: string; label: string; icon: string; led: string; steps: HopStep[] }
interface LogLine { at: number; who: string; text: string; ok?: boolean }
interface Segment { from: string; to: string; t0: number; t1: number }

const HOPS: Hop[] = [
  {
    id: "pc-01", label: "pc-01", icon: "desktop_windows", led: "#E5484D",
    steps: [
      { at: 0.3, text: "ARP who-has 10.10.10.1" },
      { at: 0.7, text: "echo request · TTL 64" },
    ],
  },
  {
    id: "sw-office", label: "sw-office", icon: "lan", led: "#148A50",
    steps: [
      { at: 1.75, text: "MAC fa0/3 → VLAN 10" },
      { at: 2.15, text: "forward → Gi0/1" },
    ],
  },
  {
    id: "gw-01", label: "gw-01", icon: "router", led: "#53C7AE",
    steps: [
      { at: 3.15, text: "route 0.0.0.0/0 via isp" },
      { at: 3.55, text: "NAT → 203.0.113.7 · TTL 63" },
    ],
  },
  {
    id: "inet", label: "inet", icon: "public", led: "#8A94A6",
    steps: [{ at: 4.55, text: "echo delivered · 12 ms" }],
  },
];

const LOG: LogLine[] = [
  { at: 0.3, who: "pc-01", text: "ARP who-has 10.10.10.1 — broadcast в VLAN 10" },
  { at: 0.7, who: "pc-01", text: "ICMP echo request 10.10.10.23 → 203.0.113.7 · TTL 64" },
  { at: 1.75, who: "sw-office", text: "MAC-таблица: fa0/3 → VLAN 10 · forward Gi0/1" },
  { at: 3.15, who: "gw-01", text: "маршрут: 0.0.0.0/0 via 203.0.113.1" },
  { at: 3.55, who: "gw-01", text: "NAT/PAT: 10.10.10.23 → 203.0.113.7:40001 · TTL 63" },
  { at: 4.55, who: "inet", text: "echo delivered · RTT 12 ms" },
  { at: 4.9, who: "inet", text: "ICMP echo reply 203.0.113.7 → 203.0.113.7:40001" },
  { at: 5.85, who: "gw-01", text: "обратная трансляция NAT: 203.0.113.7:40001 → 10.10.10.23" },
  { at: 6.75, who: "sw-office", text: "MAC-таблица: Gi0/1 → fa0/3 · VLAN 10" },
  { at: 7.65, who: "pc-01", text: "echo reply принят · RTT 12 ms", ok: true },
];

/* запрос: pc → sw → gw → inet; ответ: inet → gw → sw → pc */
const REQ_SEGMENTS: Segment[] = [
  { from: "pc-01", to: "sw-office", t0: 0.95, t1: 1.7 },
  { from: "sw-office", to: "gw-01", t0: 2.3, t1: 3.1 },
  { from: "gw-01", to: "inet", t0: 3.7, t1: 4.5 },
];
const REP_SEGMENTS: Segment[] = [
  { from: "inet", to: "gw-01", t0: 5.0, t1: 5.8 },
  { from: "gw-01", to: "sw-office", t0: 6.0, t1: 6.7 },
  { from: "sw-office", to: "pc-01", t0: 6.9, t1: 7.6 },
];
const CYCLE = 8.6;
const REQ_VISIBLE: [number, number] = [0.1, 4.9];
const REP_VISIBLE: [number, number] = [4.9, 7.9];

/* глобальный порядок шагов: шаг зажжён, когда его индекс < litCount */
const STEP_AT = HOPS.flatMap((h) => h.steps.map((s) => s.at)).sort((a, b) => a - b);

export default function PacketJourney() {
  const stageRef = useRef<HTMLDivElement>(null);
  const chainRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLSpanElement>(null);
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const reqRef = useRef<HTMLDivElement>(null);
  const repRef = useRef<HTMLDivElement>(null);

  /* часы и счётчики живут в рефах — ре-рендер только на пересечении «за cues» */
  const timeRef = useRef(0);
  const pausedRef = useRef(false);
  const litRef = useRef(-1);
  const logsRef = useRef(-1);
  const [paused, setPaused] = useState(false);
  const [litCount, setLitCount] = useState(0);
  const [logCount, setLogCount] = useState(0);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const centers: Record<string, { x: number; y: number }> = {};
    /* цель и текущее значение параллакса за указателем (нормированные -1..1) */
    let ptx = 0, pty = 0, ppx = 0, ppy = 0;

    const measure = () => {
      const sr = stage.getBoundingClientRect();
      for (const h of HOPS) {
        const el = nodeRefs.current[h.id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        /* компенсируем текущий сдвиг цепочки, чтобы центры не «поплыли» */
        centers[h.id] = {
          x: r.left - sr.left + r.width / 2 - ppx * 7,
          y: r.top - sr.top + r.height / 2 - ppy * 5,
        };
      }
    };

    const place = (el: HTMLDivElement | null, id: string) => {
      const c = centers[id];
      if (el && c) {
        el.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)`;
        el.style.opacity = "1";
      }
    };

    if (reduced) {
      /* статичный кадр: все шаги и журнал видны, пакеты на местах */
      setLitCount(STEP_AT.length);
      setLogCount(LOG.length);
      measure();
      place(reqRef.current, "inet");
      place(repRef.current, "pc-01");
      if (progressRef.current) progressRef.current.style.width = "100%";
      return;
    }

    let raf = 0;
    let running = false;
    let disposed = false;
    let last = 0;

    const posAt = (t: number, segs: Segment[], startId: string, endId: string) => {
      if (t <= segs[0].t0) return centers[startId];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (t >= s.t0 && t <= s.t1) {
          const a = centers[s.from];
          const b = centers[s.to];
          if (!a || !b) return a ?? b;
          const k = (t - s.t0) / (s.t1 - s.t0);
          const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          return { x: a.x + (b.x - a.x) * ease, y: a.y + (b.y - a.y) * ease };
        }
        const next = segs[i + 1];
        if (next && t > s.t1 && t < next.t0) return centers[s.to];
      }
      return centers[endId];
    };

    const frame = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!pausedRef.current) timeRef.current = (timeRef.current + dt) % CYCLE;
      const t = timeRef.current;

      /* параллакс: цепочка следует за указателем, фоновая сетка — навстречу */
      ppx += (ptx - ppx) * 0.06;
      ppy += (pty - ppy) * 0.06;
      if (chainRef.current) {
        chainRef.current.style.transform = `translate3d(${(ppx * 7).toFixed(2)}px, ${(ppy * 5).toFixed(2)}px, 0)`;
      }
      if (gridRef.current) {
        gridRef.current.style.transform = `translate3d(${(ppx * -14).toFixed(2)}px, ${(ppy * -9).toFixed(2)}px, 0)`;
      }
      if (progressRef.current) progressRef.current.style.width = `${((t / CYCLE) * 100).toFixed(2)}%`;

      const req = reqRef.current;
      if (req) {
        const vis = t >= REQ_VISIBLE[0] && t <= REQ_VISIBLE[1];
        req.style.opacity = vis ? "1" : "0";
        if (vis) {
          const p = posAt(t, REQ_SEGMENTS, "pc-01", "inet");
          if (p) req.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
        }
      }
      const rep = repRef.current;
      if (rep) {
        const vis = t >= REP_VISIBLE[0] && t <= REP_VISIBLE[1];
        rep.style.opacity = vis ? "1" : "0";
        if (vis) {
          const p = posAt(t, REP_SEGMENTS, "inet", "pc-01");
          if (p) rep.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
        }
      }

      const nlit = STEP_AT.filter((at) => at <= t).length;
      const nlogs = LOG.filter((l) => l.at <= t).length;
      if (nlit !== litRef.current) { litRef.current = nlit; setLitCount(nlit); }
      if (nlogs !== logsRef.current) { logsRef.current = nlogs; setLogCount(nlogs); }
    };

    const start = () => {
      if (running || disposed) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    /* параллакс за указателем — только мышь */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = stage.getBoundingClientRect();
      ptx = ((e.clientX - r.left) / r.width) * 2 - 1;
      pty = ((e.clientY - r.top) / r.height) * 2 - 1;
    };

    measure();
    /* шрифты догружаются после первого кадра — перемеряем узлы */
    const t1 = window.setTimeout(measure, 350);
    const t2 = window.setTimeout(measure, 900);
    const ro = new ResizeObserver(measure);
    ro.observe(stage);

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !document.hidden) start();
        else stop();
      },
      { threshold: 0.2 },
    );
    io.observe(stage);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    stage.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      disposed = true;
      stop();
      io.disconnect();
      ro.disconnect();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      document.removeEventListener("visibilitychange", onVis);
      stage.removeEventListener("pointermove", onMove);
    };
  }, []);

  const restart = () => {
    timeRef.current = 0;
    litRef.current = -1;
    logsRef.current = -1;
    pausedRef.current = false;
    setPaused(false);
    setLitCount(0);
    setLogCount(0);
  };

  /* клик по хопу: перемотка к началу его обработки */
  const seekHop = (hop: Hop) => (e: React.MouseEvent) => {
    e.stopPropagation();
    const at = hop.steps[0].at;
    timeRef.current = Math.max(0, at - 0.12);
    const nlit = STEP_AT.filter((a) => a <= timeRef.current).length;
    const nlogs = LOG.filter((l) => l.at <= timeRef.current).length;
    litRef.current = nlit;
    logsRef.current = nlogs;
    setLitCount(nlit);
    setLogCount(nlogs);
  };

  const togglePause = (e: React.MouseEvent) => {
    e.stopPropagation();
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  return (
    <div
      className="sa-journey"
      ref={stageRef}
      onClick={restart}
      role="button"
      tabIndex={0}
      aria-label="Путь пакета: клик по плееру — повтор, клик по хопу — перемотка"
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          restart();
        }
      }}
    >
      <div className="sa-journey-head">
        <span className="sa-journey-title">
          <i /> путь пакета · обработка на каждом хопе
        </span>
        <span className="sa-journey-flow">ICMP echo · 10.10.10.23 → 203.0.113.7</span>
        <button
          type="button"
          className="sa-journey-pause"
          aria-label={paused ? "Продолжить" : "Пауза"}
          title={paused ? "Продолжить" : "Пауза"}
          onClick={togglePause}
        >
          <Ico n={paused ? "play_arrow" : "pause"} />
        </button>
      </div>

      <div className="sa-journey-stage">
        {/* дальняя плоскость: светящаяся сетка уходит за указателем навстречу цепочке */}
        <div className="sa-journey-grid" ref={gridRef} aria-hidden="true" />
        <div className="sa-journey-chain" ref={chainRef}>
          {HOPS.map((h, i) => (
            <div className="sa-j-hop-wrap" key={h.id}>
              <div className="sa-j-hop" onClick={seekHop(h)} title={`Перемотать к обработке на ${h.label}`}>
                <div className="sa-j-node" ref={(el) => { nodeRefs.current[h.id] = el; }}>
                  <i className="sa-j-led" style={{ background: h.led, boxShadow: `0 0 8px ${h.led}` }} />
                  <Ico n={h.icon} />
                  {h.label}
                </div>
                <div className="sa-j-steps">
                  {h.steps.map((s) => {
                    const lit = STEP_AT.indexOf(s.at) < litCount;
                    return (
                      <span key={s.text} className={`sa-j-step${lit ? " on" : ""}`}>
                        {s.text}
                      </span>
                    );
                  })}
                </div>
              </div>
              {i < HOPS.length - 1 && <div className="sa-j-cable" aria-hidden="true" />}
            </div>
          ))}
        </div>
        <div className="sa-j-packet req" ref={reqRef} aria-hidden="true" />
        <div className="sa-j-packet rep" ref={repRef} aria-hidden="true" />
      </div>

      {/* прогресс цикла — обновляется в rAF, без ре-рендеров */}
      <span className="sa-journey-progress" aria-hidden="true">
        <i ref={progressRef} />
      </span>

      <div className="sa-journey-log">
        {LOG.map((l, i) => (
          <div key={l.text} className={`sa-j-log-line${i < logCount ? " on" : ""}${l.ok ? " ok" : ""}`}>
            <span className="sa-j-log-who">{l.who}</span>
            <span className="sa-j-log-text">{l.text}</span>
          </div>
        ))}
      </div>

      <span className="sa-journey-hint">клик по хопу — перемотка · клик по плееру — повтор</span>
    </div>
  );
}
