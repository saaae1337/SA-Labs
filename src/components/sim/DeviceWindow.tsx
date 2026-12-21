/* SA Labs — плавающее окно управления устройством (двойной клик по устройству).
   Перетаскивается, растягивается под свои нужды, вкладки: Обзор / Порты / Таблицы /
   Службы / Система / Proxmox VE (встроенный веб-интерфейс 1:1).
   Геометрия сохраняется на время сессии; активное окно всегда поверх остальных. */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim, requestTables, sendCli } from "@/lib/store";
import { NodeTables } from "@/lib/protocol";
import { OS_CATALOG } from "@/lib/sim/core";
import { CONNECTOR_LABEL, CPU_MODELS, RAM_KITS, DISK_KITS, GPU_MODELS } from "@/lib/sim/hardware";
import { deviceIcon, ConnectorGlyph, IconTerminal, IconCog } from "./icons";
import NextDynamic from "next/dynamic";

/* Proxmox UI (134 КБ) и Windows-десктоп грузятся при первом открытии
   соответствующей вкладки, а не вместе с окном устройства */
const PveApp = NextDynamic(() => import("./PveWebUI"), {
  ssr: false,
  loading: () => <div className="dw-lazy">Загрузка интерфейса…</div>,
});
const WindowsDesktop = NextDynamic(() => import("./WindowsDesktop"), {
  ssr: false,
  loading: () => <div className="dw-lazy">Загрузка рабочего стола…</div>,
});
import PhoneScreen from "./PhoneScreen";
import { eui64LinkLocal as eui64LinkLocalOf } from "@/lib/sim/core";

const TABS: { id: string; title: string }[] = [
  { id: "overview", title: "Обзор" },
  { id: "ports", title: "Порты" },
  { id: "tables", title: "Таблицы" },
  { id: "services", title: "Службы" },
  { id: "hw", title: "Железо" },
  { id: "system", title: "Система" },
  { id: "desktop", title: "Рабочий стол" },
  { id: "screen", title: "Экран" },
  { id: "proxmox", title: "Proxmox VE" },
];

/* типы устройств со сменными комплектующими */
const UPGRADABLE = new Set(["pc", "laptop", "server", "pi", "nas", "proxmox", "printer", "camera"]);

const TYPE_TITLE: Record<string, string> = {
  pc: "ПК", server: "Сервер", laptop: "Ноутбук", phone: "Телефон", nas: "NAS-хранилище",
  "switch-l2": "Коммутатор L2", "switch-l3": "Коммутатор L3",
  router: "Роутер", firewall: "Файрвол", proxmox: "Proxmox VE", pdu: "PDU стойки",
  ups: "ИБП с картой управления",
  mikrotik: "MikroTik hEX",
};

function fmtSpeed(m?: number): string {
  if (!m) return "—";
  return m >= 1000 ? `${m / 1000} Гбит/с` : `${m} Мбит/с`;
}

