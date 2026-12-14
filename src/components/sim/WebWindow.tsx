/* SA Labs — плавающий браузер оператора: веб-интерфейсы устройств.
   Реализм: страница открывается только если у устройства есть IP, питание и ОС;
   сервис слушает свой порт (PVE 8006, nginx 80, страницы управления — 80),
   иначе — честные ошибки браузера (timeout / connection refused / unresolved). */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, requestTables } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import type { TopoNodeView, NodeType } from "@/lib/sim/core";

interface Resolved {
  node: TopoNodeView;
  port: number;
  https: boolean;
}

type PageError =
  | { kind: "unresolved"; host: string }
  | { kind: "timeout"; host: string; why: string }
  | { kind: "refused"; host: string; port: number; why: string };

function fmtSpeed(m?: number): string {
  if (!m) return "—";
  return m >= 1000 ? `${m / 1000} Гбит/с` : `${m} Мбит/с`;
}

/** первый IP устройства (для кнопки «Открыть веб-интерфейс») */
export function primaryIpOf(n?: TopoNodeView): string | undefined {
  if (!n) return undefined;
  const vmbr = n.ports.find((p) => p.name === "vmbr0" && p.ip);
  return vmbr?.ip || n.ports.find((p) => p.ip)?.ip;
}

/** какой сервис слушает порт на устройстве */
function serviceOnPort(n: TopoNodeView, port: number): { ok: boolean; why?: string } {
  const t = n.type;
  const pve = t === "proxmox";
  if (pve) {
    if (port === 8006) return { ok: true };
    return { ok: false, why: "Proxmox VE отвечает только на HTTPS-порту 8006 (порт 80 закрыт)" };
  }
  const nas = t === "nas";
  if (nas) {
    if (n.os.toLowerCase().includes("openmedia")) {
      // OpenMediaVault: веб-морда на :80
      if (port === 80) return { ok: true };
      if (port === 5000) return { ok: false, why: "этот NAS работает на OpenMediaVault — веб-интерфейс на порту 80, а не 5000" };
      return { ok: false, why: "OMV слушает 80 (HTTP) и 443 (HTTPS)" };
    }
    if (port === 5000) return { ok: true }; // DSM web-морда
    if (port === 80) return { ok: false, why: "порт 80 отдаёт редирект на :5000 — откройте http://ip:5000" };
    return { ok: false, why: "DSM слушает только 5000 (HTTP) и 5001 (HTTPS)" };
  }
  if (t === "mikrotik") {
    if (port === 80) return { ok: true };  // WebFig
    if (port === 443) return { ok: false, why: "WebFig на HTTPS не настроен — RouterOS по умолчанию слушает только :80" };
    if (port === 8291) return { ok: false, why: "8291 — порт WinBox (пroprietary-протокол), не HTTP-страница" };
    return { ok: false, why: "RouterOS из коробки слушает 80 (WebFig), 22 (SSH), 8291 (WinBox)" };
  }
  if (t === "camera") {
    if (port === 80) return { ok: true }; // веб-морда прошивки
    if (port === 554) return { ok: false, why: "554 — порт RTSP: видео-поток, не HTTP-страница" };
    if (port === 8899) return { ok: false, why: "8899 — ONVIF SOAP-служба, не HTTP-страница" };
    return { ok: false, why: "прошивка камеры слушает 80 (HTTP), 554 (RTSP), 8899 (ONVIF)" };
  }
  if (port === 80 || port === 8080) {
    if (t === "server" || t === "pi" || t === "pc" || t === "laptop" || t === "phone") {
      if (t === "pi" && n.os.toLowerCase().includes("openwrt")) return { ok: true }; // LuCI (uhttpd)
      const nginx = n.services?.includes("nginx");
      if (nginx) return { ok: true };
      return { ok: false, why: "веб-сервер не запущен — nginx inactive" };
    }
    if (t === "router" || t === "switch-l2" || t === "switch-l3" || t === "firewall" || t === "printer" || t === "cloud" || t === "ap") {
      return { ok: true }; // встроенная страница управления
    }
    return { ok: false, why: "веб-сервер не запущен" };
  }
  if (port === 443) return { ok: false, why: "HTTPS на этом устройстве не настроен" };
  return { ok: false, why: "порт закрыт" };
}

