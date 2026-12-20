/* SA Labs — контекстное меню правой кнопки мыши:
   устройство (терминал, панель, кабель, ОС, питание, размещение на площадке, удаление),
   кабель (удалить, переложить по факту), площадка (имя, тип, родитель, удаление),
   пустой канвас (добавить устройства и площадки, вписать, экспорт). */
"use client";
import React, { useEffect, useRef, useState } from "react";
import { useSim } from "@/lib/store";
import { OS_CATALOG, SITE_KINDS, siteKindLabel } from "@/lib/sim/core";
import { IconTerminal, IconDelete, IconCable, IconCog, IconBolt, IconWifi } from "./icons";

/* глиф ping: расходящиеся дуги — как значок радара */
function IconPing() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <circle cx="7" cy="9" r="1.6" fill="currentColor" />
      <path d="M3.6 6.6a4.8 4.8 0 0 1 6.8 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M1.4 4.4a7.9 7.9 0 0 1 11.2 0" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.65" />
    </svg>
  );
}

export default function ContextMenu() {
  const menu = useSim((s) => s.contextMenu);
  const close = useSim((s) => s.closeContextMenu);
  const nodes = useSim((s) => s.nodes);
  const sites = useSim((s) => s.sites);
  const openTerminal = useSim((s) => s.openTerminal);
  const openDeviceWindow = useSim((s) => s.openDeviceWindow);
  const openWebUi = useSim((s) => s.openWebUi);
  const startLink = useSim((s) => s.startLink);
  const setLinkCable = useSim((s) => s.setLinkCable);
  const relengthLink = useSim((s) => s.relengthLink);
  const renameNode = useSim((s) => s.renameNode);
  const togglePower = useSim((s) => s.togglePower);
  const installOs = useSim((s) => s.installOs);
  const removeSelected = useSim((s) => s.removeSelected);
  const addNode = useSim((s) => s.addNode);
  const exportLabJson = useSim((s) => s.exportLabJson);
  const guestState = useSim((s) => s.guestState);
  const wifiConnect = useSim((s) => s.wifiConnect);
  const wifiDisconnect = useSim((s) => s.wifiDisconnect);
  const siteAdd = useSim((s) => s.siteAdd);
  const siteUpdate = useSim((s) => s.siteUpdate);
  const siteDelete = useSim((s) => s.siteDelete);
  const assignNodeSite = useSim((s) => s.assignNodeSite);
  const startPingFrom = useSim((s) => s.startPingFrom);
  const setCanvasMode = useSim((s) => s.setCanvasMode);
  const selectNode = useSim((s) => s.selectNode);
  const injectFaults = useSim((s) => s.injectFaults);
  const runMissions = useSim((s) => s.runMissions);
  const takeSnapshot = useSim((s) => s.takeSnapshot);
  const setRightTab = useSim((s) => s.setRightTab);
  const setPalette = useSim((s) => s.setPalette);

  const [renameMode, setRenameMode] = useState(false);
  const [osMode, setOsMode] = useState(false);
  const [renameVal, setRenameVal] = useState("");
  const [subAdd, setSubAdd] = useState(false);
  const [subSiteAdd, setSubSiteAdd] = useState(false);
  const [subPlace, setSubPlace] = useState(false);
  const [subSiteKind, setSubSiteKind] = useState(false);
  const [subSiteParent, setSubSiteParent] = useState(false);
  const [siteNameVal, setSiteNameVal] = useState("");
  const [siteNameMode, setSiteNameMode] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) { setRenameMode(false); setOsMode(false); setSubAdd(false); setSubSiteAdd(false); setSubPlace(false); setSubSiteKind(false); setSubSiteParent(false); setSiteNameMode(false); return; }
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
  const site = menu.kind === "site" ? sites.find((s) => s.id === menu.id) : undefined;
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
          <div className="ctx-sep" />
          <div className="ctx-label">Диагностика</div>
          {item("Ping отсюда… (клик по цели)", () => startPingFrom(node.id), { icon: <IconPing /> })}
          {item("Traceroute отсюда (режим «Маршруты»)", () => {
            selectNode(node.id);
            setCanvasMode("routes");
            useSim.getState().toast(`Traceroute из ${node.hostname}: введите IP назначения в панели слева`, "info");
          })}
          {(() => {
            const ip = node.ports.find((p) => p.ip)?.ip;
            return ip ? item(`Копировать IP (${ip})`, () => {
              try { navigator.clipboard.writeText(ip); } catch { /* clipboard недоступен */ }
              useSim.getState().toast(`IP ${ip} скопирован`, "success");
            }) : null;
          })()}
          <div className="ctx-sep" />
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
          {subPlace ? (
            <>
              <div className="ctx-label">Разместить на площадке</div>
              {sites.length === 0 && <div className="ctx-label dim">сначала создайте площадку (правый клик по канвасу)</div>}
              {sites.map((s) => (
                <button key={s.id} className={`ctx-item ${node.site === s.id ? "active" : ""}`}
                  onClick={() => { close(); assignNodeSite(node.id, s.id); }}>
                  <span className="ctx-ico">▣</span>{s.name}
                </button>
              ))}
              {node.site && item("Вне площадок (отвязать)", () => assignNodeSite(node.id, null), { icon: <IconDelete /> })}
            </>
          ) : item(`Разместить на площадке${node.site ? `: ${sites.find((s) => s.id === node.site)?.name || ""}` : " ▸"}`, () => setSubPlace(true), { icon: <IconCog /> })}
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
          {item("Переложить по факту (пересчитать длину)", () => { if (menu.id) relengthLink(menu.id); }, { icon: <IconCable /> })}
          {item("Удалить кабель", () => removeSelected(), { icon: <IconDelete />, danger: true })}
        </>
      )}
      {menu.kind === "site" && site && (
        <>
          <div className="ctx-head">{site.name}</div>
          {siteNameMode ? (
            <div className="ctx-rename">
              <input
                autoFocus
                className="input small"
                value={siteNameVal}
                onChange={(e) => setSiteNameVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { close(); siteUpdate(site.id, { name: siteNameVal.trim() || site.name }); }
                  if (e.key === "Escape") close();
                }}
                placeholder="новое имя площадки"
              />
              <button className="btn tiny primary" onClick={() => { close(); siteUpdate(site.id, { name: siteNameVal.trim() || site.name }); }}>OK</button>
            </div>
          ) : item("Переименовать", () => { setSiteNameMode(true); setSiteNameVal(site.name); })}
          {subSiteKind ? (
            <>
              <div className="ctx-label">Тип площадки</div>
              {SITE_KINDS.map((k) => (
                <button key={k.kind} className={`ctx-item ${site.kind === k.kind ? "active" : ""}`}
                  title={k.hint}
                  onClick={() => { close(); siteUpdate(site.id, { kind: k.kind }); }}>
                  <span className="ctx-ico">▣</span>{k.label}
                </button>
              ))}
            </>
          ) : item(`Тип: ${siteKindLabel(site.kind)} ▸`, () => setSubSiteKind(true))}
          {subSiteParent ? (
            <>
              <div className="ctx-label">Входит в</div>
              <button className={`ctx-item ${!site.parent ? "active" : ""}`}
                onClick={() => { close(); siteUpdate(site.id, { parent: undefined }); }}>
                <span className="ctx-ico">◇</span>— без родителя —
              </button>
              {sites.filter((s) => s.id !== site.id).map((s) => (
                <button key={s.id} className={`ctx-item ${site.parent === s.id ? "active" : ""}`}
                  onClick={() => { close(); siteUpdate(site.id, { parent: s.id }); }}>
                  <span className="ctx-ico">▣</span>{s.name}
                </button>
              ))}
            </>
          ) : item(`Входит в: ${sites.find((s) => s.id === site.parent)?.name || "—"} ▸`, () => setSubSiteParent(true))}
          <div className="ctx-sep" />
          {item("Удалить площадку (устройства отвяжутся)", () => siteDelete(site.id), { icon: <IconDelete />, danger: true })}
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
          {subSiteAdd ? (
            <>
              <div className="ctx-label">Тип площадки</div>
              {SITE_KINDS.map((k) => (
                <button key={k.kind} className="ctx-item" title={k.hint}
                  onClick={() => { close(); siteAdd(k.kind); }}>
                  <span className="ctx-ico">▣</span>{k.label}
                </button>
              ))}
            </>
          ) : item("Добавить площадку ▸", () => setSubSiteAdd(true))}
          <div className="ctx-sep" />
          <div className="ctx-label">Инструменты</div>
          {item("Сломать сеть (случайная неисправность)", () => injectFaults(1), { icon: <IconBolt /> })}
          {item("Проверить миссии", () => { setRightTab("missions"); runMissions(); })}
          {item("Снимок состояния (журнал)", () => { takeSnapshot(); setRightTab("journal"); })}
          {item("Командная палитра (Ctrl+K)", () => setPalette(true))}
          <div className="ctx-sep" />
          {item("Экспорт лаборатории (JSON)", () => exportLabJson())}
        </>
      )}
    </div>
  );
}
