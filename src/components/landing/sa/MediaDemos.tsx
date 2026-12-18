"use client";

/* Четыре «медиа-карточки» для секции возможностей (аналог фото/видео
   в живых демонстрационных карточках). Всё живое: автопечать CLI,
   трассировка по хопам, чек-лист миссии, стойка с LED. */

import { useEffect, useRef, useState, type RefObject } from "react";

/* Хук «карточка действительно видна»: таймеры демо стартуют только когда
   карточка хотя бы на 35% вошла в экран, а не при монтировании (иначе
   пользователь приходил на середину цикла). */
function useLiveInView(ref: RefObject<HTMLElement | null>, threshold = 0.35): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLive(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setLive(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return live;
}

/* ---------------- Терминал: автопечать реальных сессий ---------------- */

const SESSIONS: { shell: string; lines: Array<[string, string]> }[] = [
  {
    shell: "gw-01 · Cisco IOS 15.x",
    lines: [
      ["gw-01>", "show ip interface brief | include up"],
      ["", "Interface              IP-Address      Status  Protocol"],
      ["", "GigabitEthernet0/0     203.0.113.1     up      up"],
      ["", "GigabitEthernet0/1     10.10.0.1       up      up"],
      ["gw-01>", "conf t"],
      ["gw-01(config)#", "ip route 0.0.0.0 0.0.0.0 203.0.113.254"],
      ["gw-01(config)#", "end"],
      ["gw-01#", "wr"],
      ["", "Building configuration... [OK]"],
    ],
  },
  {
    shell: "mikrotik-hex · RouterOS 7",
    lines: [
      ["[admin@mikrotik-hex] >", "/ip address print"],
      ["", "Flags: D - dynamic; # ADDRESS INTERFACE"],
      ["", "  0 192.168.88.1/24   bridge-lan"],
      ["", "  1 10.5.0.2/30       ether1-wan"],
      ["[admin@mikrotik-hex] >", "/ip firewall nat add chain=srcnat out-interface=ether1-wan"],
      ["", "                      action=masquerade"],
      ["[admin@mikrotik-hex] >", "/ping 8.8.8.8"],
      ["", "  SEQ HOST       SIZE TTL TIME  STATUS"],
      ["", "    0 8.8.8.8       56  57 12ms"],
    ],
  },
  {
    shell: "pve-01 · Proxmox VE 8.2",
    lines: [
      ["root@pve-01:~#", "qm list"],
      ["", "VMID NAME    STATUS   MEM(MB)"],
      ["", "101  srv-web running  2048"],
      ["", "102  srv-db  running  4096"],
      ["root@pve-01:~#", "pct enter 201"],
      ["root@srv-web:/#", "ip -br a"],
      ["", "eth0  UP  10.10.20.11/24"],
      ["root@srv-web:/#", "systemctl status nginx --no-pager | head -3"],
      ["", "● nginx.service - active (running)"],
    ],
  },
];

export function TerminalDemo() {
  const [sess, setSess] = useState(0);
  const [lineIdx, setLineIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [startLine, setStartLine] = useState(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const live = useLiveInView(rootRef);

  const session = SESSIONS[sess];

  useEffect(() => {
    if (!live) return; // ждём, пока карточка появится на экране
    const [prompt, cmd] = session.lines[lineIdx];
    const full = lineIdx === 0 ? cmd : cmd;
    if (charIdx < full.length) {
      const h = setTimeout(() => setCharIdx((c) => c + 1), lineIdx === 0 || prompt ? 26 + Math.random() * 30 : 6);
      return () => clearTimeout(h);
    }
    // строка допечатана
    const isCmd = !!prompt;
    const h = setTimeout(
      () => {
        if (lineIdx + 1 >= session.lines.length) {
          // пауза и следующая сессия
          const h2 = setTimeout(() => {
            setSess((s) => (s + 1) % SESSIONS.length);
            setLineIdx(0);
            setCharIdx(0);
            setStartLine(0);
          }, 2600);
          return () => clearTimeout(h2);
        }
        setLineIdx((l) => l + 1);
        setCharIdx(0);
        setStartLine((s) => (lineIdx - s >= 8 ? s + 1 : s));
      },
      isCmd ? 350 : 110,
    );
    return () => clearTimeout(h);
  }, [lineIdx, charIdx, session, live]);

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lineIdx, charIdx]);

  const visible = session.lines.slice(startLine, lineIdx + 1);

  return (
    <div className="sa-media sa-media--term" ref={rootRef}>
      <div className="sa-term-head">
        <span className="sa-term-dot" />
        <span className="sa-term-dot" />
        <span className="sa-term-dot" />
        <span className="sa-term-title">{session.shell}</span>
      </div>
      <div className="sa-term-body" ref={bodyRef}>
        {visible.map(([prompt, text], i) => {
          const isLast = i === visible.length - 1;
          const typed = isLast ? text.slice(0, charIdx) : text;
          const typingCmd = isLast && !!prompt;
          return (
            <p key={i} className={prompt ? "is-cmd" : "is-out"}>
              {prompt && <span className="sa-term-prompt">{prompt} </span>}
              {typed}
              {typingCmd && <span className="sa-caret blink" />}
            </p>
          );
        })}
      </div>
    </div>
  );
}

/* ------------- Трассировка: пакет идёт по хопам с обработкой ------------- */

const HOPS = [
  { name: "pc-01", note: "ICMP echo request · 10.10.10.23 → 10.10.20.11" },
  { name: "sw-off-01", note: "L2-решение по MAC-таблице · VLAN 10" },
  { name: "gw-01", note: "NAT/PAT: 10.10.10.23 → 203.0.113.7 · TTL−1" },
  { name: "pve-01", note: "маршрут в vmbr0 · ACL пропустил" },
  { name: "srv-web", note: "echo reply · 12 ms · пакет прошёл от и до" },
];

export function TraceDemo() {
  const [hop, setHop] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const live = useLiveInView(rootRef);
  useEffect(() => {
    if (!live) return; // старт по появлению карточки
    const h = setInterval(() => setHop((x) => (x + 1) % HOPS.length), 1500);
    return () => clearInterval(h);
  }, [live]);

  return (
    <div className="sa-media sa-media--trace" ref={rootRef}>
      <p className="sa-trace-title">traceroute 10.10.20.11</p>
      <ol className="sa-trace-list">
        {HOPS.map((h, i) => (
          <li key={h.name} className={i === hop ? "active" : i < hop ? "passed" : ""}>
            <span className="sa-trace-dot" />
            <span className="sa-trace-hop">{h.name}</span>
            <span className="sa-trace-note">{i <= hop ? h.note : "…"}</span>
          </li>
        ))}
      </ol>
      <p className="sa-trace-status">
        {HOPS[hop].note} <i className="sa-trace-ttl">TTL {64 - hop}</i>
      </p>
    </div>
  );
}

/* ------------- Миссия: автопроверка лаборатории ------------- */

const CHECKS = [
  "DHCP-пул 10.10.10.0/24 создан",
  "pc-01 получил адрес по DORA",
  "DNS-запрос pc-02 → bind9: ответ",
  "nginx на srv-web доступен с pc-03",
  "конечное состояние совпало — миссия сдана",
];

export function MissionDemo() {
  const [done, setDone] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const live = useLiveInView(rootRef);
  useEffect(() => {
    if (!live) return; // чек-лист «сдаётся» только когда карточку видно
    const h = setInterval(() => setDone((d) => (d + 1) % (CHECKS.length + 3)), 1100);
    return () => clearInterval(h);
  }, [live]);
  const shown = Math.min(done, CHECKS.length);

  return (
    <div className="sa-media sa-media--mission" ref={rootRef}>
      <div className="sa-mission-head">
        <span className="sa-chip sa-chip--accent">Лаба 4 · DHCP и DNS</span>
        <span className="sa-chip">автопроверка</span>
      </div>
      <ul className="sa-mission-list">
        {CHECKS.map((c, i) => (
          <li key={c} className={i < shown ? "done" : ""}>
            <span className="sa-check material-symbols-rounded">{i < shown ? "check_circle" : "radio_button_unchecked"}</span>
            {c}
          </li>
        ))}
      </ul>
      <div className="sa-mission-bar">
        <i style={{ width: `${(shown / CHECKS.length) * 100}%` }} />
      </div>
      <p className="sa-mission-score">
        {shown}/{CHECKS.length} · автогрейдер {shown === CHECKS.length ? "принял" : "проверяет"}
      </p>
    </div>
  );
}

/* ------------- Стойка 42U: передние панели с LED ------------- */

const RACK_DEVICES = [
  { u: 2, name: "patch-panel 24", kind: "patch", leds: 0 },
  { u: 1, name: "sw-off-01", kind: "switch", leds: 12 },
  { u: 1, name: "sw-off-02", kind: "switch", leds: 8 },
  { u: 2, name: "pve-01", kind: "server", leds: 4 },
  { u: 2, name: "pve-02", kind: "server", leds: 4 },
  { u: 1, name: "nas-01", kind: "nas", leds: 4 },
  { u: 1, name: "ups-01", kind: "ups", leds: 2 },
];

export function RackDemo() {
  return (
    <div className="sa-media sa-media--rack">
      <div className="sa-rack">
        <div className="sa-rack-rail" aria-hidden="true">
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i}>{12 - i}U</span>
          ))}
        </div>
        <div className="sa-rack-body">
          {RACK_DEVICES.map((d, di) => (
            <div key={d.name} className={`sa-rack-dev is-${d.kind}`} style={{ height: d.u * 34 }}>
              <span className="sa-rack-dev-name">{d.name}</span>
              <span className="sa-rack-leds" aria-hidden="true">
                {Array.from({ length: d.leds }).map((_, i) => (
                  <i
                    key={i}
                    className={i % 4 === 0 ? "amber" : "green"}
                    style={{ animationDelay: `${(di * 0.37 + i * 0.11) % 2.4}s` }}
                  />
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="sa-rack-caption">
        <span className="sa-chip">стойка 42U</span>
        <span className="sa-chip">передние панели · LED портов</span>
        <span className="sa-chip">кабель → дальний конец</span>
      </div>
    </div>
  );
}
