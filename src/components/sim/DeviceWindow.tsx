/* SA Labs — плавающее окно управления устройством (двойной клик по устройству).
   Перетаскивается, растягивается под свои нужды, вкладки: Обзор / Порты / Таблицы /
   Службы / Система / Proxmox. Геометрия сохраняется на время сессии. */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, requestTables, sendCli } from "@/lib/store";
import { NodeTables } from "@/lib/protocol";
import { OS_CATALOG } from "@/lib/sim/core";
import { CABLES, CONNECTOR_LABEL } from "@/lib/sim/hardware";
import { deviceIcon, ConnectorGlyph, IconTerminal, IconDelete, IconCog } from "./icons";

const TABS: { id: string; title: string }[] = [
  { id: "overview", title: "Обзор" },
  { id: "ports", title: "Порты" },
  { id: "tables", title: "Таблицы" },
  { id: "services", title: "Службы" },
  { id: "system", title: "Система" },
  { id: "proxmox", title: "Proxmox" },
];

const TYPE_TITLE: Record<string, string> = {
  pc: "ПК", server: "Сервер", laptop: "Ноутбук", phone: "Телефон", nas: "NAS-хранилище",
  "switch-l2": "Коммутатор L2", "switch-l3": "Коммутатор L3",
  router: "Роутер", firewall: "Файрвол", proxmox: "Proxmox VE", pdu: "PDU стойки",
  mikrotik: "MikroTik hEX",
};

function fmtSpeed(m?: number): string {
  if (!m) return "—";
  return m >= 1000 ? `${m / 1000} Гбит/с` : `${m} Мбит/с`;
}

/* ---------- вкладка Proxmox ---------- */

