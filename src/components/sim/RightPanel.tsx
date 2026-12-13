/* SA Labs — правая панель: инспектор пакетов, таблицы устройств, лог, миссии */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, requestTables, sendRaw } from "@/lib/store";
import { CaptureRecord, fmtClock, fmtCapTime } from "@/lib/sim/core";
import type { NodeTables } from "@/lib/protocol";

const PROTO_COLORS: Record<string, string> = {
  ARP: "#f59e0b", ICMP: "#38bdf8", "ICMP Echo": "#38bdf8", "ICMP Reply": "#10b981",
  "ICMP Unreachable": "#f87171", "ICMP TimeExceeded": "#f87171", STP: "#a78bfa",
  IPv4: "#94a3b8", Ethernet: "#64748b",
};

function protoColor(p: string): string {
  if (PROTO_COLORS[p]) return PROTO_COLORS[p];
  if (p.startsWith("ICMP")) return "#38bdf8";
  return "#94a3b8";
}

/* ---------- Инспектор пакетов ---------- */

function PacketsTab() {
  const captures = useSim((s) => s.captures);
  const nodes = useSim((s) => s.nodes);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState<CaptureRecord | null>(null);

  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.hostname || id;

  const filtered = useMemo(() => {
    return captures
      .filter((c) => {
        if (filter === "arp") return c.proto === "ARP";
        if (filter === "icmp") return c.proto.startsWith("ICMP") || c.proto === "IPv4";
        if (filter === "stp") return c.proto === "STP";
        if (filter === "drops") return c.outcome === "dropped";
        return true;
      })
      .filter((c) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          c.summary.toLowerCase().includes(q) ||
          c.proto.toLowerCase().includes(q) ||
          nameOf(c.srcNode).toLowerCase().includes(q) ||
          nameOf(c.dstNode).toLowerCase().includes(q)
        );
      })
      .slice(-300)
      .reverse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captures, filter, search, nodes]);

  return (
    <div className="pkt-panel">
      <div className="pkt-toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className="input small">
          <option value="all">Все протоколы</option>
          <option value="arp">ARP</option>
          <option value="icmp">ICMP / IPv4</option>
          <option value="stp">STP</option>
          <option value="drops">Только отброшенные</option>
        </select>
        <input
          className="input small grow"
          placeholder="Фильтр: текст, имя, IP…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="pkt-list">
        {filtered.length === 0 && <div className="empty">Пакетов пока нет. Запустите ping или подождите STP-hello.</div>}
        {filtered.map((c) => (
          <div
            key={c.n}
            className={`pkt-row ${sel?.n === c.n ? "sel" : ""} ${c.outcome === "dropped" ? "dropped" : ""}`}
            onClick={() => setSel(c)}
          >
            <span className="pkt-n">{c.n}</span>
            <span className="pkt-t">{fmtCapTime(c.t)}</span>
            <span className="pkt-src">{nameOf(c.srcNode)}</span>
            <span className="pkt-arrow">→</span>
            <span className="pkt-dst">{nameOf(c.dstNode)}</span>
            <span className="pkt-proto" style={{ color: protoColor(c.proto), borderColor: protoColor(c.proto) }}>{c.proto}</span>
            <span className="pkt-len">{c.length} B</span>
            <span className="pkt-info" title={c.summary}>{c.summary}</span>
          </div>
        ))}
      </div>
      {sel && <PacketDetail c={sel} nameOf={nameOf} onClose={() => setSel(null)} />}
    </div>
  );
}

function PacketDetail({ c, nameOf, onClose }: { c: CaptureRecord; nameOf: (s: string) => string; onClose: () => void }) {
  const f = c.frame;
  return (
    <div className="pkt-detail">
      <div className="pkt-detail-head">
        <b>Кадр №{c.n}</b>
        <span className="muted">{c.outcome === "dropped" ? `отброшен (${c.dropReason})` : c.outcome === "sent" ? "передан" : "обработан"}</span>
        <button className="btn tiny ghost" onClick={onClose}>Закрыть</button>
      </div>
      <div className="pkt-layers">
        <div className="layer">
          <div className="layer-title">Ethernet II</div>
          <div className="kv"><span>Src MAC</span><code>{f.srcMac}</code></div>
          <div className="kv"><span>Dst MAC</span><code>{f.dstMac}</code></div>
          <div className="kv"><span>EtherType</span><code>{f.ethType === "ipv4" ? "0x0800 (IPv4)" : f.ethType === "arp" ? "0x0806 (ARP)" : "0x0026 (STP)"}</code></div>
          {f.vlan ? <div className="kv"><span>802.1Q VLAN</span><code>{f.vlan}</code></div> : null}
        </div>
        {f.ip && (
          <div className="layer">
            <div className="layer-title">IPv4</div>
            <div className="kv"><span>Source</span><code>{f.ip.srcIp}</code></div>
            <div className="kv"><span>Destination</span><code>{f.ip.dstIp}</code></div>
            <div className="kv"><span>TTL</span><code>{f.ip.ttl}</code></div>
            <div className="kv"><span>Protocol</span><code>ICMP</code></div>
          </div>
        )}
        {f.ip?.icmp && (
          <div className="layer">
            <div className="layer-title">ICMP</div>
            <div className="kv"><span>Type</span><code>{f.ip.icmp.type}</code></div>
            <div className="kv"><span>Id / Seq</span><code>{f.ip.icmp.id} / {f.ip.icmp.seq}</code></div>
          </div>
        )}
        {f.arp && (
          <div className="layer">
            <div className="layer-title">ARP</div>
            <div className="kv"><span>Operation</span><code>{f.arp.op === "request" ? "request (1)" : "reply (2)"}</code></div>
            <div className="kv"><span>Sender</span><code>{f.arp.senderIp} ({f.arp.senderMac})</code></div>
            <div className="kv"><span>Target</span><code>{f.arp.targetIp}{f.arp.targetMac ? ` (${f.arp.targetMac})` : ""}</code></div>
          </div>
        )}
      </div>
      <div className="kv path"><span>Путь</span><code>{nameOf(c.srcNode)}:{c.srcPort} → {nameOf(c.dstNode)}:{c.dstPort}</code></div>
    </div>
  );
}

