/* SA Labs — контекстное меню правой кнопки мыши:
   устройство (терминал, панель, кабель, ОС, питание, переименование, удаление),
   кабель (удалить), пустой канвас (добавить устройства, вписать, экспорт). */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim } from "@/lib/store";
import { OS_CATALOG } from "@/lib/sim/core";
import { IconTerminal, IconDelete, IconCable, IconCog, IconBolt, IconWifi } from "./icons";

export default function ContextMenu() {
  const menu = useSim((s) => s.contextMenu);
  const close = useSim((s) => s.closeContextMenu);
  const nodes = useSim((s) => s.nodes);
  const openTerminal = useSim((s) => s.openTerminal);
  const openDeviceWindow = useSim((s) => s.openDeviceWindow);
  const openWebUi = useSim((s) => s.openWebUi);
  const startLink = useSim((s) => s.startLink);
  const setLinkCable = useSim((s) => s.setLinkCable);
  const renameNode = useSim((s) => s.renameNode);
  const togglePower = useSim((s) => s.togglePower);
  const installOs = useSim((s) => s.installOs);
  const removeSelected = useSim((s) => s.removeSelected);
  const addNode = useSim((s) => s.addNode);
  const exportLabJson = useSim((s) => s.exportLabJson);
  const guestState = useSim((s) => s.guestState);
  const wifiConnect = useSim((s) => s.wifiConnect);
  const wifiDisconnect = useSim((s) => s.wifiDisconnect);

  const [renameMode, setRenameMode] = useState(false);
  const [osMode, setOsMode] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const [subAdd, setSubAdd] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) { setRenameMode(false); setOsMode(false); setSubAdd(false); return; }
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onEsc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onEsc); };
  }, [menu, close]);

  if (!menu) return null;

  const node = menu.kind === "node" ? nodes.find((n) => n.id === menu.id) : undefined;
  const isHost = !!node && ["pc", "laptop", "phone", "server"].includes(node.type);
  const isWifiClient = !!node && ["pc", "laptop", "phone"].includes(node.type);
  const aps = nodes.filter((n) => n.type === "ap" && n.ssid && n.powered);
  const WPA_DEFAULT = "salabs2024";

  const item = (label: string, onClick: () => void, opts?: { icon?: React.ReactNode; danger?: boolean; disabled?: boolean }) => (
    <button
      className={`ctx-item ${opts?.danger ? "danger" : ""}`}
      onClick={() => { close(); setTimeout(onClick, 0); }}
      disabled={opts?.disabled}
    >
      {opts?.icon && <span className="ctx-ico">{opts.icon}</span>}
      {label}
    </button>
  );

  return (
    <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} ref={ref}>
      {menu.kind === "node" && node && (
        <>
          <div className="ctx-head">{node.hostname}</div>
          {item("Терминал", () => openTerminal(node.id), { icon: <IconTerminal /> })}
          {item("Панель управления (двойной клик)", () => openDeviceWindow(node.id), { icon: <IconCog /> })}
          {item("Веб-интерфейс (браузер)", () => openWebUi(node.id))}
          {item("Кабель отсюда…", () => { if (!useSim.getState().linkMode) startLink(); }, { icon: <IconCable /> })}
          {isWifiClient && node.wifiAp && (
            <div className="ctx-label">Wi-Fi: {node.wifiAp}</div>
          )}
          {isWifiClient && node.wifiAp && item("Отключиться от Wi-Fi", () => wifiDisconnect(node.id), { icon: <IconWifi /> })}
          {isWifiClient && !node.wifiAp && aps.length > 0 && (
            <>
              <div className="ctx-label">Wi-Fi: сети</div>
              {aps.map((ap) => (
                <button
                  key={ap.id}
                  className="ctx-item"
                  onClick={() => {
                    close();
                    const pass = ap.ssid && WPA_DEFAULT ? prompt(`Пароль WPA2 для «${ap.ssid}»:`, WPA_DEFAULT) || undefined : undefined;
                    wifiConnect(node.id, ap.id, pass);
                  }}
                >
                  <span className="ctx-ico"><IconWifi /></span>{ap.ssid}
                </button>
              ))}
            </>
          )}
          {(node.osState !== "ready") && isHost && (
            <>
              <div className="ctx-sep" />
              <div className="ctx-label">Установка ОС</div>
              {(OS_CATALOG[node.type] || OS_CATALOG.pc).map((o) => (
                <button key={o.distro} className="ctx-item" disabled={node.osState === "installing"}
                  onClick={() => { close(); installOs(node.id, o.distro); }}>
                  <span className="ctx-ico">▣</span>{o.distro}
                </button>
              ))}
            </>
          )}
          {node.type === "proxmox" && !!node.guests?.length && (
            <>
              <div className="ctx-sep" />
              <div className="ctx-label">Гости</div>
              {node.guests.slice(0, 8).map((g) => (
                <div key={g.vmid} className="ctx-guest">
                  <span className={`ctx-guest-state ${g.state}`}>{g.state === "running" ? "▶" : "■"}</span>
                  <span className="ctx-guest-name">{g.kind.toUpperCase()} {g.vmid} · {g.name}</span>
                  <button className="ctx-guest-btn" onClick={() => { close(); guestState(node.id, g.vmid, g.state === "running" ? "stopped" : "running"); }}>
                    {g.state === "running" ? "стоп" : "пуск"}
                  </button>
                </div>
              ))}
            </>
          )}
          <div className="ctx-sep" />
          {item(node.powered ? "Выключить питание" : "Включить питание", () => togglePower(node.id), { icon: <IconBolt /> })}
          {renameMode ? (
            <div className="ctx-rename">
              <input
                autoFocus
                className="input small"
                value={renameVal}
                onChange={(e) => setRenameVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { close(); renameNode(node.id, renameVal); }
                  if (e.key === "Escape") close();
                }}
                placeholder="новое имя"
              />
              <button className="btn tiny primary" onClick={() => { close(); renameNode(node.id, renameVal); }}>OK</button>
            </div>
          ) : item("Переименовать", () => { setRenameMode(true); setRenameVal(node.hostname); })}
          {item("Удалить", () => removeSelected(), { icon: <IconDelete />, danger: true })}
        </>
      )}

      {menu.kind === "link" && (
        <>
          <div className="ctx-head">Кабель</div>
          {item("Удалить кабель", () => removeSelected(), { icon: <IconDelete />, danger: true })}
        </>
      )}

      {menu.kind === "canvas" && (
        <>
          <div className="ctx-head">Канвас</div>
          {subAdd ? (
            <>
              <button className="ctx-item" onClick={() => { close(); addNode("pc"); }}>ПК (без ОС)</button>
              <button className="ctx-item" onClick={() => { close(); addNode("laptop"); }}>Ноутбук (без ОС)</button>
              <button className="ctx-item" onClick={() => { close(); addNode("phone"); }}>Телефон (без ОС)</button>
              <button className="ctx-item" onClick={() => { close(); addNode("server"); }}>Сервер (без ОС)</button>
              <button className="ctx-item" onClick={() => { close(); addNode("server", "proxmox"); }}>Сервер с Proxmox VE</button>
              <button className="ctx-item" onClick={() => { close(); addNode("printer"); }}>Сетевой принтер</button>
              <div className="ctx-sep" />
              <button className="ctx-item" onClick={() => { close(); addNode("switch-l2"); }}>Коммутатор L2</button>
              <button className="ctx-item" onClick={() => { close(); addNode("switch-l3"); }}>Коммутатор L3</button>
              <button className="ctx-item" onClick={() => { close(); addNode("router"); }}>Роутер</button>
              <button className="ctx-item" onClick={() => { close(); addNode("firewall"); }}>Файрвол</button>
              <button className="ctx-item" onClick={() => { close(); addNode("ap"); }}>Точка доступа Wi-Fi</button>
              <button className="ctx-item" onClick={() => { close(); addNode("cloud"); }}>Облако провайдера (ISP)</button>
              <button className="ctx-item" onClick={() => { close(); addNode("pdu"); }}>PDU стойки (питание)</button>
            </>
          ) : item("Добавить устройство ▸", () => setSubAdd(true))}
          {item("Проложить кабель", () => { startLink(); })}
          <div className="ctx-sep" />
          {item("Экспорт лаборатории (JSON)", () => exportLabJson())}
        </>
      )}
    </div>
  );
}
