/* SA Labs — Proxmox VE (полноценный гипервизор):
   • VLAN-aware бридж vmbr0 (наследует коммутацию L2 и STP от SwitchL3);
   • mgmt-интерфейс vmbr0 (IP управления, web-UI и SSH);
   • ВМ (qm) и LXC-контейнеры (pct) — полноценные узлы сети внутри движка;
   • CLI: qm/pct/pvesm/pveversion + Linux-набор + консоль гостя.
   Гости создаются движком (engine.addGuest) и живут отдельными узлами. */
import { NodeCfg, GuestCfg, isValidIp, guestNodeId, networkOf } from "../core";
import { Port, mkPort } from "./base";
import { SwitchL3 } from "./switch3";

export class Proxmox extends SwitchL3 {
  remoteCli: { deviceId: string; kind: "console" | "qm" } | null = null;

  applyLabConfig(cfg: NodeCfg): void {
    // аппаратные порты из спецификации
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) this.ports.set(hw.name, mkPort(hw));
    }
    // физические порты — члены VLAN-aware бриджа: trunk со всеми VLAN
    for (const p of this.portList()) {
      if (p.name.startsWith("eno")) {
        p.mode = "trunk";
        p.trunkAllowed = "all";
        p.adminUp = true;
        p.stpRole = "designated";
        p.stpState = "disabled";
      }
    }
    cfg.vlans = cfg.vlans || [{ id: 1, name: "default" }];
    if (!cfg.vlans.some((v) => v.id === 1)) cfg.vlans.unshift({ id: 1, name: "default" });
    // vlan-теги гостей добавляются в таблицу VLAN
    for (const g of cfg.guests || []) {
      if (g.vlan > 1 && !cfg.vlans.some((v) => v.id === g.vlan)) {
        cfg.vlans.push({ id: g.vlan, name: `tag${g.vlan}` });
      }
    }
    // tap-порты гостей
    for (const g of cfg.guests || []) this.ensureTap(g);
    // mgmt на vmbr0
    const mgmt = cfg.mgmt || {};
    const vmbr = this.ensureSviLike("vmbr0");
    (vmbr as any).ip = mgmt.ip || undefined;
    (vmbr as any).prefix = mgmt.ip ? (mgmt.prefix ?? 24) : undefined;
    (vmbr as any).gateway = mgmt.gateway || undefined;
    vmbr.adminUp = true;
    this.cfg.dnsServers = mgmt.dns || this.cfg.dnsServers || [];
    this.recomputeConnected();
    this.cli.mode = "sh";
  }

  /** виртуальный интерфейс бриджа (SVI-подобный) */
  private ensureSviLike(name: string): Port {
    let p = this.ports.get(name);
    if (!p) {
      p = mkPort({ name, connector: "virtual", maxMbps: 10000, kind: "eth" });
      p.adminUp = true;
      p.stpRole = "disabled";
      p.stpState = "disabled";
      p.mac = this.deriveSviMac(1);
      this.ports.set(name, p);
      this.recalcOper();
    }
    return p;
  }

  /** tap-порт ВМ/CT: access в VLAN гостя, adminUp = состояние гостя */
  ensureTap(g: GuestCfg): void {
    const name = `tap${g.vmid}i0`;
    let p = this.ports.get(name);
    if (!p) {
      p = mkPort({ name, connector: "virtual", maxMbps: 10000, kind: "eth" });
      this.ports.set(name, p);
    }
    p.mode = "access";
    p.vlan = g.vlan > 1 ? g.vlan : 1;
    p.adminUp = g.state === "running";
    p.description = `${g.kind === "vm" ? "VM" : "CT"} ${g.vmid} (${g.name})`;
    this.recalcOper();
  }

  removeTap(vmid: number): void {
    this.ports.delete(`tap${vmid}i0`);
    this.recalcOper();
  }

  linkMsg(p: Port, up: boolean): string | null {
    if (p.name.startsWith("tap")) {
      const g = (this.cfg.guests || []).find((x) => x.vmid === parseInt(p.name.slice(3), 10));
      return up ? `${p.name}: интерфейс гостя ${g?.name || ""} подключён к бриджу` : `${p.name}: гость остановлен`;
    }
    return `${p.name}: link ${up ? "up" : "down"}`;
  }

  /* ---------------- CLI ---------------- */

  cliPrompt(): string {
    if (this.remoteCli) {
      const pr = this.ctx.devicePrompt(this.remoteCli.deviceId);
      if (pr) return pr;
      return "guest# ";
    }
    return `root@${this.cfg.hostname}:~# `;
  }

  cliExec(line: string): string[] {
    if (!this.powered) return ["(питание отключено)"];

    // консоль гостя (qm console / pct enter)
    if (this.remoteCli) {
      const t = line.trim();
      // Ctrl+O / exit — вернуться в хост
      if (t === "exit" || t === "+++" || t === "\\x1d") {
        const id = this.remoteCli.deviceId;
        this.remoteCli = null;
        return ["", `(выход из консоли ${this.ctx.deviceHostname(id) || id})`, this.cliPrompt()];
      }
      const out = this.ctx.deviceExec(this.remoteCli.deviceId, line) || [];
      return [...out, this.cliPrompt()];
    }

    const argv = line.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    if (!argv.length) return out;
    const c = argv[0].toLowerCase();

    if (c === "clear") { out.push("%%CLEAR%%"); return out; }
    if (c === "help") return this.cmdHelp();
    if (c === "pveversion") return ["pve-manager/8.2.4 (running kernel: 6.8.12-1-pve)"];
    if (c === "uname") return ["Linux " + this.cfg.hostname + " 6.8.12-1-pve #1 SMP PREEMPT_DYNAMIC PVE x86_64 GNU/Linux"];
    if (c === "qm") return this.cmdQm(argv);
    if (c === "pct") return this.cmdPct(argv);
    if (c === "pvesm") return this.cmdPvesm(argv);
    if (c === "pvecm") return ["Cluster information", "-------------------", "Name: (не настроен)", "Nodes: 1 (локальный узел без кластера)"];
    if (c === "systemctl") return this.cmdSystemctl(argv);
    if (c === "hostname") { if (argv[1]) { this.cfg.hostname = argv[1]; return [""]; } return [this.cfg.hostname]; }
    if (c === "poweroff" || c === "shutdown") { this.ctx.setPower(this.id, false); return ["Система уходит в shutdown…"]; }
    if (c === "reboot") { this.ctx.setPower(this.id, true); return ["Перезагрузка узла…"]; }
    if (c === "console" || c === "screen") {
      const peer = this.ctx.deviceConsolePeer?.(this.id);
      if (!peer) { out.push("console: консольный кабель не подключён"); return out; }
      this.remoteCli = { deviceId: peer, kind: "console" };
      return [`screen /dev/ttyUSB0 — консоль ${this.ctx.deviceHostname(peer)}`, this.ctx.devicePrompt(peer) || ""];
    }
    if (c === "ping") return this.cmdPing(argv);
    if (c === "ss") return this.cmdSsPve();
    if (c === "ip") return this.cmdIp(argv);
    if (c === "cat") {
      if (argv[1] === "/etc/hosts") {
        const rows = ["127.0.0.1 localhost"];
        if ((this.ports.get("vmbr0") as any)?.ip) rows.push(`${(this.ports.get("vmbr0") as any).ip} ${this.cfg.hostname}`);
        for (const g of this.cfg.guests || []) {
          const gd = this.ctx.deviceExec(guestNodeId(this.id, g.vmid), "hostname");
          void gd;
          rows.push(`#${g.kind} ${g.vmid} ${g.name}`);
        }
        return rows;
      }
      return [`cat: ${argv[1] || ""}: No such file or directory (доступен /etc/hosts)`];
    }

    out.push(`bash: ${argv[0]}: command not found (введите help)`);
    return out;
  }

  private cmdHelp(): string[] {
    return [
      "Управление гипервизором Proxmox VE:",
      "  pveversion                   — версия PVE",
      "  qm list|config|start|stop|shutdown|destroy|create|console <vmid>",
      "  pct list|config|start|stop|destroy|create|enter <vmid>",
      "     create: qm create 100 --name web --cores 2 --memory 2048",
      "             --net0 virtio,bridge=vmbr0,tag=1 --os debian|windows",
      "  pvesm status                 — хранилища",
      "  pvecm status                 — состояние кластера",
      "  systemctl status|list-units  — службы pve (pveproxy, pvedaemon…)",
      "Linux-набор:",
      "  ip a|addr, ip link, ip route — сеть узла (mgmt на vmbr0)",
      "  ping <ip> [-c N]             — ICMP с mgmt-адреса",
      "  ss -tuln                     — слушающие порты (8006 web-UI и др.)",
      "  cat /etc/hosts, hostname, uname -a, clear",
      "  console                      — консоль устройства через USB-кабель",
      "  qm console <vmid> / pct enter — консоль ВМ/CT прямо в этом терминале",
      "  poweroff | reboot            — питание узла",
    ];
  }

  /* ---------- pve-команды ---------- */

  private guestsOf(kind: "vm" | "ct"): GuestCfg[] {
    return (this.cfg.guests || []).filter((g) => g.kind === kind).sort((a, b) => a.vmid - b.vmid);
  }

  private cmdQm(argv: string[]): string[] {
    return this.cmdGuest(argv, "vm");
  }

  private cmdPct(argv: string[]): string[] {
    return this.cmdGuest(argv, "ct");
  }

  private cmdGuest(argv: string[], kind: "vm" | "ct"): string[] {
    const out: string[] = [];
    const tool = kind === "vm" ? "qm" : "pct";
    const sub = argv[1]?.toLowerCase();
    const guests = this.guestsOf(kind);

    if (!sub || sub === "list") {
      out.push("VMID NAME                 STATUS     MEM(MB) BOOTDISK(GB) PID");
      for (const g of guests) {
        out.push(`${String(g.vmid).padEnd(5)} ${g.name.padEnd(20)} ${g.state === "running" ? "running" : "stopped"}`.padEnd(27) + `${String(g.ramMiB).padEnd(10)} ${String(g.diskGiB).padEnd(12)} ${g.state === "running" ? Math.floor(1000 + g.vmid * 7) : 0}`);
      }
      if (!guests.length) out.push(`(гостевых ${kind === "vm" ? "ВМ" : "контейнеров"} нет — ${tool} create <vmid> --name <имя>)`);
      return out;
    }

    if (sub === "create") {
      const vmid = parseInt(argv[2], 10);
      if (!(vmid >= 100 && vmid <= 999999)) { out.push(`${tool}: (400) VMID должен быть числом 100-999999`); return out; }
      if (guests.some((g) => g.vmid === vmid)) { out.push(`${tool}: (400) VMID ${vmid} уже существует`); return out; }
      const flags = argv.slice(3);
      const get = (key: string): string | undefined => {
        const i = flags.indexOf(`--${key}`);
        return i >= 0 ? flags[i + 1] : undefined;
      };
      const name = get("name") || `${kind}${vmid}`;
      const cores = Math.max(1, Math.min(16, parseInt(get("cores") || "1", 10) || 1));
      const mem = Math.max(128, Math.min(this.spec.ramMiB, parseInt(get("memory") || (kind === "vm" ? "2048" : "512"), 10) || 2048));
      const disk = Math.max(4, Math.min(this.spec.diskGiB, parseInt(get(kind === "vm" ? "disk" : "rootfs") || "8", 10) || 8));
      // net0: virtio,bridge=vmbr0,tag=N
      let bridge = "vmbr0", tag = 1;
      const net0 = get("net0");
      if (net0) {
        for (const part of net0.split(",")) {
          const [k, v] = part.split("=");
          if (k === "bridge" && v) bridge = v;
          if (k === "tag" && v) tag = Math.max(1, parseInt(v, 10) || 1);
        }
      }
      const osFlag = get("os") || "debian";
      const osKind = osFlag === "windows" ? "windows" : "linux";
      const guest: GuestCfg = {
        vmid, kind, name,
        osKind, distro: osKind === "windows" ? "Windows 11" : osFlag === "ubuntu" ? "Ubuntu 24.04" : "Debian 12",
        cores, ramMiB: mem, diskGiB: disk,
        bridge, vlan: tag || 1,
        state: "stopped",
      };
      this.ctx.guestCreate(this.id, guest);
      out.push(`${tool}: создана ${kind === "vm" ? "ВМ" : "CT"} ${vmid} (${name}), ${cores} vCPU, ${mem} MB RAM, ${disk} GB, net0 → ${bridge}${tag > 1 ? ` tag=${tag}` : ""}`);
      out.push(`Запуск: ${tool} start ${vmid}`);
      return out;
    }

    const vmid = parseInt(argv[2], 10);
    const g = guests.find((x) => x.vmid === vmid);
    if (sub === "config" || sub === "show") {
      if (!g) { out.push(`${tool}: VM ${vmid} не найдена`); return out; }
      out.push(`name: ${g.name}`);
      out.push(`cores: ${g.cores}`);
      out.push(`memory: ${g.ramMiB}`);
      out.push(`scsi0: local-lvm:vm-${g.vmid}-disk-0,size=${g.diskGiB}G`);
      out.push(`net0: ${kind === "vm" ? "virtio" : "veth"},bridge=${g.bridge},tag=${g.vlan > 1 ? g.vlan : ""}`);
      out.push(`ostype: ${g.distro}`);
      out.push(`status: ${g.state}`);
      return out;
    }
    if (!g) { out.push(`${tool}: VM ${argv[2] || ""} не найдена`); return out; }

    if (sub === "start") {
      if (g.state === "running") { out.push(`${tool}: VM ${vmid} уже запущена`); return out; }
      this.ctx.guestState(this.id, vmid, "running");
      out.push(`${tool}: задача UPDATES — VM ${vmid} запускается…`);
      out.push(`${tool}: VM ${vmid} (${g.name}) запущена`);
      return out;
    }
    if (sub === "stop" || sub === "shutdown") {
      if (g.state !== "running") { out.push(`${tool}: VM ${vmid} не запущена`); return out; }
      this.ctx.guestState(this.id, vmid, "stopped");
      out.push(`${tool}: VM ${vmid} (${g.name}) остановлена`);
      return out;
    }
    if (sub === "destroy" || sub === "delete") {
      this.ctx.guestRemove(this.id, vmid);
      out.push(`${tool}: ${kind === "vm" ? "ВМ" : "CT"} ${vmid} удалена вместе с диском`);
      return out;
    }
    if ((kind === "vm" && sub === "console") || (kind === "ct" && sub === "enter")) {
      if (g.state !== "running") { out.push(`${tool}: VM ${vmid} не запущена — консоль недоступна`); return out; }
      const gid = guestNodeId(this.id, vmid);
      if (!this.ctx.deviceHostname(gid)) { out.push(`${tool}: гостевой узел недоступен`); return out; }
      this.remoteCli = { deviceId: gid, kind: "qm" };
      out.push(kind === "vm" ? `VNC console → ${g.name} (выход: exit)` : `вход в контейнер ${g.name} (выход: exit)`);
      out.push(this.ctx.devicePrompt(gid) || "");
      return out;
    }
    out.push(`Usage: ${tool} list|create|config|start|stop|destroy${kind === "vm" ? "|console" : "|enter"} <vmid>`);
    return out;
  }

  private cmdPvesm(argv: string[]): string[] {
    const sub = argv[1];
    if (sub && sub !== "status") { return ["Usage: pvesm status"]; }
    const usedLocal = 12 + (this.cfg.guests || []).reduce((s, g) => s + g.diskGiB, 0);
    return [
      "Name             Type     Content           UIpath    Total     Used       Avail  %",
      `local            dir      vztmpl,iso,backup local     ${this.spec.diskGiB}G      ${usedLocal}G        ${this.spec.diskGiB - usedLocal}G  ${Math.round((usedLocal / this.spec.diskGiB) * 100)}%`,
      `local-lvm        lvmthin  images,rootdir    local-lvm ${this.spec.diskGiB}G      ${usedLocal}G        ${this.spec.diskGiB - usedLocal}G  ${Math.round((usedLocal / this.spec.diskGiB) * 100)}%`,
    ];
  }

  private cmdSystemctl(argv: string[]): string[] {
    const out: string[] = [];
    const units: [string, string, boolean][] = [
      ["pveproxy.service", "PVE Web UI (порт 8006)", true],
      ["pvedaemon.service", "PVE API daemon", true],
      ["pve-cluster.service", "The Proxmox VE cluster filesystem", true],
      ["pvestatd.service", "PVE status generator", true],
      ["sshd.service", "OpenSSH server daemon", true],
    ];
    const cmd = argv[1] || "list-units";
    if (cmd === "list" || cmd === "list-units") {
      out.push("UNIT                 LOAD   ACTIVE   DESCRIPTION");
      for (const [u, d, run] of units) out.push(`${u.padEnd(20)} loaded ${run ? "active  " : "inactive"} ${d}`);
      return out;
    }
    if (cmd === "status") {
      out.push(`● ${argv[2] || "pveproxy.service"} — служба Proxmox VE`);
      out.push("   Active: active (running)");
      return out;
    }
    out.push("Usage: systemctl [list-units|status <unit>] (службы PVE управляются пакетом)");
    return out;
  }

  private cmdSsPve(): string[] {
    return [
      "Netid  State  Recv-Q  Send-Q   Local Address:Port    Peer Address:Port",
      "tcp    LISTEN 0       128              0.0.0.0:8006         *:*   (pveproxy — Web UI)",
      "tcp    LISTEN 0       128              0.0.0.0:22           *:*   (sshd)",
      "tcp    LISTEN 0       128              0.0.0.0:3128         *:*   (spiceproxy)",
    ];
  }

  private cmdIp(argv: string[]): string[] {
    const out: string[] = [];
    const sub = argv[1];
    const vmbr = this.ports.get("vmbr0");
    const ip = vmbr ? (vmbr as any).ip : undefined;
    const pref = vmbr ? (vmbr as any).prefix : undefined;
    const gw = vmbr ? (vmbr as any).gateway : undefined;
    if (sub === "addr" || sub === "a" || sub === "address") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536");
      out.push("    inet 127.0.0.1/8 scope host lo");
      for (const p of this.portList()) {
        if (!p.name.startsWith("eno") && !p.name.startsWith("vmbr")) continue;
        const pip = (p as any).ip;
        out.push(`2: ${p.name}: <${p.operUp ? "UP,LOWER_UP" : "DOWN"}> mtu 1500 master vmbr0 state ${p.operUp ? "UP" : "DOWN"}`);
        if (pip) out.push(`    inet ${pip}/${(p as any).prefix} scope global ${p.name}`);
      }
      return out;
    }
    if (sub === "link" || sub === "l") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536");
      for (const p of this.portList()) {
        if (!p.name.startsWith("eno") && !p.name.startsWith("vmbr") && !p.name.startsWith("tap")) continue;
        out.push(`${p.name}: ${p.operUp ? "<UP,LOWER_UP>" : "<NO-CARRIER>"} mtu 1500 master vmbr0${p.name.startsWith("tap") ? " state UP" : ""}`);
      }
      return out;
    }
    if (sub === "route" || sub === "r") {
      if (gw) out.push(`default via ${gw} dev vmbr0`);
      if (ip && pref) out.push(`${networkOf(ip, pref)}/${pref} dev vmbr0 proto kernel scope link src ${ip}`);
      if (!out.length) out.push("(таблица пуста)");
      return out;
    }
    out.push('Usage: ip { addr | link | route }');
    return out;
  }

  private cmdPing(argv: string[]): string[] {
    const out: string[] = [];
    let dst: string | null = null;
    let count = 4;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === "-c") count = parseInt(argv[++i], 10) || 4;
      else if (!dst) dst = argv[i];
    }
    if (!dst) { out.push("ping: usage error: Destination address required"); return out; }
    if (!isValidIp(dst)) { out.push(`ping: ${dst}: Name or service not known (на узле PVE используйте IP)`); return out; }
    const vmbr = this.ports.get("vmbr0");
    if (!vmbr || !(vmbr as any).ip) {
      out.push("ping: connect: Network is unreachable (mgmt-адрес vmbr0 не назначен)");
      return out;
    }
    // общий IOS-ping от базового класса
    const ok = this.pingStart(dst, count, (s) => this.ctx.consoleOut(this.id, s, true), 1000);
    if (!ok) out.push("(предыдущий ping ещё выполняется)");
    return out;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    const CMDS = ["pveversion", "qm", "pct", "pvesm", "pvecm", "systemctl", "ip", "ping", "ss", "cat", "hostname", "uname", "console", "clear", "help", "poweroff", "reboot", "exit"];
    const tokens = line.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
    if (tokens.length <= 1) {
      const cands = CMDS.filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
      if (cands.length > 1) return { lines: cands };
      return {};
    }
    const t0 = tokens[0].toLowerCase();
    if ((t0 === "qm" || t0 === "pct") && tokens.length === 2) {
      const acts = t0 === "qm" ? ["list", "create", "config", "start", "stop", "shutdown", "destroy", "console"] : ["list", "create", "config", "start", "stop", "destroy", "enter"];
      const cands = acts.filter((a) => a.startsWith(last));
      if (cands.length === 1) return { completed: `${t0} ${cands[0]} `, lines: [] };
      if (cands.length > 1) return { lines: cands };
      return {};
    }
    if ((t0 === "qm" || t0 === "pct") && tokens.length === 3) {
      const ids = (this.cfg.guests || []).filter((g) => g.kind === (t0 === "qm" ? "vm" : "ct")).map((g) => String(g.vmid));
      const cands = ids.filter((a) => a.startsWith(last));
      if (cands.length === 1) return { completed: `${t0} ${tokens[1]} ${cands[0]} `, lines: [] };
      if (cands.length > 1) return { lines: cands };
      return {};
    }
    return {};
  }

  cliHelp(line: string): string[] {
    void line;
    return this.cmdHelp();
  }
}
