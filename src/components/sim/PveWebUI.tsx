/* SA Labs — Proxmox VE web-UI 1:1 (pveproxy :8006, ExtJS-облик PVE 8.2).
   Логин (realm pam/pvepm) → шапка с поиском, Server View, табы
   Datacenter / Node / Storage / VM / CT, мастера создания (как в PVE),
   Hardware/Resources-редакторы, Snapshots, Backup+vzdump, Task-система
   с Task Viewer, RRD-графики с диапазонами Hour…Year, Network/DNS/Time/
   Syslog/Updates/Disks/Subscription/Permissions/Notes, noVNC-консоль. */
"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSim, sendCli } from "@/lib/store";
import type { NodeTables } from "@/lib/protocol";
import type { TopoNodeView } from "@/lib/sim/core";
import MiniTerm from "./MiniTerm";

/* ---------- типы ---------- */

type Sel = { level: "dc" | "node" | "storage" | "guest"; vmid?: number; storage?: string };
type TaskRow = { upid: string; desc: string; startMs: number; endMs?: number; status: "running" | "OK" };
type GuestRow = NonNullable<NodeTables["proxmox"]>["guests"][number];

const ISO_IMAGES = [
  "debian-12.5.0-amd64-netinst.iso",
  "ubuntu-24.04.1-live-server-amd64.iso",
  "Win11_23H2_English_x64.iso",
  "virtio-win-0.1.248.iso",
];
const CT_TEMPLATES = [
  "debian-12-standard_12.7-1_amd64.tar.zst",
  "ubuntu-24.04-standard_24.04-2_amd64.tar.zst",
  "alpine-3.20-default_20240823_amd64.tar.xz",
];
const TIME_RANGES = ["Hour", "Day", "Week", "Month", "Year"] as const;
type TimeRange = (typeof TIME_RANGES)[number];

const fmtGiB = (n: number) => (n >= 10 ? `${Math.round(n)}` : n.toFixed(1));
const pad2 = (n: number) => String(n).padStart(2, "0");
const hex = (n: number, len: number) => n.toString(16).toUpperCase().padStart(len, "0");

/** локальное состояние, живёт между открытиями окна браузера */
function useLocal<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) setV(JSON.parse(raw));
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (nv: T) => { setV(nv); try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* ignore */ } };
  return [v, set];
}

/* очистка встроенной консоли (шину терминалов экспортирует store) */
function sendCli2(nodeId: string, cmd: string): void {
  if (cmd === "%%CLEAR%%") {
    import("@/lib/terminal-bus").then(({ terminalBus }) => terminalBus.emitClear(nodeId));
    return;
  }
  sendCli(nodeId, cmd);
}

/* ---------- RRD-график ---------- */

function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** 72 точки псевдо-нагрузки, последняя = текущее значение */
function makeSeries(seed: number, now: number, amp: number): number[] {
  const rnd = seeded(seed * 7919 + 13);
  const pts: number[] = [];
  let v = now * (0.4 + rnd() * 0.5);
  for (let i = 0; i < 71; i++) {
    const drift = (rnd() - 0.5) * amp * 0.35;
    const wave = Math.sin(i / 9 + seed) * amp * 0.18;
    v = Math.max(0, v * 0.92 + (now * 0.08) + drift + wave);
    pts.push(Math.min(1.2, v / Math.max(now, 1e-6) > 1.25 ? v * 0.9 : v));
  }
  pts.push(now);
  return pts;
}

function RrdChart({ title, unit, value, seed, color = "#21a821", maxFixed }: {
  title: string; unit: string; value: number; seed: number; color?: string; maxFixed?: number;
}) {
  const [range, setRange] = useState<TimeRange>("Hour");
  const W = 360, H = 132, PADL = 34, PADB = 16, PADT = 6;
  const amp = value * (range === "Hour" ? 0.5 : range === "Day" ? 0.7 : 1);
  const series = useMemo(() => makeSeries(seed + range.length * 31, Math.max(0.001, value), amp), [seed, value, amp, range]);
  const max = (maxFixed ?? (Math.max(...series) * 1.25)) || 1;
  const iw = W - PADL - 6, ih = H - PADB - PADT;
  const px = (i: number) => PADL + (i / (series.length - 1)) * iw;
  const py = (v: number) => PADT + ih - (Math.min(v, max) / max) * ih;
  const line = series.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");
  const area = `${line} L${px(series.length - 1).toFixed(1)},${(PADT + ih)} L${PADL},${PADT + ih} Z`;
  const ticks = 4;
  return (
    <div className="pvex-chart">
      <div className="pvex-chart-head">
        <b>{title}</b>
        <span style={{ color }}>▮</span>
        <span className="dim">{value >= 100 ? value.toFixed(0) : value.toFixed(2)} {unit}</span>
        <div className="pvex-ranges">
          {TIME_RANGES.map((r) => (
            <button key={r} className={`pvex-range ${range === r ? "act" : ""}`} onClick={() => setRange(r)}>{r}</button>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ height: 132 }}>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (max / ticks) * i;
          const y = py(v);
          return (
            <g key={i}>
              <line x1={PADL} y1={y} x2={W - 6} y2={y} stroke="#e8e8e8" strokeWidth="1" />
              <text x={PADL - 4} y={y + 3} fontSize="8.5" fill="#888" textAnchor="end">{v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)}</text>
            </g>
          );
        })}
        <path d={area} fill={color} opacity="0.14" />
        <path d={line} fill="none" stroke={color} strokeWidth="1.6" />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <text key={f} x={PADL + f * iw} y={H - 4} fontSize="8.5" fill="#888" textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}>
            {range === "Hour" ? `-${Math.round((1 - f) * 60)}м` : range === "Day" ? `-${Math.round((1 - f) * 24)}ч` : range === "Week" ? `-${Math.round((1 - f) * 7)}д` : `-${Math.round((1 - f) * 30)}д`}
          </text>
        ))}
      </svg>
    </div>
  );
}

/* ---------- модальные окна ---------- */

function Modal({ title, onClose, children, footer, wide, err, bodyNoPad }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean; err?: boolean; bodyNoPad?: boolean;
}) {
  return (
    <div className="pvex-mask">
      <div className={`pvex-win ${wide ? "wide" : ""}`}>
        <div className={`pvex-win-head ${err ? "err" : ""}`}>
          {title}
          <button className="pvex-win-x" onClick={onClose}>✕</button>
        </div>
        <div className="pvex-win-body" style={bodyNoPad ? { padding: 0, display: "flex", flexDirection: "column", minHeight: 0 } : undefined}>{children}</div>
        {footer && <div className="pvex-win-foot">{footer}</div>}
      </div>
    </div>
  );
}

function Confirm({ title, message, onOk, onCancel, danger }: {
  title: string; message: React.ReactNode; onOk: () => void; onCancel: () => void; danger?: boolean;
}) {
  return (
    <Modal title={title} onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Нет</button>
        <button className="pvex-btn pri" style={danger ? { background: "linear-gradient(#c65a48,#a33c2c)", borderColor: "#8f3323" } : undefined} onClick={onOk}>Да</button>
      </>
    }>
      <div style={{ maxWidth: 460 }}>{message}</div>
    </Modal>
  );
}

/* ---------- процентная полоска ---------- */

function Pct({ val }: { val: number }) {
  const cls = val >= 92 ? "full" : val >= 75 ? "warn" : "";
  return (
    <>
      <span className="pvex-pct-bar"><span className={`pvex-pct-fill ${cls}`} style={{ width: `${Math.min(100, val)}%` }} /></span>
      {val.toFixed(2)}%
    </>
  );
}

/* ================================================================
   Логин Proxmox VE
   ================================================================ */

