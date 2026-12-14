/* SA Labs — левая панель: палитра устройств, генератор неисправностей, лаборатории.
   Режим «рельсы»: компактные иконки, панель разворачивается по клику — больше места канвасу. */
"use client";
import React, { useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon, IconTerminal, IconDelete, IconCable, IconBolt, IconProxmox } from "./icons";
import { NodeType, LabDoc } from "@/lib/sim/core";
import { saveLab, uid } from "@/lib/db";

const PALETTE: { type: NodeType; title: string; hint: string }[] = [
  { type: "pc", title: "ПК (без ОС)", hint: "двойной клик → Система → установить Debian/Windows" },
  { type: "laptop", title: "Ноутбук (без ОС)", hint: "Ethernet + USB-UART для консолей + Wi-Fi" },
  { type: "phone", title: "Телефон (без ОС)", hint: "Android: Wi-Fi или USB-C→Ethernet" },
  { type: "server", title: "Сервер (без ОС)", hint: "Debian / Ubuntu / Proxmox VE 8.2" },
  { type: "nas", title: "NAS-хранилище", hint: "DSM 7.2 из коробки: веб-морда :5000, SMB/NFS, 4 диска RAID 5 · или OpenMediaVault 7" },
  { type: "camera", title: "IP-камера", hint: "прошивка из коробки: веб-морда :80, RTSP :554, ONVIF :8899 — цепляйте в IoT-VLAN" },
  { type: "pi", title: "Raspberry Pi 5", hint: "ставьте ОС → сервер DNS/DHCP/веб или аналог Pi-hole, Gigabit Ethernet" },
  { type: "printer", title: "Сетевой принтер", hint: "прошивка JetDirect: HTTP 80, ping, статический IP" },
  { type: "switch-l2", title: "Коммутатор L2", hint: "IOS: VLAN · STP · 8×RJ45 + 2×SFP+" },
  { type: "switch-l3", title: "Коммутатор L3", hint: "SVI · ip routing · OSPF · 2×40G QSFP+" },
  { type: "router", title: "Роутер", hint: "IOS: NAT · ACL · DHCP · OSPF" },
  { type: "mikrotik", title: "MikroTik hEX (RouterOS 7)", hint: "RouterOS CLI из коробки: ether1 = WAN (DHCP), LAN 192.168.88.1/24, masquerade, WebFig :80" },
  { type: "firewall", title: "Файрвол", hint: "зоны WAN / LAN / DMZ, политики ACL" },
  { type: "ap", title: "Точка доступа Wi-Fi", hint: "SSID SA-Labs-WiFi (WPA2): до 6 клиентов, nmcli на клиентах" },
  { type: "cloud", title: "Облако провайдера", hint: "DHCP абонентам · DNS 8.8.8.8 · http://example.net — внешний мир" },
  { type: "pdu", title: "PDU стойки", hint: "8 розеток C13: питание устройств шнуром; розетка off — устройство обесточено" },
];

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
  const fileRef = useRef<HTMLInputElement | null>(null);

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
    const st = useSim.getState();
    if (!st.lab) return;
    sendRaw({ t: "export", reqId: Math.floor(Math.random() * 1e9) });
    setTimeout(() => {
      const doc = useSim.getState().lab;
      if (!doc) return;
      const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${(doc.meta.title || "lab").replace(/[^\wа-яё\- ]/gi, "").trim() || "lab"}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast("JSON лаборатории скачан", "success");
    }, 250);
  };

  /* ---------- режим рельсы ---------- */
  if (sidebarRail) {
    return (
      <aside
        className={`rail ${flyout ? "flyout" : ""}`}
        onMouseLeave={() => setFlyout(false)}
      >
        <button className="rail-btn accent" onClick={() => setSidebarRail(false)} title="Развернуть панель устройств">≡</button>
        {RAIL_ICONS.map((r) => (
          <button key={r.type} className="rail-btn" title={r.title} onClick={() => { if (r.type !== "cable" && r.type !== "fault") addNode(r.type as NodeType); }}>
            {deviceIcon(r.type as string, 26)}
          </button>
        ))}
        <div className="rail-sep" />
        <button className={`rail-btn ${linkMode ? "accent" : ""}`} title={linkMode ? "Отмена кабеля" : "Проложить кабель"} onClick={startLink}>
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
        <div className="palette">
          {PALETTE.map((p) => (
            <button key={p.type} className="palette-item" onClick={() => addNode(p.type)} title={p.hint}>
              <span className="palette-icon">{deviceIcon(p.type, 34)}</span>
              <span>
                <b>{p.title}</b>
                <small>{p.hint}</small>
              </span>
            </button>
          ))}
        </div>
        <div className="sb-row">
          <button className={`btn small ${linkMode ? "warning" : "ghost"}`} onClick={startLink}>
            <IconCable /> {linkMode ? "Отмена кабеля" : "Проложить кабель"}
          </button>
        </div>
        <div className="sb-row" style={{ marginTop: 6 }}>
          <button className="btn tiny ghost" style={{ width: "100%" }} onClick={() => addNode("server", "proxmox")} title="Сервер с готовым Proxmox VE 8.2: qm/pct, бридж vmbr0, ВМ и контейнеры">
            <IconProxmox size={16} /> Сервер с Proxmox VE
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
              {labsList.map((l) => (
                <button
                  key={l.id}
                  className={`lab-item ${labSourceId === l.id ? "sel" : ""}`}
                  onClick={() => loadLab(l.id)}
                >
                  {l.isDemo && <span className="lab-badge">демо</span>}
                  {l.title}
                </button>
              ))}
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
