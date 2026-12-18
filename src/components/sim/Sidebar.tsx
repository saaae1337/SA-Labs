/* SA Labs — левая панель: палитра устройств, генератор неисправностей, лаборатории.
   Режим «рельсы»: компактные иконки, панель разворачивается по клику — больше места канвасу. */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim } from "@/lib/store";
import { deviceIcon, IconTerminal, IconDelete, IconCable, IconBolt, IconProxmox } from "./icons";
import { NodeType, LabDoc } from "@/lib/sim/core";
import { saveLab, uid, getLab } from "@/lib/db";

type PaletteGroup = { id: string; title: string; items: { type: NodeType; title: string; hint: string }[] };

const PALETTE_GROUPS: PaletteGroup[] = [
  {
    id: "end", title: "Концевые устройства", items: [
      { type: "pc", title: "ПК", hint: "без ОС · Debian / Ubuntu / Windows 11 — установка из панели" },
      { type: "laptop", title: "Ноутбук", hint: "Ethernet + USB-UART консоли + Wi-Fi" },
      { type: "phone", title: "Телефон", hint: "Android 15: Wi-Fi или USB-C→Ethernet" },
      { type: "server", title: "Сервер", hint: "Debian / Ubuntu / Windows Server 2019/2022" },
      { type: "nas", title: "NAS-хранилище", hint: "DSM 7.2: веб-морда :5000, SMB/NFS, RAID 5 · или OpenMediaVault" },
    ],
  },
  {
    id: "virt", title: "Виртуализация", items: [
      { type: "server", title: "Proxmox VE 8.2", hint: "готовый гипервизор: qm/pct, vmbr0, ВМ и CT, noVNC", special: "proxmox" },
    ],
  },
  {
    id: "sw", title: "Коммутация", items: [
      { type: "switch-l2", title: "Коммутатор L2", hint: "IOS: VLAN · STP · 8×RJ45 + 2×SFP+" },
      { type: "switch-l3", title: "Коммутатор L3", hint: "SVI · ip routing · OSPF · 2×40G QSFP+" },
    ],
  },
  {
    id: "rt", title: "Маршрутизация", items: [
      { type: "router", title: "Роутер", hint: "IOS: NAT · ACL · DHCP · OSPF" },
      { type: "mikrotik", title: "MikroTik hEX", hint: "RouterOS 7 из коробки: WAN по DHCP, LAN 192.168.88.1/24, WebFig :80" },
    ],
  },
  {
    id: "sec", title: "Безопасность и беспроводные", items: [
      { type: "firewall", title: "Файрвол", hint: "зоны WAN / LAN / DMZ, политики ACL" },
      { type: "ap", title: "Точка доступа Wi-Fi", hint: "SSID SA-Labs-WiFi (WPA2): до 6 клиентов" },
    ],
  },
  {
    id: "misc", title: "Специализированные", items: [
      { type: "camera", title: "IP-камера", hint: "HTTP :80, RTSP :554, ONVIF :8899 — в IoT-VLAN" },
      { type: "printer", title: "Сетевой принтер", hint: "JetDirect: HTTP 80, ping, статический IP" },
      { type: "pi", title: "Raspberry Pi 5", hint: "DNS/DHCP/веб или Pi-hole, Gigabit Ethernet" },
      { type: "cloud", title: "Облако провайдера", hint: "DHCP абонентам · DNS 8.8.8.8 · http://example.net" },
      { type: "pdu", title: "PDU стойки", hint: "8 розеток C13: розетка off — устройство обесточено" },
      { type: "ups", title: "ИБП с картой управления", hint: "вход C14, 4 розетки C13, веб-морда :80, CLI: ups outlet out2 off" },
    ],
  },
] as any;

const PALETTE: { type: NodeType; title: string; hint: string }[] = PALETTE_GROUPS.flatMap((g) => g.items.map((it) => ({ type: it.type, title: it.title, hint: it.hint })));

const RAIL_ICONS: { type: NodeType | "cable" | "fault"; title: string }[] = [
  ...PALETTE.map((p) => ({ type: p.type, title: p.title })),
];

