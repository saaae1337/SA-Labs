/* SA Labs — правая панель v2: инспектор пакетов (Wireshark-стиль), таблицы
   устройств (интерфейсы/ARP/MAC/маршруты/службы/DHCP/NAT/ACL), лог, миссии+экзамен */
"use client";
import MiniTerm from "./MiniTerm";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, requestTables, sendRaw, sendCli } from "@/lib/store";
import { CaptureRecord, fmtClock, fmtCapTime } from "@/lib/sim/core";
import type { NodeTables } from "@/lib/protocol";

const PROTO_COLORS: Record<string, string> = {
  ARP: "#E9AC62", DHCP: "#A7BDCF", DNS: "#CFA183", HTTP: "#96C294", TCP: "#A7BDCF", UDP: "#A7BDCF",
  ICMP: "#E9AC62", "ICMP Echo": "#E9AC62", "ICMP Reply": "#96C294",
  "ICMP Unreachable": "#DC8471", "ICMP TimeExceeded": "#DC8471", STP: "#AB9E86",
  IPv4: "#AB9E86", Ethernet: "#7E735A",
};

function protoColor(p: string): string {
  if (PROTO_COLORS[p]) return PROTO_COLORS[p];
  if (p.startsWith("ICMP")) return "#E9AC62";
  if (p.startsWith("DHCP")) return "#A7BDCF";
  if (p.startsWith("DNS")) return "#CFA183";
  return "#AB9E86";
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
  const buildPath = useSim((s) => s.buildPath);
  const setCanvasMode = useSim((s) => s.setCanvasMode);
  const dstIp = f.ip?.dstIp || (f.ethType === "arp" ? f.arp?.targetIp : undefined);
  const trace = () => {
    if (!dstIp) return;
    setCanvasMode("routes");
    // источник трассировки — узел, где кадр был зафиксирован первым (отправитель)
    setTimeout(() => buildPath(dstIp, c.srcNode), 30);
    onClose();
  };
  return (
    <div className="pkt-detail">
      <div className="pkt-detail-head">
        <b>Кадр №{c.n}</b>
        <span className="muted">{c.outcome === "dropped" ? `отброшен (${c.dropReason})` : c.outcome === "sent" ? "передан" : "обработан"}</span>
        <span className="tb-spacer" />
        {dstIp && <button className="btn tiny primary" onClick={trace} title="Показать путь и обработку по узлам на канвасе">Проследить путь</button>}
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
        {tables.type === "switch-l2" || tables.type === "switch-l3" ? (
          <div className="stp-row">
            {tables.interfaces.filter((i) => i.connected).map((i) => (
              <span key={i.name} className={`stp-badge stp-${i.stpState}`}>
                {i.name}: {i.stpRole}/{i.stpState}{i.portfast ? " (edge)" : ""}
              </span>
            ))}
          </div>
        ) : null}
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

      {tables.ospf && (
        <section className="tbl-section">
          <h4>OSPF · процесс {tables.ospf.pid} · Router ID {tables.ospf.routerId || "—"}</h4>
          <div className="vlan-row">
            <span className="vlan-badge">сетей: {tables.ospf.networks}</span>
            <span className="vlan-badge">областей: {tables.ospf.areas}</span>
            <span className="vlan-badge">LSA: {tables.ospf.lsas}</span>
          </div>
          <table className="tbl">
            <thead><tr><th>Router ID соседа</th><th>IP</th><th>Интерфейс</th><th>Состояние</th></tr></thead>
            <tbody>
              {tables.ospf.neighbors.map((n) => (
                <tr key={n.routerId}>
                  <td><code>{n.routerId}</code></td>
                  <td><code>{n.ip}</code></td>
                  <td><code>{n.iface}</code></td>
                  <td><span className={`status ${n.state === "full" ? "up" : "warn"}`}>{n.state}</span></td>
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

/* ---------- Журнал: снимки состояния, диффы, откат ---------- */

interface DiffRow { kind: " " | "+" | "-"; text: string }

/** плоское представление конфига узла в строках (для диффа) */
function flattenNodeConfig(node: any): string[] {
  const out: string[] = [];
  const cfg = node.config;
  if (!cfg) return out;
  out.push(`hostname ${cfg.hostname}`);
  for (const ic of cfg.interfaces || []) {
    const name = /^Vl/.test(ic.name) ? `Vlan${ic.name.slice(2)}` : ic.name;
    out.push(`interface ${name}`);
    if (ic.ip) out.push(` ip address ${ic.ip} ${ic.prefix ?? 24}`);
    if (ic.gateway) out.push(` gateway ${ic.gateway}`);
    if (ic.dhcp) out.push(` ip address dhcp`);
    if (ic.mode === "trunk") out.push(` switchport mode trunk${ic.allowedVlans?.length ? ` allowed ${ic.allowedVlans.join(",")}` : ""}`);
    if (ic.mode === "access") out.push(` switchport access vlan ${ic.vlan ?? 1}`);
    if (ic.nat) out.push(` ip nat ${ic.nat}`);
    if (ic.aclIn) out.push(` ip access-group ${ic.aclIn} in`);
    if (ic.aclOut) out.push(` ip access-group ${ic.aclOut} out`);
    if (ic.up === false) out.push(` shutdown`);
  }
  for (const v of cfg.vlans || []) { if (v.id !== 1) out.push(`vlan ${v.id} name ${v.name}`); }
  if (cfg.ipRouting) out.push(`ip routing`);
  for (const r of cfg.routes || []) out.push(`ip route ${r.dest} ${r.mask} ${r.nextHop}${r.distance ? ` ${r.distance}` : ""}`);
  if (cfg.ospf) {
    out.push(`router ospf ${cfg.ospf.pid}`);
    if (cfg.ospf.routerId) out.push(` router-id ${cfg.ospf.routerId}`);
    for (const n of cfg.ospf.networks || []) out.push(` network ${n.net} /${n.prefix} area ${n.area}`);
    for (const p of cfg.ospf.passive || []) out.push(` passive-interface ${p}`);
  }
  for (const [num, rules] of Object.entries(cfg.acls || {})) {
    for (const r of rules as any[]) out.push(`access-list ${num} ${r.action} ${r.proto} ${r.src}/${r.srcWc} → ${r.dst}/${r.dstWc}`);
  }
  for (const s of cfg.natStatic || []) out.push(`ip nat inside source static ${s.local} ${s.global}`);
  if (cfg.natOverload) out.push(`ip nat inside source list ${cfg.natOverload.acl} interface ${cfg.natOverload.outsideIf} overload`);
  for (const pool of cfg.dhcpPools || []) out.push(`ip dhcp pool ${pool.id} ${pool.network}/${pool.mask || "255.255.255.0"}`);
  if (cfg.dnsServers?.length) out.push(`dns: ${cfg.dnsServers.join(", ")}`);
  const svc = cfg.services || {};
  for (const [unit, st] of Object.entries(svc) as [string, any][]) {
    out.push(`service ${unit}: ${st?.running ? "running" : "stopped"}`);
  }
  return out;
}

function diffLines(a: string[], b: string[]): DiffRow[] {
  const rows: DiffRow[] = [];
  let i = 0, j = 0;
  // общий префикс
  while (i < a.length && j < b.length && a[i] === b[j]) { rows.push({ kind: " ", text: a[i] }); i++; j++; }
  // общий суффикс
  const tail: DiffRow[] = [];
  let ai = a.length - 1, bj = b.length - 1;
  while (ai >= i && bj >= j && a[ai] === b[bj]) { tail.unshift({ kind: " ", text: a[ai] }); ai--; bj--; }
  for (let k = i; k <= ai; k++) rows.push({ kind: "-", text: a[k] });
  for (let k = j; k <= bj; k++) rows.push({ kind: "+", text: b[k] });
  rows.push(...tail);
  return rows;
}

function JournalTab() {
  const journal = useSim((s) => s.journal);
  const snapshots = useSim((s) => s.snapshots);
  const nodes = useSim((s) => s.nodes);
  const takeSnapshot = useSim((s) => s.takeSnapshot);
  const restoreSnapshot = useSim((s) => s.restoreSnapshot);
  const deleteSnapshot = useSim((s) => s.deleteSnapshot);
  const [selA, setSelA] = useState<string | null>(null);
  const [selB, setSelB] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.hostname || id;

  useEffect(() => {
    if (!selA && snapshots.length) setSelA(snapshots[snapshots.length - 1].id);
  }, [snapshots, selA]);

  const snapA = snapshots.find((s) => s.id === selA);
  const snapB = snapshots.find((s) => s.id === selB);

  const diffs = useMemo(() => {
    if (!snapA || !snapB || !snapB.doc.nodes) return [];
    const out: { node: string; rows: DiffRow[] }[] = [];
    const idsB = new Map(snapB.doc.nodes.map((n: any) => [n.id, n]));
    for (const na of snapA.doc.nodes as any[]) {
      const nb = idsB.get(na.id);
      const a = flattenNodeConfig(na);
      const b = nb ? flattenNodeConfig(nb) : ["(узел удалён)"];
      const rows = diffLines(a, b);
      if (rows.some((r) => r.kind !== " ")) out.push({ node: na.config?.hostname || na.id, rows });
    }
    return out;
  }, [snapA, snapB]);

  const filteredJournal = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? journal.filter((j) => j.line.toLowerCase().includes(q) || nameOf(j.node).toLowerCase().includes(q)) : journal;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journal, filter, nodes]);

  return (
    <div className="journal-panel">
      <div className="journal-head">
        <button className="btn small primary" onClick={() => takeSnapshot("Снимок сделан")}>Снимок состояния</button>
        <span className="dim">снимки: {snapshots.length} · команд: {journal.length}</span>
      </div>

      {snapshots.length > 0 && (
        <section className="tbl-section">
          <h4>Снимки (откат замещает текущее состояние лаборатории)</h4>
          <div className="snapshot-list">
            {[...snapshots].reverse().map((s) => (
              <div key={s.id} className="snapshot-row">
                <label className="snap-radio">
                  <input type="radio" name="snapA" checked={selA === s.id} onChange={() => setSelA(s.id)} title="база сравнения" />
                  <input type="radio" name="snapB" checked={selB === s.id} onChange={() => setSelB(s.id)} title="сравнить с" />
                </label>
                <span className="snap-label" title={new Date(s.at).toLocaleString("ru-RU")}>{s.label}</span>
                <span className="dim">команд: {s.journalCount}</span>
                <button className="btn tiny ghost" onClick={() => restoreSnapshot(s.id)}>Откатить</button>
                <button className="btn tiny ghost danger" onClick={() => deleteSnapshot(s.id)}>✕</button>
              </div>
            ))}
          </div>
          <div className="dim snap-hint">первый чекбокс — «было», второй — «стало» (по умолчанию: последний снимок ↔ первый выбранный)</div>
        </section>
      )}

      {selB && diffs.length > 0 && (
        <section className="tbl-section">
          <h4>Дифф конфигураций: {snapA?.label} ↔ {snapB?.label}</h4>
          {diffs.map((d) => (
            <div key={d.node} className="diff-node">
              <div className="diff-head">{d.node}</div>
              <pre className="diff-body">
                {d.rows.map((r, i) => (
                  <div key={i} className={`diff-row diff-${r.kind}`}>{r.kind === "+" ? "+" : r.kind === "-" ? "−" : " "} {r.text}</div>
                ))}
              </pre>
            </div>
          ))}
        </section>
      )}

      <section className="tbl-section">
        <h4>Лента команд</h4>
        <input
          className="input small"
          placeholder="Фильтр по команде или устройству…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <div className="journal-list">
          {filteredJournal.length === 0 && <div className="empty">Команд пока нет. Откройте терминал устройства и начните настройку.</div>}
          {[...filteredJournal].reverse().slice(0, 120).map((j) => (
            <div key={j.n} className="journal-row">
              <span className="journal-t">{new Date(j.at).toLocaleTimeString("ru-RU")}</span>
              <span className="journal-node">{nameOf(j.node)}</span>
              <code className="journal-line">{j.line}</code>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ---------- Корневая панель ---------- */

/* ================= Диагностика: быстрые инструменты + консоль узла ================= */

const DIAG_TOOLS: { cmd: (ip?: string) => string; label: string; hint: string }[] = [
  { cmd: (ip) => `ping ${ip || "192.168.1.1"} -c 4`, label: "Ping", hint: "ICMP-проверка доступности" },
  { cmd: (ip) => `traceroute ${ip || "192.168.1.1"}`, label: "Traceroute", hint: "путь до узла по TTL" },
  { cmd: (ip) => `nslookup example.net`, label: "nslookup", hint: "проверка DNS" },
  { cmd: () => `curl http://192.168.1.1`, label: "curl", hint: "HTTP GET до веб-интерфейса" },
  { cmd: () => `ip neigh`, label: "ARP", hint: "таблица соседей" },
  { cmd: () => `ip -br addr`, label: "ip -br a", hint: "адреса интерфейсов" },
  { cmd: () => `ip route`, label: "Маршруты", hint: "таблица маршрутизации" },
  { cmd: () => `ss -tuln`, label: "Порты", hint: "слушающие порты" },
  { cmd: () => `tcpdump -i any -c 12`, label: "tcpdump", hint: "перехват 12 кадров (Ctrl+C — стоп)" },
];

function DiagTab() {
  const nodes = useSim((s) => s.nodes);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const openTerminal = useSim((s) => s.openTerminal);
  const [nodeId, setNodeId] = useState<string>(selectedNodeId || "");
  const [dst, setDst] = useState("");
  const [, tick] = useState(0);

  useEffect(() => {
    if (!nodeId && selectedNodeId) setNodeId(selectedNodeId);
  }, [selectedNodeId, nodeId]);

  const node = nodes.find((n) => n.id === (nodeId || selectedNodeId));
  const ip = node?.ports.find((p) => p.ip)?.ip;
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 2000);
    return () => clearInterval(t);
  }, []);

  const run = (cmd: string) => {
    if (!node) return;
    openTerminal(node.id);
    sendCli(node.id, cmd);
  };

  const powered = node?.powered;
  const osState = node?.osState;

  return (
    <div className="panel-body diag-tab">
      <div className="diag-source">
        <label>Источник:</label>
        <select className="diag-select" value={nodeId || selectedNodeId || ""} onChange={(e) => setNodeId(e.target.value)}>
          {nodes.map((n) => (
            <option key={n.id} value={n.id}>{n.hostname}{n.ports.some((p) => p.ip) ? ` · ${n.ports.find((p) => p.ip)!.ip}` : ""}{!n.powered ? " · выкл" : ""}</option>
          ))}
        </select>
        <span className={`diag-status ${powered && osState === "ready" ? "ok" : "err"}`}>
          {powered ? (osState === "ready" ? "готов" : osState === "installing" ? "установка ОС" : "нет ОС") : "нет питания"}
        </span>
      </div>

      <div className="diag-target">
        <input
          className="diag-addr"
          placeholder="адрес назначения (IP или имя)"
          value={dst}
          onChange={(e) => setDst(e.target.value)}
          spellCheck={false}
        />
      </div>

      <div className="diag-tools">
        {DIAG_TOOLS.map((t) => (
          <button
            key={t.label}
            className="diag-tool"
            title={t.hint}
            disabled={!node || !powered || osState !== "ready"}
            onClick={() => {
              if (!node) return;
              const cmd = t.cmd(dst.trim() || ip);
              openTerminal(node.id);
              sendCli(node.id, cmd);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!node && <div className="empty">Выберите узел в сети — инструменты выполнят реальные команды CLI.</div>}
      {node && !powered && <div className="empty">Узел выключен — включите питание.</div>}

      <div className="diag-term">
        {node && powered ? (
          <MiniTerm nodeId={node.id} fontSize={11.5} title={`консоль: ${node.hostname}`} />
        ) : (
          <div className="empty">Консоль появится, когда узел получит питание.</div>
        )}
      </div>

      {node && (
        <div className="diag-info">
          <span>IP: <b>{ip || "—"}</b></span>
          <span>Порты: <b>{node.ports.length}</b></span>
          <span>ОС: <b>{node.os || "—"}</b></span>
          <span>Службы: <b>{node.services?.length ? node.services.join(", ") : "—"}</b></span>
        </div>
      )}
    </div>
  );
}

export default function RightPanel() {
  const rightTab = useSim((s) => s.rightTab);
  const setRightTab = useSim((s) => s.setRightTab);
  const [subTab, setSubTab] = useState<"packets" | "tables" | "log">("packets");

  return (
    <div className="right-panel">
      <div className="panel-tabs">
        <button className={`ptab ${rightTab === "inspector" ? "active" : ""}`} onClick={() => setRightTab("inspector")}>Инспектор</button>
        <button className={`ptab ${rightTab === "diag" ? "active" : ""}`} onClick={() => setRightTab("diag")}>Диагностика</button>
        <button className={`ptab ${rightTab === "missions" ? "active" : ""}`} onClick={() => setRightTab("missions")}>Миссии</button>
        <button className={`ptab ${rightTab === "journal" ? "active" : ""}`} onClick={() => setRightTab("journal")}>Журнал</button>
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
      ) : rightTab === "diag" ? (
        <DiagTab />
      ) : rightTab === "missions" ? (
        <div className="panel-body"><MissionsTab /></div>
      ) : (
        <div className="panel-body"><JournalTab /></div>
      )}
    </div>
  );
}
