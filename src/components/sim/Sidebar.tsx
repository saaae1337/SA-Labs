/* SA Labs — левая панель: палитра устройств, генератор неисправностей, лаборатории */
"use client";
import React, { useRef, useState } from "react";
import { useSim, sendRaw } from "@/lib/store";
import { deviceIcon, IconTerminal, IconDelete, IconCable, IconBolt } from "./icons";
import { NodeType, LabDoc } from "@/lib/sim/core";
import { saveLab, uid } from "@/lib/db";

const PALETTE: { type: NodeType; title: string; hint: string }[] = [
  { type: "pc", title: "ПК (Linux)", hint: "ip · ping · dig · curl" },
  { type: "server", title: "Сервер (Linux)", hint: "sshd · nginx · bind9 · dhcpd" },
  { type: "switch-l2", title: "Коммутатор L2", hint: "IOS: VLAN · STP" },
  { type: "switch-l3", title: "Коммутатор L3", hint: "IOS: SVI · ip routing · OSPF" },
  { type: "router", title: "Роутер", hint: "IOS: NAT · ACL · DHCP · OSPF" },
];

export default function Sidebar() {
  const nodes = useSim((s) => s.nodes);
  const selectedNodeId = useSim((s) => s.selectedNodeId);
  const selectNode = useSim((s) => s.selectNode);
  const openTerminal = useSim((s) => s.openTerminal);
  const removeSelected = useSim((s) => s.removeSelected);
  const addNode = useSim((s) => s.addNode);
  const startLink = useSim((s) => s.startLink);
  const linkMode = useSim((s) => s.linkMode);
  const labsList = useSim((s) => s.labsList);
  const labSourceId = useSim((s) => s.labSourceId);
  const loadLab = useSim((s) => s.loadLab);
  const newBlankLab = useSim((s) => s.newBlankLab);
  const injectFaults = useSim((s) => s.injectFaults);
  const toast = useSim((s) => s.toast);
  const [showLabs, setShowLabs] = useState(true);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selected = nodes.find((n) => n.id === selectedNodeId);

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

  return (
    <aside className="sidebar">
      <div className="sb-section">
        <h3>Палитра устройств</h3>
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
            <div className="kv"><span>Тип</span><code>{selected.type === "router" ? "Роутер (IOS)" : selected.type === "switch-l2" ? "Коммутатор L2 (IOS)" : selected.type === "switch-l3" ? "Коммутатор L3 (IOS)" : selected.type === "server" ? "Сервер Linux" : "ПК Linux"}</code></div>
            <div className="kv"><span>Порты</span><code>{selected.ports.length}</code></div>
            <div className="kv"><span>Конфиг</span><code>{selected.configDirty ? "изменён (не сохранён)" : "как startup"}</code></div>
            {selected.services && (
              <div className="svc-chips">
                {["sshd", "nginx", "named", "dhcpd"].map((u) => (
                  <span key={u} className={`svc-chip ${selected.services!.includes(u) ? "on" : ""}`}>{u}</span>
                ))}
              </div>
            )}
          </div>
          <div className="sb-row">
            <button className="btn small primary" onClick={() => openTerminal(selected.id)}><IconTerminal /> Терминал</button>
            <button className="btn small danger" onClick={removeSelected}><IconDelete /> Удалить</button>
          </div>
        </div>
      )}

      <div className="sb-section">
        <h3>Устройства <b>{nodes.length}</b></h3>
        <div className="dev-list">
          {nodes.map((n) => (
            <button
              key={n.id}
              className={`dev-item ${selectedNodeId === n.id ? "sel" : ""}`}
              onClick={() => selectNode(n.id)}
              onDoubleClick={() => openTerminal(n.id)}
              title="Клик — выбрать, двойной клик — терминал"
            >
              <span className="dev-dot" data-type={n.type} />
              {n.hostname}
              <small>{n.type === "router" ? "роутер" : n.type === "switch-l2" ? "коммутатор" : n.type === "switch-l3" ? "коммутатор L3" : n.type === "server" ? "сервер" : "ПК"}</small>
            </button>
          ))}
          {!nodes.length && <div className="empty">Добавьте устройства из палитры</div>}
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