export default function WebWindow() {
  const win = useSim((s) => s.webWin);
  const nodes = useSim((s) => s.nodes);
  const clock = useSim((s) => s.clock);
  const closeWebUi = useSim((s) => s.closeWebUi);
  const setWebWinRect = useSim((s) => s.setWebWinRect);
  const setWebWinUrl = useSim((s) => s.setWebWinUrl);

  const [addr, setAddr] = useState("");
  const [page, setPage] = useState<{ url: string; res?: Resolved; err?: PageError } | null>(null);
  const [tables, setTables] = useState<NodeTables | null>(null);
  const [cert, setCert] = useState(false);   // подтверждение самоподписанного сертификата PVE
  const dragRef = useRef<{ mode: "move" | "resize"; dx: number; dy: number } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  /* начальная навигация: URL или целевое устройство */
  useEffect(() => {
    if (!win) return;
    if (win.url) {
      setAddr(win.url);
      navigate(win.url);
    } else {
      const n = nodesRef.current.find((x) => x.id === win.targetId);
      const ip = primaryIpOf(n);
      if (n && ip) {
        const isPve = n.type === "proxmox";
        const isNas = n.type === "nas";
        const url = `${isPve ? "https" : "http"}://${ip}${isPve ? ":8006" : isNas ? ":5000" : ""}`;
        setAddr(url);
        navigate(url);
      } else {
        setAddr("");
        setPage(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win?.targetId, win?.url]);

  /* опрос таблиц целевого устройства */
  useEffect(() => {
    if (!page?.res) { setTables(null); return; }
    const id = page.res.node.id;
    const refresh = () => requestTables(id, (t) => setTables(t));
    refresh();
    const iv = setInterval(refresh, 2000);
    return () => clearInterval(iv);
  }, [page?.res?.node.id]);

  /* устройство исчезло (удалено) — страница умирает */
  useEffect(() => {
    if (page?.res && !nodes.find((n) => n.id === page.res!.node.id)) {
      setPage({ url: page.url, err: { kind: "timeout", host: page.url, why: "устройство было удалено из топологии" } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes]);

  const navigate = (raw: string) => {
    let url = raw.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    let host = url.replace(/^https?:\/\//i, "").split("/")[0].split("?")[0];
    let https = /^https:/i.test(url);
    let port = 0;
    const m = /^(.+):(\d+)$/.exec(host);
    if (m) { host = m[1]; port = parseInt(m[2], 10); } else { port = https ? 443 : 80; }
    // если порт не указан явно, а хост — PVE, браузер пользователя обычно вводит :8006; подскажем честной ошибкой

    const target = nodesRef.current.find((n) =>
      n.ports.some((p) => p.ip === host) || n.hostname === host
    );

    if (!target) {
      setPage({ url, err: { kind: "unresolved", host } });
      return;
    }
    if (!target.powered) {
      setPage({ url, err: { kind: "timeout", host, why: "устройство обесточено — кадры не отвечают" } });
      return;
    }
    if (target.osState !== undefined && target.osState !== "ready") {
      setPage({ url, err: { kind: "timeout", host, why: target.osState === "installing" ? "идёт установка ОС" : "ОС не установлена — нет сетевого стека" } });
      return;
    }
    if (https && target.type !== "proxmox") {
      setPage({ url, err: { kind: "refused", host, port, why: "HTTPS не настроен на этом устройстве" } });
      return;
    }
    const svc = serviceOnPort(target, port);
    if (!svc.ok) {
      setPage({ url, err: { kind: "refused", host, port, why: svc.why || "порт закрыт" } });
      return;
    }
    setCert(false);
    setPage({ url, res: { node: target, port, https } });
    setWebWinUrl(url);
  };

  if (!win) return null;

  const targetNode = page?.res ? nodes.find((n) => n.id === page.res!.node.id) : undefined;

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
      setWebWinRect({ x: Math.max(0, e.clientX - d.dx), y: Math.max(0, e.clientY - d.dy) });
    } else {
      const rect = boxRef.current?.getBoundingClientRect();
      if (!rect) return;
      setWebWinRect({ w: Math.max(420, e.clientX + d.dx - rect.left), h: Math.max(300, e.clientY + d.dy - rect.top) });
    }
  };
  const onPointerUp = () => { dragRef.current = null; };

  return (
    <div className="webwin" style={{ left: win.x, top: win.y, width: win.w, height: win.h }} ref={boxRef}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
      <div className="webwin-head" onPointerDown={onPointerDown("move")}>
        <span className="webwin-ico" />
        <b>Браузер оператора</b>
        <span className="dim small">out-of-band консоль</span>
        <span className="tb-spacer" />
        <button className="dw-btn" onClick={closeWebUi} title="Закрыть">×</button>
      </div>

      <div className="webwin-chrome">
        <button className="webwin-nav" title="Обновить страницу" onClick={() => page && navigate(page.url)}>⟳</button>
        <input
          className="webwin-addr"
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") navigate(addr); }}
          placeholder="http://192.168.1.10 · https://10.0.0.5:8006"
          spellCheck={false}
        />
        <button className="btn tiny primary" onClick={() => navigate(addr)}>Открыть</button>
      </div>

      <div className="webwin-page">
        {!page && (
          <div className="webwin-empty">
            <div className="webwin-empty-ico">⌘</div>
            <h3>Введите адрес в строке выше</h3>
            <p className="dim">
              Консоль оператора обращается к сети напрямую. Страница откроется только если у устройства
              назначен IP, есть питание, установлена ОС и на нужном порту слушает сервис.
            </p>
            <ul className="webwin-tips">
              <li><b>https://IP:8006</b> — веб-интерфейс Proxmox VE</li>
              <li><b>http://IP</b> — nginx-сервер, страницы управления роутеров, файрвола, принтера</li>
              <li>Ошибки честные: timeout — нет питания/ОС, refused — сервис не запущен</li>
            </ul>
          </div>
        )}

        {page?.err && <ErrorPage err={page.err} />}

        {page?.res && cert === false && page.res.https && targetNode?.type === "proxmox" && (
          <div className="webwin-cert">
            <div className="webwin-cert-head">⚠ Предупреждение безопасности</div>
            <p>
              Не удалось проверить подлинность соединения с <b>{page.url}</b>:
              сертификат подписан неизвестным издателем (самоподписанный сертификат pve-root-ca).
            </p>
            <p className="dim">Так работает любой свежеустановленный Proxmox VE — сертификат генерируется при установке.</p>
            <button className="btn small primary" onClick={() => setCert(true)}>Дополнительно → Продолжить (небезопасно)</button>
          </div>
        )}

        {page?.res && (cert || !page.res.https) && targetNode && (
          <DevicePage node={targetNode} tables={tables} url={page.url} simClock={clock} />
        )}
      </div>

      <div className="webwin-resize" onPointerDown={onPointerDown("resize")} title="Растянуть" />
    </div>
  );
}

/* ---------- честные ошибки браузера ---------- */

function ErrorPage({ err }: { err: PageError }) {
  const titles: Record<PageError["kind"], string> = {
    unresolved: "Не удаётся получить доступ к сайту",
    timeout: "Время ожидания ответа истекло",
    refused: "Соединение отклонено",
  };
  const hints: Record<PageError["kind"], string> = {
    unresolved: `DNS_PROBE_FINISHED_NXDOMAIN — адрес «${err.kind === "unresolved" ? err.host : ""}» не принадлежит ни одному устройству сети. Проверьте IP в окне устройства или таблице ARP.`,
    timeout: "ERR_CONNECTION_TIMED_OUT — запросы отправлены, но никто не ответил.",
    refused: "ERR_CONNECTION_REFUSED — хост доступен, но на этом порту никто не слушает.",
  };
  return (
    <div className="webwin-err">
      <div className="webwin-err-ico">⨯</div>
      <h3>{titles[err.kind]}</h3>
      <p>{hints[err.kind]}</p>
      {err.kind === "timeout" && <p className="dim">Причина симуляции: {err.kind === "timeout" ? (err as any).why : ""}</p>}
      {err.kind === "refused" && <p className="dim">Причина симуляции: {(err as any).why}</p>}
    </div>
  );
}

/* ---------- страницы устройств ---------- */

function DevicePage({ node, tables, url, simClock }: { node: TopoNodeView; tables: NodeTables | null; url: string; simClock: number }) {
  switch (node.type) {
    case "proxmox": return <PvePage node={node} tables={tables} url={url} simClock={simClock} />;
    case "router": case "switch-l2": case "switch-l3": return <NetDevicePage node={node} tables={tables} />;
    case "mikrotik": return <WebFigPage node={node} tables={tables} />;
    case "firewall": return <FirewallPage node={node} tables={tables} />;
    case "printer": return <PrinterPage node={node} tables={tables} />;
    case "cloud": return <CloudPage node={node} tables={tables} />;
    case "nas": return (node.os.toLowerCase().includes("openmedia")
      ? <OmvPage node={node} tables={tables} />
      : <NasPage node={node} tables={tables} />);
    case "camera": return <CameraPage node={node} tables={tables} simClock={simClock} />;
    case "pi": return node.os.toLowerCase().includes("openwrt") ? <LuciPage node={node} tables={tables} /> : <NginxPage node={node} />;
    case "server": case "pc": case "laptop": case "phone": return <NginxPage node={node} />;
    case "ap": return <ApPage node={node} tables={tables} />;
    default: return <NginxPage node={node} />;
  }
}


/* ---------- MikroTik WebFig (:80) ---------- */

const WFIG_MENU = [
  { g: "Quick Set", item: "quickset" },
  { g: "System", item: "system" },
  { g: "IP", item: "ip" },
  { g: "Bridge", item: "bridge" },
  { g: "Wireless", item: "wireless" },
  { g: "Firewall", item: "firewall" },
  { g: "Files", item: "files" },
  { g: "Log", item: "log" },
];

function WebFigPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const [sec, setSec] = useState("ip");
  const ifaces = (tables?.interfaces || []).filter((p) => p.portKind === "eth");
  const os = tables?.os;
  return (
    <div className="wfig">
      <div className="wfig-top">
        <b>RouterOS WebFig</b>
        <span>{node.hostname}</span>
        <span className="tb-spacer" />
        <span className="wfig-ver">{os?.distro || "RouterOS 7.14.3"}</span>
      </div>
      <div className="wfig-main">
        <aside className="wfig-menu">
          {WFIG_MENU.map((m) => (
            <button key={m.item} className={`wfig-mi ${sec === m.item ? "act" : ""}`} onClick={() => setSec(m.item)}>
              {m.g}
            </button>
          ))}
          <div className="wfig-logout">Logout</div>
        </aside>
        <div className="wfig-body">
          {sec === "ip" && (
            <>
              <h3>Address List</h3>
              <table className="wfig-table">
                <thead><tr><th>#</th><th>ADDRESS</th><th>INTERFACE</th><th>NETWORK</th></tr></thead>
                <tbody>
                  {ifaces.filter((p) => p.ip).map((p, i) => (
                    <tr key={p.name}>
                      <td>{i}</td><td className="mono">{p.ip}/{p.prefix ?? 24}</td>
                      <td className="mono">{p.name}</td>
                      <td className="mono dim">{p.ip?.replace(/\.\d+$/, ".0")}</td>
                    </tr>
                  ))}
                  {!ifaces.some((p) => p.ip) && <tr><td colSpan={4} className="dim">no addresses</td></tr>}
                </tbody>
              </table>
              <h3>Routes</h3>
              <table className="wfig-table">
                <thead><tr><th>DST-ADDRESS</th><th>GATEWAY</th><th>DISTANCE</th></tr></thead>
                <tbody>
                  {(tables?.routes || []).slice(0, 10).map((r: any, i: number) => (
                    <tr key={i}><td className="mono">{r.net}/{r.prefix}</td><td className="mono">{r.nextHop || (r.iface || "direct")}</td><td className="mono dim">{r.ad ?? 0}</td></tr>
                  ))}
                  {!(tables?.routes || []).length && <tr><td colSpan={3} className="dim">no routes</td></tr>}
                </tbody>
              </table>
            </>
          )}
          {sec === "system" && (
            <>
              <h3>System</h3>
              <table className="wfig-table">
                <tbody>
                  <tr><td>board-name</td><td className="mono">{tables?.hardware?.platform || "RB750Gr3"}</td></tr>
                  <tr><td>version</td><td className="mono">7.14.3 (stable)</td></tr>
                  <tr><td>uptime</td><td className="mono">see /system resource print</td></tr>
                  <tr><td>cpu</td><td className="mono">{tables?.hardware?.cores || 2} core · 880 MHz</td></tr>
                  <tr><td>memory</td><td className="mono">{tables?.hardware?.ramMiB || 256} MiB</td></tr>
                </tbody>
              </table>
            </>
          )}
          {sec === "quickset" && (
            <div className="wfig-note dim">
              Quick Set: WAN {ifaces[0]?.operUp ? "up" : "down"} (DHCP-клиент), LAN 192.168.88.0/24.
              Полную настройку выполняйте в CLI RouterOS: /ip address, /ip firewall nat.
            </div>
          )}
          {!["ip", "system", "quickset"].includes(sec) && (
            <div className="wfig-note dim">
              Раздел «{sec}» в этой симуляции открывается через CLI: /{sec} … — терминал устройства.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- OpenWRT LuCI (:80) ---------- */

function LuciPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const ifaces = (tables?.interfaces || []).filter((p) => p.portKind === "eth");
  return (
    <div className="luci">
      <div className="luci-head">
        <b>OpenWrt</b>
        <span>— LuCI</span>
        <span className="tb-spacer" />
        <span className="dim mono">{node.hostname}</span>
      </div>
      <div className="luci-sub">
        <span className="act">Status</span><span>System</span><span>Network</span><span>NAS</span>
      </div>
      <div className="luci-body">
        <h3>System</h3>
        <table className="wfig-table">
          <tbody>
            <tr><td>Hostname</td><td className="mono">{node.hostname}</td></tr>
            <tr><td>Model</td><td className="mono">Raspberry Pi 5</td></tr>
            <tr><td>Firmware</td><td className="mono">OpenWrt 23.05.3</td></tr>
            <tr><td>Kernel</td><td className="mono">5.15.137</td></tr>
          </tbody>
        </table>
        <h3>Network</h3>
        <table className="wfig-table">
          <thead><tr><th>Interface</th><th>Protocol</th><th>Address</th></tr></thead>
          <tbody>
            {ifaces.filter((p) => p.ip).map((p) => (
              <tr key={p.name}>
                <td className="mono">{p.name}</td>
                <td>static</td>
                <td className="mono">{p.ip}/{p.prefix ?? 24}</td>
              </tr>
            ))}
            {!ifaces.some((p) => p.ip) && <tr><td colSpan={3} className="dim">interfaces without addresses</td></tr>}
          </tbody>
        </table>
        <div className="dim luci-note">
          Конфигурация — /etc/config/network: смотрите cat /etc/config/network и команды uci в терминале.
        </div>
      </div>
    </div>
  );
}

/* ---------- Proxmox VE ---------- */

function PvePage({ node, tables, url, simClock }: { node: TopoNodeView; tables: NodeTables | null; url: string; simClock: number }) {
  const guestCreate = useSim((s) => s.guestCreate);
  const guestState = useSim((s) => s.guestState);
  const guests = tables?.proxmox?.guests || [];
  const storage = tables?.proxmox?.storage || [];
  const [sel, setSel] = useState<string>(`node:${node.id}`);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ vmid: Math.max(100, ...guests.map((g) => g.vmid), 99) + 1, kind: "vm" as "vm" | "ct", name: "vm", cores: 2, ramMiB: 2048, diskGiB: 8, vlan: 1, osKind: "debian" as "debian" | "ubuntu" | "windows" });
  const openTerminal = useSim((s) => s.openTerminal);
  const hw = tables?.hardware;
  const os = tables?.os;

  const selGuest = guests.find((g) => `g:${node.id}-v${g.vmid}` === sel);

  const create = () => {
    const osMap = { debian: "Debian 12", ubuntu: "Ubuntu 24.04", windows: "Windows 11" };
    const osKindMap = { debian: "linux", ubuntu: "linux", windows: "windows" } as const;
    guestCreate(node.id, {
      vmid: form.vmid, kind: form.kind,
      name: form.name.replace(/\s+/g, "-").toLowerCase() || `vm${form.vmid}`,
      osKind: osKindMap[form.osKind], distro: osMap[form.osKind],
      cores: form.cores, ramMiB: form.ramMiB, diskGiB: form.diskGiB,
      bridge: "vmbr0", vlan: form.vlan || 1, state: "stopped", services: ["sshd"],
    });
    setShowForm(false);
  };

  const usedRam = guests.filter((g) => g.state === "running").reduce((s, g) => s + g.ramMiB, 0);
  const ramPct = hw ? Math.min(100, Math.round((usedRam / hw.ramMiB) * 100)) : 0;
  const usedDisk = storage.reduce((s, x) => s + x.usedGiB, 0);
  const totalDisk = storage.reduce((s, x) => s + x.totalGiB, 0);

  return (
    <div className="pve">
      <div className="pve-top">
        <span className="pve-logo">PROXMOX</span>
        <span className="pve-ver">Virtual Environment 8.2.2</span>
        <span className="tb-spacer" />
        <span className="pve-host">{node.hostname} · {tables?.hardware?.platform || "PVE Node"}</span>
        <span className="pve-user">root@pam</span>
      </div>
      <div className="pve-main">
        <div className="pve-tree">
          <div className={`pve-tree-row root ${sel === "dc" ? "sel" : ""}`} onClick={() => setSel("dc")}>
            <span className="pve-ico">▦</span> Datacenter
          </div>
          <div className={`pve-tree-row ${sel === `node:${node.id}` ? "sel" : ""}`} onClick={() => setSel(`node:${node.id}`)}>
            <span className="pve-ico">▣</span> {node.hostname}
            <span className="pve-tree-badge">{guests.length}</span>
          </div>
          {guests.map((g) => (
            <div
              key={g.vmid}
              className={`pve-tree-row guest ${sel === `g:${node.id}-v${g.vmid}` ? "sel" : ""}`}
              onClick={() => setSel(`g:${node.id}-v${g.vmid}`)}
            >
              <span className="pve-ico">{g.kind === "vm" ? "◫" : "▤"}</span>
              <span className={`pve-dot ${g.state === "running" ? "run" : ""}`} />
              {g.kind === "vm" ? "VM" : "CT"} {g.vmid} ({g.name})
            </div>
          ))}
          <div className="pve-tree-note">
            <button className="btn tiny primary" style={{ width: "100%" }} onClick={() => setShowForm((x) => !x)}>+ Создать VM/CT</button>
          </div>
        </div>

        <div className="pve-body">
          {showForm && (
            <div className="pve-form">
              <div className="pve-form-head">
                Создать: {form.kind === "vm" ? "Virtual Machine" : "LXC Container"}
                <button className="btn tiny ghost" onClick={() => setShowForm(false)}>Отмена</button>
              </div>
              <div className="dw-form-row">
                <label>Тип</label>
                <select className="input small" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as any, vmid: e.target.value === "ct" ? 200 : 100 })}>
                  <option value="vm">Virtual Machine (qm)</option>
                  <option value="ct">LXC Container (pct)</option>
                </select>
                <label>VMID</label>
                <input className="input small" type="number" value={form.vmid} onChange={(e) => setForm({ ...form, vmid: parseInt(e.target.value, 10) || 100 })} />
                <label>Имя</label>
                <input className="input small" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="dw-form-row">
                <label>ОС</label>
                <select className="input small" value={form.osKind} onChange={(e) => setForm({ ...form, osKind: e.target.value as any })}>
                  <option value="debian">Debian 12</option>
                  <option value="ubuntu">Ubuntu 24.04</option>
                  <option value="windows">Windows 11 (только ВМ)</option>
                </select>
                <label>vCPU</label>
                <input className="input small" type="number" value={form.cores} min={1} max={16} onChange={(e) => setForm({ ...form, cores: parseInt(e.target.value, 10) || 1 })} />
                <label>RAM MiB</label>
                <input className="input small" type="number" value={form.ramMiB} step={256} onChange={(e) => setForm({ ...form, ramMiB: parseInt(e.target.value, 10) || 512 })} />
              </div>
              <div className="dw-form-row">
                <label>Диск GiB</label>
                <input className="input small" type="number" value={form.diskGiB} min={4} onChange={(e) => setForm({ ...form, diskGiB: parseInt(e.target.value, 10) || 8 })} />
                <label>VLAN</label>
                <input className="input small" type="number" value={form.vlan} min={1} onChange={(e) => setForm({ ...form, vlan: parseInt(e.target.value, 10) || 1 })} />
                <button className="btn small primary" onClick={create}>Создать</button>
              </div>
            </div>
          )}

          {sel === "dc" && (
            <div className="pve-panel">
              <div className="pve-panel-head">Datacenter · Summary</div>
              <div className="pve-cards">
                <div className="pve-card">
                  <div className="pve-card-title">Гостевые системы</div>
                  <div className="pve-big">{guests.filter((g) => g.state === "running").length}<small>/{guests.length} запущено</small></div>
                </div>
                <div className="pve-card">
                  <div className="pve-card-title">Хранилища</div>
                  <div className="pve-bar"><div className="pve-bar-fill" style={{ width: `${totalDisk ? (usedDisk / totalDisk) * 100 : 0}%` }} /></div>
                  <small className="dim">{usedDisk.toFixed(1)} из {totalDisk} GiB</small>
                </div>
              </div>
            </div>
          )}

          {sel === `node:${node.id}` && (
            <div className="pve-panel">
              <div className="pve-panel-head">
                {node.hostname} · Summary
                <button className="btn tiny ghost" onClick={() => openTerminal(node.id)}>＞_ Shell</button>
              </div>
              <div className="pve-cards">
                <div className="pve-card">
                  <div className="pve-card-title">RAM {usedRam} MiB из {hw?.ramMiB || "?"} · {ramPct}%</div>
                  <div className="pve-bar"><div className="pve-bar-fill" style={{ width: `${ramPct}%` }} /></div>
                </div>
                <div className="pve-card">
                  <div className="pve-card-title">Root Disk</div>
                  <div className="pve-bar"><div className="pve-bar-fill" style={{ width: `${totalDisk ? (usedDisk / totalDisk) * 100 : 0}%` }} /></div>
                  <small className="dim">{usedDisk.toFixed(1)} / {totalDisk} GiB</small>
                </div>
                <div className="pve-card">
                  <div className="pve-card-title">CPU</div>
                  <div className="pve-big">{hw?.cores || "—"}×<small> ядра</small></div>
                </div>
                <div className="pve-card">
                  <div className="pve-card-title">Время работы узла</div>
                  <div className="pve-big">{Math.floor(simClock / 60000)}<small> мин</small></div>
                </div>
              </div>
              <table className="pve-table">
                <thead><tr><th>Имя</th><th>Статус</th><th>VMID</th><th>Тип</th><th>RAM</th><th>Действия</th></tr></thead>
                <tbody>
                  {guests.map((g) => (
                    <tr key={g.vmid}>
                      <td>{g.name}</td>
                      <td><span className={`pve-dot ${g.state === "running" ? "run" : ""}`} /> {g.state}</td>
                      <td>{g.vmid}</td>
                      <td>{g.kind === "vm" ? "qemu" : "lxc"}</td>
                      <td>{g.ramMiB} MiB</td>
                      <td>
                        {g.state === "running"
                          ? <button className="btn tiny ghost" onClick={() => guestState(node.id, g.vmid, "stopped")}>Stop</button>
                          : <button className="btn tiny ghost" onClick={() => guestState(node.id, g.vmid, "running")}>Start</button>}
                        <button className="btn tiny ghost" onClick={() => openTerminal(`${node.id}-v${g.vmid}`)}>Console</button>
                      </td>
                    </tr>
                  ))}
                  {!guests.length && <tr><td colSpan={6} className="dim">Нет гостевых систем. Нажмите «Создать VM/CT».</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {selGuest && (
            <div className="pve-panel">
              <div className="pve-panel-head">
                {selGuest.kind === "vm" ? "VM" : "CT"} {selGuest.vmid} ({selGuest.name}) · Summary
                <button className="btn tiny ghost" onClick={() => openTerminal(`${node.id}-v${selGuest.vmid}`)}>＞_ Console</button>
                {selGuest.state === "running"
                  ? <button className="btn tiny warning" onClick={() => guestState(node.id, selGuest.vmid, "stopped")}>Shutdown</button>
                  : <button className="btn tiny success" onClick={() => guestState(node.id, selGuest.vmid, "running")}>Start</button>}
              </div>
              <div className="pve-cards">
                <div className="pve-card"><div className="pve-card-title">Статус</div><div className="pve-big">{selGuest.state}</div></div>
                <div className="pve-card"><div className="pve-card-title">ОС</div><div className="pve-big small-text">{selGuest.distro}</div></div>
                <div className="pve-card"><div className="pve-card-title">Ресурсы</div><div className="pve-big small-text">{selGuest.cores} vCPU · {selGuest.ramMiB} MiB · {selGuest.diskGiB} GiB</div></div>
                <div className="pve-card"><div className="pve-card-title">Сеть</div><div className="pve-big small-text">net0: {selGuest.bridge}{selGuest.vlan > 1 ? `, tag ${selGuest.vlan}` : ""}, virtio</div></div>
              </div>
              {!!selGuest.snapshots?.length && (
                <>
                  <div className="pve-panel-head">Snapshots</div>
                  <table className="pve-table">
                    <thead><tr><th>Имя</th><th>Дата</th></tr></thead>
                    <tbody>
                      {selGuest.snapshots.map((s) => (
                        <tr key={s.name}><td>{s.name}</td><td className="dim">{new Date(s.at).toLocaleTimeString("ru-RU")}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- страница сетевого устройства (Cisco-стиль) ---------- */

function NetDevicePage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  return (
    <div className="wdm">
      <div className="wdm-head">
        <div>
          <h2>{node.hostname}</h2>
          <span className="dim">{tables?.hardware?.platform || "Network Device"} · встроенный веб-сервер управления</span>
        </div>
        <span className="wdm-badge">HTTP/1.1 200 OK</span>
      </div>
      <div className="wdm-sec">
        <h3>Интерфейсы</h3>
        <table className="wdm-table">
          <thead><tr><th>Порт</th><th>Состояние</th><th>IP / VLAN</th><th>Скорость</th></tr></thead>
          <tbody>
            {(tables?.interfaces || []).filter((p) => p.portKind !== "mgmt" && p.portKind !== "power").slice(0, 14).map((p) => (
              <tr key={p.name}>
                <td className="mono">{p.name}</td>
                <td><span className={`pve-dot ${p.operUp ? "run" : ""}`} /> {p.operUp ? "up" : p.adminUp ? "no link" : "down"}</td>
                <td className="mono dim">{p.ip ? `${p.ip}/${p.prefix ?? 24}` : p.mode === "trunk" ? `trunk` : p.mode === "access" ? `VLAN ${p.vlan}` : "—"}</td>
                <td className="mono dim">{fmtSpeed(p.speedMbps)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {tables?.vlans?.length ? (
        <div className="wdm-sec">
          <h3>VLAN</h3>
          <div className="wdm-chips">{tables.vlans.map((v) => <span key={v.id} className="svc-chip on">VLAN {v.id} · {v.name}</span>)}</div>
        </div>
      ) : null}
      <div className="wdm-note dim">
        Полное управление — через консоль (IOS CLI): терминал устройства, Tab/? — справка.
        Веб-интерфейс показывает только мониторинг.
      </div>
    </div>
  );
}

/* ---------- файрвол ---------- */

function FirewallPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const zones = (tables?.interfaces || []).filter((p) => p.zone);
  return (
    <div className="wdm">
      <div className="wdm-head">
        <div>
          <h2>{node.hostname} — Firewall Admin</h2>
          <span className="dim">{tables?.hardware?.platform || "Firewall Appliance"}</span>
        </div>
        <span className="wdm-badge ok">POLICIES ACTIVE</span>
      </div>
      <div className="wdm-sec">
        <h3>Зоны и интерфейсы</h3>
        <table className="wdm-table">
          <thead><tr><th>Зона</th><th>Интерфейс</th><th>IP</th><th>Состояние</th></tr></thead>
          <tbody>
            {zones.map((p) => (
              <tr key={p.name}>
                <td><b>{p.zone}</b></td>
                <td className="mono">{p.name}</td>
                <td className="mono dim">{p.ip ? `${p.ip}/${p.prefix ?? 24}` : "—"}</td>
                <td>{p.operUp ? "up" : p.adminUp ? "no link" : "down"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="wdm-sec">
        <h3>Правила ACL</h3>
        {(tables?.acls || []).map((a) => (
          <div key={a.num} className="wdm-acl">
            <b>ACL {a.num}</b> <span className="dim">{a.applied}</span>
            {a.rules.map((r, i) => <div key={i} className="mono dim small">{r}</div>)}
          </div>
        ))}
        {!(tables?.acls || []).length && <div className="dim">Политики не заданы — трафик между зонами разрешён по умолчанию. Настройте ACL в CLI.</div>}
      </div>
    </div>
  );
}

/* ---------- принтер ---------- */

function PrinterPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const ip = primaryIpOf(node);
  return (
    <div className="wdm">
      <div className="wdm-head">
        <div>
          <h2>{node.hostname} — JetDirect</h2>
          <span className="dim">Сетевой принтер · встроенный сервер состояния</span>
        </div>
        <span className="wdm-badge ok">READY</span>
      </div>
      <div className="wdm-sec pve-cards" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <div className="pve-card"><div className="pve-card-title">Состояние</div><div className="pve-big">Ready</div></div>
        <div className="pve-card"><div className="pve-card-title">Тонер</div>
          <div className="pve-bar"><div className="pve-bar-fill" style={{ width: "68%" }} /></div>
          <small className="dim">Чёрный · 68%</small>
        </div>
        <div className="pve-card"><div className="pve-card-title">Сеть</div><div className="pve-big small-text">{ip || "—"} · LPD/IPP 631 · RAW 9100</div></div>
        <div className="pve-card"><div className="pve-card-title">Очередь печати</div><div className="pve-big">0<small> заданий</small></div></div>
      </div>
      <div className="wdm-note dim">Проверьте доступность: ping {ip} с любого хоста.</div>
    </div>
  );
}

/* ---------- провайдер (облако) ---------- */

function CloudPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const ip = primaryIpOf(node);
  return (
    <div className="wdm">
      <div className="wdm-head">
        <div>
          <h2>CloudNet ISP — Статус абонента</h2>
          <span className="dim">Симуляция внешней сети: маршрутизатор провайдера с NAT и DNS</span>
        </div>
        <span className="wdm-badge ok">LINK UP</span>
      </div>
      <div className="wdm-sec">
        <table className="wdm-table">
          <tbody>
            <tr><td>WAN-интерфейс</td><td className="mono">{ip || "— нет адреса (подключите линк от роутера)"}</td></tr>
            <tr><td>Сервис</td><td>DNS 8.8.8.8 · HTTP-хост example.net · ICMP отвечает</td></tr>
            <tr><td>Порты узла</td><td className="mono">{(tables?.interfaces || []).filter((p) => p.portKind === "eth").map((p) => p.name).join(", ")}</td></tr>
          </tbody>
        </table>
      </div>
      <div className="wdm-note dim">
        Изнутри сети попробуйте: ping 8.8.8.8 · dig example.net · curl http://example.net —
        трафик пойдёт через ваш шлюз и NAT провайдера.
      </div>
    </div>
  );
}

/* ---------- точка доступа ---------- */

function ApPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  return (
    <div className="wdm">
      <div className="wdm-head">
        <div>
          <h2>{node.hostname} — Wi-Fi Console</h2>
          <span className="dim">Точка доступа · встроенная страница управления</span>
        </div>
        <span className="wdm-badge ok">ON AIR</span>
      </div>
      <div className="wdm-sec">
        <table className="wdm-table">
          <tbody>
            <tr><td>SSID</td><td className="mono">{node.ssid || "—"}</td></tr>
            <tr><td>Защита</td><td>WPA2-PSK (CCMP)</td></tr>
            <tr><td>Клиентов</td><td>{node.wlanClients || 0}</td></tr>
            <tr><td>Канал</td><td>6 · 2.4 ГГц</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- nginx ---------- */

function NginxPage({ node }: { node: TopoNodeView }) {
  return (
    <div className="nginx-page">
      <div className="nginx-inner">
        <h1>Welcome to nginx!</h1>
        <p>
          If you see this page, the nginx web server is successfully installed and
          working. Further configuration is required.
        </p>
        <p className="dim">Хост: <b>{node.hostname}</b> · nginx/1.22.1 (Debian) · сервис активен</p>
        <hr />
        <p className="dim small">
          Управление: systemctl start|stop nginx в терминале устройства · правка index — вкладка «Службы» панели устройства.
        </p>
      </div>
    </div>
  );
}

/* ---------- NAS: Synology DSM ---------- */

const DSM_MENU = [
  ["main", "Обзор", "◧"],
  ["storage", "Хранилище", "▤"],
  ["shares", "Общие папки", "▣"],
  ["services", "Службы", "☰"],
] as const;

function NasPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const hw = tables?.hardware;
  const os = tables?.os;
  const ip = primaryIpOf(node);
  const [tab, setTab] = useState<(typeof DSM_MENU)[number][0]>("main");
  // детерминированные данные дисков/томов — выводятся из hostname, стабильны между перерисовками
  const seedChar = node.hostname.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  const usedPct = 28 + (seedChar % 34);
  const disks = Array.from({ length: 4 }, (_, i) => {
    const temp = 31 + ((seedChar + i * 7) % 6);
    const health = (seedChar + i) % 17 === 0 ? "Внимание" : "Здоров";
    return { id: `Диск ${i + 1}`, model: i % 2 ? "WD Red Plus 2 ТБ" : "Seagate IronWolf 2 ТБ", temp, health };
  });
  const shares = [
    { name: "video", size: "1,9 ТБ", perm: "admin · RW" },
    { name: "photo", size: "312 ГБ", perm: "admin · RW" },
    { name: "backups", size: "764 ГБ", perm: "backup · RW" },
    { name: "iso", size: "46 ГБ", perm: "все · RO" },
    { name: "surveillance", size: "98 ГБ", perm: "cam · RW" },
  ];
  const runningSvc = tables?.services?.filter((s) => s.running).map((s) => s.unit) || [];
  const hasSvc = (name: string) => runningSvc.some((u) => u.startsWith(name));
  const totalTb = hw ? (hw.diskGiB / 1024).toFixed(1).replace(".", ",") : "8,0";
  const usedTb = hw ? ((hw.diskGiB / 1024) * usedPct / 100).toFixed(1).replace(".", ",") : "—";
  const ramPct = hw ? Math.min(92, 34 + (seedChar % 21)) : 0;
  const cpuPct = hw ? 8 + (seedChar % 25) : 0;

  return (
    <div className="dsm">
      <div className="dsm-top">
        <span className="dsm-logo">◧ DSM</span>
        <b className="dsm-host">{node.hostname}</b>
        <span className="dsm-ver">{os?.distro || "Synology DSM 7.2"}</span>
        <span className="tb-spacer" />
        <span className="dsm-ip mono">{ip || "нет адреса"}</span>
      </div>
      <div className="dsm-shell">
        <div className="dsm-menu">
          {DSM_MENU.map(([id, label, glyph]) => (
            <button key={id} className={`dsm-item ${tab === id ? "sel" : ""}`} onClick={() => setTab(id)}>
              <span className="dsm-glyph">{glyph}</span>{label}
            </button>
          ))}
          <div className="dsm-menu-note dim">DSM · веб-помощник</div>
        </div>
        <div className="dsm-content">
          {tab === "main" && (
            <>
              <h3>Обзор системы</h3>
              <div className="dsm-pills">
                <div className="dsm-pill"><small>ЦП</small><b>{cpuPct}%</b><div className="dsm-bar"><div style={{ width: `${cpuPct}%` }} /></div></div>
                <div className="dsm-pill"><small>ОЗУ</small><b>{ramPct}%</b><div className="dsm-bar"><div style={{ width: `${ramPct}%` }} /></div></div>
                <div className="dsm-pill ok"><small>Том 1</small><b>Здоров</b></div>
                <div className="dsm-pill ok"><small>SMB</small><b>{hasSvc("smb") || hasSvc("nginx") ? "вкл" : "выкл"}</b></div>
              </div>
              <table className="dsm-table">
                <tbody>
                  <tr><td>Модель</td><td className="mono">{hw?.platform || "NAS Appliance 4-bay (DSM)"}</td></tr>
                  <tr><td>Прошивка</td><td className="mono">DSM 7.2.2-72806 Update 3</td></tr>
                  <tr><td>ЦП / ОЗУ</td><td className="mono">{hw?.cores || 4} × 1,5 ГГц · {(hw?.ramMiB || 8192) / 1024} ГБ DDR4</td></tr>
                  <tr><td>Аптайм</td><td className="mono">{os?.state === "ready" ? "работает с момента включения" : "—"}</td></tr>
                  <tr><td>Службы</td><td className="mono">{runningSvc.length ? runningSvc.join(", ") : "—"}</td></tr>
                </tbody>
              </table>
            </>
          )}
          {tab === "storage" && (
            <>
              <h3>Хранилище</h3>
              <div className="dsm-vol">
                <div className="dsm-vol-head">
                  <b>Том 1</b><span className="dim">Btrfs · RAID 5 · {usedPct}% занято</span>
                  <span className="tb-spacer" />
                  <span className="mono">{usedTb} / {totalTb} ТБ</span>
                </div>
                <div className="dsm-bar big"><div style={{ width: `${usedPct}%` }} /></div>
              </div>
              <table className="dsm-table">
                <thead><tr><th>Диск</th><th>Модель</th><th>Темп.</th><th>Состояние</th></tr></thead>
                <tbody>
                  {disks.map((d) => (
                    <tr key={d.id}>
                      <td>{d.id}</td>
                      <td className="mono dim">{d.model}</td>
                      <td className="mono">{d.temp}°C</td>
                      <td className={d.health === "Здоров" ? "dsm-ok" : "dsm-warn"}>{d.health}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {tab === "shares" && (
            <>
              <h3>Общие папки</h3>
              <table className="dsm-table">
                <thead><tr><th>Папка</th><th>Размер</th><th>Права</th></tr></thead>
                <tbody>
                  {shares.map((s) => (
                    <tr key={s.name}>
                      <td className="mono">{s.name}</td>
                      <td className="mono dim">{s.size}</td>
                      <td>{s.perm}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="dsm-note dim">Доступ по SMB (\\{ip}\share), NFS (для trusted-сетей), rsync и WebDAV.</p>
            </>
          )}
          {tab === "services" && (
            <>
              <h3>Службы пакета</h3>
              <table className="dsm-table">
                <thead><tr><th>Служба</th><th>Порт</th><th>Состояние</th></tr></thead>
                <tbody>
                  <tr><td>Веб-помощник DSM</td><td className="mono">5000</td><td className="dsm-ok">работает</td></tr>
                  <tr><td>SMB</td><td className="mono">445</td><td className={hasSvc("nginx") ? "dsm-ok" : "dsm-warn"}>{hasSvc("nginx") ? "работает" : "остановлена"}</td></tr>
                  <tr><td>SSH</td><td className="mono">22</td><td className={hasSvc("sshd") ? "dsm-ok" : "dsm-warn"}>{hasSvc("sshd") ? "работает" : "остановлена"}</td></tr>
                  <tr><td>rsync</td><td className="mono">873</td><td className="dsm-warn">остановлена</td></tr>
                </tbody>
              </table>
              <p className="dsm-note dim">Управление службами — SSH-терминал устройства: systemctl start|stop &lt;unit&gt;. Веб-помощник DSM остановить нельзя.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- NAS: OpenMediaVault 7 ---------- */

const OMV_MENU = [
  ["main", "Обзор", "◫"],
  ["storage", "Хранилище", "▤"],
  ["services", "Службы", "☰"],
  ["users", "Пользователи", "◎"],
] as const;

function OmvPage({ node, tables }: { node: TopoNodeView; tables: NodeTables | null }) {
  const hw = tables?.hardware;
  const os = tables?.os;
  const ip = primaryIpOf(node);
  const [tab, setTab] = useState<(typeof OMV_MENU)[number][0]>("main");
  const seedChar = node.hostname.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  const usedPct = 19 + (seedChar % 26);
  const disks = Array.from({ length: 4 }, (_, i) => {
    const temp = 30 + ((seedChar + i * 11) % 7);
    const health = (seedChar + i * 3) % 19 === 0 ? "Внимание" : "Здоров";
    return { id: `/dev/sd${String.fromCharCode(97 + i)}`, model: i % 2 ? "Toshiba N300 2 ТБ" : "Seagate IronWolf 2 ТБ", temp, health };
  });
  const runningSvc = tables?.services?.filter((s) => s.running).map((s) => s.unit) || [];
  const hasSvc = (name: string) => runningSvc.some((u) => u.startsWith(name));
  const totalTb = hw ? (hw.diskGiB / 1024).toFixed(1).replace(".", ",") : "8,0";
  const usedTb = hw ? ((hw.diskGiB / 1024) * usedPct / 100).toFixed(2).replace(".", ",") : "—";
  const ramPct = hw ? Math.min(88, 22 + (seedChar % 19)) : 0;
  const cpuPct = hw ? 3 + (seedChar % 14) : 0;
  const shares = [
    { name: "media", size: "1,1 ТБ", perm: "admin · RW" },
    { name: "backup", size: "402 ГБ", perm: "admin · RW" },
    { name: "surveillance", size: "98 ГБ", perm: "cam · RW" },
    { name: "public", size: "18 ГБ", perm: "все · RW" },
  ];
  const users = [
    { name: "admin", groups: "sudo, users", shell: "/bin/bash" },
    { name: "cam", groups: "surveillance", shell: "/usr/sbin/nologin" },
    { name: "backup", groups: "backup", shell: "/usr/sbin/nologin" },
  ];
  const svcRows = [
    { name: "SMB / CIFS", port: 445, run: hasSvc("nginx") || hasSvc("smb") },
    { name: "NFS", port: 2049, run: hasSvc("nginx") },
    { name: "SSH", port: 22, run: hasSvc("sshd") },
    { name: "Веб-интерфейс OMV", port: 80, run: true },
  ];

  return (
    <div className="omv">
      <div className="omv-top">
        <span className="omv-logo"><span className="omv-logo-mark">▙</span> openmediavault</span>
        <span className="omv-host mono">{node.hostname}</span>
        <span className="tb-spacer" />
        <span className="omv-ip mono">{ip || "нет адреса"}</span>
      </div>
      <div className="omv-shell">
        <div className="omv-menu">
          {OMV_MENU.map(([id, label, glyph]) => (
            <button key={id} className={`omv-item ${tab === id ? "sel" : ""}`} onClick={() => setTab(id)}>
              <span className="omv-glyph">{glyph}</span>{label}
            </button>
          ))}
          <div className="omv-menu-note dim">OMV 7.4.4-2 (Sandworm)</div>
        </div>
        <div className="omv-content">
          {tab === "main" && (
            <>
              <h3>Обзор</h3>
              <div className="omv-cards">
                <div className="omv-card"><small>ЦП</small><b>{cpuPct}%</b><div className="omv-bar"><div style={{ width: `${cpuPct}%` }} /></div></div>
                <div className="omv-card"><small>ОЗУ</small><b>{ramPct}%</b><div className="omv-bar"><div style={{ width: `${ramPct}%` }} /></div></div>
                <div className="omv-card ok"><small>Том data</small><b>Healthy</b></div>
                <div className="omv-card"><small>Аптайм</small><b className="mono">{os?.state === "ready" ? "up" : "down"}</b></div>
              </div>
              <table className="omv-table">
                <tbody>
                  <tr><td>Платформа</td><td className="mono">{hw?.platform || "NAS Appliance 4-bay"}</td></tr>
                  <tr><td>ОС</td><td className="mono">{os?.distro || "OpenMediaVault 7"}</td></tr>
                  <tr><td>Ядро</td><td className="mono">6.1.0-18-amd64</td></tr>
                  <tr><td>ЦП / ОЗУ</td><td className="mono">{hw?.cores || 4} ядра · {(hw?.ramMiB || 8192) / 1024} ГБ</td></tr>
                  <tr><td>Службы</td><td className="mono">{runningSvc.length ? runningSvc.join(", ") : "—"}</td></tr>
                </tbody>
              </table>
              <p className="omv-note dim">OMV не использует RAID «из коробки»: соберите его вручную — Хранилище → RAID, либо используйте диски по отдельности.</p>
            </>
          )}
          {tab === "storage" && (
            <>
              <h3>Хранилище · диски и том data</h3>
              <div className="omv-vol">
                <div className="omv-vol-head">
                  <b>Том «data»</b><span className="dim">ext4 · {usedPct}% занято</span>
                  <span className="tb-spacer" />
                  <span className="mono">{usedTb} / {totalTb} ТБ</span>
                </div>
                <div className="omv-bar big"><div style={{ width: `${usedPct}%` }} /></div>
              </div>
              <table className="omv-table">
                <thead><tr><th>Устройство</th><th>Модель</th><th>Темп.</th><th>SMART</th></tr></thead>
                <tbody>
                  {disks.map((d) => (
                    <tr key={d.id}>
                      <td className="mono">{d.id}</td>
                      <td className="mono dim">{d.model}</td>
                      <td className="mono">{d.temp}°C</td>
                      <td className={d.health === "Здоров" ? "omv-ok" : "omv-warn"}>{d.health}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {tab === "services" && (
            <>
              <h3>Службы</h3>
              <table className="omv-table">
                <thead><tr><th>Служба</th><th>Порт</th><th>Состояние</th></tr></thead>
                <tbody>
                  {svcRows.map((r) => (
                    <tr key={r.name}>
                      <td>{r.name}</td>
                      <td className="mono">{r.port}</td>
                      <td className={r.run ? "omv-ok" : "omv-warn"}>{r.run ? "работает" : "остановлена"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="omv-note dim">Включение служб — вкладка «Службы» → выбрать → переключатель, либо systemctl в SSH-терминале.</p>
            </>
          )}
          {tab === "users" && (
            <>
              <h3>Пользователи</h3>
              <table className="omv-table">
                <thead><tr><th>Имя</th><th>Группы</th><th>Shell</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.name}>
                      <td className="mono">{u.name}</td>
                      <td className="mono dim">{u.groups}</td>
                      <td className="mono dim">{u.shell}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="omv-note dim">Общие папки: {shares.map((s) => s.name).join(", ")}. Права настраиваются на каждую папку (ACL SMB/NFS).</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- IP-камера: веб-морда прошивки ---------- */

function CameraPage({ node, tables, simClock }: { node: TopoNodeView; tables: NodeTables | null; simClock: number }) {
  const ip = primaryIpOf(node);
  const [profile, setProfile] = useState<"main" | "sub">("main");
  const [motion, setMotion] = useState(true);
  const seedChar = node.hostname.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  const bitrate = profile === "main" ? 4 + (seedChar % 3) : 1;
  const res = profile === "main" ? "1920×1080 @ 25 fps" : "1280×720 @ 15 fps";
  const sdUsed = 6 + (seedChar % 14);
  const events = 8 + (seedChar % 40);
  // «живой» кадр: светлая сцена с изменяющейся меткой времени
  const sec = Math.floor(simClock / 1000);
  const stamp = `${String(Math.floor(sec / 3600) % 24).padStart(2, "0")}:${String(Math.floor(sec / 60) % 60).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  const day = Math.floor(sec / 3600) % 24;
  const night = day < 7 || day >= 20;
  const svcRows = [
    { name: "HTTP (веб-морда)", port: 80, run: true },
    { name: "RTSP-поток /stream1", port: 554, run: true },
    { name: "ONVIF Profile S/T", port: 8899, run: true },
  ];

  return (
    <div className="cam">
      <div className="cam-top">
        <span className="cam-logo">◉ {node.hostname} · IPCAM 4.36</span>
        <span className="tb-spacer" />
        <span className="cam-ip mono">{ip ? `http://${ip}` : "нет адреса"}</span>
      </div>
      <div className="cam-shell">
        <div className="cam-viewer">
          <svg viewBox="0 0 320 180" className="cam-frame" data-night={night ? "1" : "0"}>
            {/* стилизованная сцена наблюдения */}
            <rect x="0" y="0" width="320" height="180" className="cam-sky" />
            <rect x="0" y="140" width="320" height="40" className="cam-ground" />
            <rect x="36" y="70" width="60" height="70" className="cam-build" />
            <rect x="42" y="80" width="10" height="12" className="cam-win" />
            <rect x="60" y="80" width="10" height="12" className="cam-win" />
            <rect x="42" y="102" width="10" height="12" className="cam-win" />
            <rect x="60" y="102" width="10" height="12" className="cam-win" />
            <rect x="150" y="96" width="86" height="44" className="cam-build2" />
            <rect x="158" y="104" width="12" height="14" className="cam-win" />
            <rect x="180" y="104" width="12" height="14" className="cam-win" />
            <rect x="202" y="104" width="12" height="14" className="cam-win" />
            <circle cx="272" cy="30" r="14" className={night ? "cam-moon" : "cam-sun"} />
            {/* движущийся силуэт (пешеход) */}
            <g className="cam-ped" style={{ transform: `translateX(${(sec * 8) % 400 - 40}px)` }}>
              <circle cx="0" cy="132" r="5" className="cam-ped-body" />
              <rect x="-3" y="136" width="6" height="16" rx="2" className="cam-ped-body" />
            </g>
            {/* сетка наложения и метки */}
            <line x1="0" y1="90" x2="320" y2="90" className="cam-grid" />
            <line x1="160" y1="0" x2="160" y2="180" className="cam-grid" />
            <text x="8" y="16" className="cam-stamp mono">{stamp}</text>
            <text x="8" y="30" className="cam-stamp mono">{res}</text>
            {motion && <text x="238" y="16" className="cam-stamp cam-rec mono">● REC</text>}
            <text x="250" y="170" className="cam-stamp mono dim">{profile === "main" ? "MAIN" : "SUB"}</text>
          </svg>
          <div className="cam-controls">
            <span className="microlabel">Профиль потока</span>
            <button className={`btn tiny ${profile === "main" ? "warning" : ""}`} onClick={() => setProfile("main")}>Main · 1080p25</button>
            <button className={`btn tiny ${profile === "sub" ? "warning" : ""}`} onClick={() => setProfile("sub")}>Sub · 720p15</button>
            <button className={`btn tiny ${motion ? "success" : "ghost"}`} onClick={() => setMotion((m) => !m)} title="Детекция движения">
              {motion ? "Детекция: вкл" : "Детекция: выкл"}
            </button>
            <span className="tb-spacer" />
            <span className="mono dim">{bitrate} Мбит/с · H.264</span>
          </div>
        </div>
        <div className="cam-side">
          <h3>Состояние</h3>
          <table className="cam-table">
            <tbody>
              <tr><td>Модель</td><td className="mono">{tables?.hardware?.platform || "IP Dome Camera (ONVIF)"}</td></tr>
              <tr><td>Прошивка</td><td className="mono">4.36 build 240911</td></tr>
              <tr><td>Детекция движения</td><td className={motion ? "cam-ok" : "cam-warn"}>{motion ? "вкл · 3 зоны" : "выкл"}</td></tr>
              <tr><td>SD-карта</td><td className="mono">32 ГБ · занято {sdUsed} ГБ</td></tr>
              <tr><td>События движения</td><td className="mono">{events} за сутки</td></tr>
            </tbody>
          </table>
          <h3>Службы</h3>
          <table className="cam-table">
            <thead><tr><th>Служба</th><th>Порт</th><th>Состояние</th></tr></thead>
            <tbody>
              {svcRows.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td className="mono">{r.port}</td>
                  <td className="cam-ok">работает</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="cam-note dim">
            RTSP: <span className="mono">rtsp://{ip || "&lt;ip&gt;"}/stream{profile === "main" ? "1" : "2"}</span> — URL для VLC/NVR.
            Управление прошивкой: CLI камеры (ping, rtsp, motion, sdcard).
          </div>
        </div>
      </div>
    </div>
  );
}