export default function Sidebar() {
  const nodes = useSim((s) => s.nodes);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const selectNode = useSim((s) => s.selectNode);
  const openTerminal = useSim((s) => s.openTerminal);
  const openDeviceWindow = useSim((s) => s.openDeviceWindow);
  const removeSelected = useSim((s) => s.removeSelected);
  const addNode = useSim((s) => s.addNode);
  const startLink = useSim((s) => s.startLink);
  const linkMode = useSim((s) => s.linkMode);
  const sidebarRail = useSim((s) => s.sidebarRail);
  const setSidebarRail = useSim((s) => s.setSidebarRail);
  const labsList = useSim((s) => s.labsList);
  const labSourceId = useSim((s) => s.labSourceId);
  const loadLab = useSim((s) => s.loadLab);
  const newBlankLab = useSim((s) => s.newBlankLab);
  const injectFaults = useSim((s) => s.injectFaults);
  const toast = useSim((s) => s.toast);
  const [showLabs, setShowLabs] = useState(true);
  const [flyout, setFlyout] = useState(false);   // развёрнута поверх канваса
  const [palQ, setPalQ] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({ end: true, virt: true, sw: true });
  const [expandedLab, setExpandedLab] = useState<string | null>(null);
  const [labDetails, setLabDetails] = useState<Record<string, { nodes: number; links: number; version: number; seed: number; missions: number; json: string }>>({});
  const fileRef = useRef<HTMLInputElement | null>(null);

  /* метаданные лабораторий: считаем узлы/линки/миссии из сохранённого JSON */
  useEffect(() => {
    let live = true;
    (async () => {
      for (const l of labsList) {
        try {
          const rec = await getLab(l.id);
          if (!rec || !live) continue;
          const doc = rec.doc;
          setLabDetails((d) => ({ ...d, [l.id]: {
            nodes: doc.nodes?.length || 0,
            links: doc.links?.length || 0,
            version: typeof doc.version === "number" ? doc.version : 1,
            seed: doc.simulation?.seed || 0,
            missions: doc.missions?.length || 0,
            json: JSON.stringify({ ...doc, nodes: `<${doc.nodes?.length || 0} узлов>`, links: `<${doc.links?.length || 0}>`, interfaces: `<скрыто>` } as any, null, 2),
          } }));
        } catch { /* пропуск */ }
      }
    })();
    return () => { live = false; };
  }, [labsList]);

  const selected = nodes.find((n) => n.id === selectedNodeId);
  const visibleNodes = nodes;

  const importFile = async (f: File) => {
    try {
      const text = await f.text();
      const doc = JSON.parse(text) as LabDoc;
      if (!doc.nodes || !Array.isArray(doc.nodes)) throw new Error("нет nodes");
      const id = uid("lab");
      doc.meta = { ...doc.meta, id };
      saveLab(doc).then(() => useSim.getState().refreshLabs());
      useSim.getState().loadLabDoc(doc, id);
      localStorage.setItem("salabs-lastlab", id);
      toast(`Лаборатория «${doc.meta?.title || id}» импортирована`, "success");
    } catch (e) {
      toast(`Ошибка импорта: ${(e as Error).message}`, "error");
    }
  };

  const exportFile = () => {
    // единый путь экспорта через стор: воркер отдаёт актуальный doc,
    // скачивание и тост обрабатывает exportResult (без гонки setTimeout)
    useSim.getState().exportLabJson();
  };

  /* ---------- режим рельсы ---------- */
  if (sidebarRail) {
    return (
      <aside
        className={`rail ${flyout ? "flyout" : ""}`}
        onMouseLeave={() => setFlyout(false)}
      >
        <button className="rail-btn accent" onClick={() => setSidebarRail(false)} title="Развернуть панель устройств">≡</button>
        {RAIL_ICONS.map((r, ri) => (
          <button key={`${r.type}-${ri}`} className="rail-btn" title={r.title} onClick={() => { if (r.type !== "cable" && r.type !== "fault") addNode(r.type as NodeType); }}>
            {deviceIcon(r.type as string, 26)}
          </button>
        ))}
        <div className="rail-sep" />
        <button className={`rail-btn ${linkMode ? "accent" : ""}`} title={linkMode ? "Отмена кабеля" : "Проложить кабель"} onClick={() => startLink()}>
          <IconCable size={18} />
        </button>
        <button className="rail-btn" title="Сломать сеть" onClick={() => injectFaults(1)}>
          <IconBolt size={18} />
        </button>
        <div className="rail-sep" />
        <div className="rail-devs">
          {visibleNodes.map((n) => (
            <button
              key={n.id}
              className={`rail-btn dev ${selectedNodeId === n.id ? "sel" : ""} ${!n.powered ? "off" : ""}`}
              title={`${n.hostname} · двойной клик — панель`}
              onClick={() => selectNode(n.id)}
              onDoubleClick={() => openDeviceWindow(n.id)}
            >
              {deviceIcon(n.type, 22)}
            </button>
          ))}
        </div>
      </aside>
    );
  }

  /* ---------- полная панель ---------- */
  return (
    <aside className="sidebar">
      <div className="sb-section">
        <h3 onClick={() => setSidebarRail(true)} style={{ cursor: "pointer" }} title="Свернуть в рельсу">Палитра устройств <span className="dim">◂</span></h3>
        <div className="pal-search">
          <input
            className="pal-search-input"
            placeholder="Поиск: коммутатор, Proxmox, камера…"
            value={palQ}
            onChange={(e) => setPalQ(e.target.value)}
            spellCheck={false}
          />
          {palQ && <button className="pal-search-clear" onClick={() => setPalQ("")}>×</button>}
        </div>
        <div className="palette-groups">
          {PALETTE_GROUPS.map((g) => {
            const q = palQ.trim().toLowerCase();
            const items = q
              ? g.items.filter((it) => `${it.title} ${it.hint} ${it.type}`.toLowerCase().includes(q))
              : g.items;
            if (!items.length) return null;
            const open = !!palQ.trim() || openGroups[g.id] || false;
            return (
              <div key={g.id} className="pal-group">
                {!q.trim() ? (
                  <button className="pal-group-head" onClick={() => setOpenGroups((s) => ({ ...s, [g.id]: !s[g.id] }))}>
                    <span>{g.title}</span>
                    <span className="pal-group-count">{g.items.length}</span>
                    <span className="pal-group-arrow">{open ? "▾" : "▸"}</span>
                  </button>
                ) : (
                  <div className="pal-group-head static"><span>{g.title}</span></div>
                )}
                {open && (
                  <div className="palette">
                    {items.map((p, i) => (
                      <button
                        key={`${p.type}-${i}`}
                        className="palette-item"
                        onClick={() => { if ((p as any).special === "proxmox") addNode("server", "proxmox"); else addNode(p.type); }}
                        title={p.hint}
                      >
                        <span className="palette-icon">
                          {(p as any).special === "proxmox" ? <IconProxmox size={30} /> : deviceIcon(p.type, 34)}
                        </span>
                        <span>
                          <b>{p.title}</b>
                          <small>{p.hint}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {palQ.trim() && !PALETTE_GROUPS.some((g) => g.items.some((it) => `${it.title} ${it.hint} ${it.type}`.toLowerCase().includes(palQ.trim().toLowerCase()))) && (
            <div className="empty">Ничего не найдено по «{palQ}»</div>
          )}
        </div>
        <div className="sb-row">
          <button className={`btn small ${linkMode ? "warning" : "ghost"}`} onClick={() => startLink()}>
            <IconCable /> {linkMode ? "Отмена кабеля" : "Проложить кабель"}
          </button>
        </div>
      </div>

      <div className="sb-section">
        <h3>Диагностика</h3>
        <button className="btn small warning" style={{ width: "100%" }} onClick={() => injectFaults(1)} title="Внести случайную неисправность в сеть">
          <IconBolt /> Сломать сеть
        </button>
        <div className="sb-row" style={{ marginTop: 8 }}>
          <span className="microlabel" style={{ lineHeight: 1.5 }}>
            Генератор вносит случайную поломку: шлюз, интерфейс, VLAN, маршрут, служба или ACL. Найдите её с помощью ping / traceroute / инспектора.
          </span>
        </div>
      </div>

      {selected && (
        <div className="sb-section">
          <h3>Устройство: {selected.hostname}</h3>
          <div className="dev-info">
            <div className="kv"><span>Тип</span><code>{TYPE_RU[selected.type] || selected.type}</code></div>
            <div className="kv"><span>Порты</span><code>{selected.ports.length}</code></div>
            <div className="kv"><span>ОС</span><code>{selected.osState === "ready" ? (selected.os || "готова") : selected.osState === "installing" ? "установка…" : "не установлена"}</code></div>
            <div className="kv"><span>Конфиг</span><code>{selected.configDirty ? "изменён (не сохранён)" : "как startup"}</code></div>
            {selected.services && (
              <div className="svc-chips">
                {["sshd", "nginx", "named", "dhcpd"].map((u) => (
                  <span key={u} className={`svc-chip ${selected.services!.includes(u) ? "on" : ""}`}>{u}</span>
                ))}
              </div>
            )}
            {selected.guests && selected.guests.length > 0 && (
              <div className="guest-mini">
                {selected.guests.map((g) => (
                  <button key={g.vmid} className={`guest-mini-row ${g.state === "running" ? "run" : ""}`}
                    onClick={() => { openTerminal(`${selected.id}-v${g.vmid}`); }}
                    title={`${g.kind.toUpperCase()} ${g.vmid} — терминал гостя`}>
                    <span className={`dot ${g.state === "running" ? "ok" : "off"}`} />
                    {g.kind === "vm" ? "VM" : "CT"} {g.vmid} · {g.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="sb-row">
            <button className="btn small primary" onClick={() => openTerminal(selected.id)}><IconTerminal /> Терминал</button>
            <button className="btn small ghost" onClick={() => openDeviceWindow(selected.id)}>Панель</button>
            <button className="btn small danger" onClick={removeSelected}><IconDelete /> Удалить</button>
          </div>
        </div>
      )}

      <div className="sb-section">
        <h3>Устройства <b>{visibleNodes.length}</b></h3>
        <div className="dev-list">
          {visibleNodes.map((n) => (
            <button
              key={n.id}
              className={`dev-item ${selectedNodeId === n.id ? "sel" : ""} ${!n.powered ? "off" : ""}`}
              onClick={() => selectNode(n.id)}
              onDoubleClick={() => openDeviceWindow(n.id)}
              title="Клик — выбрать, двойной клик — панель управления"
            >
              <span className="dev-dot" data-type={n.type} />
              {n.hostname}
              <small>{TYPE_RU[n.type] || n.type}</small>
            </button>
          ))}
          {!visibleNodes.length && <div className="empty">Добавьте устройства из палитры</div>}
        </div>
      </div>

      <div className="sb-section">
        <h3 onClick={() => setShowLabs((x) => !x)} style={{ cursor: "pointer" }}>
          Лаборатории <b>{labsList.length}</b> {showLabs ? "▾" : "▸"}
        </h3>
        {showLabs && (
          <>
            <div className="lab-list">
              {labsList.map((l) => {
                const d = labDetails[l.id];
                const exp = expandedLab === l.id;
                return (
                  <div key={l.id} className={`lab-card ${labSourceId === l.id ? "sel" : ""}`}>
                    <div className="lab-card-head">
                      <button className="lab-open" onClick={() => loadLab(l.id)} title="Открыть лабораторию">
                        {l.isDemo && <span className="lab-badge">демо</span>}
                        <span className="lab-name">{l.title}</span>
                      </button>
                      <button className="lab-json-btn" title="Конфигурация JSON" onClick={() => setExpandedLab(exp ? null : l.id)}>
                        {exp ? "▾" : "{ }"}
                      </button>
                    </div>
                    {exp && d && (
                      <div className="lab-card-body">
                        <div className="lab-meta-grid">
                          <span>Версия</span><b>JSON v{d.version}</b>
                          <span>Узлов</span><b>{d.nodes}</b>
                          <span>Соединений</span><b>{d.links}</b>
                          <span>Миссий</span><b>{d.missions}</b>
                          <span>Seed</span><b className="mono">{d.seed}</b>
                        </div>
                        <pre className="lab-json">{d.json}</pre>
                        <div className="sb-row wrap">
                          <button className="btn tiny primary" onClick={() => loadLab(l.id)}>Открыть</button>
                          <button className="btn tiny ghost" onClick={() => { useSim.getState().loadLab(l.id); setTimeout(() => useSim.getState().openLabJson(), 350); }}>JSON в окне</button>
                          <button className="btn tiny ghost" onClick={() => exportFile()}>Экспорт текущей</button>
                        </div>
                      </div>
                    )}
                    {exp && !d && <div className="empty">Загрузка метаданных…</div>}
                  </div>
                );
              })}
            </div>
            <div className="sb-row wrap">
              <button className="btn tiny ghost" onClick={newBlankLab}>+ Новая</button>
              <button className="btn tiny ghost" onClick={exportFile}>Экспорт JSON</button>
              <button className="btn tiny ghost" onClick={() => fileRef.current?.click()}>Импорт JSON</button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importFile(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
    </aside>
  );
}

const TYPE_RU: Record<string, string> = {
  pc: "ПК", server: "сервер", laptop: "ноутбук", phone: "телефон",
  "switch-l2": "коммутатор", "switch-l3": "коммутатор L3",
  router: "роутер", firewall: "файрвол", proxmox: "Proxmox VE", pdu: "PDU",
  printer: "принтер", ap: "точка доступа", cloud: "облако ISP", nas: "NAS-хранилище",
  mikrotik: "MikroTik hEX",
};
