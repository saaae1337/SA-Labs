/* SA Labs — рабочий стол Windows 11 / Windows Server (GUI 1:1):
   экран входа, иконки, панель задач, меню Пуск, приложения:
   Параметры (Система/Сеть/RDP/Брандмауэр), Диспетчер сервера (роли),
   PowerShell (реальный CLI), Диспетчер задач, Проводник, Edge (IIS).
   Все действия выполняют реальные команды CLI движка (sendCli). */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { sendCli, requestTables, useSim } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import MiniTerm from "./MiniTerm";
import EmbeddedBrowser from "./EmbeddedBrowser";

type WinTab =
  | { id: "settings"; sys?: "system" | "network" | "rdp" | "firewall" }
  | { id: "servermgr" }
  | { id: "powershell" }
  | { id: "taskmgr" }
  | { id: "explorer" }
  | { id: "edge"; url?: string };

const APPS: { id: WinTab["id"]; name: string; glyph: string; color: string }[] = [
  { id: "settings", name: "Параметры", glyph: "⚙", color: "#4C6EF5" },
  { id: "servermgr", name: "Диспетчер серверов", glyph: "▤", color: "#1B7A43" },
  { id: "powershell", name: "Windows PowerShell", glyph: ">_", color: "#1F4E79" },
  { id: "taskmgr", name: "Диспетчер задач", glyph: "📈", color: "#7A3E9D" },
  { id: "explorer", name: "Этот компьютер", glyph: "🖥", color: "#C99700" },
  { id: "edge", name: "Microsoft Edge", glyph: "🌐", color: "#0E7BBB" },
];

function fmtMem(m?: number): string {
  if (!m) return "—";
  return m >= 1024 ? `${(m / 1024).toFixed(1)} ГБ` : `${m} МБ`;
}