function PveLogin({ onLogin, url, hostname }: { onLogin: (user: string, realm: string) => void; url: string; hostname: string }) {
  const [user, setUser] = useState("root");
  const [pass, setPass] = useState("");
  const [realm, setRealm] = useState("pam");
  const [lang, setLang] = useState("en");
  const [save, setSave] = useState(true);
  const [err, setErr] = useState("");
  const submit = () => {
    if (!user.trim()) { setErr("Проверьте имя пользователя"); return; }
    if (!pass) { setErr("Authentication failure — введите пароль root@pam (в лаборатории примется любой непустой)"); return; }
    onLogin(`${user}@${realm === "pam" ? "pam" : "pve"}`, realm);
  };
  return (
    <div className="pvex-login">
      <div className="pvex-login-brand">
        <span className="pvex-logo-mark" />
        <span className="pvex-logo-word">PROXMOX</span>
        <small>Virtual Environment 8.2.2</small>
      </div>
      <div className="pvex-login-win">
        <div className="pvex-win-head">Proxmox VE Login</div>
        <div className="pvex-login-body">
          {err && <div className="pvex-login-err">{err}</div>}
          <div className="pvex-form" style={{ gridTemplateColumns: "110px 1fr" }}>
            <label>User name<span className="pvex-req">*</span></label>
            <input className="pvex-inp" autoFocus value={user} onChange={(e) => setUser(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
            <label>Password<span className="pvex-req">*</span></label>
            <input className="pvex-inp" type="password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
            <label>Realm</label>
            <select className="pvex-sel" value={realm} onChange={(e) => setRealm(e.target.value)}>
              <option value="pam">Linux PAM standard authentication</option>
              <option value="pve">Proxmox VE authentication server</option>
            </select>
            <label>Language</label>
            <select className="pvex-sel" value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </div>
        </div>
        <div className="pvex-login-foot">
          <label><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> Save User name</label>
          <span style={{ flex: 1 }} />
          <button className="pvex-btn pri" style={{ minWidth: 90 }} onClick={submit}>Login</button>
        </div>
      </div>
      <div className="pvex-login-note">
        {url || `https://${hostname}:8006`} · сертификат pve-root-ca самоподписанный — в реальном браузере нужно подтвердить исключение.
      </div>
    </div>
  );
}

/* ================================================================
   Основное приложение PVE
   ================================================================ */

const distroOfTemplate = (tpl: string) =>
  tpl.includes("ubuntu") ? "Ubuntu 24.04" : tpl.includes("alpine") ? "Alpine 3.20" : "Debian 12";

export default function PveApp({ node, tables, simClock }: { node: TopoNodeView; tables: NodeTables | null; simClock: number }) {
  const guestCreate = useSim((s) => s.guestCreate);
  const guestState = useSim((s) => s.guestState);
  const guestRemove = useSim((s) => s.guestRemove);
  const guestSnapshot = useSim((s) => s.guestSnapshot);
  const guestRollback = useSim((s) => s.guestRollback);
  const guestUpdate = useSim((s) => s.guestUpdate);
  const guestSnapRemove = useSim((s) => s.guestSnapRemove);
  const pveSetMgmt = useSim((s) => s.pveSetMgmt);
  const guestBackup = useSim((s) => s.guestBackup);
  const openTerminal = useSim((s) => s.openTerminal);
  const toast = useSim((s) => s.toast);

  const [auth, setAuth] = useState<string | null>(null);
  const [subWarn, setSubWarn] = useState(false);
  const [sel, setSel] = useState<Sel>({ level: "node" });
  const [tab, setTab] = useState("summary");
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [viewer, setViewer] = useState<TaskRow | null>(null);
  const [wiz, setWiz] = useState<null | "vm" | "ct">(null);
  const [dlg, setDlg] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [menuUser, setMenuUser] = useState(false);
  const [snapSel, setSnapSel] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [tbMenu, setTbMenu] = useState<string | null>(null); // open dropdown of the guest toolbar (shutdown / more)
  const [dockTab, setDockTab] = useState<"tasks" | "log" | null>("tasks"); // bottom dock of real PVE (Tasks / Cluster log)
  const [clusterName, setClusterName] = useLocal<string>(`pve_${node.id}_cluster`, "");
  const [bridges, setBridges] = useLocal<string[]>(`pve_${node.id}_bridges`, ["vmbr0"]);
  const [bootOpts, setBootOpts] = useLocal<Record<string, boolean>>(`pve_${node.id}_bootopt`, {});
  const [extraUsers, setExtraUsers] = useLocal<{ user: string; realm: string; role: string }[]>(`pve_${node.id}_users`, []);
  const [consoleConn, setConsoleConn] = useState<Record<string, boolean>>({});
  const clockBase = useRef(Date.now() - simClock);
  const uptime = Math.max(60, Math.floor(simClock / 1000));

  const hw = tables?.hardware;
  const guests: GuestRow[] = tables?.proxmox?.guests || [];
  const storage = tables?.proxmox?.storage || [];
  const backups = tables?.proxmox?.backups || [];
  const vmbr = node.ports.find((p) => p.name === "vmbr0");
  const mgmtIp = vmbr?.ip;
  const mgmtPrefix = vmbr?.prefix ?? 24;
  const mgmtGw = vmbr?.gateway;

  /* время симуляции */
  const simDate = new Date(clockBase.current + simClock);
  const fmtTime = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const fmtUptime = (s: number) => {
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return `${d ? `${d}d ` : ""}${h}:${pad2(m)}:${pad2(s % 60)}`;
  };

  /* выбор элемента дерева */
  const selGuest = sel.level === "guest" ? guests.find((g) => g.vmid === sel.vmid) : undefined;
  const guestKey = selGuest ? (selGuest.kind === "vm" ? "vm" : "ct") : "";
  const openGuest = (vmid: number) => { setSel({ level: "guest", vmid }); setTab("summary"); };
  const openNode = () => { setSel({ level: "node" }); setTab("summary"); };
  const openDc = () => { setSel({ level: "dc" }); setTab("summary"); };
  const openStorage = (name: string) => { setSel({ level: "storage", storage: name }); setTab("summary"); };

  /* задачи */
  const runTask = (desc: string, okMs = 800): TaskRow => {
    const t: TaskRow = {
      upid: `UPID:${node.hostname}:${hex((Math.random() * 0xffffff) | 0, 8)}:${hex((Math.random() * 0xffff) | 0, 4)}:${hex(Math.floor(simDate.getTime() / 1000) % 0xffffffff, 8)}:${desc.split(" ")[0].toLowerCase()}`,
      desc, startMs: simClock, status: "running",
    };
    setTasks((prev) => [t, ...prev]);
    setTimeout(() => {
      setTasks((prev) => prev.map((x) => (x.upid === t.upid ? { ...x, status: "OK", endMs: x.startMs + okMs } : x)));
    }, okMs);
    return t;
  };

  /* ---------- данные для сводок ---------- */
  const runningGuests = guests.filter((g) => g.state === "running");
  const usedRam = runningGuests.reduce((s, g) => s + g.ramMiB, 0);
  const totalRam = hw?.ramMiB ?? 8192;
  const ramPct = Math.min(100, (usedRam / totalRam) * 100);
  const storageTotal = storage[0]?.totalGiB ?? hw?.diskGiB ?? 100;
  const storageUsed = storage[0]?.usedGiB ?? 12;
  const storagePct = (storageUsed / Math.max(1, storageTotal)) * 100;
  // живая нагрузка CPU: детерминированная волна по виртуальному времени + вклад запущенных гостей
  const cpuLoad = Math.min(
    0.97,
    0.05 + runningGuests.length * 0.11 + (guests.length ? 0.02 : 0) +
      0.06 * (1 + Math.sin(simClock / 9000)) * (runningGuests.length ? 1 : 0.4),
  );
  const pveUsage = tables?.proxmox?.usage;
  const ramOver = usedRam > totalRam; // переподписка ОЗУ (overcommit) — предупреждение в UI
  const vmbrIf = tables?.interfaces?.find((p) => p.name === "vmbr0");
  const dnsServers = tables?.interfaces ? (tables as any).dnsServers : undefined;
  const dnsList: string[] = (dnsServers && dnsServers.length ? dnsServers : (vmbrIf?.ip ? ["8.8.8.8", "8.8.4.4"] : [])) as string[];

  /* ключи заметок */
  const selKey = sel.level === "dc" ? "dc" : sel.level === "node" ? "node" : sel.level === "storage" ? `st:${sel.storage}` : `g:${sel.vmid}`;
  const noteKey = `pve_${node.id}_notes_${selKey}`;
  const [notes] = useLocal<string>(noteKey, "");
  useEffect(() => { setNotesDraft(null); setSnapSel(null); }, [selKey, tab]);

  /* ---------- поиск ---------- */
  const searchQ = search.trim().toLowerCase();
  const searchHits = !searchQ ? [] : guests.filter((g) => g.name.toLowerCase().includes(searchQ) || String(g.vmid).includes(searchQ))
    .map((g) => ({ kind: "guest" as const, g }))
    .concat(searchQ.includes(node.hostname.toLowerCase()) || "datacenter".includes(searchQ) || "node".includes(searchQ) ? [] : []);

  /* ---------- мастера ---------- */
  const defaultVmid = Math.max(100, ...guests.map((g) => g.vmid), 99) + 1;
  const isoOf = (vmid: number) => ISO_IMAGES[(vmid * 3) % ISO_IMAGES.length];
  const macOf = (vmid: number) => `BC:5F:F4:${hex((vmid * 97) % 256, 2)}:${hex((vmid * 53) % 256, 2)}:${hex((vmid * 31 + 7) % 256, 2)}`;
  const osOfIso = (iso: string): { distro: string; osKind: "linux" | "windows" } => {
    if (iso.includes("Win11")) return { distro: "Windows 11", osKind: "windows" };
    if (iso.includes("ubuntu")) return { distro: "Ubuntu 24.04", osKind: "linux" };
    return { distro: "Debian 12", osKind: "linux" };
  };
  const distroOfTemplate2 = distroOfTemplate;
  void distroOfTemplate2;

  /* ================================================================ рендер ================================================================ */

  const NODE_TABS = ["Summary", "Shell", "Network", "Disks", "DNS", "Time", "Syslog", "Updates", "Subscription", "Notes"];
  const DC_TABS = ["Summary", "Cluster", "Options", "Storage", "Backup", "Replication", "Permissions", "Firewall", "Support", "Notes"];
  const VM_TABS = ["Summary", "Console", "Hardware", "Cloud-Init", "Options", "Task History", "Snapshots", "Backup", "Notes"];
  const CT_TABS = ["Summary", "Console", "Resources", "Network", "DNS", "Options", "Task History", "Snapshots", "Backup", "Notes"];
  const ST_TABS = ["Summary", "Content"];
  const tabs = sel.level === "dc" ? DC_TABS : sel.level === "node" ? NODE_TABS : sel.level === "storage" ? ST_TABS : selGuest?.kind === "ct" ? CT_TABS : VM_TABS;
  const activeTab = tabs.includes(tab) ? tab : "Summary";

  const tree = (
    <div className="pvex-side">
      <div className="pvex-side-head"><span>Server View</span><span className="pvex-tree-count">{guests.length} guests</span></div>
      <div className="pvex-tree">
        <div className={`pvex-tree-row ${sel.level === "dc" ? "sel" : ""}`} onClick={openDc}>
          <span className="pvex-tree-ico">▦</span>
          <span className="pvex-b">Datacenter</span>
          {clusterName && <span className="pvex-tree-count">({clusterName})</span>}
        </div>
        <div className={`pvex-tree-row g ${sel.level === "node" ? "sel" : ""}`} onClick={openNode}>
          <span className="pvex-tree-ico">▣</span>
          <span className={`pvex-dot run`} />
          <span className="pvex-b">{node.hostname}</span>
          <span className="pvex-tree-count">{guests.length}</span>
        </div>
        {storage.map((st) => (
          <div key={st.name} className={`pvex-tree-row gg ${sel.level === "storage" && sel.storage === st.name ? "sel" : ""}`} onClick={() => openStorage(st.name)}>
            <span className="pvex-tree-ico">{st.type === "dir" ? "▤" : "▥"}</span>
            {st.name}
          </div>
        ))}
        {guests.map((g) => (
          <div key={g.vmid} className={`pvex-tree-row gg ${sel.level === "guest" && sel.vmid === g.vmid ? "sel" : ""}`} onClick={() => openGuest(g.vmid)}>
            <span className="pvex-tree-ico">{g.kind === "vm" ? "□" : "◫"}</span>
            <span className={`pvex-tstate ${g.state === "running" ? "run" : "stop"}`} />
            {g.kind === "vm" ? "VM" : "CT"} {g.vmid} ({g.name})
          </div>
        ))}
      </div>
    </div>
  );

  const statusbar = (
    <div className="pvex-status">
      <span>Tasks: <b>{tasks.length}</b></span>
      <span className="sep">|</span>
      {tasks.some((t) => t.status === "running") ? (
        <span className="pvex-task-ticker" onClick={() => { setDockTab("tasks"); setViewer(tasks.find((t) => t.status === "running") || null); }}>
          <span className="pvex-chip o">…</span> {tasks.find((t) => t.status === "running")?.desc}
        </span>
      ) : tasks.length ? (
        <span className="pvex-task-ticker" onClick={() => { setDockTab("tasks"); setViewer(tasks[0]); }}>
          <span className="pvex-chip g">OK</span> {tasks[0].desc}
        </span>
      ) : (
        <span className="pvex-task-ticker dim" onClick={() => setDockTab(dockTab ? null : "tasks")}>нет активных задач — открыть журнал</span>
      )}
      <div className="right">
        <span>🌐 Health: <b className="pvex-ok">OK</b></span>
        <span>Cluster: <b>{clusterName || "standalone"}</b></span>
        <span>{auth}</span>
      </div>
    </div>
  );

  /* ---------- нижний док real PVE: Cluster log / Tasks ---------- */
  const clusterLog = useMemo(() => {
    const seed = seeded(node.hostname.length * 57 + Math.floor(simClock / 45000));
    const rows = [
      ["successful auth for user 'root@pam'", "info"],
      [`starting task UPID:${node.hostname}:0000${hex(Math.floor(seed() * 0xffff), 4)}:vzdump`, "info"],
      ["volume 'local' synced (pvestatd)", "info"],
      ["corosync link 0 up — quorate: n/a (single node)", "warning"],
      ["backup job finished: vzdump 101 OK (snapshot mode)", "info"],
      ["pveproxy: worker 3/3 started on 127.0.0.1:8006", "info"],
    ] as const;
    const out: { t: string; msg: string; sev: string }[] = [];
    for (let i = 0; i < 9; i++) {
      const r = rows[Math.floor(seed() * rows.length)];
      const d = new Date(simDate.getTime() - (9 - i) * 52000);
      out.push({ t: fmtTime(d), msg: r[0], sev: r[1] });
    }
    return out.reverse();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.hostname, Math.floor(simClock / 45000)]);

  const dock = () => (
    <div className={`pvex-dock ${dockTab ? "open" : ""}`}>
      <div className="pvex-dock-tabs">
        <button className={dockTab === "log" ? "act" : ""} onClick={() => setDockTab(dockTab === "log" ? null : "log")}>Cluster log</button>
        <button className={dockTab === "tasks" ? "act" : ""} onClick={() => setDockTab(dockTab === "tasks" ? null : "tasks")}>Tasks</button>
        <span className="pvex-dock-sp" />
        <button className="pvex-dock-x" title={dockTab ? "Свернуть панель" : "Развернуть панель"} onClick={() => setDockTab(dockTab ? null : "tasks")}>{dockTab ? "▾" : "▴"}</button>
      </div>
      {dockTab === "tasks" && <div className="pvex-dock-body">{taskHistory()}</div>}
      {dockTab === "log" && (
        <div className="pvex-dock-body pvex-dock-log">
          {clusterLog.map((l, i) => (
            <div key={i}><span className="t">{l.t}</span><span className={`sev ${l.sev}`}>{l.sev === "warning" ? " ⚠ " : " · "}</span>{l.msg}</div>
          ))}
          {!clusterLog.length && <div className="pvex-empty">Журнал кластера пуст.</div>}
        </div>
      )}
    </div>
  );

  const header = (
    <div className="pvex-top">
      <div className="pvex-logo">
        <span className="pvex-logo-mark" />
        <span className="pvex-logo-word">PROXMOX</span>
        <span className="pvex-ver">Virtual Environment 8.2.2</span>
      </div>
      <div className="pvex-search">
        <input placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        {searchQ && (
          <div className="pvex-search-drop">
            {searchHits.length === 0 && <div className="pvex-search-row dim">Совпадений нет</div>}
            {searchHits.map(({ g }) => (
              <div key={g.vmid} className="pvex-search-row" onClick={() => { openGuest(g.vmid); setSearch(""); }}>
                <span className={`pvex-tstate ${g.state === "running" ? "run" : "stop"}`} />
                <span>{g.kind === "vm" ? "VM" : "CT"} {g.vmid}</span>
                <span className="mono">{g.name}</span>
              </div>
            ))}
            <div className="pvex-search-row" onClick={() => { openNode(); setSearch(""); }}>
              <span className="pvex-tree-ico">▣</span> {node.hostname} <span className="mono">node</span>
            </div>
          </div>
        )}
      </div>
      <div className="pvex-top-actions">
        <button className="pvex-top-btn doc" onClick={() => setDlg({ type: "docs" })}>📖 Documentation</button>
        <button className="pvex-top-btn vm" onClick={() => setWiz("vm")}>＋ Create VM</button>
        <button className="pvex-top-btn ct" onClick={() => setWiz("ct")}>＋ Create CT</button>
        <div style={{ position: "relative" }}>
          <span className="pvex-user" onClick={() => setMenuUser((x) => !x)}>{auth} ▾</span>
          {menuUser && (
            <div className="pvex-search-drop" style={{ right: 0, left: "auto" }}>
              <div className="pvex-search-row" onClick={() => { setMenuUser(false); setDlg({ type: "settings" }); }}>⚙ My Settings</div>
              <div className="pvex-search-row" onClick={() => { setMenuUser(false); setDlg({ type: "logout" }); }}>⎋ Logout</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  /* ---------- панели содержимого ---------- */

  const dcSummary = (
    <>
      <div className="pvex-sum-grid">
        <div className="pvex-chart"><div className="pvex-chart-head"><b>Health</b></div>
          <div style={{ padding: "10px 14px" }}>
            <div style={{ marginBottom: 6 }}><span className="pvex-ok">●</span> Cluster: {clusterName ? <b>{clusterName}</b> : <b>standalone (no cluster)</b>}</div>
            <div><span className="pvex-ok">●</span> Nodes: <b>1</b> online (quorate: n/a — single node)</div>
          </div>
        </div>
        <div className="pvex-chart"><div className="pvex-chart-head"><b>Guests</b></div>
          <div style={{ padding: "10px 14px", display: "flex", gap: 26 }}>
            <div>Virtual Machines: <b>{guests.filter((g) => g.kind === "vm").length}</b> <span className="dim">({guests.filter((g) => g.kind === "vm" && g.state === "running").length} running)</span></div>
            <div>LXC Containers: <b>{guests.filter((g) => g.kind === "ct").length}</b> <span className="dim">({guests.filter((g) => g.kind === "ct" && g.state === "running").length} running)</span></div>
          </div>
        </div>
      </div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Nodes</div><div className="pvex-kv-v"><b>1</b> ({node.hostname})</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Quorate</div><div className="pvex-kv-v">n/a (no cluster)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">vCPUs</div><div className="pvex-kv-v">{(hw?.cores ?? 8) + runningGuests.reduce((s, g) => s + g.cores, 0)} / {hw?.cores ?? 8} allocated</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Memory</div><div className="pvex-kv-v">{usedRam / 1024 >= 1 ? `${(usedRam / 1024).toFixed(2)} GiB` : `${usedRam} MiB`} / {(totalRam / 1024).toFixed(1)} GiB allocated</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Storage</div><div className="pvex-kv-v"><Pct val={storagePct} /> · {fmtGiB(storageUsed)} GiB of {fmtGiB(storageTotal)} GiB</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Subscription</div><div className="pvex-kv-v"><span className="pvex-chip o">No subscription</span></div></div>
      </div>
    </>
  );

  const nodeSummary = (
    <>
      <div className="pvex-sum-grid">
        <RrdChart title="CPU usage" unit="%" value={cpuLoad * 100} seed={node.hostname.length + 1} />
        <RrdChart title="Server load" unit="load" value={cpuLoad * (hw?.cores ?? 8)} seed={7} maxFixed={hw?.cores ?? 8} />
        <RrdChart title="IO delay" unit="%" value={0.2 + runningGuests.length * 0.5} seed={11} color="#3e89d5" />
        <RrdChart title="Memory usage" unit="GiB" value={usedRam / 1024} seed={23} color="#7a5cc0" />
      </div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Packages</div><div className="pvex-kv-v mono">pve-manager/8.2.4 (running kernel: 6.8.12-1-pve)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">KVM guests</div><div className="pvex-kv-v">{guests.filter((g) => g.kind === "vm" && g.state === "running").length} running, {guests.filter((g) => g.kind === "vm" && g.state !== "running").length} stopped</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">LXC containers</div><div className="pvex-kv-v">{guests.filter((g) => g.kind === "ct" && g.state === "running").length} running, {guests.filter((g) => g.kind === "ct" && g.state !== "running").length} stopped</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">CPU(s)</div><div className="pvex-kv-v">{hw?.cores ?? 8} × Intel Xeon (kvm64) — <Pct val={cpuLoad * 100} /></div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Load average</div><div className="pvex-kv-v">{(cpuLoad * (hw?.cores ?? 8)).toFixed(2)}, {(cpuLoad * (hw?.cores ?? 8) * 0.85).toFixed(2)}, {(cpuLoad * (hw?.cores ?? 8) * 0.7).toFixed(2)}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">RAM usage</div><div className="pvex-kv-v"><Pct val={ramPct} /> · {fmtGiB(usedRam / 1024)} GiB of {(totalRam / 1024).toFixed(1)} GiB{ramOver ? <span className="pvex-warn-note"> · overcommit: запущенные гости требуют больше ОЗУ узла — запуск новых будет отклонён</span> : null}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">SWAP usage</div><div className="pvex-kv-v"><Pct val={0.3} /> · 0.02 GiB of 8.00 GiB</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">HD space(s) local</div><div className="pvex-kv-v"><Pct val={storagePct} /> · {fmtGiB(storageUsed)} GiB of {fmtGiB(storageTotal)} GiB</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Root Disk</div><div className="pvex-kv-v"><Pct val={storagePct} /> · /dev/sda1 ({fmtGiB(storageTotal)} GiB)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Uptime</div><div className="pvex-kv-v">{fmtUptime(uptime)}</div></div>
      </div>
    </>
  );

  /* ---- сети узла ---- */
  const tapRows = (tables?.interfaces || []).filter((p) => p.name.startsWith("tap"));
  const nodeNetwork = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => setDlg({ type: "bridge", name: `vmbr${bridges.length}` })}>Create ▾</button>
        <button className="pvex-btn" disabled={!mgmtIp && !mgmtGw} title="ifreload -a" onClick={() => { runTask("ifreload -a (vmbr0)", 600); toast("vmbr0: конфигурация применена", "success"); }}>Apply Configuration</button>
        <button className="pvex-btn" onClick={() => setDlg({ type: "bridgeEdit" })}>Edit</button>
        <span className="pvex-tb-label">Linux Bridge vmbr0{bridges.length > 1 ? ` +${bridges.length - 1}` : ""} · VLAN-aware</span>
      </div>
      <table className="pvex-grid">
        <thead><tr><th>Name</th><th>Type</th><th>Active</th><th>Autostart</th><th>VLAN-aware</th><th>Ports</th><th>CIDR</th><th>Gateway</th></tr></thead>
        <tbody>
          {bridges.map((b) => (
            <tr key={b} className={b === "vmbr0" ? "selrow" : ""} onDoubleClick={() => setDlg(b === "vmbr0" ? { type: "bridgeEdit" } : undefined)}>
              <td className="mono pvex-b">{b}</td>
              <td>Linux Bridge</td>
              <td>{b === "vmbr0" ? (mgmtIp || tapRows.length || true ? <span className="pvex-ok">Yes</span> : "No") : "Yes"}</td>
              <td>Yes</td>
              <td>Yes</td>
              <td className="mono">{b === "vmbr0" ? "eno1 eno2" : "—"}</td>
              <td className="mono">{b === "vmbr0" && mgmtIp ? `${mgmtIp}/${mgmtPrefix}` : "—"}</td>
              <td className="mono">{b === "vmbr0" && mgmtGw ? mgmtGw : "—"}</td>
            </tr>
          ))}
          {(tables?.interfaces || []).filter((p) => p.name.startsWith("eno")).map((p) => (
            <tr key={p.name}>
              <td className="mono">{p.name}</td>
              <td>Network Device</td>
              <td>{p.operUp ? <span className="pvex-ok">Yes</span> : "No"}</td>
              <td>—</td>
              <td>—</td>
              <td className="mono">{p.cable?.peer ? `${p.cable.peer}` : "—"}</td>
              <td className="mono dim">—</td>
              <td className="mono dim">—</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pvex-storage-note">В лаборатории все бриджи принадлежат одной VLAN-aware фабрике vmbr0 — гостевой tag изолирует трафик как в реальном PVE.</div>
    </>
  );

  const nodeDisks = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => runTask("pvesm rescan", 600)}>Reload</button>
        <button className="pvex-btn" onClick={() => setDlg({ type: "initdisk" })}>Initialize Disk</button>
      </div>
      <table className="pvex-grid">
        <thead><tr><th>Device</th><th>Type</th><th>Usage</th><th>Size</th><th>GPT</th><th>Model</th><th>Serial</th><th>S.M.A.R.T.</th><th>Wearout</th></tr></thead>
        <tbody>
          <tr>
            <td className="mono">/dev/sda</td><td>SSD</td><td><Pct val={storagePct} /></td>
            <td>{fmtGiB(storageTotal)} GiB</td><td>Yes</td><td className="mono">Samsung SSD 870</td>
            <td className="mono">S6RXNZ0R{hex(node.hostname.length * 913, 5)}</td><td className="pvex-ok">PASSED</td><td>N/A</td>
          </tr>
        </tbody>
      </table>
    </>
  );

  const nodeDns = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => setDlg({ type: "dns" })}>Edit</button>
      </div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Hostname</div><div className="pvex-kv-v mono">{node.hostname}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">DNS server 1</div><div className="pvex-kv-v mono">{dnsList[0] || "—"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">DNS server 2</div><div className="pvex-kv-v mono">{dnsList[1] || "—"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">DNS server 3</div><div className="pvex-kv-v mono">{dnsList[2] || "—"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Search domain</div><div className="pvex-kv-v mono">{tables?.interfaces?.some((p) => p.ip) ? "lab.local" : "—"}</div></div>
      </div>
    </>
  );

  const nodeTime = (
    <>
      <div className="pvex-tb"><button className="pvex-btn" onClick={() => setDlg({ type: "timezone" })}>Edit</button></div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Time zone</div><div className="pvex-kv-v">Europe/Moscow (UTC+3)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Date and time</div><div className="pvex-kv-v mono">{fmtTime(simDate)}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">UTC</div><div className="pvex-kv-v">Yes (system clock runs in UTC)</div></div>
      </div>
    </>
  );

  const journalLines = useMemo(() => {
    const seed = seeded(node.hostname.length * 31 + Math.floor(simClock / 30000));
    const units = ["pvedaemon[2413]:", "pveproxy[2448]:", "pvestatd[2405]:", "systemd[1]:", "sshd[1988]:"];
    const msgs = [
      "<root> OK - overall status: valid",
      "starting new worker on+wakeup",
      "worker 4/4 started",
      "status update time (4.011 seconds)",
      "Starting Proxmox VE replication scheduler...",
      "authentication failure; rhost= user=root rmethod=pam",
      "starting server pve-127.0.0.1:41362:1548",
      "Found duplicate IP (127.0.1.1) in /etc/hosts! Please fix.",
      "Successfully acquired 'pvefs' mount.",
    ];
    const out: string[] = [];
    for (let i = 0; i < 14; i++) {
      const t = new Date(simDate.getTime() - (14 - i) * 41000);
      out.push(`${fmtTime(t)} ${node.hostname} ${units[Math.floor(seed() * units.length)]} ${msgs[Math.floor(seed() * msgs.length)]}`);
    }
    return out;
  }, [node.hostname, Math.floor(simClock / 30000)]);

  /* ---------- логин (после всех хуков — порядок хуков не зависит от auth) ---------- */
  if (!auth) {
    return (
      <div className="pvex" style={{ position: "relative", minHeight: 320 }}>
        <PveLogin url={mgmtIp ? `https://${mgmtIp}:8006` : ""} hostname={node.hostname}
          onLogin={(u) => { setAuth(u); setSubWarn(true); }} />
      </div>
    );
  }

  const nodeSyslog = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => runTask("journalctl -n 14", 400)}>Reload</button>
        <span className="pvex-tb-label">Syslog — journalctl вывод</span>
      </div>
      <div className="pvex-log">{journalLines.map((l, i) => <div key={i}><span className="t">{l.slice(0, 19)}</span>{l.slice(19)}</div>)}</div>
    </>
  );

  const nodeUpdates = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => runTask("apt update (pveupdate)", 1200)}>Refresh</button>
        <span className="pvex-tb-label">apt update — доступные обновления</span>
      </div>
      <table className="pvex-grid">
        <thead><tr><th>Package</th><th>Version</th><th>Current Version</th><th>Description</th></tr></thead>
        <tbody>
          <tr><td className="mono">pve-manager</td><td className="mono">8.2.7</td><td className="mono dim">8.2.4</td><td>Proxmox Virtual Environment Management Tools</td></tr>
          <tr><td className="mono">proxmox-kernel-6.8</td><td className="mono">6.8.12-4</td><td className="mono dim">6.8.12-1</td><td>Latest Proxmox VE Kernel Image</td></tr>
        </tbody>
      </table>
      <div className="pvex-subwarn">⚠ <div>Non production-ready repository (pve-no-subscription) enabled. Это нормально для лаборатории; в продакшене подключите enterprise-репозиторий.</div></div>
    </>
  );

  const subscriptionPane = (
    <>
      <div className="pvex-subwarn">⚠ <div>
        <b>No valid subscription.</b> You do not have a valid subscription for this server. Please visit <span className="pvex-linkish" onClick={() => toast("www.proxmox.com — внешняя ссылка недоступна в песочнице", "info")}>www.proxmox.com</span> to get a list of available options.
      </div></div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Server ID</div><div className="pvex-kv-v mono">{hex(node.hostname.length * 2647, 8)}-{hex(3359, 4)}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">S/N</div><div className="pvex-kv-v mono">PMVE8-{hex(node.hostname.length * 97, 6)}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Status</div><div className="pvex-kv-v"><span className="pvex-chip o">No Subscription</span></div></div>
      </div>
      <div className="pvex-tb"><button className="pvex-btn" onClick={() => runTask("pvesubscriptioncheck", 500)}>Check</button></div>
    </>
  );

  const dcStorage = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" disabled title="добавление хранилищ в лаборатории фиксировано">Add ▾</button>
        <button className="pvex-btn" onClick={() => runTask("pvesm rescan", 500)}>Reload</button>
      </div>
      <table className="pvex-grid">
        <thead><tr><th>Name</th><th>Type</th><th>Content</th><th>Path</th><th>Shared</th><th>Enabled</th><th>Usage</th></tr></thead>
        <tbody>
          {storage.map((st) => (
            <tr key={st.name}>
              <td className="pvex-linkish" onClick={() => openStorage(st.name)}>{st.name}</td>
              <td>{st.type === "dir" ? "dir" : "lvmthin"}</td>
              <td>{st.type === "dir" ? "ISO, CT templates, backups" : "images, rootdir"}</td>
              <td className="mono dim">/{st.name}</td>
              <td>No</td><td className="pvex-ok">Yes</td>
              <td><Pct val={(st.usedGiB / Math.max(1, st.totalGiB)) * 100} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const dcPermissions = (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => setDlg({ type: "userAdd" })}>Add ▾</button>
        <button className="pvex-btn" disabled>Modify</button>
        <button className="pvex-btn" disabled>Remove</button>
      </div>
      <table className="pvex-grid">
        <thead><tr><th>User / Group / Token</th><th>Type</th><th>Realm</th><th>Role</th><th>Path</th></tr></thead>
        <tbody>
          <tr><td className="mono">{auth || "root@pam"}</td><td>User</td><td>pam</td><td>Administrator</td><td className="mono">/</td></tr>
          <tr><td className="mono">root</td><td>User</td><td>pam</td><td>Administrator</td><td className="mono">/</td></tr>
          {extraUsers.map((u, i) => (
            <tr key={i}><td className="mono">{u.user}</td><td>User</td><td>{u.realm}</td><td>{u.role}</td><td className="mono">/</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );

  const dcCluster = (
    <>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Cluster information</div><div className="pvex-kv-v">{clusterName ? <b>{clusterName}</b> : "standalone node — no cluster configured"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Config version</div><div className="pvex-kv-v mono">{clusterName ? "3" : "n/a"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Nodes</div><div className="pvex-kv-v">{node.hostname} (online, local)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Quorum</div><div className="pvex-kv-v">n/a — кластерные службы pmxcfs не эмулируются между узлами лаборатории</div></div>
      </div>
      <div className="pvex-tb">
        <button className="pvex-btn" onClick={() => setDlg({ type: "clusterCreate" })}>Create Cluster</button>
        <button className="pvex-btn" disabled title="в лаборатории только один узел PVE">Join Information</button>
      </div>
    </>
  );

  const dcOptions = (
    <>
      <div className="pvex-tb"><button className="pvex-btn" onClick={() => setDlg({ type: "dcOption" })}>Edit</button></div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Console Viewer</div><div className="pvex-kv-v">xterm.js</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Email from address</div><div className="pvex-kv-v mono">pve@{node.hostname}.lab.local</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">MAC prefix</div><div className="pvex-kv-v mono">BC:5F:F4</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Default Inventory</div><div className="pvex-kv-v">—</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Cluster resource scheduling</div><div className="pvex-kv-v">static load metrics (default)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Migration Settings</div><div className="pvex-kv-v">secure, network —</div></div>
      </div>
    </>
  );

  const dcSupport = (
    <div className="pvex-sum">
      <div className="pvex-subwarn">⚠ <div><b>No valid subscription.</b> В реальном PVE эта страница показывает статус подписки и ссылки на поддержку Proxmox Server Solutions GmbH.</div></div>
      <div className="pvex-storage-note">Датацентр: {guests.length} гостевых систем, 1 узел, хранилища local + local-lvm.</div>
    </div>
  );

  /* ---- содержимое хранилища ---- */
  const stBackups = backups.map((b) => ({ ...b, name: b.file }));
  const storageContent = (stName: string) => {
    const isLocal = stName === "local";
    const [filter, setFilter] = ["all", (_x: string) => true] as const;
    void filter; void setFilter;
    return (
      <>
        <div className="pvex-tb">
          {isLocal && <button className="pvex-btn" onClick={() => setDlg({ type: "upload", kind: "iso" })}>Upload</button>}
          {isLocal && <button className="pvex-btn" onClick={() => setDlg({ type: "upload", kind: "ct" })}>Template ▾</button>}
          <button className="pvex-btn" onClick={() => runTask(`pvesm rescan (${stName})`, 500)}>Reload</button>
          <span className="pvex-tb-label">{stName} — {isLocal ? "ISO images · CT templates · backups" : "VM disks · CT rootdirs"}</span>
        </div>
        {isLocal && (
          <>
            <table className="pvex-grid" style={{ marginBottom: 12 }}>
              <thead><tr><th colSpan={4}>ISO Images</th></tr></thead>
              <tbody>
                {ISO_IMAGES.map((iso) => (
                  <tr key={iso}>
                    <td className="mono">{iso}</td>
                    <td className="dim">{(2.2 + (iso.length % 4) * 1.4).toFixed(2)} GiB</td>
                    <td className="dim">{fmtTime(new Date(simDate.getTime() - (iso.length % 20) * 86400000))}</td>
                    <td><span className="pvex-chip">ISO image</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="pvex-grid" style={{ marginBottom: 12 }}>
              <thead><tr><th colSpan={4}>CT Templates</th></tr></thead>
              <tbody>
                {CT_TEMPLATES.map((tpl) => (
                  <tr key={tpl}>
                    <td className="mono">{tpl}</td>
                    <td className="dim">{(0.1 + (tpl.length % 3) * 0.05).toFixed(2)} GiB</td>
                    <td className="dim">{fmtTime(new Date(simDate.getTime() - (tpl.length % 10) * 86400000))}</td>
                    <td><span className="pvex-chip">CT template</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="pvex-grid">
              <thead><tr><th>Name</th><th>Size</th><th>Date</th><th>VMID</th><th>Actions</th></tr></thead>
              <tbody>
                {stBackups.map((b) => (
                  <tr key={b.file}>
                    <td className="mono">{b.file}</td>
                    <td className="dim">{b.sizeGiB} GiB</td>
                    <td className="dim">{fmtTime(new Date(clockBase.current + b.at))}</td>
                    <td className="mono">{b.vmid}</td>
                    <td><span className="pvex-linkish" onClick={() => setDlg({ type: "restoreFile", file: b.file })}>Restore</span></td>
                  </tr>
                ))}
                {!stBackups.length && <tr><td colSpan={5} className="pvex-empty">No backups yet — создайте через Backup now у гостя.</td></tr>}
              </tbody>
            </table>
          </>
        )}
        {!isLocal && (
          <table className="pvex-grid">
            <thead><tr><th>Name</th><th>Format</th><th>Size</th><th>VMID</th></tr></thead>
            <tbody>
              {guests.map((g) => (
                <tr key={g.vmid}>
                  <td className="mono">{g.kind === "vm" ? `vm-${g.vmid}-disk-0` : `vm-${g.vmid}-disk-0`}</td>
                  <td>raw</td><td className="dim">{g.diskGiB} GiB</td><td className="mono">{g.vmid}</td>
                </tr>
              ))}
              {!guests.length && <tr><td colSpan={4} className="pvex-empty">No disk images.</td></tr>}
            </tbody>
          </table>
        )}
      </>
    );
  };

  /* ---- гостевые панели ---- */
  const guestStateChk = selGuest?.state === "running";
  const guestNotes = notes;

  const guestSummary = (g: GuestRow) => {
    const isCt = g.kind === "ct";
    const seed = g.vmid * 13;
    return (
      <>
        <div className="pvex-sum-grid">
          <div className="pvex-chart"><div className="pvex-chart-head"><b>Status</b></div>
            <div className="pvex-kv" style={{ border: "none" }}>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Name</div><div className="pvex-kv-v">{g.name}</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Status</div><div className="pvex-kv-v"><span className={`pvex-dot ${g.state === "running" ? "run" : "stop"}`} />{g.state === "running" ? "running" : "stopped"}</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">HA State</div><div className="pvex-kv-v dim">— (no HA)</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Node</div><div className="pvex-kv-v">{node.hostname}</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">{isCt ? "CTID" : "VMID"}</div><div className="pvex-kv-v mono">{g.vmid}</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Uptime</div><div className="pvex-kv-v">{g.state === "running" ? fmtUptime(uptime) : "—"}</div></div>
            </div>
          </div>
          <div className="pvex-chart"><div className="pvex-chart-head"><b>Notes</b><span style={{ flex: 1 }} />
            <button className="pvex-btn" onClick={() => setNotesDraft(guestNotes)}>Edit</button></div>
            <div style={{ padding: "8px 12px", minHeight: 92, whiteSpace: "pre-wrap", color: guestNotes ? "#222" : "#999" }}>
              {guestNotes || "Нет заметок. Кнопка Edit — заметка сохраняется в браузере оператора."}
            </div>
          </div>
        </div>
        <div className="pvex-sum-grid">
          <RrdChart title="CPU usage" unit="%" value={g.state === "running" ? 6 + (g.cores % 4) * 4 : 0} seed={seed} />
          <RrdChart title="Memory usage" unit="GiB" value={g.state === "running" ? g.ramMiB / 1024 * 0.55 : 0} seed={seed + 1} color="#7a5cc0" />
          <RrdChart title="Network throughput" unit="MB/s" value={g.state === "running" ? 1.2 + (g.vmid % 7) * 0.4 : 0} seed={seed + 2} color="#3e89d5" />
          <RrdChart title={isCt ? "Rootfs IO" : "Disk IO"} unit="MB/s" value={g.state === "running" ? 0.4 + (g.vmid % 5) * 0.3 : 0} seed={seed + 3} color="#c96a2d" />
        </div>
      </>
    );
  };

  const consolePane = (targetId: string, label: string) => {
    const conn = !!consoleConn[targetId];
    // гостевая ВМ/CT:targetId = «<nodeId>-v<vmid>»; shell узла: targetId = node.id
    const vmid = targetId.startsWith(`${node.id}-v`) ? parseInt(targetId.slice(node.id.length + 2), 10) : undefined;
    const g = vmid != null ? guests.find((x) => x.vmid === vmid) : undefined;
    const stopped = g ? g.state !== "running" : false;
    const pwshPrefix = g && g.distro.includes("Windows")
      ? () => `C:\\Users\\${g.distro.includes("Server") ? "Administrator" : "Admin"}> `
      : undefined;
    return (
      <div style={{ position: "relative", minHeight: 380, height: "100%" }}>
        <div className="pvex-novnc" style={{ padding: 0, background: "transparent", display: conn ? "block" : undefined }}>
          {conn ? (
            <>
              <div className="pvex-novnc-bar">
                <span className="pvex-novnc-brand">noVNC</span>
                <span className="pvex-novnc-conn">Connected (encrypted) · {g && g.distro.includes("Windows") ? "VGA console" : "xterm.js console"} · {label}</span>
                <span className="tb-spacer" />
                <button className="pvex-btn" onClick={() => setConsoleConn((c) => ({ ...c, [targetId]: false }))} title="Отключить консоль">Disconnect</button>
                <button className="pvex-btn" onClick={() => sendCli2(targetId, "%%CLEAR%%")} title="Очистить">Clear</button>
              </div>
              {stopped ? (
                <div className="pvex-novnc-stopped">
                  <div className="pvex-novnc-brand">noVNC</div>
                  <div style={{ fontSize: 13, color: "#555", marginTop: 8 }}>Консоль недоступна: {g?.kind === "vm" ? "ВМ" : "CT"} {g?.vmid} ({g?.name}) остановлена</div>
                  <button className="pvex-btn" onClick={() => { guestState(node.id, g!.vmid, "running"); runTask(`vzstart ${g!.vmid}`, 1200); }}>Start</button>
                </div>
              ) : (
                <MiniTerm
                  nodeId={targetId}
                  extraListen={guests.map((x) => `${node.id}-v${x.vmid}`)}
                  fontSize={12.5}
                  onInputPrefix={pwshPrefix || (() => vmid != null ? `${g?.name}:~# ` : `root@${node.hostname}:~# `)}
                />
              )}
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: 340, gap: 10 }}>
              <div className="pvex-novnc-brand">noVNC</div>
              <div style={{ fontSize: 12.5, color: "#777" }}>{label} — консоль отключена</div>
              <button className="pvex-btn" onClick={() => setConsoleConn((c) => ({ ...c, [targetId]: true }))}>Start Console</button>
              <div className="dim" style={{ fontSize: 11 }}>noVNC подключится к {label} через websocket /api2/json/ws</div>
            </div>
          )}
        </div>
      </div>
    );
  };

  /* VM Hardware */
  const hwRows = (g: GuestRow) => {
    const isCt = g.kind === "ct";
    const rows: { name: string; val: string; edit?: () => void }[] = [
      { name: "Memory", val: `${g.ramMiB} MiB`, edit: () => setDlg({ type: "mem", vmid: g.vmid, kind: g.kind }) },
      isCt
        ? { name: "Swap", val: "512 MiB" }
        : { name: "Processors", val: `${g.cores} (kvm64)`, edit: () => setDlg({ type: "cpu", vmid: g.vmid, kind: g.kind }) },
      { name: isCt ? "Root Disk" : "Hard Disk", val: `${isCt ? "rootfs" : "scsi0"}: local-lvm:vm-${g.vmid}-disk-0,size=${g.diskGiB}G`, edit: () => setDlg({ type: "disk", vmid: g.vmid, kind: g.kind }) },
      {
        name: "Network Device",
        val: isCt
          ? `net0: name=eth0,bridge=${g.bridge},firewall=1${g.vlan > 1 ? `,tag=${g.vlan}` : ""},ip=${g.ipCfg?.ip || "dhcp"}`
          : `net0: virtio=${macOf(g.vmid)},bridge=${g.bridge}${g.vlan > 1 ? `,tag=${g.vlan}` : ""},firewall=1`,
        edit: () => setDlg({ type: "netdev", vmid: g.vmid, kind: g.kind }),
      },
    ];
    if (!isCt) rows.push({ name: "CD/DVD Drive", val: `ide2: local:iso/${isoOf(g.vmid)},media=cdrom`, edit: () => setDlg({ type: "cdrom", vmid: g.vmid }) });
    if (!isCt) rows.push({ name: "Display", val: "Default (STD-VGA)" }, { name: "Machine", val: "i440fx (pc-i440fx-8.1)" }, { name: "BIOS", val: "SeaBIOS" }, { name: "SCSI Controller", val: "VirtIO SCSI single" });
    return rows;
  };

  const hardwarePane = (g: GuestRow) => (
    <>
      <div className="pvex-tb">
        <button className="pvex-btn" disabled>Add ▾</button>
        <button className="pvex-btn" disabled>Remove</button>
        <span className="pvex-tb-label">{g.kind === "vm" ? "Hardware" : "Resources"} — двойной клик по строке открывает редактор</span>
      </div>
      <table className="pvex-grid">
        <thead><tr><th style={{ width: 200 }}>Name</th><th>Value</th></tr></thead>
        <tbody>
          {hwRows(g).map((r) => (
            <tr key={r.name} onDoubleClick={r.edit} style={{ cursor: r.edit ? "pointer" : "default" }}>
              <td><b>{r.name}</b></td>
              <td className="mono">{r.val}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );

  /* Snapshots */
  const snapPane = (g: GuestRow) => {
    const snaps = g.snapshots || [];
    const canSnap = g.kind === "vm" || !guestStateChk;
    return (
      <>
        <div className="pvex-tb">
          <button className="pvex-btn pri" disabled={!canSnap} title={canSnap ? "Take Snapshot" : "Остановите CT для снимка"} onClick={() => setDlg({ type: "snapshot", vmid: g.vmid, kind: g.kind })}>Take Snapshot</button>
          <button className="pvex-btn" disabled={!snapSel || guestStateChk} onClick={() => { if (snapSel) setDlg({ type: "rollback", vmid: g.vmid, name: snapSel, kind: g.kind }); }}>Rollback</button>
          <button className="pvex-btn danger" disabled={!snapSel} onClick={() => { if (snapSel) setDlg({ type: "snapDel", vmid: g.vmid, name: snapSel }); }}>Remove</button>
          {!canSnap && <span className="pvex-tb-label" style={{ color: "#a33" }}>снимок CT требует остановленного контейнера (движок лаборатории)</span>}
        </div>
        <table className="pvex-grid">
          <thead><tr><th>Name</th><th>RAM</th><th>Date/Status</th><th>Description</th></tr></thead>
          <tbody>
            <tr className={snapSel === "NOW" ? "selrow" : ""} onClick={() => setSnapSel(null)}><td className="mono">NOW</td><td>—</td><td>current state</td><td className="dim">You are here!</td></tr>
            {snaps.map((s) => (
              <tr key={s.name} className={snapSel === s.name ? "selrow" : ""} onClick={() => setSnapSel(s.name)}>
                <td className="mono">{s.name}</td>
                <td>{g.kind === "vm" && guestStateChk ? "Yes" : "No"}</td>
                <td className="dim">{fmtTime(new Date(clockBase.current + s.at))}</td>
                <td className="dim">manual snapshot</td>
              </tr>
            ))}
            {!snaps.length && <tr><td colSpan={4} className="pvex-empty">No snapshots — выберите Take Snapshot.</td></tr>}
          </tbody>
        </table>
      </>
    );
  };

  /* Backup */
  const backupPane = (g: GuestRow) => {
    const rows = backups.filter((b) => b.vmid === g.vmid);
    return (
      <>
        <div className="pvex-tb">
          <button className="pvex-btn pri" onClick={() => setDlg({ type: "backup", vmid: g.vmid, kind: g.kind })}>Backup now</button>
          <button className="pvex-btn" disabled>Add Exclusion</button>
        </div>
        <table className="pvex-grid">
          <thead><tr><th>Name</th><th>Format</th><th>Size</th><th>Encrypted</th><th>Verify</th><th>Date</th><th>Actions</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.file}>
                <td className="mono">{b.file}</td>
                <td>{g.kind === "vm" ? "vma.zst" : "tar.zst"}</td>
                <td>{b.sizeGiB} GiB</td>
                <td>None</td>
                <td className="dim">—</td>
                <td className="dim">{fmtTime(new Date(clockBase.current + b.at))}</td>
                <td>
                  <span className="pvex-linkish" onClick={() => setDlg({ type: "restore", vmid: g.vmid, file: b.file, kind: g.kind })}>Restore</span>
                  {" · "}
                  <span className="pvex-linkish" onClick={() => setDlg({ type: "restoreFile", file: b.file })}>File Restore</span>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="pvex-empty">Нет резервных копий этого гостя — нажмите Backup now (vzdump → local).</td></tr>}
          </tbody>
        </table>
      </>
    );
  };

  const optionsPane = (g: GuestRow) => (
    <>
      <div className="pvex-tb"><button className="pvex-btn" onClick={() => setDlg({ type: "bootOpt", vmid: g.vmid })}>Edit</button></div>
      <div className="pvex-kv">
        <div className="pvex-kv-row"><div className="pvex-kv-k">Start at boot</div><div className="pvex-kv-v">{bootOpts[`${g.vmid}`] ? "Yes" : "No"}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Start/Shutdown order</div><div className="pvex-kv-v">Order: Any · Up: Any · Down: Any</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">OS Type</div><div className="pvex-kv-v">{g.distro}</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Boot Order</div><div className="pvex-kv-v mono">scsi0, ide2, net0</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Use tablet for pointer</div><div className="pvex-kv-v">Yes (default)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Hotplug</div><div className="pvex-kv-v">Disk, Network, USB</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">ACPI support</div><div className="pvex-kv-v">Yes (default)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">KVM hardware virtualization</div><div className="pvex-kv-v">Yes (default)</div></div>
        <div className="pvex-kv-row"><div className="pvex-kv-k">Freeze CPU at startup</div><div className="pvex-kv-v">No (default)</div></div>
      </div>
    </>
  );

  const taskHistory = (filterVmid?: number) => {
    const rows = filterVmid ? tasks.filter((t) => t.desc.includes(String(filterVmid))) : tasks;
    return (
      <table className="pvex-grid">
        <thead><tr><th>Start Time</th><th>End Time</th><th>Node</th><th>User name</th><th>Description</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.upid} onClick={() => setViewer(t)} style={{ cursor: "pointer" }}>
              <td className="mono">{fmtTime(new Date(clockBase.current + t.startMs))}</td>
              <td className="mono">{t.endMs != null ? fmtTime(new Date(clockBase.current + t.endMs)) : "—"}</td>
              <td>{node.hostname}</td>
              <td>{auth}</td>
              <td>{t.desc}</td>
              <td>{t.status === "OK" ? <span className="pvex-ok">TASK OK</span> : <span className="pvex-chip o">running</span>}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={6} className="pvex-empty">История задач пуста.</td></tr>}
        </tbody>
      </table>
    );
  };

  /* тулбар гостя — раскладка реального PVE 8.x:
     Start · Shutdown ▾ (Shutdown/Stop/Reboot) · Console · Migrate · Clone · More ▾ (Remove) */
  const guestToolbar = (g: GuestRow) => {
    const kindLabel = g.kind === "vm" ? "VM" : "CT";
    const isRun = g.state === "running";
    const closeMenu = () => setTbMenu(null);
    return (
      <div className="pvex-tb" onClick={() => tbMenu && closeMenu()}>
        <button className="pvex-btn pri" disabled={isRun} onClick={() => { runTask(`${kindLabel} ${g.vmid} - Start`, 900); guestState(node.id, g.vmid, "running"); }}>
          <span className="pvex-btn-ico run" />Start
        </button>
        <div className="pvex-tb-group">
          <button className="pvex-btn" disabled={!isRun} onClick={() => { runTask(`${kindLabel} ${g.vmid} - Shutdown (ACPI)`, 1100); guestState(node.id, g.vmid, "stopped"); }}>⏻ Shutdown</button>
          <button className={`pvex-btn caret ${tbMenu === "sd" ? "open" : ""}`} disabled={!isRun} title="Дополнительно: Stop / Reboot"
            onClick={(e) => { e.stopPropagation(); setTbMenu(tbMenu === "sd" ? null : "sd"); }}>▾</button>
          {tbMenu === "sd" && (
            <div className="pvex-menu" onClick={(e) => e.stopPropagation()}>
              <div className="pvex-menu-item" onClick={() => { runTask(`${kindLabel} ${g.vmid} - Shutdown (ACPI)`, 1100); guestState(node.id, g.vmid, "stopped"); closeMenu(); }}>⏻ Shutdown (ACPI)</div>
              <div className="pvex-menu-item danger" onClick={() => { runTask(`${kindLabel} ${g.vmid} - Stop (hard)`, 500); guestState(node.id, g.vmid, "stopped"); closeMenu(); }}>■ Stop — сразу, без ACPI</div>
              <div className="pvex-menu-item" onClick={() => { runTask(`${kindLabel} ${g.vmid} - Reboot`, 1200); guestState(node.id, g.vmid, "stopped"); setTimeout(() => guestState(node.id, g.vmid, "running"), 1300); closeMenu(); }}>↻ Reboot</div>
            </div>
          )}
        </div>
        <button className="pvex-btn" onClick={() => { setConsoleConn({ ...consoleConn, [`${node.id}-v${g.vmid}`]: true }); setTab("Console"); closeMenu(); }}>Console</button>
        <button className="pvex-btn" disabled title="в лаборатории один узел PVE — мигрировать некуда">Migrate</button>
        <button className="pvex-btn" disabled={isRun && g.kind === "vm"} title="Clone требует остановленной ВМ" onClick={() => setDlg({ type: "clone", vmid: g.vmid, kind: g.kind, name: g.name })}>Clone</button>
        <div className="pvex-tb-group">
          <button className="pvex-btn" onClick={() => { setDlg({ type: "settings" }); closeMenu(); }}>Help</button>
          <button className={`pvex-btn caret ${tbMenu === "more" ? "open" : ""}`} title="Ещё действия"
            onClick={(e) => { e.stopPropagation(); setTbMenu(tbMenu === "more" ? null : "more"); }}>More ▾</button>
          {tbMenu === "more" && (
            <div className="pvex-menu" onClick={(e) => e.stopPropagation()}>
              <div className="pvex-menu-item danger" onClick={() => { setDlg({ type: "guestRemove", vmid: g.vmid, kind: g.kind, name: g.name }); closeMenu(); }}>✕ Remove — удалить {kindLabel} {g.vmid} с диска</div>
              <div className="pvex-menu-item" onClick={() => { setTab("Snapshots"); closeMenu(); }}>◉ Take Snapshot</div>
              <div className="pvex-menu-item" onClick={() => { setDlg({ type: "backup", vmid: g.vmid, kind: g.kind }); closeMenu(); }}>▤ Backup now (vzdump)</div>
            </div>
          )}
        </div>
        <span className="pvex-tb-sp" />
        <span className={`pvex-chip ${isRun ? "g" : ""}`}>{isRun ? "running" : "stopped"}</span>
      </div>
    );
  };

  /* тулбар узла — как в реальном PVE: Reboot · Shutdown · Shell · Console · More ▾ */
  const nodeToolbar = (
    <div className="pvex-tb" onClick={() => tbMenu && setTbMenu(null)}>
      <button className="pvex-btn" onClick={() => { runTask("Reboot node (systemctl reboot)", 1400); toast("Узел перезагружается — службы PVE перезапущены", "info"); }}>↻ Reboot</button>
      <button className="pvex-btn" onClick={() => { runTask("Shutdown node (systemctl poweroff)", 1400); toast("Команда shutdown отправлена узлу", "info"); }}>⏻ Shutdown</button>
      <button className="pvex-btn" onClick={() => { setConsoleConn({ ...consoleConn, [node.id]: true }); setTab("Shell"); }}>{">"}_ Shell</button>
      <button className="pvex-btn" onClick={() => { setConsoleConn({ ...consoleConn, [node.id]: true }); setTab("Shell"); }}>Console</button>
      <span className="pvex-tb-sp" />
      <span className="pvex-tb-label">{node.hostname} · pve-manager/8.2.4 · kernel 6.8.12-1-pve</span>
    </div>
  );

  /* ---------- сборка контента ---------- */
  let pane: React.ReactNode = null;
  if (sel.level === "dc") {
    pane = activeTab === "Summary" ? dcSummary
      : activeTab === "Cluster" ? dcCluster
      : activeTab === "Options" ? dcOptions
      : activeTab === "Storage" ? dcStorage
      : activeTab === "Backup" ? <div className="pvex-empty">Datacenter backup jobs — настройте задания через CLI vzdump cron. В лаборатории бэкапы создаются вручную у гостя (Backup now).</div>
      : activeTab === "Replication" ? <div className="pvex-empty">No replication jobs.</div>
      : activeTab === "Permissions" ? dcPermissions
      : activeTab === "Firewall" ? <div className="pvex-empty">Datacenter firewall: rules — 0, options default (input policy DROP не активен на уровне датацентра).</div>
      : activeTab === "Support" ? dcSupport
      : <div style={{ padding: 12 }}><div className="pvex-fieldset"><b>Notes</b>
          {notesDraft !== null ? (
            <>
              <textarea className="pvex-inp pvex-note-input" value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} />
              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                <button className="pvex-btn pri" onClick={() => { setNotesDraft(null); runTask("dc notes save", 300); toast("Заметка датацентра сохранена", "success"); }}>Save</button>
                <button className="pvex-btn" onClick={() => setNotesDraft(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ whiteSpace: "pre-wrap", color: notes ? "#222" : "#999" }}>{notes || "Нет заметок."}</div>
              <button className="pvex-btn" style={{ marginTop: 8 }} onClick={() => setNotesDraft(notes)}>Edit</button>
            </>
          )}
        </div></div>;
  } else if (sel.level === "node") {
    const nodePane = activeTab === "Summary" ? nodeSummary
      : activeTab === "Shell" ? consolePane(node.id, `${node.hostname} shell`)
      : activeTab === "Network" ? nodeNetwork
      : activeTab === "Disks" ? nodeDisks
      : activeTab === "DNS" ? nodeDns
      : activeTab === "Time" ? nodeTime
      : activeTab === "Syslog" ? nodeSyslog
      : activeTab === "Updates" ? nodeUpdates
      : activeTab === "Subscription" ? subscriptionPane
      : <div style={{ padding: 12 }}><div className="pvex-fieldset"><b>Notes ({node.hostname})</b>
          {notesDraft !== null ? (
            <>
              <textarea className="pvex-inp pvex-note-input" value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} />
              <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                <button className="pvex-btn pri" onClick={() => { setNotesDraft(null); toast("Заметка узла сохранена", "success"); }}>Save</button>
                <button className="pvex-btn" onClick={() => setNotesDraft(null)}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ whiteSpace: "pre-wrap", color: notes ? "#222" : "#999" }}>{notes || "Нет заметок."}</div>
              <button className="pvex-btn" style={{ marginTop: 8 }} onClick={() => setNotesDraft(notes)}>Edit</button>
            </>
          )}
        </div></div>;
    pane = <>{nodeToolbar}{nodePane}</>;
  } else if (sel.level === "storage") {
    const st = storage.find((s) => s.name === sel.storage);
    pane = activeTab === "Summary"
      ? (
        <div className="pvex-sum">
          <div className="pvex-kv">
            <div className="pvex-kv-row"><div className="pvex-kv-k">Enabled</div><div className="pvex-kv-v pvex-ok">Yes</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Type</div><div className="pvex-kv-v">{st?.type === "dir" ? "dir (Directory)" : "lvmthin (LVM-Thin)"}</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Content</div><div className="pvex-kv-v">{st?.type === "dir" ? "ISO images, CT templates, backups" : "Disk images, container root dirs"}</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Path</div><div className="pvex-kv-v mono">/{sel.storage}</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Usage</div><div className="pvex-kv-v"><Pct val={st ? (st.usedGiB / Math.max(1, st.totalGiB)) * 100 : 0} /></div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Total / Used</div><div className="pvex-kv-v">{fmtGiB(st?.totalGiB ?? 0)} GiB / {fmtGiB(st?.usedGiB ?? 0)} GiB</div></div>
          </div>
        </div>
      )
      : storageContent(sel.storage || "local");
  } else if (selGuest) {
    const g = selGuest;
    pane = (
      <>
        {guestToolbar(g)}
        {activeTab === "Summary" ? guestSummary(g)
          : activeTab === "Console" ? consolePane(`${node.id}-v${g.vmid}`, `${g.kind === "vm" ? "VM" : "CT"} ${g.vmid} (${g.name})`)
          : activeTab === "Hardware" || activeTab === "Resources" ? hardwarePane(g)
          : activeTab === "Network" ? (
            <>
              <div className="pvex-tb"><button className="pvex-btn" onClick={() => setDlg({ type: "netdev", vmid: g.vmid, kind: g.kind })}>Edit</button></div>
              <table className="pvex-grid">
                <thead><tr><th>Name</th><th>Bridge</th><th>VLAN Tag</th><th>Firewall</th><th>IP</th><th>Gateway</th></tr></thead>
                <tbody>
                  <tr>
                    <td className="mono pvex-b">eth0</td><td className="mono">{g.bridge}</td>
                    <td className="mono">{g.vlan > 1 ? g.vlan : "—"}</td><td>Yes</td>
                    <td className="mono">{g.ipCfg?.ip ? `${g.ipCfg.ip}/${g.ipCfg.prefix ?? 24}` : "dhcp"}</td>
                    <td className="mono">{g.ipCfg?.gateway || "—"}</td>
                  </tr>
                </tbody>
              </table>
              <div className="pvex-storage-note">CT-сеть задаётся как в реальном pct: DHCP или статика. Статический адрес применяется к гостевому узлу сразу.</div>
            </>
          )
          : activeTab === "DNS" ? (
            <div className="pvex-kv" style={{ margin: 12 }}>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Hostname</div><div className="pvex-kv-v mono">{g.name}</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">DNS domain</div><div className="pvex-kv-v">— (наследуется от хоста)</div></div>
              <div className="pvex-kv-row"><div className="pvex-kv-k">Nameservers</div><div className="pvex-kv-v mono">{dnsList.join(" · ") || "—"}</div></div>
            </div>
          )
          : activeTab === "Cloud-Init" && g.kind === "vm" ? (
            <table className="pvex-grid">
              <thead><tr><th>Name</th><th>Value</th></tr></thead>
              <tbody>
                <tr><td><b>User</b></td><td className="mono">debian / ubuntu</td></tr>
                <tr><td><b>Password</b></td><td className="mono">—</td></tr>
                <tr><td><b>DNS domain</b></td><td className="mono">lab.local</td></tr>
                <tr><td><b>SSH public key</b></td><td className="mono">—</td></tr>
                <tr><td><b>Upgrade packages</b></td><td>Yes</td></tr>
              </tbody>
            </table>
          )
          : activeTab === "Options" ? optionsPane(g)
          : activeTab === "Task History" ? taskHistory(g.vmid)
          : activeTab === "Snapshots" ? snapPane(g)
          : activeTab === "Backup" ? backupPane(g)
          : <div style={{ padding: 12 }}><div className="pvex-fieldset"><b>Notes — {g.kind === "vm" ? "VM" : "CT"} {g.vmid} ({g.name})</b>
              {notesDraft !== null ? (
                <>
                  <textarea className="pvex-inp pvex-note-input" value={notesDraft} onChange={(e) => setNotesDraft(e.target.value)} />
                  <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                    <button className="pvex-btn pri" onClick={() => { setNotesDraft(null); toast("Заметка гостя сохранена", "success"); }}>Save</button>
                    <button className="pvex-btn" onClick={() => setNotesDraft(null)}>Cancel</button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ whiteSpace: "pre-wrap", color: notes ? "#222" : "#999" }}>{notes || "Нет заметок."}</div>
                  <button className="pvex-btn" style={{ marginTop: 8 }} onClick={() => setNotesDraft(notes)}>Edit</button>
                </>
              )}
            </div></div>}
      </>
    );
  }

  /* ---------- диалоги ---------- */

  const renderDialog = () => {
    /* клон/удаление/снапшот и т.д. */
    if (dlg?.type === "confirm") {
      return <Confirm title={dlg.title} message={dlg.message} danger={dlg.danger} onOk={() => { dlg.onOk(); setDlg(null); }} onCancel={() => setDlg(null)} />;
    }
    if (dlg?.type === "guestRemove") {
      return <Confirm danger title={`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} — Remove`} onOk={() => {
        runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Destroy`, 900);
        guestRemove(node.id, dlg.vmid);
        setSel({ level: "node" }); setTab("summary");
      }} onCancel={() => setDlg(null)} message={
        <>Удалить {dlg.kind === "vm" ? "ВМ" : "CT"} <b>{dlg.vmid} ({dlg.name})</b> вместе с диском? Это необратимо: guest будет снят с бриджа, tap-порт уничтожен.</>
      } />;
    }
    if (dlg?.type === "snapshot") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <SnapshotDlg kind={dlg.kind} hasRam={g?.state === "running" && dlg.kind === "vm"} onCancel={() => setDlg(null)} onOk={(name, ram) => {
        if ((g?.snapshots || []).some((s) => s.name === name)) { setDlg({ type: "error", title: "Snapshot failed", msg: `снимок «${name}» уже существует` }); return; }
        guestSnapshot(node.id, dlg.vmid, name);
        runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Snapshot ${name}${ram ? " (RAM)" : ""}`, 900);
        setDlg(null); setSnapSel(name);
      }} />;
    }
    if (dlg?.type === "rollback") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      if (g?.state === "running") {
        return <Confirm title="Rollback" danger onOk={() => setDlg(null)} onCancel={() => setDlg(null)}
          message={<>Откат возможен только на остановленном госте (qm rollback требует stopped). Остановите {dlg.kind === "vm" ? "ВМ" : "CT"} {dlg.vmid}.</>} />;
      }
      return <Confirm danger title={`Rollback to «${dlg.name}»`} onOk={() => {
        guestRollback(node.id, dlg.vmid, dlg.name);
        runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Rollback ${dlg.name}`, 1100);
        setDlg(null);
      }} onCancel={() => setDlg(null)} message={<>Откатить {dlg.kind === "vm" ? "ВМ" : "CT"} {dlg.vmid} к снимку <b>{dlg.name}</b>? Текущее состояние диска будет потеряно.</>} />;
    }
    if (dlg?.type === "snapDel") {
      return <Confirm danger title={`Remove snapshot «${dlg.name}»`} onOk={() => { guestSnapRemove(node.id, dlg.vmid, dlg.name); setSnapSel(null); setDlg(null); }} onCancel={() => setDlg(null)}
        message={<>Удалить снимок <b>{dlg.name}</b>? Данные гостя не изменяются — удаляется только точка отката.</>} />;
    }
    if (dlg?.type === "backup") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <BackupDlg kind={dlg.kind} vmid={dlg.vmid} storage="local" mode="snapshot" onCancel={() => setDlg(null)} onOk={(mode) => {
        guestBackup(node.id, dlg.vmid);
        runTask(`vzdump ${dlg.vmid} --storage local --mode ${mode}${g?.state === "running" ? " (online)" : ""}`, 1400);
        toast(`vzdump ${dlg.vmid} → local запущен`, "info");
        setDlg(null);
      }} />;
    }
    if (dlg?.type === "restore" || dlg?.type === "restoreFile") {
      const g = dlg.vmid ? guests.find((x) => x.vmid === dlg.vmid) : undefined;
      const blocked = g?.state === "running";
      return <Confirm title={dlg.type === "restore" ? "Restore" : "File Restore"} onOk={() => {
        runTask(`vzrestore ${dlg.file}`, 1600);
        toast(`Восстановление ${dlg.file} — TASK OK (симуляция)`, "success");
        setDlg(null);
      }} onCancel={() => setDlg(null)} message={
        blocked ? <>{dlg.kind === "vm" ? "ВМ" : "CT"} {dlg.vmid} запущена — restore перезапишет диск. Остановите гостя.</>
          : dlg.type === "restore"
            ? <>Восстановить диск {dlg.kind === "vm" ? "ВМ" : "CT"} {dlg.vmid} из <b className="mono">{dlg.file}</b> в local-lvm? Существующий диск будет заменён.</>
            : <>File Restore открывает архив <b className="mono">{dlg.file}</b> через virtiofs-монтирование — в лаборатории покажем список: /etc/, /var/, /home/</>
      } />;
    }
    if (dlg?.type === "mem") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <NumDlg title="Edit: Memory" label="Memory (MiB)" value={g?.ramMiB ?? 512} min={64} max={totalRam} step={256}
        onCancel={() => setDlg(null)} onOk={(v) => { guestUpdate(node.id, dlg.vmid, { ramMiB: v }); runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Resize Memory`, 700); setDlg(null); }} />;
    }
    if (dlg?.type === "cpu") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <NumDlg title="Edit: Processors" label="Cores" value={g?.cores ?? 1} min={1} max={Math.max(1, hw?.cores ?? 8)} step={1}
        onCancel={() => setDlg(null)} onOk={(v) => { guestUpdate(node.id, dlg.vmid, { cores: v }); runTask(`VM ${dlg.vmid} - Edit Processors`, 700); setDlg(null); }} />;
    }
    if (dlg?.type === "disk") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <NumDlg title={`Edit: ${dlg.kind === "vm" ? "Hard Disk (scsi0)" : "Root Disk"}`} label="Disk size (GiB)" value={g?.diskGiB ?? 8} min={1} max={Math.max(8, storageTotal - storageUsed)} step={1}
        onCancel={() => setDlg(null)} onOk={(v) => { guestUpdate(node.id, dlg.vmid, { diskGiB: v }); runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Resize Disk`, 900); setDlg(null); }} />;
    }
    if (dlg?.type === "netdev") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      return <NetDlg guest={g} bridges={bridges} onCancel={() => setDlg(null)} onOk={(p) => {
        guestUpdate(node.id, dlg.vmid, p);
        runTask(`${dlg.kind === "vm" ? "VM" : "CT"} ${dlg.vmid} - Update net0`, 800);
        setDlg(null);
      }} />;
    }
    if (dlg?.type === "cdrom") {
      return <IsoDlg current={isoOf(dlg.vmid)} onCancel={() => setDlg(null)} onOk={(iso) => { toast(`ide2: local:iso/${iso} подключён (симуляция)`, "success"); setDlg(null); }} />;
    }
    if (dlg?.type === "bridgeEdit") {
      return <BridgeDlg ip={mgmtIp || ""} prefix={mgmtPrefix} gw={mgmtGw || ""} dns={dnsList.join(" ")} onCancel={() => setDlg(null)} onOk={(m) => {
        pveSetMgmt(node.id, m);
        runTask("ifreload -a (vmbr0)", 700);
        toast("vmbr0: адрес применён — если IP сменился, браузер переподключится к новому адресу", "info");
        setDlg(null);
      }} />;
    }
    if (dlg?.type === "bridge") {
      return <Modal title="Create: Linux Bridge" onClose={() => setDlg(null)} footer={
        <>
          <button className="pvex-btn" onClick={() => setDlg(null)}>Cancel</button>
          <button className="pvex-btn pri" onClick={() => {
            setBridges([...bridges, dlg.name || `vmbr${bridges.length}`]);
            runTask("ifreload -a", 600);
            toast("Бридж создан (общая фабрика лаборатории)", "success");
            setDlg(null);
          }}>Create</button>
        </>}>
        <div className="pvex-form">
          <label>Bridge name</label><input className="pvex-inp" defaultValue={dlg.name || `vmbr${bridges.length}`} onChange={(e) => setDlg({ ...dlg, name: e.target.value })} />
          <label>Ports</label><input className="pvex-inp" placeholder="eno1" disabled />
          <label>IPv4 / CIDR</label><input className="pvex-inp" placeholder="не задан — бридж без адреса" disabled />
          <label>Gateway</label><input className="pvex-inp" disabled />
          <label>VLAN aware</label><input type="checkbox" defaultChecked disabled />
        </div>
        <div className="pvex-hint" style={{ marginTop: 8 }}>В лаборатории новые бриджи присоединяются к общей VLAN-aware фабрике vmbr0 — физический uplink один (eno1/eno2 уже заняты).</div>
      </Modal>;
    }
    if (dlg?.type === "dns") {
      return <DnsDlg dns={dnsList} onCancel={() => setDlg(null)} onOk={(list) => {
        pveSetMgmt(node.id, { dns: list, ip: mgmtIp, prefix: mgmtPrefix, gateway: mgmtGw });
        runTask("resolvconf update", 500);
        setDlg(null);
      }} />;
    }
    if (dlg?.type === "timezone") {
      return <Modal title="Edit: Time" onClose={() => setDlg(null)} footer={
        <>
          <button className="pvex-btn" onClick={() => setDlg(null)}>Cancel</button>
          <button className="pvex-btn pri" onClick={() => { runTask("timedatectl set-timezone", 500); setDlg(null); }}>OK</button>
        </>}>
        <div className="pvex-form">
          <label>Time zone</label>
          <select className="pvex-sel" defaultValue="Europe/Moscow">
            {["Europe/Moscow", "Europe/Berlin", "Asia/Yekaterinburg", "Asia/Novosibirsk", "UTC"].map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
      </Modal>;
    }
    if (dlg?.type === "initdisk") {
      return <Confirm title="Initialize Disk" onOk={() => { runTask("sgdisk -N 1 /dev/sda", 800); setDlg(null); }} onCancel={() => setDlg(null)}
        message={<>Инициализировать <b>/dev/sda</b> новой GPT-таблицей? Все данные на диске будут потеряны.</>} />;
    }
    if (dlg?.type === "userAdd") {
      return <Modal title="Add: User" onClose={() => setDlg(null)} footer={
        <>
          <button className="pvex-btn" onClick={() => setDlg(null)}>Cancel</button>
          <button className="pvex-btn pri" onClick={() => {
            setExtraUsers([...extraUsers, { user: dlg.user || "operator@pve", realm: dlg.realm || "pve", role: dlg.role || "PVEVMUser" }]);
            setDlg(null);
          }}>Create</button>
        </>}>
        <div className="pvex-form">
          <label>User name</label><input className="pvex-inp" placeholder="operator" onChange={(e) => setDlg({ ...dlg, user: `${e.target.value}@${dlg.realm || "pve"}` })} />
          <label>Realm</label>
          <select className="pvex-sel" onChange={(e) => setDlg({ ...dlg, realm: e.target.value })}>
            <option value="pve">Proxmox VE authentication server</option>
            <option value="pam">Linux PAM standard authentication</option>
          </select>
          <label>Role</label>
          <select className="pvex-sel" onChange={(e) => setDlg({ ...dlg, role: e.target.value })}>
            {["Administrator", "PVEVMAdmin", "PVEVMUser", "PVEAuditor"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
      </Modal>;
    }
    if (dlg?.type === "clusterCreate") {
      return <Modal title="Create Cluster" onClose={() => setDlg(null)} footer={
        <>
          <button className="pvex-btn" onClick={() => setDlg(null)}>Cancel</button>
          <button className="pvex-btn pri" onClick={() => {
            setClusterName(dlg.name || "lab-cluster");
            runTask("pvecm create", 1300);
            toast(`Кластер «${dlg.name || "lab-cluster"}» создан (1 узел)`, "success");
            setDlg(null);
          }}>Create</button>
        </>}>
        <div className="pvex-form">
          <label>Cluster Name</label><input className="pvex-inp" placeholder="lab-cluster" onChange={(e) => setDlg({ ...dlg, name: e.target.value })} />
          <label>Network</label><input className="pvex-inp" defaultValue={mgmtIp || ""} disabled />
        </div>
        <div className="pvex-hint" style={{ marginTop: 8 }}>pmxcfs не эмулируется между узлами — кластер фиксируется локально: дерево показывает имя, pvecm status сообщит о 1 узле.</div>
      </Modal>;
    }
    if (dlg?.type === "clone") {
      const newId = Math.max(100, ...guests.map((g) => g.vmid), 99) + 1;
      return <CloneDlg vmid={dlg.vmid} kind={dlg.kind} name={dlg.name} newId={newId} running={selGuest?.state === "running"}
        onCancel={() => setDlg(null)} onOk={(mode, name, targetId) => {
          if (dlg.kind === "vm" && mode === "full") {
            guestCreate(node.id, {
              vmid: targetId, kind: "vm", name: name || `${dlg.name}-clone`, osKind: selGuest?.osKind === "windows" ? "windows" : "linux",
              distro: selGuest?.distro || "Debian 12", cores: selGuest?.cores ?? 2, ramMiB: selGuest?.ramMiB ?? 2048,
              diskGiB: selGuest?.diskGiB ?? 8, bridge: selGuest?.bridge || "vmbr0", vlan: selGuest?.vlan ?? 1, state: "stopped", services: ["sshd"],
            });
            runTask(`VM ${dlg.vmid} - Clone to ${targetId} (full)`, 1600);
          } else {
            toast("Linked clone требует шаблон с base-disk — в лаборатории доступен full clone ВМ", "info");
          }
          setDlg(null);
        }} />;
    }
    if (dlg?.type === "bootOpt") {
      const g = guests.find((x) => x.vmid === dlg.vmid);
      const cur = !!bootOpts[String(dlg.vmid)];
      return <Modal title={`Edit: Options — ${g?.kind === "vm" ? "VM" : "CT"} ${dlg.vmid}`} onClose={() => setDlg(null)} footer={
        <>
          <button className="pvex-btn" onClick={() => setDlg(null)}>Cancel</button>
          <button className="pvex-btn pri" onClick={() => {
            setBootOpts({ ...bootOpts, [String(dlg.vmid)]: !cur });
            setDlg(null);
          }}>OK</button>
        </>}>
        <div className="pvex-form">
          <label>Start at boot</label>
          <select className="pvex-sel" defaultValue={cur ? "yes" : "no"} onChange={(e) => setBootOpts({ ...bootOpts, [String(dlg.vmid)]: e.target.value === "yes" })}>
            <option value="no">No</option><option value="yes">Yes</option>
          </select>
          <label>Start/Shutdown order</label><input className="pvex-inp" defaultValue="Order: Any" disabled />
        </div>
      </Modal>;
    }
    if (dlg?.type === "error") {
      return <Modal title={dlg.title || "Error"} err onClose={() => setDlg(null)} footer={<button className="pvex-btn pri" onClick={() => setDlg(null)}>OK</button>}>
        <div style={{ maxWidth: 460 }}>{dlg.msg}</div>
      </Modal>;
    }
    if (dlg?.type === "docs") {
      return <Modal title="Documentation" onClose={() => setDlg(null)} footer={<button className="pvex-btn pri" onClick={() => setDlg(null)}>OK</button>}>
        <p>PVE Documentation Suite открывается во внешнем окне браузера — вне песочницы:</p>
        <ul style={{ lineHeight: 1.8 }}>
          <li>pve-admin-guide: Administrator Guide — 500+ страниц</li>
          <li>qm / pct man-pages</li>
          <li>pvesm, pvecm, vzdump</li>
        </ul>
      </Modal>;
    }
    if (dlg?.type === "settings") {
      return <Modal title="My Settings" onClose={() => setDlg(null)} footer={<button className="pvex-btn pri" onClick={() => setDlg(null)}>OK</button>}>
        <div className="pvex-form">
          <label>Dashboard Settings</label><input className="pvex-inp" defaultValue="Timeframe: 1 hour · Auto-refresh: 1 min" disabled />
          <label>Language</label><input className="pvex-inp" defaultValue="English" disabled />
          <label>Theme</label><input className="pvex-inp" defaultValue="Crisp (light)" disabled />
        </div>
      </Modal>;
    }
    if (dlg?.type === "logout") {
      return <Confirm title="Logout" onOk={() => { setAuth(null); setDlg(null); }} onCancel={() => setDlg(null)} message="Выйти из web-интерфейса? Активные задачи продолжатся на узле." />;
    }
    if (dlg?.type === "upload") {
      return <Modal title={dlg.kind === "iso" ? "Upload: ISO image" : "Upload: CT template"} onClose={() => setDlg(null)} footer={<button className="pvex-btn pri" onClick={() => setDlg(null)}>Close</button>}>
        <p>В лаборатории набор образов фиксирован (см. Content → local). Реальный PVE загружает файлы через pveproxy multipart-upload в /var/lib/vz/template/{dlg.kind === "iso" ? "iso" : "dump"}.</p>
        <div className="pvex-hint">Вы можете сослаться на образы в мастере Create VM/CT — они уже в локальном хранилище.</div>
      </Modal>;
    }
    if (dlg?.type === "dcOption") {
      return <Modal title="Edit: Datacenter Options" onClose={() => setDlg(null)} footer={<button className="pvex-btn pri" onClick={() => setDlg(null)}>OK</button>}>
        <div className="pvex-form">
          <label>Console Viewer</label>
          <select className="pvex-sel" defaultValue="xterm"><option value="xterm">xterm.js</option><option value="novnc">noVNC (HTML5)</option><option value="spice">SPICE</option></select>
          <label>Email from</label><input className="pvex-inp" defaultValue={`pve@${node.hostname}.lab.local`} disabled />
        </div>
      </Modal>;
    }
    return null;
  };

  const showSub = subWarn && !(sel.level === "node" && tab === "Subscription") && !(sel.level === "dc" && tab === "Support");

  return (
    <div className="pvex" style={{ position: "relative", minHeight: 380 }}>
      {header}
      {showSub && (
        <div className="pvex-subwarn" style={{ marginBottom: 0 }}>
          ⚠ <div style={{ flex: 1 }}>
            <b>You do not have a valid subscription for this server.</b> Please visit www.proxmox.com to get a list of available options.
          </div>
          <button className="pvex-btn" onClick={() => setSubWarn(false)}>OK</button>
        </div>
      )}
      <div className="pvex-main">
        {tree}
        <div className="pvex-body">
          <div className="pvex-crumbs">
            View: <b>{sel.level === "dc" ? "Datacenter" : sel.level === "node" ? node.hostname : sel.level === "storage" ? `${node.hostname} (${sel.storage})` : `${selGuest?.kind === "vm" ? "VM" : "CT"} ${sel.vmid} (${selGuest?.name})`}</b>
            <span style={{ flex: 1 }} />
            <span className="dim">{sel.level === "guest" && selGuest ? selGuest.distro : `node ${node.hostname} · pve 8.2.2`}</span>
          </div>
          <div className="pvex-tabs">
            {tabs.map((t) => (
              <button key={t} className={`pvex-tab ${activeTab === t ? "act" : ""}`} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div className="pvex-pane">{pane}</div>
        </div>
      </div>
      {dock()}
      {statusbar}
      {wiz === "vm" && <CreateVmWizard key="vmwiz" guests={guests} bridges={bridges} storageTotal={storageTotal - storageUsed}
        totalRamMiB={totalRam} freeRamMiB={Math.max(0, totalRam - usedRam)}
        onCancel={() => setWiz(null)} onDone={(g, startAfter) => {
          guestCreate(node.id, { ...g, services: ["sshd"] });
          runTask(`VM ${g.vmid} - Create`, 1200);
          if (startAfter) setTimeout(() => { guestState(node.id, g.vmid, "running"); runTask(`VM ${g.vmid} - Start`, 900); }, 1300);
          setWiz(null);
          openGuest(g.vmid);
        }} />}
      {wiz === "ct" && <CreateCtWizard key="ctwiz" guests={guests} bridges={bridges} storageTotal={storageTotal - storageUsed}
        onCancel={() => setWiz(null)} onDone={(g, startAfter, net) => {
          guestCreate(node.id, { ...g, ...(net.ip ? { ipCfg: { ip: net.ip, prefix: net.prefix, gateway: net.gw || undefined } } : {}), services: ["sshd"] });
          runTask(`CT ${g.vmid} - Create`, 1200);
          if (startAfter) setTimeout(() => { guestState(node.id, g.vmid, "running"); runTask(`CT ${g.vmid} - Start`, 900); }, 1300);
          setWiz(null);
          openGuest(g.vmid);
        }} />}
      {viewer && (
        <Modal wide title={`Task viewer: ${viewer.desc}`} onClose={() => setViewer(null)} footer={<button className="pvex-btn pri" onClick={() => setViewer(null)}>Close</button>}>
          <div className="pvex-kv" style={{ marginBottom: 10 }}>
            <div className="pvex-kv-row"><div className="pvex-kv-k">UPID</div><div className="pvex-kv-v mono">{viewer.upid}:0:{auth}:</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Node</div><div className="pvex-kv-v">{node.hostname}</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Start / End</div><div className="pvex-kv-v mono">{fmtTime(new Date(clockBase.current + viewer.startMs))} — {viewer.endMs != null ? fmtTime(new Date(clockBase.current + viewer.endMs)) : "…"}</div></div>
            <div className="pvex-kv-row"><div className="pvex-kv-k">Status</div><div className="pvex-kv-v">{viewer.status === "OK" ? <span className="pvex-ok">TASK OK</span> : "running…"}</div></div>
          </div>
          <div className="pvex-log">
            <div><span className="t">{fmtTime(new Date(clockBase.current + viewer.startMs))}</span> starting task {viewer.desc}</div>
            <div><span className="t"> </span>task started by {auth}</div>
            {viewer.status === "OK" && <div><span className="t">{fmtTime(new Date(clockBase.current + (viewer.endMs ?? viewer.startMs)))}</span> TASK OK</div>}
          </div>
        </Modal>
      )}
      {renderDialog()}
    </div>
  );
}

/* ================================================================
   Мастер создания ВМ (General → OS → System → Disk → CPU → Memory → Network → Confirm)
   ================================================================ */

function CreateVmWizard({ guests, bridges, storageTotal, totalRamMiB, freeRamMiB, onCancel, onDone }: {
  guests: GuestRow[]; bridges: string[]; storageTotal: number; totalRamMiB: number; freeRamMiB: number;
  onCancel: () => void; onDone: (g: any, startAfter: boolean) => void;
}) {
  const steps = ["General", "OS", "System", "Hard Disk", "CPU", "Memory", "Network", "Confirm"];
  const [step, setStep] = useState(0);
  const nextId = Math.max(100, ...guests.map((g) => g.vmid), 99) + 1;
  const [f, setF] = useState({
    vmid: nextId, name: "", iso: ISO_IMAGES[0], osType: "Linux 6.x - 2.6 Kernel",
    machine: "i440fx", bios: "SeaBIOS", scsi: "VirtIO SCSI single", agent: true,
    disk: 8, cache: "Default (No cache)", discard: false,
    sockets: 1, cores: 2, cpuType: "kvm64 (x86_64-v1)",
    mem: 2048, ballooning: true,
    bridge: "vmbr0", vlan: "", model: "VirtIO (paravirtualized)", firewall: true,
    startAfter: false,
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const err =
    (step === 0 && (!f.vmid || f.vmid < 100 ? "VMID должен быть ≥ 100" : guests.some((g) => g.vmid === f.vmid) ? `VMID ${f.vmid} уже существует` : ""))
    || (step === 0 && f.name && !/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(f.name) ? "некорректное имя (DNS-совместимое)" : "")
    || (step === 3 && (f.disk < 1 ? "диск ≥ 1 GiB" : f.disk > storageTotal ? `недостаточно места в local-lvm (свободно ${storageTotal} GiB)` : ""))
    || (step === 5 && (f.mem < 16 ? "минимум 16 MiB" : f.mem > totalRamMiB ? `больше ОЗУ узла (${(totalRamMiB / 1024).toFixed(1)} GiB)` : f.startAfter && f.mem > freeRamMiB ? `автозапуск не удастся: свободно ОЗУ ~${freeRamMiB} MB — уменьшите память или остановите других гостей` : ""));
  return (
    <Modal wide title="Create: Virtual Machine" onClose={onCancel} bodyNoPad>
      <div className="pvex-wiz">
        <div className="pvex-wiz-steps">
          {steps.map((s, i) => (
            <div key={s} className={`pvex-wiz-step ${i === step ? "cur" : i < step ? "done" : ""}`} onClick={() => setStep(i)} style={{ cursor: "pointer" }}>
              <span className="n">{i < step ? "✓" : i + 1}</span>{s}
            </div>
          ))}
        </div>
        <div className="pvex-wiz-body">
          <h3>{steps[step]}</h3>
          {step === 0 && (
            <div className="pvex-form">
              <label>Node</label><input className="pvex-inp" disabled value="local node (единственный в лаборатории)" />
              <label>VM ID<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} type="number" value={f.vmid} onChange={(e) => set({ vmid: parseInt(e.target.value, 10) || 100 })} />
              <label>Name</label><input className="pvex-inp" placeholder="web-server" value={f.name} onChange={(e) => set({ name: e.target.value })} />
              <label>Resource Pool</label><input className="pvex-inp" disabled value="—" />
            </div>
          )}
          {step === 1 && (
            <div className="pvex-form">
              <label>Storage</label><input className="pvex-inp" disabled value="local" />
              <label>ISO image</label>
              <select className="pvex-sel" value={f.iso} onChange={(e) => set({ iso: e.target.value })}>
                {ISO_IMAGES.map((i) => <option key={i}>{i}</option>)}
                <option value="none">Do not use any media</option>
              </select>
              <label>Guest OS type</label>
              <select className="pvex-sel" value={f.osType} onChange={(e) => set({ osType: e.target.value })}>
                <option>Linux 6.x - 2.6 Kernel</option>
                <option>Linux 5.x/4.x/3.x</option>
                <option>Microsoft Windows 11/2022</option>
                <option>Other</option>
              </select>
              <label>Version</label><input className="pvex-inp" disabled value={f.iso === "none" ? "—" : f.iso.includes("Win") ? "11/2022" : "6.x"} />
            </div>
          )}
          {step === 2 && (
            <div className="pvex-form">
              <label>Graphic card</label><input className="pvex-inp" disabled value="Default" />
              <label>Machine</label>
              <select className="pvex-sel" value={f.machine} onChange={(e) => set({ machine: e.target.value })}><option>i440fx</option><option>q35</option></select>
              <label>BIOS</label>
              <select className="pvex-sel" value={f.bios} onChange={(e) => set({ bios: e.target.value })}><option>SeaBIOS</option><option>OVMF (UEFI)</option></select>
              <label>SCSI Controller</label>
              <select className="pvex-sel" value={f.scsi} onChange={(e) => set({ scsi: e.target.value })}><option>VirtIO SCSI single</option><option>VirtIO SCSI</option><option>LSI 53C895A</option></select>
              <label>Qemu Agent</label><span><input type="checkbox" checked={f.agent} onChange={(e) => set({ agent: e.target.checked })} /> Enable</span>
            </div>
          )}
          {step === 3 && (
            <div className="pvex-form">
              <label>Bus/Device</label><input className="pvex-inp" disabled value="SCSI 0" />
              <label>Storage</label><input className="pvex-inp" disabled value="local-lvm" />
              <label>Disk size (GiB)<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} type="number" value={f.disk} onChange={(e) => set({ disk: parseInt(e.target.value, 10) || 8 })} />
              <label>Cache</label>
              <select className="pvex-sel" value={f.cache} onChange={(e) => set({ cache: e.target.value })}><option>Default (No cache)</option><option>Write back</option><option>Write through</option></select>
              <label>Discard</label><span><input type="checkbox" checked={f.discard} onChange={(e) => set({ discard: e.target.checked })} /> TRIM</span>
              <label>Free</label><span className="pvex-hint">{storageTotal} GiB свободно в local-lvm</span>
            </div>
          )}
          {step === 4 && (
            <div className="pvex-form">
              <label>Sockets</label><input className="pvex-inp" type="number" min={1} max={2} value={f.sockets} onChange={(e) => set({ sockets: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
              <label>Cores<span className="pvex-req">*</span></label><input className="pvex-inp" type="number" min={1} max={64} value={f.cores} onChange={(e) => set({ cores: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
              <label>Type</label>
              <select className="pvex-sel" value={f.cpuType} onChange={(e) => set({ cpuType: e.target.value })}>
                <option>kvm64 (x86_64-v1)</option><option>x86-64-v2-AES</option><option>host</option>
              </select>
            </div>
          )}
          {step === 5 && (
            <div className="pvex-form">
              <label>Memory (MiB)<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} type="number" step={256} value={f.mem} onChange={(e) => set({ mem: parseInt(e.target.value, 10) || 2048 })} />
              <label>Ballooning</label><span><input type="checkbox" checked={f.ballooning} onChange={(e) => set({ ballooning: e.target.checked })} /> Minimum: {f.mem} MiB</span>
            </div>
          )}
          {step === 6 && (
            <div className="pvex-form">
              <label>Bridge</label>
              <select className="pvex-sel" value={f.bridge} onChange={(e) => set({ bridge: e.target.value })}>
                {bridges.map((b) => <option key={b}>{b}</option>)}
              </select>
              <label>VLAN Tag</label>
              <select className="pvex-sel" value={f.vlan === "" ? "" : String(f.vlan)} onChange={(e) => set({ vlan: e.target.value })}>
                <option value="">No VLAN</option>
                {[1, 10, 20, 30, 100, 200].map((v) => <option key={v} value={String(v)}>{v}</option>)}
              </select>
              <label>Model</label>
              <select className="pvex-sel" value={f.model} onChange={(e) => set({ model: e.target.value })}>
                <option>VirtIO (paravirtualized)</option><option>Intel E1000</option><option>Realtek RTL8139</option>
              </select>
              <label>MAC address</label><input className="pvex-inp" disabled value="auto" />
              <label>Firewall</label><span><input type="checkbox" checked={f.firewall} onChange={(e) => set({ firewall: e.target.checked })} /> enable</span>
            </div>
          )}
          {step === 7 && (
            <>
              <table className="pvex-confirm-tbl">
                <tbody>
                  <tr><td>Node</td><td className="mono">local node</td></tr>
                  <tr><td>VM ID</td><td className="mono">{f.vmid}</td></tr>
                  <tr><td>Name</td><td className="mono">{f.name || `vm${f.vmid}`}</td></tr>
                  <tr><td>ISO image</td><td className="mono">{f.iso === "none" ? "—" : `local:iso/${f.iso}`}</td></tr>
                  <tr><td>Guest OS</td><td>{f.osType}</td></tr>
                  <tr><td>Machine / BIOS</td><td>{f.machine} · {f.bios}</td></tr>
                  <tr><td>Hard Disk</td><td className="mono">scsi0: local-lvm:vm-{f.vmid}-disk-0,size={f.disk}G ({f.cache})</td></tr>
                  <tr><td>CPU</td><td>{f.sockets} socket(s), {f.cores} cores — {f.cpuType}</td></tr>
                  <tr><td>Memory</td><td className="mono">{f.mem} MiB{f.ballooning ? " + ballooning" : ""}</td></tr>
                  <tr><td>Network</td><td className="mono">net0: {f.model.startsWith("VirtIO") ? "virtio" : "e1000"},bridge={f.bridge}{f.vlan ? `,tag=${f.vlan}` : ""},firewall={f.firewall ? 1 : 0}</td></tr>
                </tbody>
              </table>
              <div style={{ marginTop: 12 }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={f.startAfter} onChange={(e) => set({ startAfter: e.target.checked })} />
                  <span className="pvex-b">Start after created</span>
                </label>
              </div>
            </>
          )}
          {err && <div className="pvex-login-err" style={{ marginTop: 12 }}>{err}</div>}
        </div>
      </div>
      <div className="pvex-wizard-foot">
        <div className="grp">
          <button className="pvex-btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
          {step < steps.length - 1 && <button className="pvex-btn pri" disabled={!!err} onClick={() => setStep(step + 1)}>Next</button>}
        </div>
        <div className="grp">
          {step === steps.length - 1
            ? <button className="pvex-btn pri" disabled={!!err} onClick={() => {
                const os = f.iso === "none" ? { distro: "Debian 12", osKind: "linux" as const } : osOfIsoLocal(f.iso);
                onDone({
                  vmid: f.vmid, kind: "vm", name: (f.name || `vm${f.vmid}`).replace(/\s+/g, "-").toLowerCase(),
                  osKind: os.osKind, distro: os.distro, cores: f.cores, ramMiB: f.mem, diskGiB: f.disk,
                  bridge: f.bridge, vlan: f.vlan ? (parseInt(String(f.vlan), 10) || 1) : 1, state: "stopped",
                }, f.startAfter);
              }}>Finish</button>
            : null}
          <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}
const osOfIsoLocal = (iso: string): { distro: string; osKind: "linux" | "windows" } =>
  iso.includes("Win") ? { distro: "Windows 11", osKind: "windows" } : iso.includes("ubuntu") ? { distro: "Ubuntu 24.04", osKind: "linux" } : { distro: "Debian 12", osKind: "linux" };

/* ================================================================
   Мастер создания CT (General → Template → Disks → CPU → Memory → Network → Confirm)
   ================================================================ */

function CreateCtWizard({ guests, bridges, storageTotal, onCancel, onDone }: {
  guests: GuestRow[]; bridges: string[]; storageTotal: number;
  onCancel: () => void; onDone: (g: any, startAfter: boolean, net: { ip?: string; prefix?: number; gw?: string }) => void;
}) {
  const steps = ["General", "Template", "Disks", "CPU", "Memory", "Network", "Confirm"];
  const [step, setStep] = useState(0);
  const nextId = Math.max(200, ...guests.map((g) => g.vmid), 199) + 1;
  const [f, setF] = useState({
    vmid: nextId, hostname: "", password: "", unprivileged: true, nesting: false,
    tpl: CT_TEMPLATES[0],
    disk: 8,
    cores: 1, cpulimit: 0,
    mem: 512, swap: 512,
    bridge: "vmbr0", vlan: "", ipMode: "dhcp", ip: "", cidr: "", gw: "",
    startAfter: true,
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const ipValid = f.ipMode !== "static" || /^\d+\.\d+\.\d+\.\d+$/.test(f.ip);
  const err =
    (step === 0 && (f.vmid < 100 ? "CT ID ≥ 100" : guests.some((g) => g.vmid === f.vmid) ? `ID ${f.vmid} уже существует` : !f.hostname ? "Hostname обязателен" : !/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(f.hostname) ? "некорректный hostname" : ""))
    || (step === 2 && (f.disk < 1 ? "диск ≥ 1 GiB" : f.disk > storageTotal ? `недостаточно места (свободно ${storageTotal} GiB)` : ""))
    || (step === 5 && (!ipValid ? "IPv4 в формате CIDR, например 192.168.10.10/24" : ""));
  const distro = distroOfTemplate(f.tpl);
  const osKind = "linux" as const;
  return (
    <Modal wide title="Create: LXC Container" onClose={onCancel} bodyNoPad>
      <div className="pvex-wiz">
        <div className="pvex-wiz-steps">
          {steps.map((s, i) => (
            <div key={s} className={`pvex-wiz-step ${i === step ? "cur" : i < step ? "done" : ""}`} onClick={() => setStep(i)} style={{ cursor: "pointer" }}>
              <span className="n">{i < step ? "✓" : i + 1}</span>{s}
            </div>
          ))}
        </div>
        <div className="pvex-wiz-body">
          <h3>{steps[step]}</h3>
          {step === 0 && (
            <div className="pvex-form">
              <label>Node</label><input className="pvex-inp" disabled value="local node" />
              <label>CT ID<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} type="number" value={f.vmid} onChange={(e) => set({ vmid: parseInt(e.target.value, 10) || 200 })} />
              <label>Hostname<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} placeholder="dns01" value={f.hostname} onChange={(e) => set({ hostname: e.target.value })} />
              <label>Password</label><input className="pvex-inp" type="password" placeholder="root-пароль контейнера" value={f.password} onChange={(e) => set({ password: e.target.value })} />
              <label>Unprivileged</label><span><input type="checkbox" checked={f.unprivileged} onChange={(e) => set({ unprivileged: e.target.checked })} /> unprivileged container (по умолчанию)</span>
              <label>Nesting</label><span><input type="checkbox" checked={f.nesting} onChange={(e) => set({ nesting: e.target.checked })} /> enable nesting (systemd/docker внутри)</span>
            </div>
          )}
          {step === 1 && (
            <div className="pvex-form">
              <label>Storage</label><input className="pvex-inp" disabled value="local" />
              <label>Template</label>
              <select className="pvex-sel" value={f.tpl} onChange={(e) => set({ tpl: e.target.value })}>
                {CT_TEMPLATES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
          )}
          {step === 2 && (
            <div className="pvex-form">
              <label>Storage</label><input className="pvex-inp" disabled value="local-lvm (rootfs)" />
              <label>Root Disk (GiB)<span className="pvex-req">*</span></label><input className={`pvex-inp ${err ? "err" : ""}`} type="number" value={f.disk} onChange={(e) => set({ disk: parseInt(e.target.value, 10) || 8 })} />
              <label>Free</label><span className="pvex-hint">{storageTotal} GiB в local-lvm</span>
            </div>
          )}
          {step === 3 && (
            <div className="pvex-form">
              <label>Cores</label><input className="pvex-inp" type="number" min={1} value={f.cores} onChange={(e) => set({ cores: Math.max(1, parseInt(e.target.value, 10) || 1) })} />
              <label>CPU limit</label><input className="pvex-inp" type="number" min={0} value={f.cpulimit} onChange={(e) => set({ cpulimit: Math.max(0, parseInt(e.target.value, 10) || 0) })} />
              <span className="pvex-hint">0 — без ограничения (как в pct create --cpulimit)</span>
            </div>
          )}
          {step === 4 && (
            <div className="pvex-form">
              <label>Memory (MiB)</label><input className="pvex-inp" type="number" step={64} value={f.mem} onChange={(e) => set({ mem: parseInt(e.target.value, 10) || 512 })} />
              <label>Swap (MiB)</label><input className="pvex-inp" type="number" step={64} value={f.swap} onChange={(e) => set({ swap: parseInt(e.target.value, 10) || 512 })} />
            </div>
          )}
          {step === 5 && (
            <div className="pvex-form">
              <label>Name</label><input className="pvex-inp" disabled value="eth0" />
              <label>Bridge</label>
              <select className="pvex-sel" value={f.bridge} onChange={(e) => set({ bridge: e.target.value })}>
                {bridges.map((b) => <option key={b}>{b}</option>)}
              </select>
              <label>VLAN Tag</label>
              <select className="pvex-sel" value={f.vlan === "" ? "" : String(f.vlan)} onChange={(e) => set({ vlan: e.target.value })}>
                <option value="">No VLAN</option>
                {[1, 10, 20, 30, 100, 200].map((v) => <option key={v} value={String(v)}>{v}</option>)}
              </select>
              <label>IPv4</label>
              <select className="pvex-sel" value={f.ipMode} onChange={(e) => set({ ipMode: e.target.value })}>
                <option value="dhcp">DHCP</option><option value="static">Static</option><option value="none">None</option>
              </select>
              {f.ipMode === "static" && (
                <>
                  <label>IPv4/CIDR</label><input className={`pvex-inp ${err ? "err" : ""}`} placeholder="192.168.10.10/24" value={f.ip} onChange={(e) => set({ ip: e.target.value })} />
                  <label>Gateway</label><input className="pvex-inp" placeholder="192.168.10.1" value={f.gw} onChange={(e) => set({ gw: e.target.value })} />
                </>
              )}
              <label>IPv6</label><input className="pvex-inp" disabled value="SLAAC" />
            </div>
          )}
          {step === 6 && (
            <>
              <table className="pvex-confirm-tbl">
                <tbody>
                  <tr><td>CT ID</td><td className="mono">{f.vmid}</td></tr>
                  <tr><td>Hostname</td><td className="mono">{f.hostname}</td></tr>
                  <tr><td>Template</td><td className="mono">local:{f.tpl}</td></tr>
                  <tr><td>Root Disk</td><td className="mono">rootfs: local-lvm:vm-{f.vmid}-disk-0,size={f.disk}G</td></tr>
                  <tr><td>Cores / limit</td><td>{f.cores} / {f.cpulimit || "∞"}</td></tr>
                  <tr><td>Memory / Swap</td><td className="mono">{f.mem} / {f.swap} MiB</td></tr>
                  <tr><td>Network</td><td className="mono">net0: name=eth0,bridge={f.bridge}{f.vlan ? `,tag=${f.vlan}` : ""},ip={f.ipMode === "static" ? `${f.ip}` : f.ipMode}</td></tr>
                  <tr><td>Unprivileged</td><td>{f.unprivileged ? "Yes" : "No"}</td></tr>
                </tbody>
              </table>
              <div style={{ marginTop: 12 }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={f.startAfter} onChange={(e) => set({ startAfter: e.target.checked })} />
                  <span className="pvex-b">Start after created</span>
                </label>
              </div>
            </>
          )}
          {err && <div className="pvex-login-err" style={{ marginTop: 12 }}>{err}</div>}
        </div>
      </div>
      <div className="pvex-wizard-foot">
        <div className="grp">
          <button className="pvex-btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
          {step < steps.length - 1 && <button className="pvex-btn pri" disabled={!!err} onClick={() => setStep(step + 1)}>Next</button>}
        </div>
        <div className="grp">
          {step === steps.length - 1
            ? <button className="pvex-btn pri" disabled={!!err} onClick={() => {
                onDone({
                  vmid: f.vmid, kind: "ct", name: f.hostname.toLowerCase(), osKind, distro,
                  cores: f.cores, ramMiB: f.mem, diskGiB: f.disk,
                  bridge: f.bridge, vlan: f.vlan ? (parseInt(String(f.vlan), 10) || 1) : 1, state: "stopped",
                }, f.startAfter, {
                  ip: f.ipMode === "static" ? f.ip : undefined,
                  prefix: f.ipMode === "static" ? (parseInt(f.ip.split("/")[1] ?? "24", 10) || 24) : undefined,
                  gw: f.gw,
                });
              }}>Finish</button>
            : null}
          <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </Modal>
  );
}

/* ================================================================
   Диалоги редактирования
   ================================================================ */

function SnapshotDlg({ kind, hasRam, onCancel, onOk }: {
  kind: "vm" | "ct"; hasRam: boolean; onCancel: () => void; onOk: (name: string, ram: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [ram, setRam] = useState(hasRam);
  return (
    <Modal title="Take Snapshot" onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" disabled={!name.trim()} onClick={() => onOk(name.trim().replace(/[^a-zA-Z0-9_-]/g, "_"), ram && hasRam)}>Take Snapshot</button>
      </>}>
      <div className="pvex-form">
        <label>Name<span className="pvex-req">*</span></label><input className="pvex-inp" autoFocus placeholder="pre-upgrade" value={name} onChange={(e) => setName(e.target.value)} />
        <label>Description</label><textarea className="pvex-inp pvex-note-input" style={{ height: 64 }} value={desc} onChange={(e) => setDesc(e.target.value)} />
        {kind === "vm" && (
          <>
            <label>Include RAM</label>
            <span><input type="checkbox" checked={ram && hasRam} disabled={!hasRam} onChange={(e) => setRam(e.target.checked)} /> {hasRam ? "сохранить состояние памяти ВМ" : "ВМ должна быть запущена"}</span>
          </>
        )}
        {kind === "ct" && <><label /><span className="pvex-hint">для CT снимок создаётся с остановленным контейнером</span></>}
      </div>
    </Modal>
  );
}

function BackupDlg({ kind, vmid, storage, mode, onCancel, onOk }: {
  kind: "vm" | "ct"; vmid: number; storage: string; mode: string; onCancel: () => void; onOk: (mode: string) => void;
}) {
  const [m, setM] = useState(mode);
  const [comp, setComp] = useState("ZSTD (fast and good)");
  return (
    <Modal title={`Backup — ${kind === "vm" ? "VM" : "CT"} ${vmid}`} onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" onClick={() => onOk(m)}>Backup</button>
      </>}>
      <div className="pvex-form">
        <label>Storage</label><input className="pvex-inp" disabled value={storage} />
        <label>Mode</label>
        <select className="pvex-sel" value={m} onChange={(e) => setM(e.target.value)}>
          <option value="snapshot">Snapshot</option>
          <option value="suspend">Suspend</option>
          <option value="stop">Stop</option>
        </select>
        <label>Compression</label>
        <select className="pvex-sel" value={comp} onChange={(e) => setComp(e.target.value)}>
          <option>ZSTD (fast and good)</option><option>LZO (fast)</option><option>GZIP (good)</option><option>None</option>
        </select>
        <label>Notes</label><input className="pvex-inp" placeholder="manual backup" />
      </div>
    </Modal>
  );
}

function NetDlg({ guest, bridges, onCancel, onOk }: {
  guest?: GuestRow; bridges: string[]; onCancel: () => void; onOk: (patch: any) => void;
}) {
  const [bridge, setBridge] = useState(guest?.bridge || "vmbr0");
  const [vlan, setVlan] = useState(String(guest?.vlan && guest.vlan > 1 ? guest.vlan : ""));
  const [ipMode, setIpMode] = useState(guest?.ipCfg?.ip ? "static" : "dhcp");
  const [ip, setIp] = useState(guest?.ipCfg?.ip || "");
  const [cidr, setCidr] = useState(String(guest?.ipCfg?.prefix ?? 24));
  const [gw, setGw] = useState(guest?.ipCfg?.gateway || "");
  const err = ipMode === "static" && ip && !/^\d+\.\d+\.\d+\.\d+$/.test(ip) ? "IPv4 некорректен" : "";
  return (
    <Modal title="Edit: Network Device (net0)" onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" disabled={!!err} onClick={() => onOk({
          bridge, vlan: vlan ? parseInt(vlan, 10) : 1,
          ...(guest?.kind === "ct" ? { ipCfg: ipMode === "static" && ip ? { ip, prefix: parseInt(cidr, 10) || 24, gateway: gw || undefined } : { gateway: gw || undefined } } : {}),
        })}>OK</button>
      </>}>
      <div className="pvex-form">
        <label>Bridge</label>
        <select className="pvex-sel" value={bridge} onChange={(e) => setBridge(e.target.value)}>
          {bridges.map((b) => <option key={b}>{b}</option>)}
        </select>
        <label>VLAN Tag</label>
        <select className="pvex-sel" value={vlan} onChange={(e) => setVlan(e.target.value)}>
          <option value="">No VLAN</option>
          {[1, 10, 20, 30, 100, 200].map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        {guest?.kind === "ct" ? (
          <>
            <label>IPv4</label>
            <select className="pvex-sel" value={ipMode} onChange={(e) => setIpMode(e.target.value)}>
              <option value="dhcp">DHCP</option><option value="static">Static</option>
            </select>
            {ipMode === "static" && (
              <>
                <label>IPv4/CIDR</label><input className={`pvex-inp ${err ? "err" : ""}`} placeholder="192.168.10.10/24" value={ip} onChange={(e) => setIp(e.target.value)} />
                <label>Gateway</label><input className="pvex-inp" value={gw} onChange={(e) => setGw(e.target.value)} />
              </>
            )}
          </>
        ) : (
          <><label>Model</label><input className="pvex-inp" disabled value="VirtIO (paravirtualized)" /></>
        )}
      </div>
      {err && <div className="pvex-login-err" style={{ marginTop: 10 }}>{err}</div>}
    </Modal>
  );
}

function IsoDlg({ current, onCancel, onOk }: { current: string; onCancel: () => void; onOk: (iso: string) => void }) {
  const [iso, setIso] = useState(current);
  return (
    <Modal title="Edit: CD/DVD Drive (ide2)" onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" onClick={() => onOk(iso)}>OK</button>
      </>}>
      <div className="pvex-form">
        <label>Storage</label><input className="pvex-inp" disabled value="local" />
        <label>ISO image</label>
        <select className="pvex-sel" value={iso} onChange={(e) => setIso(e.target.value)}>
          {ISO_IMAGES.map((i) => <option key={i}>{i}</option>)}
          <option value="none">Do not use any media</option>
        </select>
      </div>
    </Modal>
  );
}

function BridgeDlg({ ip, prefix, gw, dns, onCancel, onOk }: {
  ip: string; prefix: number; gw: string; dns: string; onCancel: () => void; onOk: (m: { ip?: string; prefix?: number; gateway?: string; dns?: string[] }) => void;
}) {
  const [ipS, setIpS] = useState(ip);
  const [pref, setPref] = useState(String(prefix));
  const [gwS, setGwS] = useState(gw);
  const [dnsS, setDnsS] = useState(dns);
  const err = ipS && !/^\d+\.\d+\.\d+\.\d+$/.test(ipS) ? "IPv4 некорректен" : "";
  return (
    <Modal title="Edit: Linux Bridge — vmbr0" onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" disabled={!!err} onClick={() => onOk({
          ip: ipS || undefined, prefix: ipS ? (parseInt(pref, 10) || 24) : undefined,
          gateway: gwS || undefined,
          dns: dnsS.trim() ? dnsS.trim().split(/\s+/).slice(0, 3) : undefined,
        })}>OK</button>
      </>}>
      <div className="pvex-form">
        <label>Bridge name</label><input className="pvex-inp" disabled value="vmbr0" />
        <label>Ports</label><input className="pvex-inp" disabled value="eno1 eno2" />
        <label>VLAN aware</label><input type="checkbox" defaultChecked disabled />
        <label>IPv4/CIDR</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input className={`pvex-inp ${err ? "err" : ""}`} placeholder="192.168.10.5" value={ipS} onChange={(e) => setIpS(e.target.value)} />
          <select className="pvex-sel" style={{ width: 90 }} value={pref} onChange={(e) => setPref(e.target.value)}>
            {[8, 16, 24, 25, 27, 28, 30].map((p) => <option key={p} value={p}>/{p}</option>)}
          </select>
        </div>
        <label>Gateway</label><input className="pvex-inp" placeholder="192.168.10.1" value={gwS} onChange={(e) => setGwS(e.target.value)} />
        <label>DNS servers</label><input className="pvex-inp" placeholder="8.8.8.8 1.1.1.1" value={dnsS} onChange={(e) => setDnsS(e.target.value)} />
      </div>
      {err && <div className="pvex-login-err" style={{ marginTop: 10 }}>{err}</div>}
      <div className="pvex-hint" style={{ marginTop: 8 }}>Аналог /etc/network/interfaces: ifreload применит адрес немедленно. Если смените mgmt-IP — переподключитесь в браузере по новому адресу.</div>
    </Modal>
  );
}

function DnsDlg({ dns, onCancel, onOk }: { dns: string[]; onCancel: () => void; onOk: (list: string[]) => void }) {
  const [s1, setS1] = useState(dns[0] || "");
  const [s2, setS2] = useState(dns[1] || "");
  const [s3, setS3] = useState(dns[2] || "");
  return (
    <Modal title="Edit: DNS" onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" onClick={() => onOk([s1, s2, s3].filter(Boolean))}>OK</button>
      </>}>
      <div className="pvex-form">
        <label>DNS server 1</label><input className="pvex-inp" placeholder="8.8.8.8" value={s1} onChange={(e) => setS1(e.target.value)} />
        <label>DNS server 2</label><input className="pvex-inp" value={s2} onChange={(e) => setS2(e.target.value)} />
        <label>DNS server 3</label><input className="pvex-inp" value={s3} onChange={(e) => setS3(e.target.value)} />
      </div>
    </Modal>
  );
}

function NumDlg({ title, label, value, min, max, step, onCancel, onOk }: {
  title: string; label: string; value: number; min: number; max: number; step: number; onCancel: () => void; onOk: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  const err = v < min ? `минимум ${min}` : v > max ? `максимум ${max}` : "";
  return (
    <Modal title={title} onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" disabled={!!err} onClick={() => onOk(v)}>OK</button>
      </>}>
      <div className="pvex-form">
        <label>{label}<span className="pvex-req">*</span></label>
        <input className={`pvex-inp ${err ? "err" : ""}`} type="number" step={step} value={v} autoFocus onChange={(e) => setV(parseInt(e.target.value, 10) || 0)} />
        <label /><span className="pvex-hint">допустимо: {min} … {max}</span>
      </div>
      {err && <div className="pvex-login-err" style={{ marginTop: 10 }}>{err}</div>}
    </Modal>
  );
}

function CloneDlg({ vmid, kind, name, newId, running, onCancel, onOk }: {
  vmid: number; kind: "vm" | "ct"; name: string; newId: number; running: boolean;
  onCancel: () => void; onOk: (mode: string, name: string, targetId: number) => void;
}) {
  const [mode, setMode] = useState("full");
  const [nname, setNname] = useState(`${name}-clone`);
  const [targetId, setTargetId] = useState(newId);
  return (
    <Modal title={`Clone — ${kind === "vm" ? "VM" : "CT"} ${vmid}`} onClose={onCancel} footer={
      <>
        <button className="pvex-btn" onClick={onCancel}>Cancel</button>
        <button className="pvex-btn pri" disabled={running} onClick={() => onOk(mode, nname, targetId)}>Clone</button>
      </>}>
      {running && <div className="pvex-login-err" style={{ marginBottom: 10 }}>Остановите гостя перед клонированием (qm clone требует stopped для full).</div>}
      <div className="pvex-form">
        <label>Mode</label>
        <select className="pvex-sel" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="full">Full Copy</option><option value="linked">Linked Clone (нужен template)</option>
        </select>
        <label>Name</label><input className="pvex-inp" value={nname} onChange={(e) => setNname(e.target.value)} />
        <label>VM ID</label><input className="pvex-inp" type="number" value={targetId} onChange={(e) => setTargetId(parseInt(e.target.value, 10) || newId)} />
        <label>Target Storage</label><input className="pvex-inp" disabled value="local-lvm" />
      </div>
    </Modal>
  );
}