/* ---------- Таблицы устройства ---------- */

function TablesTab() {
  const nodes = useSim((s) => s.nodes);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [tables, setTables] = useState<NodeTables | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const target = nodeId || selectedNodeId || nodes[0]?.id || null;

  useEffect(() => {
    if (!target) { setTables(null); return; }
    const fetch = () => requestTables(target, (t) => setTables(t));
    fetch();
    timerRef.current = setInterval(fetch, 1500);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [target, nodes]);

  if (!tables) return <div className="empty">Выберите устройство, чтобы увидеть его таблицы.</div>;

  return (
    <div className="tables-panel">
      <div className="pkt-toolbar">
        <select className="input small grow" value={target || ""} onChange={(e) => setNodeId(e.target.value)}>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>{n.hostname} ({n.type === "router" ? "роутер" : n.type === "switch-l2" ? "коммутатор" : n.type === "server" ? "сервер" : "ПК"})</option>
          ))}
        </select>
        <button className="btn small ghost" onClick={() => sendRaw({ t: "nodeTables", nodeId: target!, reqId: Math.random() } as any)}>Обновить</button>
      </div>

      <section className="tbl-section">
        <h4>Интерфейсы</h4>
        <table className="tbl">
          <thead><tr><th>Порт</th><th>IP / VLAN</th><th>MAC</th><th>Статус</th><th>Режим</th><th>Куда</th><th>Rx/Tx</th></tr></thead>
          <tbody>
            {tables.interfaces.map((i) => (
              <tr key={i.name}>
                <td><code>{i.name}</code></td>
                <td>
                  {i.ip ? <code>{i.ip}/{i.prefix}</code> : i.mode === "trunk" ? <code>trunk {i.allowedVlans?.length ? i.allowedVlans.join(",") : "all"}</code> : i.mode === "access" ? <code>access VLAN {i.vlan}</code> : "—"}
                </td>
                <td><code className="dim">{i.mac}</code></td>
                <td>
                  <span className={`status ${i.adminUp ? (i.operUp ? "up" : "warn") : "down"}`}>
                    {i.adminUp ? (i.operUp ? "up" : "down (нет линка)") : "admin down"}
                  </span>
                </td>
                <td>{i.mode === "routed" ? "routed" : i.mode}</td>
                <td className="dim">{i.connected || "—"}</td>
                <td className="dim">{i.counters.rx}/{i.counters.tx}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {tables.type === "switch-l2" && (
          <div className="stp-row">
            {tables.interfaces.filter((i) => i.connected).map((i) => (
              <span key={i.name} className={`stp-badge stp-${i.stpState}`}>
                {i.name}: {i.stpRole}/{i.stpState}{i.portfast ? " (edge)" : ""}
              </span>
            ))}
          </div>
        )}
      </section>

      {tables.arp.length > 0 && (
        <section className="tbl-section">
          <h4>ARP-таблица</h4>
          <table className="tbl">
            <thead><tr><th>IP</th><th>MAC</th><th>Порт</th><th>Возраст, с</th></tr></thead>
            <tbody>
              {tables.arp.map((a) => (
                <tr key={a.ip}><td><code>{a.ip}</code></td><td><code>{a.mac}</code></td><td><code>{a.port}</code></td><td>{a.age}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tables.mac.length > 0 && (
        <section className="tbl-section">
          <h4>MAC-таблица</h4>
          <table className="tbl">
            <thead><tr><th>VLAN</th><th>MAC</th><th>Порт</th></tr></thead>
            <tbody>
              {tables.mac.map((m, i) => (
                <tr key={i}><td>{m.vlan}</td><td><code>{m.mac}</code></td><td><code>{m.port}</code></td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tables.routes.length > 0 && (
        <section className="tbl-section">
          <h4>Маршруты</h4>
          <table className="tbl">
            <thead><tr><th>Тип</th><th>Сеть</th><th>Через / Интерфейс</th><th>AD</th></tr></thead>
            <tbody>
              {tables.routes.map((r, i) => (
                <tr key={i}>
                  <td><code>{r.type}</code></td>
                  <td><code>{r.net}/{r.prefix}</code></td>
                  <td><code>{r.type === "C" ? r.iface : r.nextHop}</code></td>
                  <td>{r.type === "C" ? "0" : r.ad}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tables.vlans.length > 0 && (
        <section className="tbl-section">
          <h4>VLAN</h4>
          <div className="vlan-row">
            {tables.vlans.map((v) => <span key={v.id} className="vlan-badge">#{v.id} {v.name}</span>)}
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------- Лог событий ---------- */

function LogTab() {
  const logs = useSim((s) => s.logs);
  const nodes = useSim((s) => s.nodes);
  const nameOf = (id?: string) => (id ? nodes.find((n) => n.id === id)?.hostname || id : "");
  return (
    <div className="log-panel">
      {logs.length === 0 && <div className="empty">Событий пока нет. Измените состояние сети — например, выдерните кабель.</div>}
      {[...logs].reverse().map((l, i) => (
        <div key={i} className={`log-row sev-${l.severity}`}>
          <span className="log-t">{fmtClock(l.t)}</span>
          {l.node && <span className="log-node">{nameOf(l.node)}</span>}
          <span className="log-text">{l.text}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- Миссии ---------- */

function MissionsTab() {
  const lab = useSim((s) => s.lab);
  const results = useSim((s) => s.missionResults);
  const running = useSim((s) => s.missionsRunning);
  const runMissions = useSim((s) => s.runMissions);
  const hintsShown = useSim((s) => s.hintsShown);
  const showHint = useSim((s) => s.showHint);

  if (!lab?.missions?.length) {
    return <div className="empty">В этой лаборатории нет миссий. Миссии задаются в JSON лаборатории (раздел «missions»).</div>;
  }

  return (
    <div className="missions-panel">
      {lab.missions.map((m, mi) => {
        const res = results?.find((r) => r.id === m.id);
        const shownHints = hintsShown[m.id] || 0;
        return (
          <div key={m.id} className={`mission ${res ? (res.allPass ? "done" : "fail") : ""}`}>
            <div className="mission-head">
              <span className="mission-num">{mi + 1}</span>
              <b>{m.title}</b>
              {res && <span className={`mission-badge ${res.allPass ? "ok" : "no"}`}>{res.allPass ? "пройдена" : "не пройдена"}</span>}
            </div>
            <p className="mission-desc">{m.description}</p>
            <ul className="mission-checks">
              {m.checks.map((c, i) => {
                const cr = res?.checks[i];
                return (
                  <li key={i} className={cr ? (cr.pass ? "pass" : "nopass") : ""}>
                    <span className="check-icon">{cr ? (cr.pass ? "✓" : "✗") : "•"}</span>
                    <span>
                      {c.desc}
                      {cr && !cr.pass && <span className="check-detail"> — {cr.detail}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mission-actions">
              <button className="btn small primary" disabled={running} onClick={runMissions}>
                {running ? "Проверка…" : "Проверить"}
              </button>
              {shownHints < m.hints.length && (
                <button className="btn small ghost" onClick={() => showHint(m.id)}>
                  Подсказка ({shownHints}/{m.hints.length})
                </button>
              )}
            </div>
            {shownHints > 0 && (
              <ul className="mission-hints">
                {m.hints.slice(0, shownHints).map((h, i) => <li key={i}>{h}</li>)}
              </ul>
            )}
            {res?.allPass && m.solution && (
              <div className="mission-solution">Решение: <code>{m.solution}</code></div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Корневая панель ---------- */

export default function RightPanel() {
  const rightTab = useSim((s) => s.rightTab);
  const setRightTab = useSim((s) => s.setRightTab);
  const [subTab, setSubTab] = useState<"packets" | "tables" | "log">("packets");

  return (
    <div className="right-panel">
      <div className="panel-tabs">
        <button className={`ptab ${rightTab === "inspector" ? "active" : ""}`} onClick={() => setRightTab("inspector")}>Инспектор</button>
        <button className={`ptab ${rightTab === "missions" ? "active" : ""}`} onClick={() => setRightTab("missions")}>Миссии</button>
      </div>
      {rightTab === "inspector" ? (
        <>
          <div className="subtabs">
            <button className={`ptab small ${subTab === "packets" ? "active" : ""}`} onClick={() => setSubTab("packets")}>Пакеты</button>
            <button className={`ptab small ${subTab === "tables" ? "active" : ""}`} onClick={() => setSubTab("tables")}>Таблицы</button>
            <button className={`ptab small ${subTab === "log" ? "active" : ""}`} onClick={() => setSubTab("log")}>Лог</button>
          </div>
          <div className="panel-body">
            {subTab === "packets" && <PacketsTab />}
            {subTab === "tables" && <TablesTab />}
            {subTab === "log" && <LogTab />}
          </div>
        </>
      ) : (
        <div className="panel-body"><MissionsTab /></div>
      )}
    </div>
  );
}