/** живое виртуальное время (как в ModeHud) — для встроенного PVE */
function useSimClock(): number {
  const clock = useSim((s) => s.clock);
  const paused = useSim((s) => s.paused);
  const speed = useSim((s) => s.speed);
  const lastClockTs = useSim((s) => s.lastClockTs);
  const [, tick] = useState(0);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);
  return paused ? clock : clock + (performance.now() - lastClockTs) * speed;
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
  const focusWin = useSim((s) => s.focusWin);
  const zWin = useSim((s) => s.winZ[`dw:${nodeId}`]);
  const zTop = useSim((s) => s.winZTop);
  const simClock = useSimClock();
  const [tables, setTables] = useState<NodeTables | null>(null);
  const dragRef = useRef<{ mode: "move" | "resize"; dx: number; dy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const zKey = `dw:${nodeId}`;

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

  const isWindowsOs = !!node.os?.includes("Windows");
  const isPhone = node.type === "phone";
  const visibleTabs = TABS.filter((t) => {
    if (t.id === "proxmox") return node.type === "proxmox";
    if (t.id === "desktop") return isWindowsOs;
    if (t.id === "screen") return isPhone;
    if (t.id === "hw") return UPGRADABLE.has(node.type) || node.type === "server";
    if (t.id === "services") return !!node.services || node.type === "server" || node.type === "nas" || node.type === "pi" || node.type === "proxmox";
    return true;
  });

  const startCable = () => {
    if (!linkMode) startLink(node.id);
  };

  return (
    <div className={`dw ${win.maximized ? "max" : ""} ${zWin != null && zWin === zTop ? "ontop" : ""}`} style={{ ...(geom as any), zIndex: zWin ?? 400 }} ref={boxRef}
      onPointerDownCapture={() => focusWin(zKey)}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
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
                Вкладка «Proxmox VE» — это веб-интерфейс pveproxy 1:1 (Server View, табы,
                Create VM/CT, Hardware, Snapshots, Tasks). Гость — полноценный узел сети:
                открывайте его терминал и настраивайте IP.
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

        {win.tab === "hw" && (
          <HardwareTab nodeId={nodeId} hw={hw} nodeType={node.type} onUpgrade={(patch) => useSim.getState().hwUpgrade(nodeId, patch)} />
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
              <div className="dw-block-head">Сеть</div>
              {node.ports.filter((p) => p.ip || p.ip6).map((p) => {
                const ll = p.ip6 && p.mac ? eui64LinkLocalOf(p.mac) : null;
                const addr = [p.ip ? `${p.ip}/${p.prefix ?? 24}` : null, p.ip6 ? `${p.ip6}/${p.prefix6 ?? 64}` : null, ll ? `${ll}/64 (link-local)` : null]
                  .filter(Boolean).join(" · ");
                return (
                  <div key={p.name} className="kv"><span>{p.name}</span><code>{addr}</code></div>
                );
              })}
              {!node.ports.some((p) => p.ip || p.ip6) && (
                <div className="dim dw-note">Адреса не назначены. Задайте их в CLI (ip address / ipv6 address) или через DHCP.</div>
              )}
            </div>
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

        {win.tab === "desktop" && isWindowsOs && (
          <div className="dw-windesk-host">
            <WindowsDesktop nodeId={node.id} />
          </div>
        )}

        {win.tab === "screen" && isPhone && (
          <div className="dw-phone-host">
            <PhoneScreen nodeId={node.id} />
          </div>
        )}

        {win.tab === "proxmox" && node.type === "proxmox" && (
          <div className="dw-pve-embed">
            <PveApp node={node} tables={tables} simClock={simClock} />
          </div>
        )}
      </div>

      <div className="dw-resize" onPointerDown={onPointerDown("resize")} />
    </div>
  );
}

/* ---------- вкладка «Железо»: замена комплектующих ---------- */

function HardwareTab({ hw, nodeType, onUpgrade }: {
  nodeId: string;
  hw?: NodeTables["hardware"];
  nodeType: string;
  onUpgrade: (patch: { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string }) => void;
}) {
  const [cpu, setCpu] = useState("");
  const [gpu, setGpu] = useState("");
  const [ram, setRam] = useState("");
  const [disk, setDisk] = useState("");
  const [done, setDone] = useState("");
  void nodeType;

  const apply = () => {
    const patch: { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string } = {};
    if (cpu) patch.cpuId = cpu;
    if (gpu) patch.gpuId = gpu;
    if (ram) patch.ramKitId = ram;
    if (disk) patch.diskKitId = disk;
    if (!Object.keys(patch).length) return;
    onUpgrade(patch);
    setDone(`Отправлено на «сборку»: ${[
      cpu && `CPU`, gpu && `GPU`, ram && `ОЗУ`, disk && `диск`,
    ].filter(Boolean).join(", ")}. Обновлённые значения появятся через мгновение.`);
    setCpu(""); setGpu(""); setRam(""); setDisk("");
    setTimeout(() => setDone(""), 6000);
  };

  const ramLabel = (m?: number) => (m ? (m >= 1024 ? `${(m / 1024).toFixed(0)} ГБ` : `${m} МБ`) : "—");
  const diskLabel = (g?: number) => (g ? (g >= 1024 ? `${(g / 1024).toFixed(0)} ТБ` : `${g} ГБ`) : "—");

  return (
    <div className="dw-body">
      <div className="dw-block">
        <div className="dw-block-head">Текущая конфигурация</div>
        <div className="dw-table">
          <div className="dw-tr"><span>Платформа</span><span className="mono dim">{hw?.platform || "—"}</span></div>
          <div className="dw-tr"><span>Процессор</span><span className="mono">{hw?.cores ?? "—"} vCPU</span></div>
          <div className="dw-tr"><span>ОЗУ</span><span className="mono">{ramLabel(hw?.ramMiB)}</span></div>
          <div className="dw-tr"><span>Диск</span><span className="mono">{diskLabel(hw?.diskGiB)}</span></div>
        </div>
        <div className="dim dw-note">
          Замена комплектующих влияет на всё: лимиты гостей Proxmox (ОЗУ/диск узла), вывод
          lscpu/free/lsblk и скорость обработки кадров. Слабый CPU — тормозят маршрутизаторы.
        </div>
      </div>

      <div className="dw-block">
        <div className="dw-block-head">Модификация / пересборка</div>
        <div className="dw-hw-grid">
          <label>
            <span>Процессор</span>
            <select className="input small" value={cpu} onChange={(e) => setCpu(e.target.value)}>
              <option value="">— оставить текущий —</option>
              {CPU_MODELS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>
            <span>Видеокарта</span>
            <select className="input small" value={gpu} onChange={(e) => setGpu(e.target.value)}>
              <option value="">— оставить текущую —</option>
              {GPU_MODELS.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label>
            <span>Оперативная память</span>
            <select className="input small" value={ram} onChange={(e) => setRam(e.target.value)}>
              <option value="">— оставить текущую —</option>
              {RAM_KITS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label>
            <span>Накопитель</span>
            <select className="input small" value={disk} onChange={(e) => setDisk(e.target.value)}>
              <option value="">— оставить текущий —</option>
              {DISK_KITS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        </div>
        <div className="dw-actions">
          <button className="btn small primary" onClick={apply} disabled={!cpu && !gpu && !ram && !disk}>
            Применить (пересобрать)
          </button>
          {done && <span className="dim small">{done}</span>}
        </div>
        <div className="dim dw-note">
          У Proxmox нельзя урезать ОЗУ/диск ниже занятого запущенными гостями — движок отклонит
          апгрейд с подсказкой. Хотите слабое «железо»? Возьмите Celeron и 4 ГБ — и попробуйте
          запустить три ВМ по 2 ГБ: ресурсов не хватит, как и в жизни.
        </div>
      </div>
    </div>
  );
}