function ProxmoxTab({ nodeId, tables }: { nodeId: string; tables: NodeTables | null }) {
  const guestCreate = useSim((s) => s.guestCreate);
  const guestRemove = useSim((s) => s.guestRemove);
  const guestState = useSim((s) => s.guestState);
  const guestSnapshot = useSim((s) => s.guestSnapshot);
  const guestRollback = useSim((s) => s.guestRollback);
  const guestBackup = useSim((s) => s.guestBackup);
  const openTerminal = useSim((s) => s.openTerminal);
  const [form, setForm] = useState({ vmid: 100, kind: "vm" as "vm" | "ct", name: "vm", cores: 2, ramMiB: 2048, diskGiB: 8, vlan: 1, osKind: "debian" as "debian" | "ubuntu" | "windows", services: "sshd" });
  const [showForm, setShowForm] = useState(false);
  const guests = tables?.proxmox?.guests || [];
  const storage = tables?.proxmox?.storage || [];
  const backups = tables?.proxmox?.backups || [];

  const create = () => {
    const osMap = { debian: "Debian 12", ubuntu: "Ubuntu 24.04", windows: "Windows 11" };
    const osKindMap = { debian: "linux", ubuntu: "linux", windows: "windows" } as const;
    guestCreate(nodeId, {
      vmid: form.vmid,
      kind: form.kind,
      name: form.name.replace(/\s+/g, "-").toLowerCase() || `vm${form.vmid}`,
      osKind: osKindMap[form.osKind],
      distro: osMap[form.osKind],
      cores: form.cores,
      ramMiB: form.ramMiB,
      diskGiB: form.diskGiB,
      bridge: "vmbr0",
      vlan: form.vlan || 1,
      state: "stopped",
      services: form.services.split(",").map((s) => s.trim()).filter(Boolean),
    });
    setShowForm(false);
  };

  return (
    <div className="dw-body">
      <div className="dw-block">
        <div className="dw-block-head">Хранилища</div>
        {storage.map((s) => (
          <div key={s.name} className="dw-store">
            <div className="dw-store-row">
              <span>{s.name} <small className="muted">({s.type})</small></span>
              <span className="mono dim">{s.usedGiB} / {s.totalGiB} GiB</span>
            </div>
            <div className="dw-bar"><div className="dw-bar-fill" style={{ width: `${Math.min(100, (s.usedGiB / s.totalGiB) * 100)}%` }} /></div>
          </div>
        ))}
      </div>

      <div className="dw-block">
        <div className="dw-block-head">
          Виртуальные машины и контейнеры
          <button className="btn tiny primary" onClick={() => setShowForm((x) => !x)}>+ Создать</button>
        </div>
        {showForm && (
          <div className="dw-guest-form">
            <div className="dw-form-row">
              <label>Тип</label>
              <select className="input small" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as any })}>
                <option value="vm">ВМ (qm)</option>
                <option value="ct">LXC-контейнер (pct)</option>
              </select>
              <label>VMID</label>
              <input className="input small" type="number" value={form.vmid} min={100} onChange={(e) => setForm({ ...form, vmid: parseInt(e.target.value, 10) || 100 })} />
            </div>
            <div className="dw-form-row">
              <label>Имя</label>
              <input className="input small" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <label>ОС</label>
              <select className="input small" value={form.osKind} onChange={(e) => setForm({ ...form, osKind: e.target.value as any })}>
                <option value="debian">Debian 12</option>
                <option value="ubuntu">Ubuntu 24.04</option>
                <option value="windows">Windows 11 (только ВМ)</option>
              </select>
            </div>
            <div className="dw-form-row">
              <label>vCPU</label>
              <input className="input small" type="number" value={form.cores} min={1} max={16} onChange={(e) => setForm({ ...form, cores: parseInt(e.target.value, 10) || 1 })} />
              <label>RAM MB</label>
              <input className="input small" type="number" value={form.ramMiB} min={128} step={256} onChange={(e) => setForm({ ...form, ramMiB: parseInt(e.target.value, 10) || 512 })} />
            </div>
            <div className="dw-form-row">
              <label>Диск GiB</label>
              <input className="input small" type="number" value={form.diskGiB} min={4} onChange={(e) => setForm({ ...form, diskGiB: parseInt(e.target.value, 10) || 8 })} />
              <label>VLAN tag</label>
              <input className="input small" type="number" value={form.vlan} min={1} onChange={(e) => setForm({ ...form, vlan: parseInt(e.target.value, 10) || 1 })} />
            </div>
            <div className="dw-form-row">
              <label>Службы</label>
              <input className="input small grow" value={form.services} onChange={(e) => setForm({ ...form, services: e.target.value })} title="через запятую: sshd, nginx, named, dhcpd" />
              <button className="btn small primary" onClick={create}>Создать</button>
            </div>
            <div className="dim dw-form-note">Гость подключается к бриджу vmbr0 (VLAN tag &gt; 1 — тегированный). Запуск — кнопкой ▶ или qm start.</div>
          </div>
        )}
        <div className="dw-guest-list">
          {guests.length === 0 && <div className="empty">Гостей нет. Создайте ВМ или контейнер — они станут узлами сети.</div>}
          {guests.map((g) => (
            <div key={g.vmid} className={`dw-guest ${g.state === "running" ? "running" : ""}`}>
              <span className={`dw-guest-dot ${g.state}`} />
              <div className="dw-guest-main">
                <b>{g.kind === "vm" ? "VM" : "CT"} {g.vmid} · {g.name}</b>
                <small>{g.distro} · {g.cores} vCPU · {g.ramMiB} MB · {g.diskGiB} GiB · {g.bridge}{g.vlan > 1 ? ` tag ${g.vlan}` : ""}</small>
                {!!g.snapshots?.length && (
                  <small className="dw-snaps">
                    снимки: {g.snapshots.map((s) => (
                      <span key={s.name} className="dw-snap">
                        {s.name}
                        {g.state !== "running" && (
                          <button className="dw-snap-rollback" title={`qm rollback ${g.vmid} ${s.name}`} onClick={() => guestRollback(nodeId, g.vmid, s.name)}>↩</button>
                        )}
                      </span>
                    ))}
                  </small>
                )}
              </div>
              <div className="dw-guest-ops">
                {g.state === "running" ? (
                  <>
                    <button className="btn tiny ghost" onClick={() => openTerminal(`${nodeId}-v${g.vmid}`)} title="Консоль гостя">Консоль</button>
                    <button className="btn tiny warning" onClick={() => guestState(nodeId, g.vmid, "stopped")}>Стоп</button>
                  </>
                ) : (
                  <button className="btn tiny success" onClick={() => guestState(nodeId, g.vmid, "running")}>Запуск</button>
                )}
                <button className="btn tiny ghost" onClick={() => guestSnapshot(nodeId, g.vmid, prompt("Имя снимка:", `snap${g.vmid}`) || "")} title={g.kind === "ct" && g.state === "running" ? "CT снимается только в выключенном состоянии" : "qm snapshot"}>Снимок</button>
                <button className="btn tiny ghost" onClick={() => guestBackup(nodeId, g.vmid)} title="vzdump — бэкап в local">Бэкап</button>
                <button className="btn tiny danger" onClick={() => guestRemove(nodeId, g.vmid)} title="Удалить вместе с диском"><IconDelete size={11} /></button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {backups.length > 0 && (
        <div className="dw-block">
          <div className="dw-block-head">Резервные копии (local)</div>
          <div className="dw-table">
            <div className="dw-tr dw-th"><span>Файл</span><span>VMID</span><span>Размер</span></div>
            {backups.map((b, i) => (
              <div key={i} className="dw-tr">
                <span className="mono small">{b.file}</span>
                <span className="mono">{b.vmid}</span>
                <span className="mono dim">{b.sizeGiB} GiB</span>
              </div>
            ))}
          </div>
          <div className="dim dw-note">Восстановление из бэкапа — qmrestore/vzdump в терминале узла; файлы лежат в хранилище local.</div>
        </div>
      )}
    </div>
  );
}

/* ---------- основное окно ---------- */

export default function DeviceWindow({ nodeId }: { nodeId: string }) {
  const win = useSim((s) => s.deviceWindows.find((w) => w.nodeId === nodeId));
  const node = useSim((s) => s.nodes.find((n) => n.id === nodeId));
  const openTerminal = useSim((s) => s.openTerminal);
  const openWebUi = useSim((s) => s.openWebUi);
  const closeDeviceWindow = useSim((s) => s.closeDeviceWindow);
  const setRect = useSim((s) => s.setDeviceWindowRect);
  const setTab = useSim((s) => s.setDeviceWindowTab);
  const toggleMax = useSim((s) => s.toggleDeviceWindowMax);
  const togglePower = useSim((s) => s.togglePower);
  const installOs = useSim((s) => s.installOs);
  const startLink = useSim((s) => s.startLink);
  const linkMode = useSim((s) => s.linkMode);
  const setLinkCable = useSim((s) => s.setLinkCable);
  const [tables, setTables] = useState<NodeTables | null>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; dx: number; dy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const refreshTables = () => {
    requestTables(nodeId, (t) => setTables(t));
  };

  useEffect(() => {
    refreshTables();
    const iv = setInterval(refreshTables, 2000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  if (!win || !node) return null;

  const onPointerDown = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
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
      setRect(nodeId, {
        x: Math.max(0, e.clientX - d.dx),
        y: Math.max(0, e.clientY - d.dy),
      });
    } else {
      const rect = boxRef.current?.getBoundingClientRect();
      if (!rect) return;
      setRect(nodeId, {
        w: Math.max(380, e.clientX + d.dx - rect.left),
        h: Math.max(260, e.clientY + d.dy - rect.top),
      });
    }
  };

  const onPointerUp = () => { dragRef.current = null; };

  const geom = win.maximized
    ? { left: 8, top: 8, width: "calc(100vw - 16px)", height: "calc(100vh - 16px)" }
    : { left: win.x, top: win.y, width: win.w, height: win.h };

  const osCfg = tables?.os;
  const hw = tables?.hardware;

  const visibleTabs = TABS.filter((t) => {
    if (t.id === "proxmox") return node.type === "proxmox";
    if (t.id === "services") return !!node.services || node.type === "server" || node.type === "nas" || node.type === "pi" || node.type === "proxmox";
    return true;
  });

  const startCable = () => {
    if (!linkMode) startLink();
  };

  return (
    <div className={`dw ${win.maximized ? "max" : ""}`} style={geom as any} ref={boxRef} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
      <div className="dw-head" onPointerDown={onPointerDown("move")}>
        <span className="dw-icon">{deviceIcon(node.type, 20)}</span>
        <b>{node.hostname}</b>
        <span className="dw-type">{TYPE_TITLE[node.type] || node.type}{node.guestMeta ? ` · ${node.guestMeta.kind.toUpperCase()} ${node.guestMeta.vmid}` : ""}</span>
        <span className="tb-spacer" />
        {!node.powered && <span className="dw-off">ОТКЛЮЧЕНО ОТ ПИТАНИЯ</span>}
        <button className="dw-btn" onClick={() => toggleMax(nodeId)} title="Развернуть/вернуть">▢</button>
        <button className="dw-btn close" onClick={() => closeDeviceWindow(nodeId)} title="Закрыть">×</button>
      </div>

      <div className="dw-tabs">
        {visibleTabs.map((t) => (
          <button key={t.id} className={`dw-tab ${win.tab === t.id ? "active" : ""}`} onClick={() => setTab(nodeId, t.id)}>{t.title}</button>
        ))}
      </div>

      <div className="dw-content">
        {win.tab === "overview" && (
          <div className="dw-body">
            <div className="dw-block">
              <div className="dw-block-head">Аппаратура</div>
              <div className="kv"><span>Платформа</span><code>{hw?.platform || "—"}</code></div>
              <div className="kv"><span>CPU / RAM / Диск</span><code>{hw ? `${hw.cores} ядер · ${hw.ramMiB >= 1024 ? `${hw.ramMiB / 1024} ГБ` : `${hw.ramMiB} МБ`} · ${hw.diskGiB} ГБ` : "—"}</code></div>
              <div className="kv"><span>ОС</span><code>{osCfg ? `${osCfg.distro} (${osCfg.state === "ready" ? "установлена" : osCfg.state === "installing" ? "установка…" : "нет"})` : "—"}</code></div>
              {node.ospf && <div className="kv"><span>OSPF</span><code>pid {node.ospf.pid}, соседей: {node.ospf.neighbors}</code></div>}
              {node.ipRouting && <div className="kv"><span>IP routing</span><code>включена</code></div>}
              {node.guests && <div className="kv"><span>Гости</span><code>{node.guests.length}</code></div>}
            </div>
            <div className="dw-block">
              <div className="dw-block-head">Действия</div>
              <div className="dw-actions">
                <button className="btn small primary" onClick={() => openTerminal(nodeId)}><IconTerminal /> Терминал</button>
                <button className="btn small" onClick={() => openWebUi(nodeId)}>Веб-интерфейс</button>
                <button className="btn small" onClick={startCable}><span className="mono">⌇</span> {linkMode ? "Режим кабеля активен" : "Кабель отсюда"}</button>
                <button className={`btn small ${node.powered ? "warning" : "success"}`} onClick={() => togglePower(nodeId)}>
                  {node.powered ? "Выключить" : "Включить питание"}
                </button>
              </div>
            </div>
            {node.type === "proxmox" && (
              <div className="dim dw-note">
                Гости доступны во вкладке «Proxmox»: создание ВМ/CT, консоль, запуск.
                Гость — полноценный узел сети: открывайте его терминал и настраивайте IP.
              </div>
            )}
          </div>
        )}

        {win.tab === "ports" && (
          <div className="dw-body">
            <div className="dw-table">
              <div className="dw-tr dw-th">
                <span>Порт</span><span>Разъём</span><span>Состояние</span><span>Скорость</span><span>Пир / кабель</span>
              </div>
              {tables?.interfaces.map((p) => (
                <div key={p.name} className="dw-tr">
                  <span className="mono">{p.name}{p.zone ? <small className="dw-zone">{p.zone}</small> : null}</span>
                  <span><ConnectorGlyph connector={p.connector} /> <small>{CONNECTOR_LABEL[(p.connector || "rj45") as keyof typeof CONNECTOR_LABEL] || p.connector}</small></span>
                  <span className={`dw-state ${p.operUp ? "up" : p.adminUp ? "half" : "down"}`}>{p.operUp ? "up" : p.adminUp ? "no link" : "admin down"}</span>
                  <span className="mono dim">{p.cable ? fmtSpeed(p.cable.speedMbps) : fmtSpeed(p.speedMbps)}</span>
                  <span className="dim small">{p.cable ? `${p.cable.peer || "?"}:${p.cable.peerPort || "?"} · ${p.cable.name}${p.cable.length ? `, ${p.cable.length} м` : ""}` : "—"}</span>
                </div>
              ))}
              {!tables && <div className="empty">Загрузка…</div>}
            </div>
            <div className="dim dw-note">Кабель встанет только в подходящий разъём: RJ45 → RJ45, SFP+/SFP28 → SFP+, QSFP+ → QSFP+, console → USB-A/USB-C, питание C14 → розетка C13 (PDU).</div>
          </div>
        )}

        {win.tab === "tables" && (
          <div className="dw-body">
            {tables?.arp?.length ? (
              <div className="dw-block">
                <div className="dw-block-head">ARP</div>
                <div className="dw-table">
                  <div className="dw-tr dw-th"><span>IP</span><span>MAC</span><span>Порт</span></div>
                  {tables.arp.map((a) => (
                    <div key={a.ip} className="dw-tr"><span className="mono">{a.ip}</span><span className="mono dim">{a.mac}</span><span className="mono">{a.port}</span></div>
                  ))}
                </div>
              </div>
            ) : null}
            {tables?.mac?.length ? (
              <div className="dw-block">
                <div className="dw-block-head">MAC-таблица</div>
                <div className="dw-table">
                  <div className="dw-tr dw-th"><span>VLAN</span><span>MAC</span><span>Порт</span></div>
                  {tables.mac.map((m, i) => (
                    <div key={i} className="dw-tr"><span className="mono">{m.vlan}</span><span className="mono dim">{m.mac}</span><span className="mono">{m.port}</span></div>
                  ))}
                </div>
              </div>
            ) : null}
            {tables?.routes?.length ? (
              <div className="dw-block">
                <div className="dw-block-head">Маршруты</div>
                <div className="dw-table">
                  <div className="dw-tr dw-th"><span>Сеть</span><span>Тип</span><span>Next-hop</span><span>AD</span></div>
                  {tables.routes.map((r, i) => (
                    <div key={i} className="dw-tr">
                      <span className="mono">{r.net}/{r.prefix}</span>
                      <span className="mono">{r.type}</span>
                      <span className="mono dim">{r.nextHop || r.iface || "—"}</span>
                      <span className="mono dim">{r.ad}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {tables?.vlans?.length ? (
              <div className="dw-block">
                <div className="dw-block-head">VLAN</div>
                <div className="dw-chips">{tables.vlans.map((v) => <span key={v.id} className="svc-chip on">{v.id} · {v.name}</span>)}</div>
              </div>
            ) : null}
            {!tables?.arp?.length && !tables?.mac?.length && !tables?.routes?.length && !tables?.vlans?.length && (
              <div className="empty">Таблицы пусты. Запустите трафик (ping / dhclient / curl).</div>
            )}
          </div>
        )}

        {win.tab === "services" && (
          <div className="dw-body">
            <div className="dw-block">
              <div className="dw-block-head">Службы (systemd)</div>
              {["sshd", "nginx", "named", "dhcpd"].map((u) => {
                const running = node.services?.includes(u);
                return (
                  <div key={u} className="dw-svc">
                    <span className={`svc-chip ${running ? "on" : ""}`}>{u}</span>
                    <span className="dim small">{running ? "active (running)" : "inactive (dead)"}</span>
                    <span className="tb-spacer" />
                    <button className="btn tiny ghost" onClick={() => sendCli(nodeId, `systemctl start ${u}`)}>start</button>
                    <button className="btn tiny ghost" onClick={() => sendCli(nodeId, `systemctl stop ${u}`)}>stop</button>
                  </div>
                );
              })}
            </div>
            <div className="dim dw-note">Кнопки отправляют реальные команды systemctl в CLI устройства — смотрите журнал терминала.</div>
          </div>
        )}

        {win.tab === "system" && (
          <div className="dw-body">
            {osCfg && (
              <div className="dw-block">
                <div className="dw-block-head">Операционная система</div>
                <div className="kv"><span>Дистрибутив</span><code>{osCfg.distro}</code></div>
                <div className="kv"><span>Состояние</span><code>{osCfg.state === "ready" ? "установлена и загружена" : osCfg.state === "installing" ? "идёт установка…" : "не установлена"}</code></div>
                {osCfg.state !== "ready" && (
                  <div className="dw-actions">
                    {(OS_CATALOG[node.type] || OS_CATALOG.pc).map((o) => (
                      <button key={o.distro} className="btn small primary" disabled={osCfg.state === "installing"} onClick={() => installOs(nodeId, o.distro)}>
                        Установить {o.distro}
                      </button>
                    ))}
                  </div>
                )}
                {osCfg.state === "ready" && (OS_CATALOG[node.type] || []).filter((o) => o.distro !== osCfg.distro).length > 0 && (
                  <div className="dw-actions">
                    {(OS_CATALOG[node.type] || []).filter((o) => o.distro !== osCfg.distro).map((o) => (
                      <button key={o.distro} className="btn small" disabled={osCfg.state === "installing"} onClick={() => installOs(nodeId, o.distro)} title="Переустановка: данные конфигурации ОС будут перезаписаны">
                        Переставить на {o.distro}
                      </button>
                    ))}
                  </div>
                )}
                {osCfg.state === "installing" && (
                  <div className="dim dw-note">Установка идёт в терминале устройства (~5 виртуальных секунд). По завершении откроется оболочка ОС.</div>
                )}
              </div>
            )}
            <div className="dw-block">
              <div className="dw-block-head">Питание</div>
              <div className="dw-actions">
                <button className={`btn small ${node.powered ? "warning" : "success"}`} onClick={() => togglePower(nodeId)}>
                  {node.powered ? "Выключить питание" : "Включить питание"}
                </button>
              </div>
              <div className="dim dw-note">Выключенное устройство не отвечает и потушает на канвасе. После включения конфигурация поднимается из сохранённой.</div>
            </div>
          </div>
        )}

        {win.tab === "proxmox" && node.type === "proxmox" && (
          <ProxmoxTab nodeId={nodeId} tables={tables} />
        )}
      </div>

      <div className="dw-resize" onPointerDown={onPointerDown("resize")} />
    </div>
  );
}