export default function WindowsDesktop({ nodeId, className }: { nodeId: string; className?: string }) {
  const node = useSim((s) => s.nodes.find((n) => n.id === nodeId));
  const [tables, setTables] = useState<NodeTables | null>(null);
  const [win, setWin] = useState<WinTab | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [locked, setLocked] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState({ x: 30, y: 30 });
  const [, tick] = useState(0);

  const refresh = () => requestTables(nodeId, (t) => setTables(t));
  useEffect(() => {
    refresh();
    const iv = setInterval(refresh, 2500);
    const t = setInterval(() => { setNow(new Date()); tick((x) => x + 1); }, 1000);
    return () => { clearInterval(iv); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);

  const w = tables?.windows;
  const osKind = tables?.os?.kind;
  const isServer = !!w && (w.distro || "").includes("Server");
  const powered = tables?.powered;
  const ready = tables?.os?.state === "ready";

  /* окно приложения: положение по индексу приложения — каскад */
  const openApp = (id: WinTab["id"]) => {
    const idx = APPS.findIndex((a) => a.id === id);
    setPos({ x: 34 + idx * 26, y: 26 + idx * 22 });
    setWin(id === "settings" ? { id: "settings", sys: "system" } : ({ id } as WinTab));
    setStartOpen(false);
  };

  const onDragStart = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
  };
  const onDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    setPos({ x: Math.max(0, e.clientX - dragRef.current.dx), y: Math.max(0, e.clientY - dragRef.current.dy) });
  };
  const onDragUp = () => { dragRef.current = null; };

  /* ---------- экран блокировки ---------- */
  if (locked) {
    return (
      <div className={`winlock ${className || ""}`} onClick={() => setLocked(false)}>
        <div className="winlock-clock">{now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</div>
        <div className="winlock-date">{now.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" })}</div>
        <div className="winlock-hint">Нажмите, чтобы войти</div>
      </div>
    );
  }

  if (!node) return null;

  /* ---------- рабочий стол ---------- */
  const clock = now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  const date = now.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });

  const runCli = (cmd: string) => {
    // команда выполняется в реальном CLI движка; окно не закрываем —
    // чуть позже подтянутся таблицы и настройки покажут уже новое состояние
    sendCli(nodeId, cmd);
    setStartOpen(false);
    setTimeout(refresh, 700);
    setTimeout(refresh, 1600);
  };

  const appTitle = (id: WinTab["id"]): string => {
    switch (id) {
      case "settings": return "Параметры";
      case "servermgr": return "Диспетчер серверов";
      case "powershell": return isServer ? "Windows PowerShell — Windows Server" : "Windows PowerShell";
      case "taskmgr": return "Диспетчер задач";
      case "explorer": return "Этот компьютер";
      case "edge": return "Microsoft Edge";
    }
  };

  const ownIp = tables?.interfaces.find((i) => i.ip)?.ip;

  const appBody = (t: WinTab) => {
    switch (t.id) {
      case "settings": return <SettingsApp w={w} tables={tables} nodeId={nodeId} sys={t.sys || "system"} onNav={(s) => setWin({ id: "settings", sys: s })} runCli={runCli} />;
      case "servermgr": return <ServerMgrApp w={w} runCli={runCli} />;
      case "powershell": return <PwshApp nodeId={nodeId} domain={w?.domain?.netbios} pwshMode={w?.pwshMode} isServer={isServer} />;
      case "taskmgr": return <TaskMgrApp w={w} tables={tables} />;
      case "explorer": return <ExplorerApp tables={tables} host={w?.computerName || node.hostname} />;
      case "edge": return (
        <EmbeddedBrowser
          startUrl={t.url || (ownIp ? `http://${ownIp}` : undefined)}
        />
      );
    }
  };

  /* не установлена/нет питания — экран UEFO */
  if (!powered || !ready) {
    return (
      <div className={`windesk ${className || ""}`} style={{ background: "#000" }}>
        <div className="windesk-noboot">
          <div className="windesk-noboot-logo">◐</div>
          <p>{!powered ? "Компьютер выключен — включите питание в панели устройства" : "Установка ОС не завершена — завершите установку в панели устройства (вкладка «Система»)"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`windesk ${className || ""}`}>
      {/* иконки рабочего стола */}
      <div className="windesk-icons">
        <button className="wd-ico" onDoubleClick={() => openApp("explorer")} title="Этот компьютер (двойной клик)">
          <span className="wd-ico-glyph" style={{ color: "#C99700" }}>🖥</span>
          <span>Этот компьютер</span>
        </button>
        <button className="wd-ico" onDoubleClick={() => openApp("edge")} title="Microsoft Edge (двойной клик)">
          <span className="wd-ico-glyph" style={{ color: "#0E7BBB" }}>🌐</span>
          <span>Microsoft Edge</span>
        </button>
        {isServer && (
          <button className="wd-ico" onDoubleClick={() => openApp("servermgr")} title="Диспетчер серверов (двойной клик)">
            <span className="wd-ico-glyph" style={{ color: "#1B7A43" }}>▤</span>
            <span>Диспетчер серверов</span>
          </button>
        )}
        <button className="wd-ico" onDoubleClick={() => openApp("settings")} title="Параметры (двойной клик)">
          <span className="wd-ico-glyph" style={{ color: "#4C6EF5" }}>⚙</span>
          <span>Параметры</span>
        </button>
      </div>

      {/* окно приложения */}
      {win && (
        <div className="wd-appwin" style={{ left: pos.x, top: pos.y }} onPointerDown={() => void 0}>
          <div className="wd-appwin-head" onPointerDown={onDragStart} onPointerMove={onDragMove} onPointerUp={onDragUp}>
            <span className="wd-appwin-ico">{APPS.find((a) => a.id === win.id)?.glyph}</span>
            <b>{appTitle(win.id)}</b>
            <span className="tb-spacer" />
            <button className="wd-wbtn" onClick={() => setWin(null)} title="Закрыть">✕</button>
          </div>
          <div className="wd-appwin-body">{appBody(win)}</div>
        </div>
      )}

      {/* меню Пуск */}
      {startOpen && (
        <>
          <div className="wd-start-backdrop" onClick={() => setStartOpen(false)} />
          <div className="wd-start">
            <div className="wd-start-label">Закреплено</div>
            <div className="wd-start-grid">
              {APPS.map((a) => (
                <button key={a.id} className="wd-start-app" onClick={() => openApp(a.id)}>
                  <span className="wd-start-glyph" style={{ background: a.color }}>{a.glyph}</span>
                  <span>{a.name}</span>
                </button>
              ))}
            </div>
            <div className="wd-start-label">Рекомендуем</div>
            <div className="wd-start-rec">
              <button className="wd-rec-item" onClick={() => openApp("powershell")}>
                <span className="wd-start-glyph" style={{ background: "#1F4E79" }}>{">_"}</span>
                <span><b>Windows PowerShell</b><small>{isServer ? "администрирование сервера" : "командная строка PowerShell"}</small></span>
              </button>
              <button className="wd-rec-item" onClick={() => openApp("taskmgr")}>
                <span className="wd-start-glyph" style={{ background: "#7A3E9D" }}>📈</span>
                <span><b>Диспетчер задач</b><small>службы и процессы</small></span>
              </button>
            </div>
            <div className="wd-start-foot">
              <span className="wd-start-user">👤 {w?.domain ? `${w.domain.netbios}\\Administrator` : `${isServer ? "Administrator" : "Admin"}`}</span>
              <span className="tb-spacer" />
              <button className="wd-wbtn" title="Выключить" onClick={() => runCli("shutdown /s")}>⏻</button>
              <button className="wd-wbtn" title="Перезагрузить" onClick={() => runCli("shutdown /r")}>⟳</button>
            </div>
          </div>
        </>
      )}

      {/* панель задач */}
      <div className="wd-taskbar">
        <button className={`wd-tb-btn ${startOpen ? "on" : ""}`} onClick={() => setStartOpen((x) => !x)} title="Пуск">
          <span className="wd-logo">⊞</span>
        </button>
        <button className="wd-tb-btn" onClick={() => openApp("taskmgr")} title="Диспетчер задач">📈</button>
        <button className="wd-tb-btn" onClick={() => openApp("explorer")} title="Проводник">🖥</button>
        <button className="wd-tb-btn" onClick={() => openApp("powershell")} title="PowerShell">{">_"}</button>
        {isServer && <button className="wd-tb-btn" onClick={() => openApp("servermgr")} title="Диспетчер серверов">▤</button>}
        <span className="tb-spacer" />
        <div className="wd-tray">
          {(() => {
            // проводное подключение — значок Ethernet, беспроводное — Wi-Fi
            const main = tables?.interfaces.find((i) => i.ip);
            const isWifi = /wl|wi/i.test(main?.name || "");
            return (
              <span className="wd-tray-net" title={main ? `Сеть: ${main.ip} (${isWifi ? "Wi-Fi" : "Ethernet"})` : "Сеть не подключена"}>
                {main ? (isWifi ? "🛜" : "🔗") : "⛔"}
              </span>
            );
          })()}
          <span className="wd-tray-clock" title={date}>{clock}<small>{date}</small></span>
        </div>
      </div>
    </div>
  );
}

/* ================= приложения ================= */

function SettingsApp({ w, tables, nodeId, sys, onNav, runCli }: {
  w: NodeTables["windows"]; tables: NodeTables | null; nodeId: string;
  sys: "system" | "network" | "rdp" | "firewall"; onNav: (s: "system" | "network" | "rdp" | "firewall") => void;
  runCli: (cmd: string) => void;
}) {
  const main = tables?.interfaces.find((i) => i.ip);
  const NAV: { id: typeof sys; name: string; glyph: string }[] = [
    { id: "system", name: "Система", glyph: "🖥" },
    { id: "network", name: "Сеть и Интернет", glyph: "🛜" },
    { id: "rdp", name: "Удалённый рабочий стол", glyph: "🖥" },
    { id: "firewall", name: "Брандмауэр", glyph: "🛡" },
  ];
  return (
    <div className="wd-settings">
      <div className="wd-settings-nav">
        <div className="wd-settings-user">{w?.domain ? `${w.domain.netbios}\\Administrator` : "Admin"}<small>{w?.domain ? w.domain.name : (w?.workgroup || "WORKGROUP")}</small></div>
        {NAV.map((n) => (
          <button key={n.id} className={`wd-set-nav ${sys === n.id ? "on" : ""}`} onClick={() => onNav(n.id)}>
            <span>{n.glyph}</span> {n.name}
          </button>
        ))}
      </div>
      <div className="wd-settings-body">
        {sys === "system" && (
          <>
            <h3>Система</h3>
            <div className="wd-set-row"><span>Устройство</span><b>{w?.computerName || "—"}</b></div>
            <div className="wd-set-row"><span>ОС</span><b>{w?.distro || tables?.os?.distro || "—"}</b></div>
            <div className="wd-set-row"><span>Домен / рабочая группа</span><b>{w?.domain ? `${w.domain.name} (контроллер: ${w.domain.netbios})` : (w?.workgroup || "WORKGROUP")}</b></div>
            <div className="wd-set-row"><span>Роли сервера</span><b>{w?.features.filter((f) => f.state === "Installed").map((f) => f.name).join(", ") || "нет"}</b></div>
            <div className="wd-set-hint">Переименовать компьютер: <code>Rename-Computer -NewName SRV01</code> в PowerShell; повышение до DC — <code>Install-ADDSForest -DomainName corp.local</code>.</div>
          </>
        )}
        {sys === "network" && (
          <>
            <h3>Сеть и Интернет</h3>
            <div className="wd-set-row"><span>Адаптер</span><b>{main?.name || "Ethernet"}</b></div>
            <div className="wd-set-row"><span>Состояние</span><b className={main?.operUp ? "ok" : "err"}>{main?.operUp ? "Подключено" : "Нет связи"}</b></div>
            <div className="wd-set-row"><span>IPv4-адрес</span><b>{main?.ip || "не назначен"}</b></div>
            <div className="wd-set-row"><span>Маска</span><b>{main?.prefix ? `/${main.prefix}` : "—"}</b></div>
            <div className="wd-set-row"><span>Шлюз</span><b>{main?.gateway || "—"}</b></div>
            <div className="wd-set-row"><span>DNS</span><b>{(tables as any)?.dnsServers?.join?.(", ") || "—"}</b></div>
            <div className="wd-set-actions">
              <button className="wd-btn" onClick={() => runCli(`netsh interface ip set address "${main?.name || "Ethernet"}" dhcp`)}>Получить адрес по DHCP</button>
              <button className="wd-btn" onClick={() => runCli("ipconfig /all")}>ipconfig /all</button>
            </div>
            <div className="wd-set-hint">Статический адрес — из PowerShell: <code>New-NetIPAddress -InterfaceAlias {main?.name || "Ethernet"} -IPAddress 192.168.1.10 -PrefixLength 24 -DefaultGateway 192.168.1.1</code></div>
          </>
        )}
        {sys === "rdp" && (
          <>
            <h3>Удалённый рабочий стол</h3>
            <div className="wd-set-row"><span>Состояние</span><b className={w?.rdpEnabled ? "ok" : "err"}>{w?.rdpEnabled ? "Включён" : "Отключён"}</b></div>
            <div className="wd-set-row"><span>Правило брандмауэра (TCP 3389)</span><b className={w?.firewall?.rules?.find((r) => r.name.includes("Remote Desktop"))?.enabled ? "ok" : "err"}>{w?.firewall?.rules?.find((r) => r.name.includes("Remote Desktop"))?.enabled ? "Разрешено" : "Запрещено"}</b></div>
            <div className="wd-set-actions">
              <button className="wd-btn primary" onClick={() => runCli(`reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections /t REG_DWORD /d 0 /f`)}>
                Включить RDP
              </button>
              <button className="wd-btn" onClick={() => runCli('netsh advfirewall firewall set rule group="remote desktop" new enable=yes')}>
                Открыть порт 3389
              </button>
              <button className="wd-btn" onClick={() => runCli(`reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections /t REG_DWORD /d 1 /f`)}>
                Отключить RDP
              </button>
            </div>
            <div className="wd-set-hint">Клиент: панель инструментов → «RDP-подключение», адрес этого ПК: <code>{main?.ip || "—"}</code></div>
          </>
        )}
        {sys === "firewall" && (
          <>
            <h3>Брандмауэр Windows</h3>
            <div className="wd-set-row"><span>Состояние</span><b className={w?.firewall?.enabled ? "ok" : "err"}>{w?.firewall?.enabled ? "Включён" : "Выключен"}</b></div>
            <div className="wd-set-row"><span>Активный профиль</span><b>{w?.firewall?.profile || "—"}</b></div>
            <div className="wd-set-table">
              <div className="wd-tr wd-th"><span>Правило</span><span>Действие</span><span>Направление</span><span>Состояние</span></div>
              {(w?.firewall?.rules || []).map((r) => (
                <div key={r.name} className="wd-tr"><span>{r.name}</span><span>{r.action}</span><span>{r.direction}</span><span className={r.enabled ? "ok" : "err"}>{r.enabled ? "Вкл" : "Выкл"}</span></div>
              ))}
            </div>
            <div className="wd-set-actions">
              <button className="wd-btn" onClick={() => runCli("Set-NetFirewallProfile -Enabled False")}>Выключить файрвол</button>
              <button className="wd-btn" onClick={() => runCli("Set-NetFirewallProfile -Enabled True")}>Включить файрвол</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ServerMgrApp({ w, runCli }: { w: NodeTables["windows"]; runCli: (cmd: string) => void }) {
  const installed = w?.features.filter((f) => f.state === "Installed") || [];
  const available = w?.features.filter((f) => f.state === "Available") || [];
  return (
    <div className="wd-smgr">
      <div className="wd-smgr-dash">
        <div className="wd-smgr-tile ok"><b>{installed.length}</b><span>ролей установлено</span></div>
        <div className="wd-smgr-tile"><b>{w?.domain ? w.domain.name : "нет"}</b><span>{w?.domain ? "контроллер домена" : "домен (AD DS)"}</span></div>
        <div className="wd-smgr-tile"><b>{w?.services?.filter((s) => s.status === "Running").length || 0}</b><span>служб запущено</span></div>
        <div className="wd-smgr-tile"><b>{w?.sites?.filter((s) => s.state === "Started").length || 0}</b><span>сайтов IIS</span></div>
      </div>
      <h3>Установленные роли и компоненты</h3>
      <div className="wd-set-table">
        <div className="wd-tr wd-th"><span>Роль</span><span>Имя</span><span>Действия</span></div>
        {installed.map((f) => (
          <div key={f.name} className="wd-tr">
            <span><span className="wd-dot ok" /> {f.displayName}</span>
            <span className="mono dim">{f.name}</span>
            <span>
              {f.name === "DNS" && <button className="wd-btn tiny" onClick={() => runCli("Get-DnsServerResourceRecord -ZoneName " + (w?.domain?.name || "corp.local"))}>Записи DNS</button>}
              {f.name === "DHCP" && <button className="wd-btn tiny" onClick={() => runCli("Get-DhcpServerv4Scope")}>Области</button>}
              {f.name === "Web-Server" && <button className="wd-btn tiny" onClick={() => runCli("Get-Website")}>Сайты</button>}
              {f.name === "AD-Domain-Services" && <button className="wd-btn tiny" onClick={() => runCli("Get-ADUser -Filter *")}>Пользователи AD</button>}
            </span>
          </div>
        ))}
        {!installed.length && <div className="wd-tr"><span>Ролей нет — добавьте ниже или Install-WindowsFeature</span><span className="dim">—</span><span className="dim">—</span></div>}
      </div>
      <h3>Доступные роли</h3>
      <div className="wd-smgr-avail">
        {available.map((f) => (
          <div key={f.name} className="wd-smgr-row">
            <span>{f.displayName} <small className="mono dim">{f.name}</small></span>
            <button className="wd-btn tiny primary" onClick={() => runCli(`Install-WindowsFeature ${f.name}${f.name === "AD-Domain-Services" || f.name === "Web-Server" ? " -IncludeManagementTools" : ""}`)}>
              Установить
            </button>
          </div>
        ))}
      </div>
      {w?.features.find((f) => f.name === "AD-Domain-Services")?.state === "Installed" && !w?.domain && (
        <div className="wd-set-hint warn">
          Роль AD DS установлена, но лес не развёрнут. В PowerShell: <code>Install-ADDSForest -DomainName corp.local -DomainNetbiosName CORP</code>
        </div>
      )}
    </div>
  );
}

function TaskMgrApp({ w, tables }: { w: NodeTables["windows"]; tables: NodeTables | null }) {
  const [tab, setTab] = useState<"svc" | "res">("svc");
  const svcs = w?.services || [];
  const running = svcs.filter((s) => s.status === "Running").length;
  const hw = tables?.hardware;
  const clock = useSim((s) => s.clock);
  const estClock = useSim((s) => s.estClock);
  const t = typeof estClock === "function" ? estClock() : clock;
  // детерминированная нагрузка: базовая система + каждая запущенная служба вносит вклад,
  // поверх — медленная волна по виртуальному времени
  const wave = 0.5 + 0.5 * Math.sin(t / 7000);
  const cpuPct = Math.min(97, Math.round(4 + running * 3.5 + wave * (running ? 18 : 6)));
  const ramUsedMiB = Math.round((hw?.ramMiB ? hw.ramMiB : 4096) * Math.min(0.92, 0.28 + running * 0.03 + wave * 0.08));
  const ramTotalMiB = hw?.ramMiB || 4096;
  return (
    <div className="wd-tmgr">
      <div className="wd-tmgr-tabs">
        <button className={tab === "svc" ? "on" : ""} onClick={() => setTab("svc")}>Службы</button>
        <button className={tab === "res" ? "on" : ""} onClick={() => setTab("res")}>Ресурсы</button>
      </div>
      {tab === "svc" && (
        <div className="wd-set-table">
          <div className="wd-tr wd-th"><span>Имя</span><span>Описание</span><span>Состояние</span><span>Тип запуска</span></div>
          {svcs.map((s) => (
            <div key={s.name} className="wd-tr">
              <span className="mono">{s.name}</span>
              <span>{s.displayName}</span>
              <span className={s.status === "Running" ? "ok" : "err"}>{s.status === "Running" ? "Выполняется" : "Остановлена"}</span>
              <span className="dim">{s.startup}</span>
            </div>
          ))}
          {!svcs.length && <div className="wd-tr"><span>Службы не определены</span></div>}
        </div>
      )}
      {tab === "res" && (
        <div className="wd-res">
          <div className="wd-res-cell">
            <div className="wd-res-head">ЦП <b>{cpuPct}%</b></div>
            <div className="wd-res-bar"><span style={{ width: `${cpuPct}%` }} /></div>
            <small>{hw?.cores ? `${hw.cores} vCPU` : "виртуальный процессор"} · волна по виртуальному времени</small>
          </div>
          <div className="wd-res-cell">
            <div className="wd-res-head">Память <b>{Math.round((ramUsedMiB / ramTotalMiB) * 100)}%</b></div>
            <div className="wd-res-bar"><span style={{ width: `${(ramUsedMiB / ramTotalMiB) * 100}%` }} /></div>
            <small>{fmtMem(ramUsedMiB)} из {fmtMem(ramTotalMiB)} · служб запущено: {running}</small>
          </div>
          <div className="wd-res-cell">
            <div className="wd-res-head">Диск C: <b>—</b></div>
            <div className="wd-res-bar"><span style={{ width: "38%" }} /></div>
            <small>{hw?.diskGiB ? `${hw.diskGiB} ГБ` : "—"} · занято системой ~38%</small>
          </div>
          <div className="wd-set-hint">Загрузка зависит от числа запущенных служб: остановите лишние — снизится.</div>
        </div>
      )}
    </div>
  );
}

function ExplorerApp({ tables, host }: { tables: NodeTables | null; host: string }) {
  const hw = tables?.hardware;
  const used = 38;
  return (
    <div className="wd-exp">
      <div className="wd-exp-crumbs">Этот компьютер › Локальный диск (C:)</div>
      <div className="wd-exp-drives">
        <div className="wd-exp-drive">
          <div className="wd-exp-drive-bar"><span style={{ width: `${used}%` }} /></div>
          <b>Локальный диск (C:)</b>
          <small>Свободно {hw ? Math.max(1, hw.diskGiB - used) : 62} ГБ из {hw?.diskGiB || 100} ГБ</small>
        </div>
      </div>
      <div className="wd-exp-folders">
        {["Program Files", "inetpub", "Windows", "Users", "PerfLogs"].map((d) => (
          <div key={d} className="wd-exp-folder">📁 {d}</div>
        ))}
      </div>
      <div className="wd-set-hint">Узел: {host} · файловая система симуляции NTFS (виртуальная)</div>
    </div>
  );
}

/** PowerShell-приложение: при открытии автоматически переводит устройство в режим PowerShell */
function PwshApp({ nodeId, domain, pwshMode, isServer }: { nodeId: string; domain?: string; pwshMode?: boolean; isServer: boolean }) {
  useEffect(() => {
    if (!pwshMode) sendCli(nodeId, "powershell");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId]);
  return (
    <MiniTerm
      nodeId={nodeId}
      fontSize={12.5}
      onInputPrefix={() => (domain ? `PS ${domain}\\Administrator>` : `PS C:\\Users\\${isServer ? "Administrator" : "Admin"}>`)}
    />
  );
}
