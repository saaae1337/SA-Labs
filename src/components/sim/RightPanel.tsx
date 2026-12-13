/* SA Labs — правая панель v2: инспектор пакетов (Wireshark-стиль), таблицы
   устройств (интерфейсы/ARP/MAC/маршруты/службы/DHCP/NAT/ACL), лог, миссии+экзамен */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, requestTables, sendRaw } from "@/lib/store";
import { CaptureRecord, fmtClock, fmtCapTime } from "@/lib/sim/core";
import type { NodeTables } from "@/lib/protocol";

const PROTO_COLORS: Record<string, string> = {
  ARP: "#FFB224", DHCP: "#8FB6C0", DNS: "#C88A4E", HTTP: "#67C97C", TCP: "#8FB6C0", UDP: "#8FB6C0",
  ICMP: "#FFB224", "ICMP Echo": "#FFB224", "ICMP Reply": "#67C97C",
  "ICMP Unreachable": "#E5584E", "ICMP TimeExceeded": "#E5584E", STP: "#9BA08D",
  IPv4: "#9BA08D", Ethernet: "#6E7363",
};

function protoColor(p: string): string {
  if (PROTO_COLORS[p]) return PROTO_COLORS[p];
  if (p.startsWith("ICMP")) return "#FFB224";
  if (p.startsWith("DHCP")) return "#8FB6C0";
  if (p.startsWith("DNS")) return "#C88A4E";
  return "#9BA08D";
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
        if (filter === "dhcp") return c.proto.startsWith("DHCP");
        if (filter === "dns") return c.proto.startsWith("DNS");
        if (filter === "tcp") return c.proto === "HTTP" || c.proto === "TCP";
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
          <option value="dhcp">DHCP</option>
          <option value="dns">DNS</option>
          <option value="tcp">TCP / HTTP</option>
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
        {filtered.length === 0 && <div className="empty">Пакетов пока нет. Запустите ping, dhclient или curl.</div>}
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

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="kv"><span>{k}</span><code>{v}</code></div>;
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
          <div className="layer-title">Ethernet II <small>уровень 2</small></div>
          <KV k="Src MAC" v={f.srcMac} />
          <KV k="Dst MAC" v={f.dstMac} />
          <KV k="EtherType" v={f.ethType === "ipv4" ? "0x0800 (IPv4)" : f.ethType === "arp" ? "0x0806 (ARP)" : "0x0026 (STP)"} />
          {f.vlan ? <KV k="802.1Q VLAN" v={f.vlan} /> : null}
        </div>
        {f.arp && (
          <div className="layer">
            <div className="layer-title">ARP <small>поиск адреса</small></div>
            <KV k="Operation" v={f.arp.op === "request" ? "request (1)" : "reply (2)"} />
            <KV k="Sender" v={`${f.arp.senderIp} (${f.arp.senderMac})`} />
            <KV k="Target" v={`${f.arp.targetIp}${f.arp.targetMac ? ` (${f.arp.targetMac})` : ""}`} />
          </div>
        )}
        {f.ip && (
          <div className="layer">
            <div className="layer-title">IPv4 <small>уровень 3</small></div>
            <KV k="Source" v={f.ip.srcIp} />
            <KV k="Destination" v={f.ip.dstIp} />
            <KV k="TTL" v={f.ip.ttl} />
            <KV k="Protocol" v={f.ip.proto.toUpperCase()} />
          </div>
        )}
        {f.ip?.icmp && (
          <div className="layer">
            <div className="layer-title">ICMP <small>{f.ip.icmp.type}</small></div>
            <KV k="Type / Code" v={`${f.ip.icmp.type}${f.ip.icmp.code ? ` / ${f.ip.icmp.code}` : ""}`} />
            <KV k="Id / Seq" v={`${f.ip.icmp.id} / ${f.ip.icmp.seq}`} />
          </div>
        )}
        {f.ip?.udp?.dhcp && (
          <div className="layer">
            <div className="layer-title">DHCP <small>{f.ip.udp.dhcp.op} · UDP {f.ip.udp.srcPort}→{f.ip.udp.dstPort}</small></div>
            <KV k="Операция" v={f.ip.udp.dhcp.op.toUpperCase()} />
            <KV k="xid" v={f.ip.udp.dhcp.xid} />
            <KV k="client (chaddr)" v={f.ip.udp.dhcp.clientMac || "—"} />
            {f.ip.udp.dhcp.yiaddr && <KV k="your-ip (yiaddr)" v={f.ip.udp.dhcp.yiaddr} />}
            {f.ip.udp.dhcp.serverId && <KV k="server-id" v={f.ip.udp.dhcp.serverId} />}
            {f.ip.udp.dhcp.requestedIp && <KV k="requested-ip" v={f.ip.udp.dhcp.requestedIp} />}
            {f.ip.udp.dhcp.gateway && <KV k="option: router" v={f.ip.udp.dhcp.gateway} />}
            {f.ip.udp.dhcp.dns && <KV k="option: dns" v={f.ip.udp.dhcp.dns} />}
            {f.ip.udp.dhcp.leaseMin != null && <KV k="option: lease" v={`${f.ip.udp.dhcp.leaseMin} мин`} />}
          </div>
        )}
        {f.ip?.udp?.dns && !f.ip.udp.dhcp && (
          <div className="layer">
            <div className="layer-title">DNS <small>UDP {f.ip.udp.srcPort}→{f.ip.udp.dstPort}</small></div>
            <KV k="Операция" v={f.ip.udp.dns.op} />
            <KV k="Имя" v={f.ip.udp.dns.name} />
            <KV k="Тип" v={f.ip.udp.dns.qtype || "A"} />
            <KV k="Ответ" v={f.ip.udp.dns.rcode === 3 ? "NXDOMAIN (нет записи)" : f.ip.udp.dns.answer || "—"} />
          </div>
        )}
        {f.ip?.tcp && (
          <div className="layer">
            <div className="layer-title">TCP <small>{f.ip.tcp.flags.join("+").toUpperCase()} · {f.ip.tcp.srcPort}→{f.ip.tcp.dstPort}</small></div>
            <KV k="Флаги" v={f.ip.tcp.flags.join(", ")} />
            <KV k="Seq / Ack" v={`${f.ip.tcp.seq} / ${f.ip.tcp.ackNum}`} />
          </div>
        )}
        {f.ip?.tcp?.http && (
          <div className="layer">
            <div className="layer-title">HTTP <small>{f.ip.tcp.http.kind === "request" ? `${f.ip.tcp.http.method} ${f.ip.tcp.http.path}` : `HTTP ${f.ip.tcp.http.status}`}</small></div>
            {f.ip.tcp.http.kind === "request" ? (
              <>
                <KV k="Метод" v={f.ip.tcp.http.method} />
                <KV k="Path" v={f.ip.tcp.http.path} />
                <KV k="Host" v={f.ip.tcp.http.host} />
              </>
            ) : (
              <>
                <KV k="Статус" v={`${f.ip.tcp.http.status} ${f.ip.tcp.http.reason || ""}`} />
                <KV k="Server" v={f.ip.tcp.http.server || "—"} />
                {f.ip.tcp.http.body && <KV k="Тело" v={`${f.ip.tcp.http.body.length} байт`} />}
              </>
            )}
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

      {tables.services && (
        <section className="tbl-section">
          <h4>Службы (systemd)</h4>
          <table className="tbl">
            <thead><tr><th>Юнит</th><th>Назначение</th><th>Состояние</th></tr></thead>
            <tbody>
              {tables.services.map((s) => (
                <tr key={s.unit}>
                  <td><code>{s.unit}</code></td>
                  <td>{s.desc}</td>
                  <td><span className={`status ${s.running ? "up" : "down"}`}>{s.running ? "running" : "stopped"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="tbl-section">
        <h4>Интерфейсы</h4>
        <table className="tbl">
          <thead><tr><th>Порт</th><th>IP / VLAN</th><th>MAC</th><th>Статус</th><th>Режим</th><th>Куда</th><th>Rx/Tx</th></tr></thead>
          <tbody>
            {tables.interfaces.map((i) => (
              <tr key={i.name}>
                <td><code>{i.name}</code>{i.nat ? <span className="dim"> · nat {i.nat}</span> : null}{(i.aclIn || i.aclOut) ? <span className="dim"> · acl {i.aclIn ? `${i.aclIn} in` : ""}{i.aclIn && i.aclOut ? " / " : ""}{i.aclOut ? `${i.aclOut} out` : ""}</span> : null}</td>
                <td>
                  {i.ip ? <code>{i.ip}/{i.prefix}</code> : i.mode === "trunk" ? <code>trunk {i.allowedVlans?.length ? i.allowedVlans.join(",") : "all"}</code> : i.mode === "access" ? <code>access VLAN {i.vlan}</code> : "—"}
                </td>
                <td><code className="dim">{i.mac}</code></td>
                <td>
                  <span className={`status ${i.adminUp ? (i.operUp ? "up" : "warn") : "down"}`}>
                    {i.adminUp ? (i.operUp ? "up" : "down") : "admin down"}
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

      {tables.dhcpLeases && tables.dhcpLeases.length > 0 && (
        <section className="tbl-section">
          <h4>DHCP-аренды</h4>
          <table className="tbl">
            <thead><tr><th>IP</th><th>MAC / Клиент</th><th>Осталось</th></tr></thead>
            <tbody>
              {tables.dhcpLeases.map((l, i) => (
                <tr key={i}>
                  <td><code>{l.ip}</code></td>
                  <td><code>{l.mac || "—"}</code>{l.hostname ? ` ${l.hostname}` : ""}</td>
                  <td>{l.expiresMin} мин</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tables.natTranslations && tables.natTranslations.length > 0 && (
        <section className="tbl-section">
          <h4>NAT-трансляции</h4>
          <table className="tbl">
            <thead><tr><th>Протокол</th><th>Inside local</th><th>Inside global</th><th>Назначение</th><th>TTL</th></tr></thead>
            <tbody>
              {tables.natTranslations.map((t, i) => (
                <tr key={i}>
                  <td><code>{t.proto}</code>{t.static ? <span className="dim"> (static)</span> : null}</td>
                  <td><code>{t.inside}</code></td>
                  <td><code>{t.outside}</code></td>
                  <td><code>{t.dst}</code></td>
                  <td className="dim">{t.expiresSec} с</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tables.acls && tables.acls.length > 0 && (
        <section className="tbl-section">
          <h4>Списки ACL</h4>
          <table className="tbl">
            <thead><tr><th>№</th><th>Применён</th><th>Правила</th></tr></thead>
            <tbody>
              {tables.acls.map((a) => (
                <tr key={a.num}>
                  <td><code>{a.num}</code></td>
                  <td className="dim">{a.applied}</td>
                  <td>{a.rules.map((r, i) => <div key={i}><code>{r}</code></div>)}</td>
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

/* ---------- Миссии + экзамен ---------- */

function MissionsTab() {
  const lab = useSim((s) => s.lab);
  const results = useSim((s) => s.missionResults);
  const running = useSim((s) => s.missionsRunning);
  const runMissions = useSim((s) => s.runMissions);
  const hintsShown = useSim((s) => s.hintsShown);
  const showHint = useSim((s) => s.showHint);
  const exam = useSim((s) => s.exam);
  const startExam = useSim((s) => s.startExam);
  const stopExam = useSim((s) => s.stopExam);
  const [, force] = useState(0);

  // тик обратного отсчёта
  useEffect(() => {
    if (!exam?.active) return;
    const iv = setInterval(() => {
      force((x) => x + 1);
      const st = useSim.getState();
      if (st.exam?.active) {
        const left = st.exam.minutes * 60_000 - (Date.now() - st.exam.startedAt);
        if (left <= 0) st.stopExam(true);
      }
    }, 1000);
    return () => clearInterval(iv);
  }, [exam?.active]);

  if (!lab?.missions?.length) {
    return <div className="empty">В этой лаборатории нет миссий. Миссии задаются в JSON лаборатории (раздел «missions»).</div>;
  }

  const examLeftMs = exam?.active ? Math.max(0, exam.minutes * 60_000 - (Date.now() - exam.startedAt)) : 0;
  const examLeft = `${String(Math.floor(examLeftMs / 60000)).padStart(2, "0")}:${String(Math.floor((examLeftMs % 60000) / 1000)).padStart(2, "0")}`;
  const lockHelp = exam?.active === true;

  return (
    <div className="missions-panel">
      <div className="exam-controls">
        {!exam?.active ? (
          <button className="btn small warning" onClick={startExam} title="Таймер, подсказки и решения скрыты до конца">
            Начать экзамен ({lab.meta.examMinutes || 10} мин)
          </button>
        ) : (
          <button className="btn small ghost" onClick={() => stopExam(false)}>Прервать экзамен</button>
        )}
        <button className="btn small primary" disabled={running} onClick={runMissions}>
          {running ? "Проверка…" : "Проверить миссии"}
        </button>
      </div>
      {exam?.active && (
        <div className="exam-bar">
          <span className="exam-timer">{examLeft}</span>
          <span className="exam-note">режим экзамена · подсказки и решения скрыты</span>
        </div>
      )}
      {exam && !exam.active && exam.finished && (
        <div className="exam-bar" style={{ borderStyle: "dashed" }}>
          <span className="exam-note">экзамен завершён · проверка выполнена, режим обучения доступен</span>
        </div>
      )}
      {lab.missions.map((m, mi) => {
        const res = results?.find((r) => r.id === m.id);
        const shownHints = hintsShown[m.id] || 0;
        return (
          <div key={m.id} className={`mission ${res ? (res.allPass ? "done" : "fail") : ""}`}>
            <div className="mission-head">
              <span className="mission-num">{String(mi + 1).padStart(2, "0")}</span>
              <b>{m.title}</b>
              {res && <span className={`mission-badge ${res.allPass ? "ok" : "no"}`}>{res.allPass ? "пройдена" : "не пройдена"}</span>}
            </div>
            <p className="mission-desc">{m.description}</p>
            <ul className="mission-checks">
              {m.checks.map((c, i) => {
                const cr = res?.checks[i];
                return (
                  <li key={i} className={cr ? (cr.pass ? "pass" : "nopass") : ""}>
                    <span className="check-icon">{cr ? (cr.pass ? "[OK]" : "[—]") : "[ ]"}</span>
                    <span>
                      {c.desc}
                      {cr && !cr.pass && <span className="check-detail"> — {cr.detail}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mission-actions">
              {shownHints < m.hints.length && !lockHelp && (
                <button className="btn small ghost" onClick={() => showHint(m.id)}>
                  Подсказка ({shownHints}/{m.hints.length})
                </button>
              )}
            </div>
            {shownHints > 0 && !lockHelp && (
              <ul className="mission-hints">
                {m.hints.slice(0, shownHints).map((h, i) => <li key={i}>{h}</li>)}
              </ul>
            )}
            {res?.allPass && m.solution && !lockHelp && (
              <div className="mission-solution">Эталон: <code>{m.solution}</code></div>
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
