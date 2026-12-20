/* SA Labs — экран Android 15 (GUI 1:1): экран блокировки, домашний экран
   с сеткой приложений, строка состояния (время, батарея, сигнал, Wi-Fi),
   «Настройки» с Wi-Fi (реальное подключение через движок) и «О телефоне»,
   браузер (реальный HTTP движка), часы. Системная навигация — жест-пилюля. */
"use client";
import React, { useEffect, useMemo, useState } from "react";
import { requestTables, useSim } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import EmbeddedBrowser from "./EmbeddedBrowser";

type AppId = "settings" | "browser" | "clock" | "wifi" | "about";

const APPS: { id: AppId; name: string; glyph: string; bg: string }[] = [
  { id: "settings", name: "Настройки", glyph: "⚙", bg: "#3B82F6" },
  { id: "browser", name: "Браузер", glyph: "🌐", bg: "#0EA5E9" },
  { id: "clock", name: "Часы", glyph: "🕐", bg: "#8B5CF6" },
  { id: "wifi", name: "Wi-Fi", glyph: "🛜", bg: "#16A34A" },
  { id: "about", name: "О телефоне", glyph: "ℹ", bg: "#64748B" },
];

export default function PhoneScreen({ nodeId }: { nodeId: string }) {
  const node = useSim((s) => s.nodes.find((n) => n.id === nodeId));
  const nodes = useSim((s) => s.nodes);
  const wifiConnect = useSim((s) => s.wifiConnect);
  const wifiDisconnect = useSim((s) => s.wifiDisconnect);
  const powered = useSim((s) => s.nodes.find((n) => n.id === nodeId)?.powered);

  const [tables, setTables] = useState<NodeTables | null>(null);
  const [locked, setLocked] = useState(true);
  const [app, setApp] = useState<AppId | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [askSsid, setAskSsid] = useState<{ apId: string; ssid: string } | null>(null);
  const [pass, setPass] = useState("");

  const refresh = () => requestTables(nodeId, (t) => setTables(t));
  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 2500);
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => { clearInterval(iv); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  const aps = useMemo(() => nodes.filter((n) => n.type === "ap" && n.ssid), [nodes]);
  const main = tables?.interfaces.find((i) => i.ip);
  const os = tables?.os;
  const battery = 78 + (Math.floor(now.getTime() / 60000) % 18); // «расход» со временем
  const time = now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long" });

  if (!node) return null;

  if (!powered) {
    return (
      <div className="phone-stage">
        <div className="phone-frame off">
          <div className="phone-off-note">Экран погашен — включите питание в панели устройства</div>
        </div>
      </div>
    );
  }

  const connect = () => {
    if (!askSsid) return;
    wifiConnect(nodeId, askSsid.apId, pass || undefined);
    setAskSsid(null);
    setPass("");
    setTimeout(refresh, 900);
    setTimeout(refresh, 2000);
  };

  /* ---------- экран блокировки ---------- */
  if (locked) {
    return (
      <div className="phone-stage">
        <div className="phone-frame">
          <div className="phone-lock" onClick={() => setLocked(false)}>
            <div className="phone-lock-clock">{time}</div>
            <div className="phone-lock-date">{dateStr}</div>
            <div className="phone-lock-hint">{os?.distro || "Android 15"} · нажмите, чтобы разблокировать</div>
            <div className="phone-gesture" />
          </div>
        </div>
      </div>
    );
  }

  /* ---------- приложение поверх домашнего экрана ---------- */
  const appTitle: Record<AppId, string> = {
    settings: "Настройки", browser: "Браузер", clock: "Часы", wifi: "Wi-Fi", about: "О телефоне",
  };

  return (
    <div className="phone-stage">
      <div className="phone-frame">
        {/* строка состояния */}
        <div className="phone-status">
          <span className="phone-status-time">{time}</span>
          <span className="tb-spacer" />
          <span className="phone-status-ico" title={node.wifiAp ? `Wi-Fi: ${node.wifiAp}` : "Нет Wi-Fi"}>{node.wifiAp ? "🛜" : "📶"}</span>
          <span className="phone-status-ico" title="Батарея">{battery}% 🔋</span>
        </div>

        {/* домашний экран */}
        {!app && (
          <div className="phone-home">
            <div className="phone-greet">
              <div className="phone-greet-clock">{time}</div>
              <div className="phone-greet-date">{dateStr}</div>
            </div>
            <div className="phone-search" onClick={() => setApp("browser")}>
              <span>🔍</span> Поиск в интернете
            </div>
            <div className="phone-apps">
              {APPS.map((a) => (
                <button key={a.id} className="phone-app" onClick={() => setApp(a.id)}>
                  <span className="phone-app-ico" style={{ background: a.bg }}>{a.glyph}</span>
                  <span className="phone-app-name">{a.name}</span>
                </button>
              ))}
            </div>
            <div className="phone-dock-note">
              {node.wifiAp ? `Wi-Fi: ${node.wifiAp}` : main?.ip ? `Сеть: ${main.ip}` : "Нет подключения"}
            </div>
            <div className="phone-gesture" />
          </div>
        )}

        {/* окно приложения */}
        {app && (
          <div className="phone-appwin">
            <div className="phone-appbar">
              <button className="phone-appbar-back" onClick={() => setApp(app === "wifi" || app === "about" ? "settings" : null)}>←</button>
              <b>{appTitle[app]}</b>
            </div>
            <div className="phone-appbody">
              {(app === "settings" || app === "wifi" || app === "about") && (
                <div className="phone-list">
                  {app === "settings" && (
                    <>
                      <button className="phone-item" onClick={() => setApp("wifi")}>
                        <span className="phone-item-ico" style={{ background: "#16A34A" }}>🛜</span>
                        <span className="phone-item-main">
                          <b>Wi-Fi</b>
                          <small>{node.wifiAp ? `Подключено: ${node.wifiAp}` : main ? "Мобильная сеть / USB" : "Отключено"}</small>
                        </span>
                        <span className="phone-item-chev">›</span>
                      </button>
                      <button className="phone-item" onClick={() => setApp("about")}>
                        <span className="phone-item-ico" style={{ background: "#64748B" }}>ℹ</span>
                        <span className="phone-item-main"><b>О телефоне</b><small>модель, версия Android, адреса</small></span>
                        <span className="phone-item-chev">›</span>
                      </button>
                      <div className="phone-section">Сеть</div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#0EA5E9" }}>📡</span>
                        <span className="phone-item-main">
                          <b>{main?.name || "нет интерфейса"}</b>
                          <small>{main?.ip ? `IP ${main.ip}/${main.prefix ?? 24}` : "адрес не получен"}{main?.gateway ? ` · шлюз ${main.gateway}` : ""}</small>
                        </span>
                      </div>
                    </>
                  )}
                  {app === "wifi" && (
                    <>
                      <div className="phone-section">Доступные сети</div>
                      {aps.length === 0 && <div className="phone-empty">Рядом нет точек доступа (добавьте AP и включите питание)</div>}
                      {aps.map((ap) => {
                        const connected = node.wifiAp === ap.ssid;
                        return (
                          <div key={ap.id} className={`phone-item ${connected ? "on" : ""}`}>
                            <span className="phone-item-ico" style={{ background: connected ? "#16A34A" : "#94A3B8" }}>{connected ? "✓" : "🛜"}</span>
                            <span className="phone-item-main">
                              <b>{ap.ssid}</b>
                              <small>{connected ? "Подключено" : "WPA2 · нажмите, чтобы подключиться"}</small>
                            </span>
                            {connected ? (
                              <button className="phone-btn" onClick={() => { wifiDisconnect(nodeId); setTimeout(refresh, 800); }}>Отключить</button>
                            ) : (
                              <button className="phone-btn primary" onClick={() => { setAskSsid({ apId: ap.id, ssid: ap.ssid || "" }); setPass(""); }}>Подключить</button>
                            )}
                          </div>
                        );
                      })}
                      {askSsid && (
                        <div className="phone-dialog">
                          <b>Сеть «{askSsid.ssid}»</b>
                          <input
                            className="input small" autoFocus type="password" placeholder="Пароль WPA2"
                            value={pass} onChange={(e) => setPass(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") connect(); }}
                          />
                          <div className="phone-dialog-actions">
                            <button className="phone-btn" onClick={() => setAskSsid(null)}>Отмена</button>
                            <button className="phone-btn primary" onClick={connect}>Подключиться</button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {app === "about" && (
                    <>
                      <div className="phone-section">Устройство</div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#3B82F6" }}>📱</span>
                        <span className="phone-item-main"><b>Модель</b><small>SA Labs Phone · симулятор</small></span>
                      </div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#8B5CF6" }}>🤖</span>
                        <span className="phone-item-main"><b>Версия Android</b><small>{os?.distro || "Android 15"} ({os?.state === "ready" ? "установлена" : "нет ОС"})</small></span>
                      </div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#64748B" }}>🏷</span>
                        <span className="phone-item-main"><b>Имя устройства</b><small>{node.hostname}</small></span>
                      </div>
                      <div className="phone-section">Сеть</div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#16A34A" }}>🛜</span>
                        <span className="phone-item-main"><b>Wi-Fi</b><small>{node.wifiAp || "не подключено"}</small></span>
                      </div>
                      <div className="phone-item static">
                        <span className="phone-item-ico" style={{ background: "#0EA5E9" }}>🌐</span>
                        <span className="phone-item-main"><b>IP-адрес</b><small>{main?.ip ? `${main.ip}/${main.prefix ?? 24}` : "нет"}{main?.mac ? ` · MAC ${main.mac}` : ""}</small></span>
                      </div>
                    </>
                  )}
                </div>
              )}
              {app === "browser" && (
                <EmbeddedBrowser startUrl={main ? `http://${main.ip}` : undefined} />
              )}
              {app === "clock" && (
                <div className="phone-clock-app">
                  <div className="phone-clock-big">{time}</div>
                  <div className="phone-clock-sub">{dateStr}</div>
                  <div className="phone-clock-note">Виртуальное время симуляции · будильники не заведены</div>
                </div>
              )}
            </div>
            {/* системная навигация Android */}
            <div className="phone-nav">
              <button className="phone-nav-btn" onClick={() => setApp(app === "wifi" || app === "about" ? "settings" : null)} title="Назад">←</button>
              <button className="phone-nav-btn" onClick={() => setApp(null)} title="Домой">○</button>
              <button className="phone-nav-btn" onClick={() => setApp(null)} title="Recent apps">▣</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
