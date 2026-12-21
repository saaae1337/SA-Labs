/* SA Labs — ПК / Сервер (Linux, iproute2-стиль CLI).
   Новое: DHCP-клиент, DNS-резолвер, TCP/HTTP (curl), traceroute,
   ssh/telnet-сессии, сервисы (sshd, nginx, bind9, dhcpd) на сервере. */
import {
  DhcpMsg, DnsMsg, Frame, HttpMsg, IcmpPacket, IfaceCfg, NodeCfg, TcpPacket, UdpPacket,
  WinState, WinAdUser, WinAdGroup, WinAdOu, WinDhcpScope, WinSite, WinFirewallRule,
  PORT_DHCP_CLIENT, PORT_DHCP_SERVER, PORT_DNS, PORT_HTTP, PORT_SSH, PORT_TELNET,
  DNS_TIMEOUT_MS, TCP_TIMEOUT_MS,
  isValidIp, networkOf, inSubnet, isValidHostname,
  eui64LinkLocal, networkOf6, inSubnet6, isMulticast6, norm6, splitIp6, fmt6, Icmpv6Packet,
} from "../core";
import { Port, SimDevice, mkPort } from "./base";
import { DhcpClient, DhcpLease } from "./dhcp";
import { defaultOsOf, OsCfg, OsKind } from "../core";
import { cableById } from "../hardware";

interface ActivePing {
  dst: string;
  count: number;          // 0 = бесконечно
  interval: number;
  seq: number;
  sentAt: Map<number, number>;
  received: number;
  times: number[];
  unreachable: number;
  startedAt: number;
  out: (s: string) => void;
  onDone?: () => void;
  finished: boolean;
  style?: "linux" | "windows";   // формат вывода: iproute2/ping из iputils или ping.exe из cmd
}

interface TraceState {
  dst: string;
  displayName: string;
  ttl: number;
  maxTtl: number;
  sentAt: number;
  waited: boolean;
  out: (s: string) => void;
  finished: boolean;
}

interface TcpConn {
  dstIp: string;
  dstPort: number;
  host: string;
  path: string;
  srcPort: number;
  state: "syn-sent" | "established" | "closing";
  startedAt: number;
  out: (s: string) => void;
  onDone?: () => void;
  printed: boolean;
}

export const SERVICE_UNITS: Record<string, string> = {
  sshd: "sshd.service",
  nginx: "nginx.service",
  named: "bind9.service",
  dhcpd: "isc-dhcp-server.service",
};
const UNIT_ALIASES: Record<string, string> = {
  ssh: "sshd", openssh: "sshd",
  "bind9": "named", bind: "named", dns: "named",
  "isc-dhcp-server": "dhcpd", dhcp: "dhcpd", dhcpserver: "dhcpd",
  web: "nginx", httpd: "nginx", http: "nginx",
};

function defaultIndex(hostname: string): string {
  return [
    "<!doctype html>",
    "<html>",
    "  <head>",
    `    <title>${hostname}</title>`,
    "  </head>",
    "  <body>",
    `    <h1>It works! ${hostname}</h1>`,
    `    <p>SA Labs: ответ веб-сервера ${hostname} по протоколу HTTP.</p>`,
    "  </body>",
    "</html>",
  ].join("\n");
}

export class Host extends SimDevice {
  user = "user";
  activePing: ActivePing | null = null;
  staticRoutes: { net: string; pref: number; via: string }[] = [];
  staticRoutes6: { net6: string; pref6: number; via: string }[] = [];

  /* DHCP */
  dhcpClient: DhcpClient;
  hasDhcpLease = false;

  /* DNS */
  dnsServers: string[] = [];                 // resolv.conf
  dnsCache = new Map<string, { answer: string; expires: number }>();
  dnsPending = new Map<number, { name: string; cb: (ip: string | null, err?: string) => void; timerKey: string }>();
  dnsIdSeq = 1;

  /* TCP/HTTP клиент */
  tcp: TcpConn | null = null;
  tcpSrcPortSeq = 49152;

  /* traceroute */
  trace: TraceState | null = null;

  /* ssh / telnet */
  remoteCli: { deviceId: string; kind: "ssh" | "telnet" | "console" } | null = null;

  /* сервисы (сервер) */
  svcRunning = new Set<string>();
  dhcpLeases = new Map<string, { ip: string; hostname?: string; expires: number }>(); // server dhcpd

  /* iperf3: серверный режим (порт 5201) */
  iperfServer = false;

  /* ОС */
  osInstallProgress = 0;   // % установки для панели

  /* Windows / Windows Server: PowerShell-режим CLI */
  pwsh = false;

  /** состояние Windows (роли, домен, AD, DHCP, IIS, файрвол) — живёт в cfg и попадает в JSON лаборатории */
  get win(): WinState {
    if (!this.cfg.win) {
      this.cfg.win = {
        features: [],
        featureState: {},
        workgroup: "WORKGROUP",
        computerName: this.cfg.hostname.toUpperCase().replace(/[^A-Z0-9-]/g, "-").slice(0, 15) || "PC",
        firewall: {
          profile: "Private",
          enabled: true,
          rules: [
            { name: "File and Printer Sharing (Echo Request - ICMPv4-In)", enabled: true, action: "Allow", direction: "Inbound", profile: "Private" },
            { name: "Remote Desktop - User Mode (TCP-In)", enabled: false, action: "Allow", direction: "Inbound", port: 3389, profile: "Any" },
            { name: "HTTP (TCP-In)", enabled: false, action: "Allow", direction: "Inbound", port: 80, profile: "Any" },
          ],
        },
        rdpEnabled: false,
      } as WinState;
    }
    return this.cfg.win;
  }

  get os(): OsCfg {
    if (!this.cfg.os) this.cfg.os = defaultOsOf(this.type);
    return this.cfg.os;
  }

  get osReady(): boolean { return this.powered && this.os.state === "ready"; }

  constructor(id: string, type: any, label: string, cfg: NodeCfg) {
    super(id, type, label, cfg);
    this.dhcpClient = new DhcpClient({
      id: this.id,
      hostname: this.cfg.hostname,
      ctx: undefined,
      chaddr: () => this.mainPort?.mac || "",
      sendUdpBroadcast: (udp) => this.sendUdp(udp, true),
      applyLease: (lease, iface) => this.applyLease(lease, iface),
      leaseLost: () => this.leaseLost(),
      clientLog: (t) => this.ctx.consoleOut(this.id, t, true),
    });
  }

  applyLabConfig(cfg: NodeCfg): void {
    this.activePing = null;
    this.staticRoutes = [];
    this.staticRoutes6 = [];
    this.arp.clear();
    this.nd.clear();
    this.trace = null;
    this.tcp = null;
    this.remoteCli = null;
    this.iperfServer = false;
    this.dnsCache.clear();
    this.dnsPending.clear();
    this.dhcpLeases.clear();
    this.hasDhcpLease = false;
    this.dhcpClient.stop(true);
    this.dhcpClient = new DhcpClient({
      id: this.id,
      hostname: cfg.hostname,
      ctx: undefined,
      chaddr: () => this.mainPort?.mac || "",
      sendUdpBroadcast: (udp) => this.sendUdp(udp, true),
      applyLease: (lease, iface) => this.applyLease(lease, iface),
      leaseLost: () => this.leaseLost(),
      clientLog: (t) => this.ctx.consoleOut(this.id, t, true),
    });
    (this.dhcpClient as any).owner.ctx = this.ctx;
    // аппаратные порты из спецификации + порты конфигурации (совместимость старых лаб)
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) this.ports.set(hw.name, mkPort(hw));
    }
    for (const i of cfg.interfaces) {
      if (!this.ports.has(i.name)) {
        // интерфейс из конфигурации без аппаратного порта (импорт старой лабы) — виртуальный RJ45
        this.ports.set(i.name, mkPort({ name: i.name, connector: "rj45", maxMbps: 1000, kind: "eth" }));
      }
    }
    for (const i of cfg.interfaces) {
      const p = this.ports.get(i.name)!;
      if (i.mac) p.mac = i.mac;
      (p as any).ip = i.ip || undefined;
      (p as any).prefix = i.prefix || (i.ip ? 24 : undefined);
      (p as any).gateway = i.gateway || undefined;
      (p as any).ip6 = i.ip6 || undefined;
      (p as any).prefix6 = i.ip6 ? (i.prefix6 ?? 64) : undefined;
      p.adminUp = i.up !== false;
    }
    this.dnsServers = cfg.dnsServers ? [...cfg.dnsServers] : [];
    this.initServices();
    this.pwsh = false;
    this.cli.mode = "sh";
    // автозапуск DHCP-клиента по конфигу
    const dhcpIface = cfg.interfaces.find((i) => i.dhcp);
    if (dhcpIface) {
      const main = this.mainPort;
      if (main && main.name === dhcpIface.name) {
        this.ctx.scheduleLocal(300, this.id, () => {
          if (!this.dhcpClient.bound) this.dhcpClient.start(dhcpIface.name);
        }, `dhcp-boot:${this.id}`);
      }
    }
  }

  private initServices(): void {
    this.svcRunning.clear();
    if (this.type !== "server" && this.type !== "nas" && this.type !== "pi") return;
    const s = this.cfg.services || (this.cfg.services = {} as any);
    const get = (u: "sshd" | "nginx" | "named" | "dhcpd", def: boolean) => {
      if (!s[u]) (s as any)[u] = { running: def, ...(u === "nginx" ? { index: defaultIndex(this.cfg.hostname) } : {}), ...(u === "named" ? { records: {} } : {}), ...(u === "dhcpd" ? { interface: "eth0", start: "", end: "", prefix: 24, gateway: "" } : {}) };
      return s[u]!;
    };
    // NAS из коробки: sshd и веб-панель (DSM на 5000) включены, сервисы DNS/DHCP — нет
    const defaults = this.type === "nas"
      ? { sshd: true, nginx: true, named: false, dhcpd: false }
      : { sshd: true, nginx: false, named: false, dhcpd: false };
    get("sshd", defaults.sshd);
    get("nginx", defaults.nginx);
    get("named", defaults.named);
    get("dhcpd", defaults.dhcpd);
    for (const u of ["sshd", "nginx", "named", "dhcpd"] as const) {
      if (s[u]!.running) this.svcRunning.add(u);
    }
  }

  get isServer(): boolean { return this.type === "server" || this.type === "pi"; }

  linkMsg(p: Port, up: boolean): string | null {
    return up ? `${p.name}: link becomes ready` : null;
  }

  get mainPort(): Port | undefined {
    const first = this.cfg.interfaces?.[0]?.name;
    if (first) {
      const p = this.ports.get(first);
      if (p && p.portKind === "eth") return p;
    }
    return this.portList().find((p) => p.portKind === "eth");
  }

  ipOfPort(p: Port): string | undefined { return (p as any).ip; }
  prefixOfPort(p: Port): number | undefined { return (p as any).prefix; }
  myIpOnPort(p: Port): string[] { return (p as any).ip ? [(p as any).ip] : []; }

  private upsertCfg(patch: Partial<NodeCfg>): void {
    Object.assign(this.cfg, patch);
  }

  /* ---------------- DHCP ---------------- */

  private applyLease(lease: DhcpLease, iface: string): void {
    const p = this.ports.get(iface);
    if (!p) return;
    (p as any).ip = lease.ip;
    (p as any).prefix = lease.prefix;
    (p as any).gateway = lease.gateway;
    this.hasDhcpLease = true;
    if (lease.dns) this.dnsServers = [lease.dns];
    upsertIface(this.cfg, iface, { ip: lease.ip, prefix: lease.prefix, gateway: lease.gateway, dhcp: true });
    this.ctx.log("success", `${this.cfg.hostname}: получен адрес ${lease.ip}/${lease.prefix} по DHCP (сервер ${lease.serverId})`, this.id);
    this.ctx.onTopologyChange();
    // gratuitous ARP: объявить новый адрес (как dhclient с send arp)
    this.ctx.scheduleLocal(50, this.id, () => this.arpAnnounce(iface));
  }

  private leaseLost(): void {
    const p = this.mainPort;
    if (p) {
      upsertIface(this.cfg, p.name, { ip: undefined, prefix: undefined, gateway: undefined });
      (p as any).ip = undefined; (p as any).prefix = undefined; (p as any).gateway = undefined;
    }
    this.hasDhcpLease = false;
    this.dnsServers = [];
    this.ctx.onTopologyChange();
  }

  /* ---------------- UDP ---------------- */

  private sendUdp(udp: UdpPacket, broadcast: boolean, dstIp = "255.255.255.255", dstMac = "FFFF.FFFF.FFFF", ttl = 64): void {
    const p = this.mainPort;
    if (!p || !p.adminUp || !p.operUp) return;
    const srcIp = (p as any).ip || "0.0.0.0";
    const frame: Frame = {
      srcMac: p.mac, dstMac: broadcast ? "FFFF.FFFF.FFFF" : dstMac,
      ethType: "ipv4", bytes: 14 + 20 + 8 + 96,
      ip: { srcIp, dstIp, ttl, proto: "udp", udp },
    };
    if (broadcast) {
      this.ctx.sendFrame(this.id, p.name, frame);
      return;
    }
    // через шлюз, если адрес вне локальной подсети
    const nh = this.nextHopFor(dstIp);
    if (!nh.ok) return;
    this.arpSend(p.name, nh.next, frame, srcIp);
  }

  /* ---------------- DNS ---------------- */

  resolveDns(name: string, cb: (ip: string | null, err?: string) => void): void {
    const clean = name.trim().replace(/\.$/, "").toLowerCase();
    if (!clean) { cb(null, "bad name"); return; }
    if (isValidIp(clean)) { cb(clean); return; }
    if (!isValidHostname(clean)) { cb(null, "bad name"); return; }
    const hosts = this.cfg.hosts || {};
    if (hosts[clean]) { cb(hosts[clean]); return; }
    const cached = this.dnsCache.get(clean);
    if (cached && cached.expires > this.ctx.now()) { cb(cached.answer); return; }
    const server = this.dnsServers[0];
    if (!server) { cb(null, "no nameserver"); return; }
    const p = this.mainPort;
    if (!p || !(p as any).ip) { cb(null, "no network"); return; }
    const id = this.dnsIdSeq++;
    const timerKey = `dns-to:${this.id}:${id}`;
    this.dnsPending.set(id, { name: clean, cb, timerKey });
    const msg: DnsMsg = { id, op: "query", name: clean, qtype: "A" };
    this.sendUdp({ srcPort: 40000 + (id % 20000), dstPort: PORT_DNS, dns: msg }, false, server);
    this.ctx.scheduleLocal(DNS_TIMEOUT_MS, this.id, () => {
      const pend = this.dnsPending.get(id);
      if (pend) {
        this.dnsPending.delete(id);
        pend.cb(null, "timeout");
      }
    }, timerKey);
  }

  private onDnsResponse(msg: DnsMsg): void {
    const pend = this.dnsPending.get(msg.id);
    if (!pend) return;
    this.ctx.removeLocal(pend.timerKey);
    this.dnsPending.delete(msg.id);
    if (msg.rcode === 3) { pend.cb(null, "NXDOMAIN"); return; }
    if (msg.answer) {
      this.dnsCache.set(pend.name, { answer: msg.answer, expires: this.ctx.now() + 60_000 });
      pend.cb(msg.answer);
    } else pend.cb(null, "no answer");
  }

  /* ---------------- TCP / HTTP клиент ---------------- */

  private nextHopFor(dstIp: string): { next: string; ok: boolean; err?: string } {
    const p = this.mainPort;
    if (!p || !p.adminUp || !p.operUp) return { next: "", ok: false, err: "network down" };
    const ip = (p as any).ip, pref = (p as any).prefix;
    if (!ip || !pref) return { next: "", ok: false, err: "no address" };
    const nh = inSubnet(dstIp, ip, pref) ? dstIp : (p as any).gateway;
    if (!nh) return { next: "", ok: false, err: "no route" };
    return { next: nh, ok: true };
  }

  private sendTcp(pkt: TcpPacket, dstIp: string, dstMac?: string, ttl = 64): void {
    const p = this.mainPort;
    if (!p) return;
    const srcIp = (p as any).ip;
    if (!srcIp) return;
    const frame: Frame = {
      srcMac: p.mac, dstMac: dstMac || "FFFF.FFFF.FFFF",
      ethType: "ipv4", bytes: 14 + 20 + 20 + (pkt.http ? Math.min(1400, 40 + (pkt.http.body?.length || 0)) : 0),
      ip: { srcIp, dstIp, ttl, proto: "tcp", tcp: pkt },
    };
    if (dstMac) {
      this.ctx.sendFrame(this.id, p.name, frame);
      return;
    }
    const nh = this.nextHopFor(dstIp);
    if (!nh.ok) return;
    this.arpSend(p.name, nh.next, frame, srcIp);
  }

  curlStart(url: string, out: (s: string) => void, onDone?: () => void): void {
    if (this.tcp) { out("curl: предыдущий запрос ещё выполняется"); if (onDone) onDone(); return; }
    let rest = url.trim().replace(/^https?:\/\//i, "");
    if (/^https:/i.test(url.trim())) out("Внимание: TLS не эмулируется, соединение проходит как HTTP");
    const slash = rest.indexOf("/");
    const hostPart = slash >= 0 ? rest.slice(0, slash) : rest;
    const path = slash >= 0 ? rest.slice(slash) || "/" : "/";
    const colon = hostPart.lastIndexOf(":");
    const host = colon > 0 ? hostPart.slice(0, colon) : hostPart;
    const port = colon > 0 ? parseInt(hostPart.slice(colon + 1), 10) || PORT_HTTP : PORT_HTTP;
    if (!host) { out("curl: (3) URL malformed"); if (onDone) onDone(); return; }
    this.resolveDns(host, (ip, err) => {
      if (!ip) {
        if (err === "timeout") out(`curl: (6) Could not resolve host: ${host} (таймаут DNS-сервера)`);
        else if (err === "NXDOMAIN") out(`curl: (6) Could not resolve host: ${host} (NXDOMAIN — имя не найдено)`);
        else out(`curl: (6) Could not resolve host: ${host}${err === "no nameserver" ? " (не настроен DNS-сервер)" : ""}`);
        if (onDone) onDone();
        return;
      }
      const nh = this.nextHopFor(ip);
      if (!nh.ok) {
        out(nh.err === "no route" ? `curl: (7) Failed to connect to ${ip} port ${port}: Network is unreachable`
          : nh.err === "no address" ? `curl: (7) Failed to connect: интерфейс без адреса`
          : `curl: (7) Failed to connect: сеть недоступна`);
        if (onDone) onDone();
        return;
      }
      this.tcp = {
        dstIp: ip, dstPort: port, host, path,
        srcPort: this.tcpSrcPortSeq++ % 65535,
        state: "syn-sent",
        startedAt: this.ctx.now(),
        out, onDone, printed: false,
      };
      out(`*   Trying ${ip}:${port}…`);
      this.sendTcp({ srcPort: this.tcp.srcPort, dstPort: port, flags: ["syn"], seq: 1000, ackNum: 0 }, ip);
      this.ctx.scheduleLocal(TCP_TIMEOUT_MS, this.id, () => {
        if (this.tcp && !this.tcp.printed) {
          out(`curl: (28) Connection timed out after ${TCP_TIMEOUT_MS} milliseconds`);
          const done = this.tcp.onDone;
          this.tcp = null;
          if (done) done();
          this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        }
      }, `tcp-to:${this.id}`);
    });
  }

  private onTcpIn(frame: Frame, inPort: Port): void {
    const pkt = frame.ip!.tcp!;
    if (!this.tcp) {
      // входящее соединение без клиента: отказ (порт закрыт)
      if (pkt.flags.includes("syn")) {
        const rst: Frame = {
          srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4", bytes: 54,
          ip: { srcIp: (inPort as any).ip || "0.0.0.0", dstIp: frame.ip!.srcIp, ttl: 64, proto: "tcp",
            tcp: { srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["rst"], seq: 0, ackNum: pkt.seq + 1 } },
        };
        this.ctx.scheduleLocal(0.3, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, rst); });
      }
      return;
    }
    const c = this.tcp;
    if (pkt.dstPort !== c.srcPort) return;
    if (c.state === "syn-sent" && pkt.flags.includes("syn") && pkt.flags.includes("ack")) {
      c.state = "established";
      const req: HttpMsg = { kind: "request", method: "GET", path: c.path, host: c.host, userAgent: "curl/8.5 (SA Labs)" };
      this.sendTcp({ srcPort: c.srcPort, dstPort: c.dstPort, flags: ["ack"], seq: 1001, ackNum: pkt.seq + 1, http: req }, c.dstIp, frame.srcMac);
      return;
    }
    if (c.state === "established" && pkt.http && pkt.http.kind === "response") {
      c.printed = true;
      this.ctx.removeLocal(`tcp-to:${this.id}`);
      const h = pkt.http;
      c.out(`< HTTP/1.1 ${h.status} ${h.reason || ""}`);
      if (h.server) c.out(`< Server: ${h.server}`);
      c.out(`< Content-Type: text/html`);
      c.out("<");
      if (h.body) {
        for (const line of h.body.split("\n").slice(0, 12)) c.out(line);
        if (h.body.split("\n").length > 12) c.out("…");
      }
      this.sendTcp({ srcPort: c.srcPort, dstPort: c.dstPort, flags: ["fin", "ack"], seq: 1002, ackNum: pkt.seq + 1 }, c.dstIp, frame.srcMac);
      c.state = "closing";
      return;
    }
    if (pkt.flags.includes("rst")) {
      this.ctx.removeLocal(`tcp-to:${this.id}`);
      c.out(`curl: (7) Failed to connect to ${c.dstIp} port ${c.dstPort}: Connection refused`);
      const done = c.onDone;
      this.tcp = null;
      if (done) done();
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      return;
    }
    if (c.state === "closing" && pkt.flags.includes("fin")) {
      this.sendTcp({ srcPort: c.srcPort, dstPort: c.dstPort, flags: ["ack"], seq: 1003, ackNum: pkt.seq + 1 }, c.dstIp, frame.srcMac);
      const done = c.onDone;
      this.tcp = null;
      if (done) done();
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    }
  }

  /* ---------------- traceroute ---------------- */

  traceStart(dstRaw: string, out: (s: string) => void, onDone?: () => void): void {
    if (this.trace) { out("traceroute: предыдущая трассировка ещё выполняется"); if (onDone) onDone(); return; }
    this.resolveDns(dstRaw, (ip, err) => {
      if (!ip) {
        out(err === "timeout" ? `traceroute: не удалось разрешить ${dstRaw} (таймаут DNS)` : `traceroute: не удаётся разрешить имя ${dstRaw}`);
        if (onDone) onDone();
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      out(`traceroute to ${dstRaw}${dstRaw !== ip ? ` (${ip})` : ""}, 8 hops max, 60 byte packets`);
      this.trace = { dst: ip, displayName: dstRaw, ttl: 1, maxTtl: 8, sentAt: 0, waited: false, out, finished: false };
      this.traceProbe();
    });
  }

  private traceProbe(): void {
    const t = this.trace;
    if (!t || t.finished) return;
    if (t.ttl > t.maxTtl) { this.traceFinish(); return; }
    const res = t.dst.includes(":")
      ? this.routeSend6(t.dst, { type: "echo", id: 9, seq: t.ttl, size: 32 }, 32, t.ttl)
      : this.routeSend(t.dst, { type: "echo", id: 9, seq: t.ttl, size: 32 }, 32, t.ttl);
    if (!res.ok) {
      t.out(` ${t.ttl}  ${res.err === "no-route" ? "Network unreachable" : "нет интерфейса/адреса"}`);
      this.traceFinish();
      return;
    }
    t.sentAt = this.ctx.now();
    this.ctx.scheduleLocal(2000, this.id, () => {
      const t2 = this.trace;
      if (!t2 || t2.finished || t2.ttl !== t.ttl || t2.sentAt !== t.sentAt) return;
      t2.out(` ${t2.ttl}  * * *`);
      t2.ttl += 1;
      this.traceProbe();
    }, `trace:${this.id}:${t.ttl}`);
  }

  private traceFinish(): void {
    const t = this.trace;
    if (!t) return;
    t.finished = true;
    this.trace = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
  }

  private onTraceTimeExceeded(srcIp: string): void {
    const t = this.trace;
    if (!t || t.finished) return;
    const rtt = Math.max(0.1, this.ctx.now() - t.sentAt).toFixed(1);
    t.out(` ${t.ttl}  ${srcIp}  ${rtt} ms`);
    this.ctx.removeLocal(`trace:${this.id}:${t.ttl}`);
    t.ttl += 1;
    this.traceProbe();
  }

  private onTraceReply(srcIp: string): void {
    const t = this.trace;
    if (!t || t.finished) return;
    const rtt = Math.max(0.1, this.ctx.now() - t.sentAt).toFixed(1);
    t.out(` ${t.ttl}  ${t.displayName} (${srcIp})  ${rtt} ms — узел назначения`);
    this.ctx.removeLocal(`trace:${this.id}:${t.ttl}`);
    this.traceFinish();
  }

  /* ---------------- ping ---------------- */

  /** link-local EUI-64 на интерфейсе — есть всегда (RFC 4291) */
  protected override linkLocalOfPort(p: Port): string | undefined {
    if (!p.mac || !p.adminUp) return undefined;
    return eui64LinkLocal(p.mac);
  }

  protected override ownsIpv6(addr: string, p: Port): boolean {
    const a = norm6(addr);
    const g = (p as any).ip6 ? norm6((p as any).ip6) : null;
    const ll = this.linkLocalOfPort(p);
    return (!!a && !!g && a === g) || (!!a && !!ll && a === norm6(ll));
  }

  /** отправка ICMPv6: в сегменте — напрямую (NDP), иначе через шлюз/статический маршрут */
  routeSend6(dstIp6: string, icmp6: Icmpv6Packet, size: number, hopLimit = 64): { ok: boolean; err?: "no-address" | "no-route" | "down" } {
    const p = this.mainPort;
    if (!p || !p.adminUp || !p.operUp) return { ok: false, err: "down" };
    const dst = norm6(dstIp6);
    if (!dst) return { ok: false, err: "no-route" };
    const ip6 = (p as any).ip6 as string | undefined;
    const pref6 = (p as any).prefix6 as number | undefined;
    const ll = this.linkLocalOfPort(p);
    if (!ll) return { ok: false, err: "no-address" };
    // маршрутизация по связанной сети, затем статика (включая ::/0)
    let via: string | null = null;
    if (ip6 && pref6 && inSubnet6(dst, ip6, pref6)) via = dst;
    else {
      const def = [...this.staticRoutes6].sort((x, y) => y.pref6 - x.pref6).find((r) => inSubnet6(dst, r.net6, r.pref6));
      via = def ? def.via : null;
    }
    if (!via) return { ok: false, err: "no-route" };
    const frame: Frame = {
      srcMac: p.mac, dstMac: "00:00:00:00:00:00", ethType: "ipv6",
      bytes: 14 + 40 + size,
      ip6: { srcIp6: ip6 || ll, dstIp6: dst, hopLimit, proto6: "icmpv6", icmpv6: icmp6 },
    };
    this.ndSend(p.name, via, frame);
    return { ok: true };
  }

  routeSend(dstIp: string, icmp: IcmpPacket, size: number, ttl = 64): { ok: boolean; err?: "no-address" | "no-route" | "down" } {
    const p = this.mainPort;
    if (!p || !p.adminUp || !p.operUp) return { ok: false, err: "down" };
    const ip = (p as any).ip, pref = (p as any).prefix;
    if (!ip || !pref) return { ok: false, err: "no-address" };
    const nextHop = inSubnet(dstIp, ip, pref) ? dstIp : (p as any).gateway;
    if (!nextHop) return { ok: false, err: "no-route" };
    const frame: Frame = {
      srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 14 + 20 + size,
      ip: { srcIp: ip, dstIp, ttl, proto: "icmp", icmp },
    };
    this.arpSend(p.name, nextHop, frame, ip);
    return { ok: true };
  }

  pingStart(dst: string, count: number, out: (s: string) => void, interval = 1000, onDone?: () => void, style: "linux" | "windows" = "linux"): boolean {
    if (this.activePing && !this.activePing.finished) return false;
    const p = this.mainPort;
    const ip = p ? (p as any).ip : undefined;
    const hasIp6 = p ? !!(p as any).ip6 || dst.includes(":") : false;
    if (!ip && !hasIp6) {
      out(style === "windows"
        ? `Обмен пакетами с ${dst}: Не удалось определить IP-адрес — нет настроенного интерфейса.`
        : `ping: connect: Network is unreachable`);
      if (onDone) onDone();
      return true;
    }
    this.activePing = {
      dst, count, interval, seq: 0, sentAt: new Map(),
      received: 0, times: [], unreachable: 0,
      startedAt: this.ctx.now(), out, onDone, finished: false, style,
    };
    if (style !== "windows") out(`PING ${dst} (${dst}) 56(84) bytes of data.`);
    this.scheduleSend();
    return true;
  }

  private scheduleSend(): void {
    const ap = this.activePing!;
    if (ap.finished) return;
    if (ap.count > 0 && ap.seq >= ap.count) { this.pingFinish(); return; }
    this.ctx.scheduleLocal(ap.seq === 0 ? 0 : ap.interval, this.id, () => this.pingSendSeq());
  }

  private pingSendSeq(): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    ap.seq += 1;
    const seq = ap.seq;
    ap.sentAt.set(seq, this.ctx.now());
    const res = ap.dst.includes(":")
      ? this.routeSend6(ap.dst, { type: "echo", id: 1, seq, size: 56 }, 56)
      : this.routeSend(ap.dst, { type: "echo", id: 1, seq, size: 56 }, 56);
    if (!res.ok) {
      ap.sentAt.delete(seq);
      ap.unreachable += 1;
      if (ap.style === "windows") {
        ap.out(res.err === "no-route" ? `Ответ от ${this.ipOfPort(this.mainPort!) || "0.0.0.0"}: Заданная сеть недоступна.`
          : `Ответ от ${this.ipOfPort(this.mainPort!) || "0.0.0.0"}: Заданный узел недоступен.`);
      } else {
        ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination ${res.err === "no-route" ? "Net Unreachable" : "Host Unreachable"}`);
      }
      this.afterSeq(seq, false);
      return;
    }
    this.ctx.scheduleLocal(2000, this.id, () => {
      if (ap.sentAt.has(seq)) {
        ap.sentAt.delete(seq);
        this.afterSeq(seq, false);
      }
    }, `ping-wait:${this.id}:${seq}`);
  }

  private afterSeq(_seq: number, _gotReply = true): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    if (ap.count > 0 && ap.seq >= ap.count) {
      if (ap.sentAt.size === 0) this.pingFinish();
      return;
    }
    this.scheduleSend();
  }

  onEchoReply(seq: number, ttl: number, from: string): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    const sentAt = ap.sentAt.get(seq)!;
    ap.sentAt.delete(seq);
    ap.received += 1;
    const rtt = Math.max(0.1, this.ctx.now() - sentAt);
    ap.times.push(rtt);
    if (ap.style === "windows") {
      const t = rtt < 1 ? "<1" : String(Math.round(rtt));
      ap.out(`Ответ от ${from}: Число байт=32 время=${t}мс TTL=${ttl}`);
    } else {
      ap.out(`64 bytes from ${from}: icmp_seq=${seq} ttl=${ttl} time=${rtt.toFixed(1)} ms`);
    }
    this.afterSeq(seq, true);
  }

  onUnreachableNotify(seq: number): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    ap.sentAt.delete(seq);
    ap.unreachable += 1;
    if (ap.style === "windows") {
      ap.out(`Ответ от ${this.ipOfPort(this.mainPort!) || "0.0.0.0"}: Заданный узел недоступен.`);
    } else {
      ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination Host Unreachable`);
    }
    this.afterSeq(seq, false);
  }

  pingStop(): void {
    const ap = this.activePing;
    if (!ap || ap.finished) { this.activePing = null; return; }
    this.pingFinish();
  }

  private pingFinish(): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    ap.finished = true;
    for (let i = 1; i <= ap.seq + 2; i++) {
      this.ctx.removeLocal(`ping-wait:${this.id}:${i}`);
    }
    const total = ap.count || ap.seq || 1;
    const lost = total - ap.received;
    const loss = Math.round((lost / total) * 100);
    const dur = Math.round((this.ctx.now() - ap.startedAt) / 1000) * 1000;
    if (ap.style === "windows") {
      ap.out("");
      ap.out(`Статистика Ping для ${ap.dst}:`);
      ap.out(`    Пакеты: Отправленные = ${total}, Полученные = ${ap.received}, Потерянные = ${lost} (${loss}% потерь)`);
      if (ap.times.length) {
        const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
        const avg = ap.times.reduce((a, b) => a + b, 0) / ap.times.length;
        ap.out(`Приблизительное время приёма-передачи в мс:`);
        ap.out(`    Минимальное = ${Math.round(mn)}мс, Максимальное = ${Math.round(mx)}мс, Среднее = ${Math.round(avg)}мс`);
      }
    } else {
      ap.out("");
      ap.out(`--- ${ap.dst} ping statistics ---`);
      ap.out(`${total} packets transmitted, ${ap.received} received, ${loss}% packet loss, time ${dur}ms`);
      if (ap.times.length) {
        const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
        const avg = ap.times.reduce((a, b) => a + b, 0) / ap.times.length;
        ap.out(`rtt min/avg/max = ${mn.toFixed(1)}/${avg.toFixed(1)}/${mx.toFixed(1)} ms`);
      }
    }
    this.lastPingStats = { sent: total, received: ap.received };
    this.activePing = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    if (ap.onDone) ap.onDone();
  }

  /* ---------------- DHCP-сервер (dhcpd) ---------------- */

  private dhcpdHandle(msg: DhcpMsg, frame: Frame, inPort: Port): void {
    if (!this.svcRunning.has("dhcpd")) return;
    const cfg = this.cfg.services?.dhcpd;
    if (!cfg) return;
    // пул без явного интерфейса обслуживает любой порт; при явном — строго свой.
    // Интерфейс пула не «прилипает» к первому порту: если не задан — отвечаем с того,
    // куда пришёл DISCOVER, но конфиг не переписываем (иначе пул «переезжает» навсегда).
    if (cfg.interface && cfg.interface !== inPort.name) {
      if (msg.op === "discover") this.ctx.log("info", `dhcpd: DISCOVER на ${inPort.name} проигнорирован — пул привязан к ${cfg.interface} (настройте: dhcpd interface ${inPort.name})`, this.id);
      return;
    }
    const myIp = (inPort as any).ip, pref = (inPort as any).prefix;
    if (!myIp) return;
    const now = this.ctx.now();
    // очистка истёкших
    for (const [mac, l] of [...this.dhcpLeases.entries()]) if (l.expires <= now) this.dhcpLeases.delete(mac);
    const reply = (dhcp: DhcpMsg) => {
      const f: Frame = {
        srcMac: inPort.mac, dstMac: msg.clientMac || frame.srcMac,
        ethType: "ipv4", bytes: 14 + 20 + 8 + 120,
        ip: { srcIp: myIp, dstIp: "255.255.255.255", ttl: 64, proto: "udp", udp: { srcPort: PORT_DHCP_SERVER, dstPort: PORT_DHCP_CLIENT, dhcp } },
      };
      this.ctx.scheduleLocal(1, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    };
    const takenByOthers = new Set<string>();
    for (const [mac, l] of this.dhcpLeases.entries()) if (mac !== (msg.clientMac || frame.srcMac)) takenByOthers.add(l.ip);
    takenByOthers.add(myIp);
    if (cfg.gateway) takenByOthers.add(cfg.gateway);

    if (msg.op === "discover") {
      const prev = [...this.dhcpLeases.entries()].find(([mac]) => mac === (msg.clientMac || frame.srcMac));
      const ip = prev ? prev[1].ip : this.pickFree(cfg.start, cfg.end, takenByOthers);
      if (!ip) { reply({ op: "nak", xid: msg.xid, clientMac: msg.clientMac }); return; }
      this.dhcpLeases.set(msg.clientMac || frame.srcMac, { ip, hostname: msg.hostname, expires: now + (cfg.leaseMin ?? 60) * 60_000 });
      reply({
        op: "offer", xid: msg.xid, yiaddr: ip, serverId: myIp,
        leaseMin: cfg.leaseMin ?? 60, prefix: cfg.prefix || 24, gateway: cfg.gateway, dns: cfg.dns,
        clientMac: msg.clientMac, hostname: msg.hostname,
      });
      this.ctx.log("info", `dhcpd: OFFER ${ip} → ${msg.clientMac || frame.srcMac}${msg.hostname ? ` (${msg.hostname})` : ""}`, this.id);
      return;
    }
    if (msg.op === "request") {
      const mac = msg.clientMac || frame.srcMac;
      const want = msg.requestedIp || [...this.dhcpLeases.entries()].find(([m]) => m === mac)?.[1].ip;
      if (!want || !this.ipInRangeCfg(cfg, want) || (takenByOthers.has(want) && this.dhcpLeases.get(mac)?.ip !== want)) {
        reply({ op: "nak", xid: msg.xid, clientMac: mac });
        return;
      }
      this.dhcpLeases.set(mac, { ip: want, hostname: msg.hostname, expires: now + (cfg.leaseMin ?? 60) * 60_000 });
      reply({
        op: "ack", xid: msg.xid, yiaddr: want, serverId: myIp,
        leaseMin: cfg.leaseMin ?? 60, prefix: cfg.prefix || 24, gateway: cfg.gateway, dns: cfg.dns,
        clientMac: mac, hostname: msg.hostname,
      });
      this.ctx.log("success", `dhcpd: ACK ${want} → ${mac}${msg.hostname ? ` (${msg.hostname})` : ""}`, this.id);
    }
  }

  private pickFree(start: string, end: string, taken: Set<string>): string | null {
    let cur = start;
    for (let i = 0; i < 1024; i++) {
      if (!taken.has(cur)) return cur;
      const n = cur.split(".").map(Number);
      n[3] += 1;
      if (n[3] > 254) return null;
      cur = n.join(".");
      if (end && this.ipGt(cur, end)) return null;
    }
    return null;
  }

  private ipGt(a: string, b: string): boolean {
    const an = a.split(".").reduce((acc, o) => (acc << 8) + (+o & 255), 0) >>> 0;
    const bn = b.split(".").reduce((acc, o) => (acc << 8) + (+o & 255), 0) >>> 0;
    return an > bn;
  }

  private ipInRangeCfg(cfg: { start: string; end: string }, ip: string): boolean {
    return !this.ipGt(ip, cfg.end || ip) && !this.ipGt(cfg.start || ip, ip);
  }

  /* ---------------- DNS-сервер (named) ---------------- */

  private namedHandle(msg: DnsMsg, frame: Frame, inPort: Port): void {
    if (!this.svcRunning.has("named")) return;
    const cfg = this.cfg.services?.named;
    if (!cfg) return;
    const records = cfg.records || {};
    const answer = records[msg.name.toLowerCase()];
    const resp: DnsMsg = {
      id: msg.id, op: "response", name: msg.name,
      rcode: answer ? 0 : 3,
      answer, ttlSec: 60, server: (inPort as any).ip,
    };
    const f: Frame = {
      srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4", bytes: 14 + 20 + 8 + 80,
      ip: { srcIp: (inPort as any).ip || "0.0.0.0", dstIp: frame.ip!.srcIp, ttl: 64, proto: "udp", udp: { srcPort: PORT_DNS, dstPort: msg.id ? frame.ip!.udp!.srcPort : PORT_DNS, dns: resp } },
    };
    this.ctx.scheduleLocal(1.2, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    this.ctx.log("info", `named: ${msg.name} → ${answer || "NXDOMAIN"}`, this.id);
  }

  /* ---------------- HTTP-сервер (nginx) ---------------- */

  protected httpdHandle(pkt: TcpPacket, frame: Frame, inPort: Port): void {
    const isWin = this.os.kind === "windows";
    /* IIS на Windows Server слушает 80 из коробки (как в жизни); Windows 11 — клиентская ОС, без веб-сервера */
    const running = this.svcRunning.has("nginx") || (isWin && this.type === "server");
    const send = (t: TcpPacket, delay = 0.3) => {
      const f: Frame = {
        srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4", bytes: 14 + 20 + 20 + (t.http ? Math.min(1400, 60 + (t.http.body?.length || 0)) : 0),
        ip: { srcIp: (inPort as any).ip || "0.0.0.0", dstIp: frame.ip!.srcIp, ttl: 64, proto: "tcp", tcp: t },
      };
      this.ctx.scheduleLocal(delay, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    };
    if (pkt.flags.includes("syn")) {
      if (!running) {
        send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["rst"], seq: 0, ackNum: pkt.seq + 1 });
        return;
      }
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["syn", "ack"], seq: 500, ackNum: pkt.seq + 1 });
      return;
    }
    if (!running) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["rst"], seq: 0, ackNum: pkt.seq + 1 });
      return;
    }
    if (pkt.http && pkt.http.kind === "request") {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 501, ackNum: pkt.seq + 1 }, 0.2);
      const body = this.cfg.services?.nginx?.index || (isWin ? iisDefaultIndex(this.win.domain?.name || this.cfg.hostname) : defaultIndex(this.cfg.hostname));
      const resp: HttpMsg = { kind: "response", status: 200, reason: "OK", server: isWin ? "Microsoft-IIS/10.0" : "nginx (SA Labs)", body };
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 501, ackNum: pkt.seq + 1, http: resp }, 0.6);
      this.ctx.log("info", `nginx: GET ${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 502, ackNum: pkt.seq + 1 });
    }
  }

  /* ---------------- tcpdump: живой перехват кадров на интерфейсе ---------------- */

  tcpdumpState: { iface: string; limit: number; seen: number; proto?: string; startedAt: number } | null = null;

  tcpdumpStop(): void {
    const td = this.tcpdumpState;
    if (!td) return;
    this.tcpdumpState = null;
    this.ctx.consoleOut(this.id, `\n^C  ${td.seen} packets captured`, true);
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
  }

  private cmdTcpdump(argv: string[]): string[] {
    if (this.tcpdumpState) return ["tcpdump: уже запущен — Ctrl+C для остановки"];
    let iface = "any";
    let limit = 0;
    let proto: string | undefined;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === "-i" && argv[i + 1]) { iface = argv[i + 1]; i++; continue; }
      if (argv[i] === "-c" && argv[i + 1] && /^\d+$/.test(argv[i + 1])) { limit = parseInt(argv[i + 1], 10); i++; continue; }
      if (["arp", "icmp", "tcp", "udp", "stp"].includes(argv[i])) { proto = argv[i]; continue; }
    }
    if (iface !== "any" && !this.ports.has(iface)) {
      return [`tcpdump: интерфейс ${iface} не найден (${this.portList().map((p) => p.name).join(", ")})`];
    }
    this.tcpdumpState = { iface, limit, seen: 0, proto, startedAt: this.ctx.now() };
    const out = [
      `tcpdump: listening on ${iface}${proto ? `, фильтр ${proto}` : ""}${limit ? `, лимит ${limit} пакетов` : " (Ctrl+C — остановить)"}`,
    ];
    return out;
  }

  private tcpdumpTap(frame: Frame, inPortName: string): void {
    const td = this.tcpdumpState;
    if (!td) return;
    if (td.iface !== "any" && td.iface !== inPortName) return;
    const kind = frame.ethType === "arp" ? "arp"
      : frame.ethType === "stp" ? "stp"
      : frame.ip?.proto;
    if (td.proto && td.proto !== kind) return;
    td.seen += 1;
    const t = (this.ctx.now() - td.startedAt) / 1000;
    const ts = t.toFixed(6);
    let desc: string;
    if (frame.ethType === "arp") {
      const a = frame.arp!;
      desc = a.op === "request" ? `ARP, Request who-has ${a.targetIp} tell ${a.senderIp}, length ${frame.bytes}`
        : `ARP, Reply ${a.senderIp} is-at ${a.senderMac}, length ${frame.bytes}`;
    } else if (frame.ethType === "stp") {
      desc = `STP 802.1d, Config BPDU, length ${frame.bytes}`;
    } else {
      const ip = frame.ip!;
      const src = ip.udp ? `${ip.srcIp}.${ip.udp.srcPort}` : ip.tcp ? `${ip.srcIp}.${ip.tcp.srcPort}` : ip.srcIp;
      const dst = ip.udp ? `${ip.dstIp}.${ip.udp.dstPort}` : ip.tcp ? `${ip.dstIp}.${ip.tcp.dstPort}` : ip.dstIp;
      const p = ip.proto.toUpperCase();
      const detail = ip.udp?.dns ? `DNS ${ip.udp.dns.op} ${ip.udp.dns.name}`
        : ip.udp?.dhcp ? `DHCP ${ip.udp.dhcp.op}`
        : ip.tcp?.http ? `HTTP ${ip.tcp.http.kind} ${ip.tcp.http.path || ""}`
        : ip.icmp ? `ICMP ${ip.icmp.type}`
        : "";
      desc = `${p} ${src} > ${dst}${detail ? ": " + detail : ""}, length ${frame.bytes}`;
    }
    this.ctx.consoleOut(this.id, `${ts}  ${inPortName}  ${desc}`, true);
    if (td.limit && td.seen >= td.limit) {
      this.tcpdumpState = null;
      this.ctx.consoleOut(this.id, `${td.seen} packets captured`, true);
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    }
  }

  /* ---------------- nmcli: Wi-Fi-менеджер ---------------- */

  private cmdNmcli(argv: string[]): string[] {
    const sub = argv[1];
    if (sub === "dev" && argv[2] === "wifi" && (argv[3] === "list" || argv[3] === undefined)) {
      const nets = this.ctx.wifiNetworks(this.id);
      if (!nets.length) return ["В радиусе нет точек доступа (добавьте AP в топологию и включите питание)"];
      const out = ["IN-USE  SSID              MODE   CHAN  RATE       SIGNAL  SECURITY"];
      for (const n of nets) {
        const inUse = this.wifiApId === n.apId ? "*" : " ";
        out.push(`${inUse}       ${n.ssid.padEnd(17)} Infra  6     270 Мбит/с  ${n.strength}     ${n.secure ? "WPA2" : "--"}`);
      }
      return out;
    }
    if (sub === "dev" && argv[2] === "wifi" && argv[3] === "connect" && argv[4]) {
      const ssid = argv[4];
      let password: string | undefined;
      const pi = argv.indexOf("password");
      if (pi > 0 && argv[pi + 1]) password = argv[pi + 1];
      const nets = this.ctx.wifiNetworks(this.id);
      const net = nets.find((n) => n.ssid === ssid);
      if (!net) return [`Ошибка: сеть «${ssid}» не найдена. nmcli dev wifi list — список.`];
      if (net.secure && password === undefined) return [`Ошибка: сеть «${ssid}» защищена WPA2 — укажите пароль: nmcli dev wifi connect ${ssid} password <пароль>`];
      const r = this.ctx.wifiConnect(this.id, net.apId, password);
      if (!r.ok) return [`Ошибка: ${r.reason}`];
      return ["Устройство «wlan0» успешно активировано подключением «${ssid}».".replace("${ssid}", ssid)];
    }
    if (sub === "dev" && argv[2] === "disconnect") {
      const r = this.ctx.wifiDisconnect(this.id);
      if (!r.ok) return [`Ошибка: ${r.reason}`];
      return ["Устройство «wlan0» успешно отключено от Wi-Fi."];
    }
    if (sub === "dev" && argv[2] === "status") {
      const wlan = this.port("wlan0");
      const connected = !!wlan?.linkId;
      const apName = this.wifiApId ? this.ctx.deviceHostname(this.wifiApId) || this.wifiApId : "-";
      return [
        "УСТРОЙСТВО  ТИП       СОСТОЯНИЕ  СОЕДИНЕНИЕ",
        `${"wlan0".padEnd(11)} wifi      ${connected ? "подключено" : "отключено"}     ${connected ? apName : "--"}`,
        `${(this.mainPort?.name || "eth0").padEnd(11)} ethernet  подключено     --`,
      ];
    }
    return [
      "nmcli dev wifi list                          — сети вокруг",
      "nmcli dev wifi connect <ssid> [password <pw>] — подключиться",
      "nmcli dev disconnect [wlan0]                  — отключиться",
      "nmcli dev status                              — состояние адаптеров",
    ];
  }

  /** id точки доступа, к которой подключён этот клиент (для nmcli и панели) */
  get wifiApId(): string | null {
    return this.wifiApIdRef;
  }
  wifiApIdRef: string | null = null;

  /* ---------------- входящие кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    if (this.tcpdumpState) this.tcpdumpTap(frame, inPortName);
    const p = this.ports.get(inPortName);
    if (!p) return;
    p.counters.rx += 1;
    if (frame.ethType === "arp") { this.handleArp(frame, p); return; }
    // LLDP: хост с lldpd тоже собирает соседей (свич/роутер видны в таблице)
    if (frame.ethType === "lldp" && frame.lldp) { this.lldpRecv(frame.lldp, inPortName); return; }
    if (frame.ethType === "ipv6" && frame.ip6) { this.handleIpv6(frame, p, inPortName); return; }
    if (frame.ethType !== "ipv4" || !frame.ip) return;
    const pkt = frame.ip;
    const myIp = (p as any).ip;

    // DHCP-ответы клиенту (dstPort 68, независимо от адреса назначения)
    if (pkt.udp && pkt.udp.dstPort === PORT_DHCP_CLIENT && pkt.udp.dhcp) {
      this.dhcpClient.onDhcp(pkt.udp.dhcp, this.ctx.now());
      return;
    }

    // DNS-ответ клиенту
    if (pkt.udp && pkt.udp.srcPort === PORT_DNS && pkt.udp.dns && pkt.dstIp === myIp) {
      this.onDnsResponse(pkt.udp.dns);
      return;
    }

    if (pkt.dstIp === "255.255.255.255") {
      if (pkt.udp && pkt.udp.dstPort === PORT_DHCP_SERVER && pkt.udp.dhcp) {
        this.dhcpdHandle(pkt.udp.dhcp, frame, p);
      }
      return;
    }

    if (pkt.dstIp !== myIp) return;

    // локальные службы
    if (pkt.udp) {
      if (pkt.udp.dstPort === PORT_DHCP_SERVER && pkt.udp.dhcp) { this.dhcpdHandle(pkt.udp.dhcp, frame, p); return; }
      if (pkt.udp.dstPort === PORT_DNS && pkt.udp.dns) { this.namedHandle(pkt.udp.dns, frame, p); return; }
      return;
    }
    if (pkt.tcp) {
      if (pkt.tcp.dstPort === PORT_HTTP) { this.httpdHandle(pkt.tcp, frame, p); return; }
      this.onTcpIn(frame, p);   // ответы TCP-клиента (SYN-ACK, HTTP-ответ, FIN, RST)
      return;
    }
    if (!pkt.icmp) return;

    if (pkt.icmp.type === "echo") {
      // файрвол Windows: входящий ICMP разрешается правилом Echo Request
      if (this.os.kind === "windows" && this.win.firewall?.enabled) {
        const icmpRule = this.win.firewall.rules.find((r) => r.name.includes("Echo Request"));
        if (!icmpRule?.enabled) {
          this.ctx.log("info", `${this.cfg.hostname}: входящий ICMP отклонён брандмауэром Windows`, this.id);
          return;
        }
      }
      const rep: IcmpPacket = { type: "echo-reply", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size };
      const r = this.routeSend(pkt.srcIp, rep, pkt.icmp.size);
      if (!r.ok) {
        this.ctx.capture({
          srcNode: this.id, srcPort: inPortName, dstNode: (frame as any)._srcNode || "?", dstPort: "?",
          outcome: "dropped", dropReason: "no route", proto: "ICMP",
          summary: `${this.cfg.hostname}: не могу ответить на echo от ${pkt.srcIp} — нет маршрута/шлюза`,
          length: frame.bytes, frame,
        });
      }
    } else if (pkt.icmp.type === "echo-reply") {
      if (this.trace && !this.trace.finished) this.onTraceReply(pkt.srcIp);
      this.onEchoReply(pkt.icmp.seq, pkt.ttl, pkt.srcIp);
    } else if (pkt.icmp.type === "unreachable") {
      this.onUnreachableNotify(pkt.icmp.seq);
    } else if (pkt.icmp.type === "time-exceeded") {
      this.onTraceTimeExceeded(pkt.srcIp);
    }
  }


  /** входящий IPv6-кадр: NDP / ICMPv6-эхо / ответы */
  protected handleIpv6(frame: Frame, p: Port, inPortName: string): void {
    const ip6 = frame.ip6!;
    const c = ip6.icmpv6;

    // NDP: NS/NA
    if (c?.type === "ns" || c?.type === "na") { this.handleNdp(frame, p); return; }

    const myIp6 = (p as any).ip6 ? norm6((p as any).ip6) : null;
    const myLl = this.linkLocalOfPort(p);
    const dst = norm6(ip6.dstIp6)!;
    const forMe = dst === myIp6 || dst === (myLl ? norm6(myLl) : null);
    if (!forMe) return;

    if (c?.type === "echo") {
      const rep: Icmpv6Packet = { type: "echo-reply", id: c.id, seq: c.seq, size: c.size };
      const r = this.routeSend6(ip6.srcIp6, rep, c.size);
      if (!r.ok) {
        this.ctx.capture({
          srcNode: this.id, srcPort: inPortName, dstNode: (frame as any)._srcNode || "?", dstPort: "?",
          outcome: "dropped", dropReason: "no route", proto: "ICMPv6",
          summary: `${this.cfg.hostname}: не могу ответить на ICMPv6 echo от ${ip6.srcIp6} — нет маршрута`,
          length: frame.bytes, frame,
        });
      }
    } else if (c?.type === "echo-reply") {
      this.onEchoReply(c.seq, ip6.hopLimit, ip6.srcIp6);
    } else if (c?.type === "unreachable") {
      this.onUnreachableNotify(c.seq);
    } else if (c?.type === "time-exceeded") {
      this.onTraceTimeExceeded(ip6.srcIp6);
    }
  }

  /* ---------------- CLI (Linux) ---------------- */

  cliPrompt(): string {
    if (this.remoteCli) {
      const h = this.ctx.deviceHostname(this.remoteCli.deviceId);
      const pr = this.ctx.devicePrompt(this.remoteCli.deviceId);
      if (pr) return pr;
      return `${h}> `;
    }
    if (!this.powered) return "(нет питания) ";
    if (this.os.state === "none") return "";
    if (this.os.state === "installing") return "";
    const k = this.os.kind;
    if (k === "windows") {
      // cmd.exe показывает текущий каталог (как в реальной Windows),
      // PowerShell добавляет префикс PS; имя ПК — только в whoami/net use и т.д.
      const isSrv = this.os.distro.includes("Server");
      const u = isSrv ? "Administrator" : "Admin";
      return this.pwsh ? `PS C:\\Users\\${u}>` : `C:\\Users\\${u}>`;
    }
    if (k === "android") return `u0_a@${this.cfg.hostname}:/ $ `;
    if (this.os.user === "root") return `root@${this.cfg.hostname}:~# `;
    return `${this.os.user || "user"}@${this.cfg.hostname}:~$ `;
  }

  /** баннер терминала при отсутствии ОС/выключенном питании */
  osBanner(): string[] {
    if (!this.powered) {
      return ["(питание отключено — включите устройство из панели управления)"];
    }
    if (this.os.state === "installing") {
      return [`[ SA Labs UEFI ] Идёт установка ${this.os.distro}… ${this.osInstallProgress}%`];
    }
    return [
      "SA Labs UEFI v2.3 — нет загрузочного устройства.",
      "",
      "  Boot Order: [UEFI: Built-in EFI Shell] [SATA0: empty]",
      "",
      "ОС не установлена. Откройте панель управления устройством (двойной клик)",
      "→ вкладка «Система» → выберите дистрибутив → «Установить ОС».",
    ];
  }

  cliExec(line: string): string[] {
    if (!this.powered) return ["(питание отключено)"];
    if (this.os.state !== "ready") return this.osBanner();

    // активная сессия ssh/telnet/console — перенаправление в CLI удалённого устройства
    if (this.remoteCli) {
      const t = line.trim();
      const mode = this.ctx.deviceMode(this.remoteCli.deviceId);
      if (/^exit$/i.test(t) && (mode === "user" || mode === "sh")) {
        const h = this.ctx.deviceHostname(this.remoteCli.deviceId);
        this.remoteCli = null;
        return [`${t}`, `Connection to ${h} closed.`];
      }
      if (/^exit$/i.test(t) && this.remoteCli.kind === "console" && mode !== "user") {
        // в консольной сессии exit уводит из priv в user, разрыв — по Ctrl+C/exit из user
        const out = this.ctx.deviceExec(this.remoteCli.deviceId, line) || [];
        return [...out, this.cliPrompt()];
      }
      const out = this.ctx.deviceExec(this.remoteCli.deviceId, line) || [];
      return [...out, this.cliPrompt()];
    }

    const argv = line.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    if (!argv.length) return out;
    const c = argv[0].toLowerCase();

    if (this.os.kind === "windows") {
      const t = line.trim();
      if (/^powershell(\.exe)?$/i.test(t) || /^powershell(\.exe)?\s+-no(mini)?logo/i.test(t)) {
        if (!this.pwsh) {
          this.pwsh = true;
          return [
            "Windows PowerShell",
            "(C) Корпорация Майкрософт (Microsoft Corporation). Все права защищены.",
            "",
            "Попробуйте: Get-NetIPAddress, Get-WindowsFeature, Install-WindowsFeature, Get-Command.",
            "",
            this.cliPrompt(),
          ];
        }
        return [];
      }
      if (this.pwsh) {
        if (/^exit$/i.test(t)) { this.pwsh = false; return ["", this.cliPrompt()]; }
        return this.pwshExec(line);
      }
      return this.winExec(argv);
    }

    if (c === "clear") { out.push("%%CLEAR%%"); return out; }

    if (c === "help") return this.cmdHelp();

    if (c === "hostname") {
      if (argv[1]) { this.cfg.hostname = argv[1]; out.push(""); }
      else out.push(this.cfg.hostname);
      return out;
    }

    if (c === "exit") { out.push("logout"); return out; }
    if (c === "ping") return this.cmdPing(argv);
    if (c === "arp") return this.cmdNeigh(argv);
    if (c === "dig" || c === "nslookup") return this.cmdDig(argv);
    if (c === "curl" || c === "wget") return this.cmdCurl(argv);
    if (c === "traceroute" || c === "tracepath") return this.cmdTrace(argv);
    if (c === "ssh") return this.cmdSsh(argv);
    if (c === "telnet") return this.cmdTelnet(argv);
    if (c === "dhclient") return this.cmdDhclient(argv);
    if (c === "systemctl" || c === "service") return this.cmdSystemctl(argv);
    if (c === "resolvconf" || c === "resolv") return this.cmdResolv(argv);
    if (c === "cat") return this.cmdCat(argv);
    if (c === "named" && this.isServer) return this.cmdNamed(argv);
    if (c === "dhcpd" && this.isServer) return this.cmdDhcpd(argv);
    if (c === "nginx" && this.isServer) return this.cmdNginx(argv);
    if (c === "ethtool") return this.cmdEthtool(argv);
    if (c === "nmcli") return this.cmdNmcli(argv);
    if (c === "tcpdump") return this.cmdTcpdump(argv);
    if (c === "lspci") return this.cmdLspci(argv);
    if (c === "ss") return this.cmdSs(argv);
    if (c === "iperf3") return this.cmdIperf(argv);
    if (c === "ps") return this.cmdPs(argv);
    if (c === "journalctl") return this.cmdJournal(argv);
    if (c === "hostnamectl") return this.cmdHostnamectl(argv);
    if (c === "timedatectl") return this.cmdTimedatectl();
    if (c === "uci") return this.cmdUci(argv);
    if (c === "whoami") return [this.os.user || "user"];
    if (c === "ls") return this.cmdLs(argv);
    if (c === "lscpu") return this.cmdLscpu();
    if (c === "free") return this.cmdFree(argv);
    if (c === "uptime") return this.cmdUptime();
    if (c === "uname") return this.cmdUname(argv);
    if (c === "date") return this.cmdDate();
    if (c === "lsblk") return this.cmdLsblk();
    if (c === "df") return this.cmdDf(argv);
    if (c === "poweroff" || c === "shutdown") { this.ctx.setPower(this.id, false); return ["Система уходит в shutdown…"]; }
    if (c === "reboot") { this.ctx.setPower(this.id, true); return ["Перезагрузка…"]; }
    if (c === "console" || c === "screen") return this.cmdConsole(argv);

    if (c === "ip") {
      // глобальные флаги iproute2 до объекта: ip -br a, ip -4 addr, ip -color route…
      const GLOBAL_FLAGS = new Set(["-br", "-brief", "-brx", "-4", "-6", "-inet6", "-o", "-oneline", "-n", "-stats", "-details", "-json", "-color", "-color=auto", "-color=always", "-color=never"]);
      let rest = argv.slice(1);
      const stripped: string[] = [];
      while (rest.length && GLOBAL_FLAGS.has(rest[0])) { stripped.push(rest[0]); rest = rest.slice(1); }
      const v6 = stripped.includes("-6") || stripped.includes("-inet6");
      const sub = rest[0];
      // -br/-brief применим к addr и link — передаём внутрь, если не потреблён
      const passBrief = (stripped.includes("-br") || stripped.includes("-brief")) ? ["-br"] : [];
      if (sub === "addr" || sub === "a" || sub === "address") return this.cmdAddr([...passBrief, ...rest.slice(1)], v6);
      if (sub === "link" || sub === "l") return this.cmdLink(rest.slice(1));
      if (sub === "route" || sub === "r") return this.cmdRoute(rest.slice(1), v6);
      if (sub === "neigh" || sub === "neighbor") return this.cmdNeigh(rest.slice(1), v6);
      out.push(`Object "${sub || ""}" is unknown, try "ip help".`);
      return out;
    }

    out.push(`bash: ${argv[0]}: command not found (введите help)`);
    return out;
  }

  private cmdHelp(): string[] {
    const out = [
      "Доступные команды (Linux-подобный CLI):",
      "  ip addr [show|add|del]       — адреса интерфейсов",
      "  ip link [set eth0 up|down]   — состояние интерфейсов",
      "  ip route [show|add|del]      — таблица маршрутизации",
      "  ip neigh [show|flush]        — ARP-таблица (соседи)",
      "  ping <ip|имя> [-c N]         — проверка связности (Ctrl+C — стоп)",
      "  ping -6 <X::Y> · ping6       — IPv6-пинг",
      "  ip -6 addr|route|neigh …     — IPv6: адреса, маршруты, NDP",
      "  dhclient [-v] [eth0]         — получить адрес по DHCP (DORA)",
      "  dhclient -r                  — освободить аренду",
      "  dig|nslookup <имя> [@сервер] — DNS-запрос",
      "  resolv add|del <ip>          — правка /etc/resolv.conf",
      "  cat /etc/resolv.conf|hosts   — системные файлы",
    ];
    out.push(
      "  traceroute <ip|имя>          — путь до узла по TTL",
      "  tcpdump [-i eth0] [-c N] [arp|icmp|tcp|udp] — перехват кадров (Ctrl+C)",
      "  nmcli dev wifi list|connect|disconnect      — Wi-Fi-менеджер",
      "  curl|wget <url>              — HTTP-запрос (TCP + GET)",
      "  ssh [user@]<ip>              — сессия CLI удалённого устройства",
      "  telnet <ip>                  — то же, без шифрования",
    );
    if (this.isServer) {
      out.push(
        "  systemctl status|start|stop|restart <unit> — службы",
        "     юниты: sshd, nginx, named (bind9), dhcpd",
        "  nginx page <html…>           — содержимое index.html",
        "  named record add|del|list    — DNS-записи зоны",
        "  dhcpd range|gateway|dns|prefix|leases — пул DHCP",
      );
    }
    out.push("  hostname [имя]               — показать/сменить имя узла");
    out.push("  hostnamectl                  — сведения ОС; set-hostname <имя>");
    out.push("  lspci                        — периферия платформы (NIC, USB, SATA)");
    out.push("  ethtool [eth0]               — физический линк: скорость, кабель, длина");
    out.push("  iperf3 -s | -c <адрес>       — тест пропускной способности (порт 5201)");
    out.push("  ps · journalctl [-u юнит] · timedatectl · whoami · ls — система и логи");
    out.push("  uname · date · lsblk · df · free · lscpu · ss · uptime — система и диски");
    out.push("  clear                        — очистить экран");
    return out;
  }

  private cmdPing(argv: string[]): string[] {
    const out: string[] = [];
    let dst: string | null = null;
    let count = 0;
    let v6 = false;
    if (argv[0] === "ping6") v6 = true;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === "-6" || argv[i] === "ping6") { v6 = true; continue; }
      if (argv[i] === "-c") {
        count = parseInt(argv[++i], 10);
        if (!(count > 0)) { out.push("ping: bad timing option '-c'"); return out; }
      } else if (!dst) dst = argv[i];
    }
    if (!dst) { out.push("ping: usage error: Destination address required"); return out; }
    if (v6 || dst.includes(":")) {
      // IPv6-литерал: DNS не нужен
      const ok = this.pingStart(dst, count, (s) => this.ctx.consoleOut(this.id, s, true), 1000);
      if (!ok) out.push("(предыдущий ping ещё выполняется — Ctrl+C)");
      else this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      return out;
    }
    this.resolveDns(dst, (ip, err) => {
      if (!ip) {
        out.push(err === "timeout" ? `ping: ${dst}: Temporary failure in name resolution (таймаут DNS)`
          : err === "NXDOMAIN" ? `ping: ${dst}: Name or service not known`
          : err === "no nameserver" ? `ping: ${dst}: Name or service not known (DNS-сервер не настроен)`
          : `ping: ${dst}: Name or service not known`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      const display = dst !== ip ? `${dst}` : ip;
      const ok = this.pingStart(ip, count, (s) => {
        // подменить первый вывод с именем
        this.ctx.consoleOut(this.id, dst !== ip && s.startsWith(`PING ${ip}`) ? s.replace(`PING ${ip}`, `PING ${display}`) : s, true);
      }, 1000);
      if (!ok) {
        out.push("(предыдущий ping ещё выполняется — Ctrl+C)");
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      }
    });
    return out;
  }

  private cmdDig(argv: string[]): string[] {
    const out: string[] = [];
    const name = argv.find((a, i) => i > 0 && !a.startsWith("@") && (i === 1 || argv[i - 1] !== "@"));
    if (!name) { out.push("Usage: dig <имя> [@сервер]"); return out; }
    const atTok = argv.find((a) => a.startsWith("@"));
    const atIdx = argv.indexOf("@");
    const explicitServer = (atTok && atTok.length > 1 ? atTok.slice(1) : undefined) ?? (atIdx >= 0 ? argv[atIdx + 1] : undefined);
    if (explicitServer) this.dnsServers = [explicitServer, ...this.dnsServers.filter((s) => s !== explicitServer)];
    if (!this.dnsServers.length) {
      out.push(`;; connection timed out; no servers could be reached`);
      out.push(`;; (не настроен DNS-сервер: resolv add <ip>)`);
      return out;
    }
    const server = this.dnsServers[0];
    out.push(`; <<>> DiG 9.18 (SA Labs) ${name} A`);
    out.push(`;; global options: +cmd`);
    out.push(`;; QUESTION SECTION:`);
    out.push(`;${name}.                 IN      A`);
    this.resolveDns(name, (ip, err) => {
      const lines: string[] = [];
      if (ip) {
        lines.push(`;; ANSWER SECTION:`);
        lines.push(`${name}.                      60      IN      A       ${ip}`);
        lines.push(`;; Query time: ${Math.max(1, Math.round(this.ctx.now() % 1000))} msec`);
        lines.push(`;; SERVER: ${server}#53`);
        lines.push(`;; WHEN: виртуальное время симуляции`);
        lines.push(`;; MSG SIZE  received: ${42 + ip.length}`);
      } else if (err === "NXDOMAIN") {
        lines.push(`;; status: NXDOMAIN — имя не найдено в зоне`);
        lines.push(`;; SERVER: ${server}#53`);
      } else {
        lines.push(`;; connection timed out; no servers could be reached`);
        lines.push(`;; SERVER: ${server}#53 (проверьте запущена ли служба named)`);
      }
      // асинхронный ответ печатаем прямо в консоль (out уже потреблён)
      for (const l of lines) this.ctx.consoleOut(this.id, l, true);
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    });
    return out;
  }

  private cmdCurl(argv: string[]): string[] {
    const out: string[] = [];
    const url = argv.slice(1).find((a) => !a.startsWith("-"));
    if (!url) { out.push("Usage: curl <url>   (пример: curl http://web.lab/index.html)"); return out; }
    this.curlStart(url, (s) => this.ctx.consoleOut(this.id, s, true), () => {
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    });
    return out;
  }

  private cmdTrace(argv: string[]): string[] {
    const out: string[] = [];
    const dst = argv[1];
    if (!dst) { out.push("Usage: traceroute <ip|имя>"); return out; }
    this.traceStart(dst, (s) => this.ctx.consoleOut(this.id, s, true), () => {});
    return out;
  }

  private cmdSsh(argv: string[]): string[] {
    const out: string[] = [];
    const target = argv[1];
    if (!target) { out.push("Usage: ssh [user@]<ip|имя>   (пароль не требуется в песочнице)"); return out; }
    const hostPart = target.includes("@") ? target.split("@")[1] : target;
    const userPart = target.includes("@") ? target.split("@")[0] : "admin";
    return this.openRemote(hostPart, "ssh", userPart, out);
  }

  private cmdTelnet(argv: string[]): string[] {
    const out: string[] = [];
    const target = argv[1];
    if (!target) { out.push("Usage: telnet <ip|имя> [23]"); return out; }
    return this.openRemote(target, "telnet", undefined, out);
  }

  private openRemote(target: string, kind: "ssh" | "telnet", user: string | undefined, out: string[]): string[] {
    if (this.remoteCli) { out.push(`${kind}: уже есть активная сессия — exit`); return out; }
    this.resolveDns(target, (ip, err) => {
      if (!ip) {
        out.push(err === "timeout" ? `ssh: Could not resolve hostname ${target}: Temporary failure in name resolution`
          : `ssh: Could not resolve hostname ${target}: Name or service not known`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      const probe = this.ctx.deviceProbe(this.id, ip);
      if (!probe.ok) {
        out.push(kind === "ssh"
          ? `ssh: connect to host ${ip} port ${PORT_SSH}: ${probe.reason === "no-device" ? "Connection refused" : probe.reason === "no-route" ? "No route to host" : "Connection timed out"}`
          : `telnet: Unable to connect to remote host: ${probe.reason === "no-route" ? "No route to host" : "Connection timed out"}`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      const devId = probe.deviceId!;
      if (kind === "ssh") {
        const isServer = this.ctx.deviceIsServer(devId);
        const svc = isServer ? (this.ctx.deviceServiceRunning(devId, "sshd") ?? false) : true;
        if (!svc) {
          out.push(`ssh: connect to host ${ip} port ${PORT_SSH}: Connection refused (служба sshd остановлена)`);
          this.ctx.consoleOut(this.id, this.cliPrompt(), false);
          return;
        }
      }
      this.remoteCli = { deviceId: devId, kind };
      out.push(`Trying ${ip}…`);
      out.push(`Connected to ${ip}.`);
      if (kind === "ssh") out.push(`Welcome to SA Labs simulated ${this.ctx.deviceHostname(devId)} (${user || "admin"})`);
      else out.push(`Escape character is '^]'.`);
      out.push(this.ctx.devicePrompt(devId) || "");
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    });
    return out;
  }

  private cmdDhclient(argv: string[]): string[] {
    const out: string[] = [];
    if (argv[1] === "-r") {
      this.dhcpClient.stop();
      out.push("dhclient: аренда освобождена");
      return out;
    }
    const p = this.mainPort!;
    if (!p.adminUp || !p.operUp) { out.push("dhclient: интерфейс не подключён (link down)"); return out; }
    this.dhcpClient.start(p.name);
    out.push(`dhclient: DHCPDISCOVER на ${p.name}… (лог ниже)`);
    return out;
  }

  private cmdSystemctl(argv: string[]): string[] {
    const out: string[] = [];
    if (!this.isServer) { out.push(`systemctl: этот узел — клиент без служб (сервисы есть только на Сервере)`); return out; }
    const cmd = argv[1] || "list";
    const unitRaw = argv[2];
    const unit = unitRaw ? (UNIT_ALIASES[unitRaw.toLowerCase()] || unitRaw.replace(/\.service$/, "").toLowerCase()) : undefined;
    const units = ["sshd", "nginx", "named", "dhcpd"] as const;
    if (cmd === "list" || cmd === "list-units") {
      out.push("UNIT                 LOAD   ACTIVE   DESCRIPTION");
      for (const u of units) {
        const run = this.svcRunning.has(u);
        out.push(`${SERVICE_UNITS[u].padEnd(20)} loaded ${run ? "active  " : "inactive"} ${SERVICE_DESC[u]}`);
      }
      return out;
    }
    if (!unit || !(unit in SERVICE_UNITS)) {
      out.push(`Unknown unit "${unitRaw || ""}". Доступны: ${units.join(", ")}`);
      return out;
    }
    const s = this.cfg.services!;
    const cfgAny = (s as any)[unit];
    if (cmd === "status") {
      const run = this.svcRunning.has(unit);
      out.push(`● ${SERVICE_UNITS[unit]} - ${SERVICE_DESC[unit]}`);
      out.push(`   Loaded: loaded (/lib/systemd/system; enabled)`);
      out.push(`   Active: ${run ? "active (running)" : "inactive (dead)"}`);
      if (unit === "nginx") out.push(`   Index:  ${cfgAny.index ? `${cfgAny.index.split("\n").length} строк HTML` : "—"}`);
      if (unit === "named") out.push(`   Records: ${Object.keys(cfgAny.records || {}).length}`);
      if (unit === "dhcpd") out.push(`   Pool: ${cfgAny.start || "—"} – ${cfgAny.end || "—"} на ${cfgAny.interface}`);
      return out;
    }
    if (cmd === "start") {
      if (this.svcRunning.has(unit)) { out.push(`${SERVICE_UNITS[unit]} уже запущена`); return out; }
      cfgAny.running = true;
      this.svcRunning.add(unit);
      out.push(`Started ${SERVICE_UNITS[unit]}`);
      this.ctx.log("success", `${this.cfg.hostname}: служба ${unit} запущена`, this.id);
      return out;
    }
    if (cmd === "stop") {
      if (!this.svcRunning.has(unit)) { out.push(`${SERVICE_UNITS[unit]} не запущена`); return out; }
      cfgAny.running = false;
      this.svcRunning.delete(unit);
      out.push(`Stopped ${SERVICE_UNITS[unit]}`);
      this.ctx.log("warning", `${this.cfg.hostname}: служба ${unit} остановлена`, this.id);
      return out;
    }
    if (cmd === "restart") {
      cfgAny.running = true;
      this.svcRunning.add(unit);
      out.push(`Restarted ${SERVICE_UNITS[unit]}`);
      return out;
    }
    out.push(`Usage: systemctl [status|start|stop|restart] <unit>`);
    return out;
  }

  private cmdResolv(argv: string[]): string[] {
    const out: string[] = [];
    const sub = argv[1];
    if (sub === "add") {
      const ip = argv[2];
      if (!ip || !isValidIp(ip)) { out.push("Usage: resolv add <dns-сервер>"); return out; }
      if (!this.dnsServers.includes(ip)) this.dnsServers.push(ip);
      this.upsertCfg({ dnsServers: [...this.dnsServers] });
      out.push("");
      return out;
    }
    if (sub === "del") {
      const ip = argv[2];
      this.dnsServers = this.dnsServers.filter((s) => s !== ip);
      this.upsertCfg({ dnsServers: [...this.dnsServers] });
      out.push("");
      return out;
    }
    if (!sub || sub === "show") { return this.cmdCat(["cat", "/etc/resolv.conf"]); }
    out.push("Usage: resolv [show|add <ip>|del <ip>]");
    return out;
  }

  private cmdCat(argv: string[]): string[] {
    const path = argv[1];
    if (path === "/etc/resolv.conf") {
      if (!this.dnsServers.length) return ["# пусто — DNS-серверы не настроены (resolv add <ip> или DHCP)"];
      return this.dnsServers.map((s) => `nameserver ${s}`);
    }
    if (path === "/etc/hosts") {
      const hosts = this.cfg.hosts || {};
      const lines = ["127.0.0.1 localhost"];
      for (const [name, ip] of Object.entries(hosts)) lines.push(`${ip} ${name}`);
      return lines.length ? lines : ["# пусто"];
    }
    return [`cat: ${path || ""}: No such file or directory (доступны /etc/resolv.conf, /etc/hosts)`];
  }

  private cmdNamed(argv: string[]): string[] {
    const out: string[] = [];
    if (!this.isServer) return out;
    const s = this.cfg.services!;
    if (!s.named) s.named = { running: false, records: {} };
    const sub = argv[1];
    if (sub === "record") {
      const op = argv[2];
      if (op === "add") {
        const name = argv[3]?.replace(/\.$/, "").toLowerCase();
        const ip = argv[4];
        if (!name || !ip || !isValidIp(ip)) { out.push("Usage: named record add <имя> <ip>"); return out; }
        s.named.records[name] = ip;
        out.push("");
        return out;
      }
      if (op === "del") {
        const name = argv[3]?.replace(/\.$/, "").toLowerCase();
        if (!name || !(name in s.named.records)) { out.push(`named: запись "${name || ""}" не найдена`); return out; }
        delete s.named.records[name];
        out.push("");
        return out;
      }
      if (op === "list" || !op) {
        const entries = Object.entries(s.named.records);
        if (!entries.length) { out.push("(зона пуста — named record add <имя> <ip>)"); return out; }
        for (const [name, ip] of entries) out.push(`${name}.            60      IN      A       ${ip}`);
        return out;
      }
    }
    out.push("Usage: named record [add <имя> <ip>|del <имя>|list]");
    return out;
  }

  private cmdDhcpd(argv: string[]): string[] {
    const out: string[] = [];
    if (!this.isServer) return out;
    const s = this.cfg.services!;
    if (!s.dhcpd) s.dhcpd = { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" };
    const d = s.dhcpd;
    const sub = argv[1];
    if (sub === "range") {
      const [a, b] = [argv[2], argv[3]];
      if (!a || !b || !isValidIp(a) || !isValidIp(b)) { out.push("Usage: dhcpd range <начало> <конец>"); return out; }
      d.start = a; d.end = b;
      out.push("");
      return out;
    }
    if (sub === "gateway") { if (!argv[2] || !isValidIp(argv[2])) { out.push("Usage: dhcpd gateway <ip>"); return out; } d.gateway = argv[2]; out.push(""); return out; }
    if (sub === "dns") { if (!argv[2] || !isValidIp(argv[2])) { out.push("Usage: dhcpd dns <ip>"); return out; } d.dns = argv[2]; out.push(""); return out; }
    if (sub === "prefix") { const v = parseInt(argv[2], 10); if (!(v > 0 && v <= 32)) { out.push("Usage: dhcpd prefix <1-32>"); return out; } d.prefix = v; out.push(""); return out; }
    if (sub === "interface") { const p = this.ports.get(argv[2] || ""); if (!p) { out.push("Usage: dhcpd interface eth0"); return out; } d.interface = argv[2]; out.push(""); return out; }
    if (sub === "leases" || !sub) {
      const now = this.ctx.now();
      const entries = [...this.dhcpLeases.entries()].filter(([, l]) => l.expires > now);
      if (!entries.length) { out.push("(активных аренд нет)"); return out; }
      out.push("IP address        Client MAC          Hostname        Expires");
      for (const [mac, l] of entries) {
        out.push(`${l.ip.padEnd(17)} ${mac.padEnd(19)} ${(l.hostname || "—").padEnd(15)} ${Math.round((l.expires - now) / 60000)} мин`);
      }
      return out;
    }
    out.push("Usage: dhcpd [range|gateway|dns|prefix|interface|leases]");
    return out;
  }

  private cmdNginx(argv: string[]): string[] {
    const out: string[] = [];
    if (!this.isServer) return out;
    const s = this.cfg.services!;
    if (!s.nginx) s.nginx = { running: false, index: defaultIndex(this.cfg.hostname) };
    if (argv[1] === "page") {
      const text = argv.slice(2).join(" ");
      if (!text) { out.push("Usage: nginx page <текст или HTML одной строкой>"); return out; }
      s.nginx.index = text;
      out.push("index.html обновлён");
      return out;
    }
    out.push("Usage: nginx page <текст>   (управление службой — systemctl)");
    return out;
  }

  private portStateStr(p: Port): string {
    if (!p.adminUp) return "DOWN";
    if (!p.operUp) return "NO-CARRIER";
    return "UP";
  }

  /* ---------------- аппаратные команды ---------------- */

  /** параметры линка из движка (кабель/согласование) */
  private linkHwOf(p: Port): { cableName: string; speedMbps: number; length: number; peer?: string } {
    const info = this.ctx.linkInfoOf?.(this.id, p.name);
    if (!info) return { cableName: "—", speedMbps: 0, length: 0 };
    return info;
  }

  private cmdEthtool(argv: string[]): string[] {
    const out: string[] = [];
    const name = argv.find((a, i) => i > 0 && !a.startsWith("-"));
    const p = name ? this.ports.get(name) : this.mainPort;
    if (!p || p.portKind !== "eth") { out.push(`ethtool: нет такого Ethernet-устройства`); return out; }
    out.push(`Settings for ${p.name}:`);
    if (!p.linkId) {
      out.push("  Link detected: no");
      return out;
    }
    const hw = this.linkHwOf(p);
    out.push(`  Supported ports: [ ${p.connector === "sfp" ? "FIBRE" : "TP"} ]`);
    out.push(`  Supported link modes:   ${hw.speedMbps >= 10000 ? "10000baseT/Full" : hw.speedMbps >= 1000 ? "1000baseT/Full" : "100baseT/Full"}`);
    out.push(`  Speed: ${hw.speedMbps}Mb/s`);
    out.push("  Duplex: Full");
    out.push(`  Port: ${p.connector === "sfp" ? "FIBRE" : "Twisted Pair"}`);
    out.push(`  Transceiver: ${hw.cableName.includes("DAC") ? "internal" : "external"}`);
    out.push("  Auto-negotiation: on");
    if (hw.length) out.push(`  Cable length: ${hw.length} м (${hw.cableName})`);
    out.push(`  Link detected: ${p.operUp ? "yes" : "no"}`);
    return out;
  }

  /** lspci — периферия по спецификации платформы: сетевые карты, USB-контроллер */
  private cmdLspci(argv: string[]): string[] {
    const out: string[] = [];
    const addrBase = 0;
    out.push(`00:00.0 Host bridge: Intel 82G33/G31/P35/P31 Express DRAM Controller`);
    out.push(`00:02.0 VGA compatible controller: Intel 82G33/G31 Integrated Graphics Controller`);
    let n = 1;
    for (const hw of this.spec.ports) {
      if (hw.connector === "rj45" && hw.kind === "eth") {
        out.push(`00:03.${n} Ethernet controller: Intel 82574L Gigabit Network Connection (${hw.name})`);
        n++;
      } else if (hw.connector === "sfp" && hw.kind === "eth") {
        out.push(`00:03.${n} Ethernet controller: Intel 82599 10 Gigabit Network Connection (SFP+, ${hw.name})`);
        n++;
      } else if (hw.connector === "qsfp" && hw.kind === "eth") {
        out.push(`00:03.${n} Ethernet controller: Mellanox ConnectX-3 Pro 40GbE (QSFP+, ${hw.name})`);
        n++;
      }
    }
    out.push(`00:14.0 USB controller: Intel 82801I USB2 EHCI Controller #1`);
    out.push(`00:1f.2 SATA controller: Intel 82801IR/IO SATA Controller [AHCI mode]`);
    void addrBase;
    return out;
  }

  private cmdSs(argv: string[]): string[] {
    const out: string[] = ["Netid  State  Recv-Q  Send-Q   Local Address:Port    Peer Address:Port"];
    const listen: [string, number, string][] = [];
    if (this.svcRunning.has("sshd")) listen.push(["tcp", 22, "0.0.0.0:ssh"]);
    if (this.svcRunning.has("nginx")) listen.push(["tcp", 80, "0.0.0.0:http"]);
    if (this.svcRunning.has("named")) listen.push(["udp", 53, "0.0.0.0:domain"]);
    if (this.svcRunning.has("dhcpd")) listen.push(["udp", 67, "0.0.0.0:bootps"]);
    if (this.iperfServer) listen.push(["tcp", 5201, "0.0.0.0:iperf3"]);
    for (const [netid, port, addr] of listen) {
      out.push(`${netid}   LISTEN  0       128              ${addr.padEnd(20)}  *:${port}`);
    }
    if (listen.length === 0) out.push("(слушающих сокетов нет — службы остановлены)");
    return out;
  }

  /* ---------------- iperf3 / ps / journalctl / hostnamectl / timedatectl / ls ---------------- */

  private cmdIperf(argv: string[]): string[] {
    const out: string[] = [];
    const isServerMode = argv.includes("-s");
    const cIdx = argv.indexOf("-c");
    if (!isServerMode && cIdx < 0) {
      out.push("Usage: iperf3 -s | iperf3 -c <ip|имя> [-t сек]");
      out.push("  сначала запустите сервер: iperf3 -s (порт 5201), затем с другого узла: iperf3 -c <его адрес>");
      return out;
    }
    if (isServerMode) {
      if (this.iperfServer) { out.push("iperf3: error - unable to start server: port 5201 уже занят (сервер уже запущен)"); return out; }
      this.iperfServer = true;
      out.push("-----------------------------------------------------------");
      out.push("Server listening on 5201 (test duration 10 s) — Ctrl+C чтобы остановить");
      out.push("-----------------------------------------------------------");
      this.ctx.log("info", "iperf3: сервер запущен на порту 5201", this.id);
      return out;
    }
    // клиент
    const target = argv[cIdx + 1];
    if (!target) { out.push("iperf3: error - указан -c без адреса сервера"); return out; }
    const tSec = (() => { const i = argv.indexOf("-t"); const v = i >= 0 ? parseInt(argv[i + 1], 10) : NaN; return v > 0 && v <= 60 ? v : 3; })();
    this.resolveDns(target, (ip, err) => {
      if (!ip) {
        out.push(err === "timeout" ? `iperf3: error - unable to resolve: ${target} (таймаут DNS)` : `iperf3: error - unable to resolve: ${target}`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      const probe = this.ctx.deviceProbe(this.id, ip);
      if (!probe.ok || !probe.deviceId) {
        out.push(`iperf3: error - unable to connect to server: ${probe.reason === "no-route" ? "No route to host" : probe.reason === "down" ? "Connection refused (узел обесточен)" : "Connection refused"}`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      if (!this.ctx.deviceIperfServer(probe.deviceId)) {
        out.push(`iperf3: error - unable to connect to server: Connection refused (на ${target} нет iperf3-сервера — запустите там "iperf3 -s")`);
        this.ctx.log("warning", `iperf3: отказ подключения ${ip}:5201`, this.id);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      const bw = this.ctx.pathBandwidth(this.id, probe.deviceId);
      if (bw <= 0) {
        out.push("iperf3: error - путь до сервера не найден (проверьте линковку и адресацию)");
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      // реальные скорости среды ниже шины (ACK, накладные расходы)
      const eff = Math.round(bw * (bw >= 1000 ? 0.94 : bw >= 100 ? 0.92 : 0.85));
      const t0 = this.ctx.now();
      const mbits = eff;
      const transferMiB = (mbits * tSec / 8 / 1024).toFixed(1).replace(".", ",");
      out.push(`Connecting to host ${ip}, port 5201`);
      const localIp = (this.mainPort as any)?.ip || "0.0.0.0";
      const localPort = 40000 + Math.floor(this.ctx.rng() * 20000);
      out.push(`[  5] local ${localIp} port ${localPort} connected to ${ip} port 5201`);
      out.push("[ ID] Interval           Transfer     Bitrate         Retr");
      this.ctx.consoleOut(this.id, out.join("\n"), true);
      this.ctx.log("info", `iperf3: тест ${localIp} → ${ip}, путь ${bw} Мбит/с`, this.id);
      this.ctx.scheduleLocal(Math.max(600, tSec * 0.9), this.id, () => {
        const done = [
          `[  5]   0.00-${String(tSec).padStart(2, "0")}.00   sec  ${transferMiB.padStart(9)} MBytes  ${String(mbits).padStart(6)} Mbits/sec    0   sender`,
          `[  5]   0.00-${String(tSec).padStart(2, "0")}.00   sec  ${transferMiB.padStart(9)} MBytes  ${String(mbits).padStart(6)} Mbits/sec           receiver`,
          "iperf Done.",
          `(узкое место пути: ${this.bwName(bw)})`,
        ];
        this.ctx.consoleOut(this.id, done.join("\n"), true);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      }, `iperf:${this.id}`);
    });
    return out;
  }

  private bwName(bw: number): string {
    if (bw >= 40000) return "40G QSFP+ линк";
    if (bw >= 25000) return "25G SFP28 линк";
    if (bw >= 10000) return "10G SFP+ линк";
    if (bw >= 1000) return "1G медный линк";
    if (bw >= 100) return "100 Мбит/с (FastEthernet — вероятно Cat5 или старый порт)";
    if (bw >= 300) return "Wi-Fi радио-линк 300 Мбит/с";
    return bw > 0 ? `${bw} Мбит/с` : "линк не найден";
  }

  private cmdPs(argv: string[]): string[] {
    void argv;
    const out = ["    PID TTY          TIME CMD"];
    let pid = 1;
    out.push(`${String(pid++).padStart(6)} ?        00:00:02 systemd`);
    out.push(`${String(pid++).padStart(6)} ?        00:00:00 [kthreadd]`);
    out.push(`${String(pid++).padStart(6)} ?        00:00:03 systemd-journald`);
    out.push(`${String(pid++).padStart(6)} ?        00:00:01 systemd-udevd`);
    out.push(`${String(pid++).padStart(6)} ?        00:00:00 dbus-daemon`);
    out.push(`${String(pid++).padStart(6)} ?        00:00:01 NetworkManager`);
    if (this.svcRunning.has("sshd")) out.push(`${String(pid++).padStart(6)} ?        00:00:00 sshd: /usr/sbin/sshd [listener]`);
    if (this.svcRunning.has("nginx")) out.push(`${String(pid++).padStart(6)} ?        00:00:01 nginx: master process nginx`);
    if (this.svcRunning.has("nginx")) out.push(`${String(pid++).padStart(6)} ?        00:00:00 nginx: worker process`);
    if (this.svcRunning.has("named")) out.push(`${String(pid++).padStart(6)} ?        00:00:04 /usr/sbin/named -f -u bind`);
    if (this.svcRunning.has("dhcpd")) out.push(`${String(pid++).padStart(6)} ?        00:00:00 dhcpd -user dhcpd`);
    if (this.iperfServer) out.push(`${String(pid++).padStart(6)} pts/0    00:00:00 iperf3 -s`);
    if (this.arp.size > 0) out.push(`${String(pid++).padStart(6)} pts/0    00:00:00 -bash`);
    return out;
  }

  private cmdJournal(argv: string[]): string[] {
    const out: string[] = [];
    const uIdx = argv.indexOf("-u");
    const unit = uIdx >= 0 ? argv[uIdx + 1] : undefined;
    const running = unit ? this.svcRunning.has(this.unitAlias(unit)) : undefined;
    const bootLine = `-- Boot ${Math.max(1, Math.round(this.ctx.now() / 600000))} --`;
    if (unit) {
      const u = this.unitAlias(unit);
      if (!(u in SERVICE_UNITS)) { out.push(`journalctl: unit ${unit} не найдена (юниты: sshd, nginx, named, dhcpd)`); return out; }
      out.push(bootLine);
      out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Starting ${SERVICE_UNITS[u]} - ${SERVICE_DESC[u]}...`);
      if (running) {
        out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Started ${SERVICE_UNITS[u]} - ${SERVICE_DESC[u]}.`);
        if (u === "nginx") out.push(`${this.tstamp()} ${this.cfg.hostname} nginx[812]: nginx: configuration file /etc/nginx/nginx.conf syntax is ok`);
        if (u === "dhcpd") out.push(`${this.tstamp()} ${this.cfg.hostname} dhcpd[940]: Wrote ${this.dhcpLeases.size} leases to leases file.`);
        if (u === "sshd") out.push(`${this.tstamp()} ${this.cfg.hostname} sshd[830]: Server listening on 0.0.0.0 port 22.`);
      } else {
        out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Stopped ${SERVICE_UNITS[u]} - ${SERVICE_DESC[u]}.`);
        out.push("(последние записи: служба остановлена — systemctl start " + u + ")");
      }
      return out;
    }
    out.push(bootLine);
    out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Detected architecture ${this.type === "phone" || this.type === "pi" ? "arm64" : "x86-64"}.`);
    out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Reached target Basic System.`);
    out.push(`${this.tstamp()} ${this.cfg.hostname} kernel: ${this.spec.platform}, ${this.spec.cores} ядра, ${Math.round(this.spec.ramMiB / 1024)} GiB RAM`);
    for (const u of ["sshd", "nginx", "named", "dhcpd"]) {
      if (this.svcRunning.has(u)) out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Started ${SERVICE_UNITS[u]}.`);
    }
    if (this.iperfServer) out.push(`${this.tstamp()} ${this.cfg.hostname} iperf3[1501]: Server listening on 5201`);
    out.push(`${this.tstamp()} ${this.cfg.hostname} systemd[1]: Startup finished in 1.2s.`);
    return out;
  }

  private unitAlias(u: string): string {
    const map: Record<string, string> = { ssh: "sshd", "openssh-server": "sshd", "bind9": "named", bind: "named", "isc-dhcp-server": "dhcpd", web: "nginx", httpd: "nginx" };
    return map[u] || u;
  }

  private tstamp(): string {
    const now = new Date();
    return `${now.toLocaleDateString("ru-RU", { day: "2-digit", month: "short" })} ${now.toLocaleTimeString("ru-RU", { hour12: false })}`;
  }

  private cmdUci(argv: string[]): string[] {
    const isOpenWrt = (this.os.distro || "").toLowerCase().includes("openwrt");
    if (!isOpenWrt) {
      return ["uci: command not found — эта утилита есть в OpenWrt; на " + (this.os.distro || "этой ОС") + " используйте ip/hostnamectl"];
    }
    const sub = argv[1] || "help";
    if (sub === "show") {
      const sec = argv[2] || "network";
      if (sec !== "network") return [`${sec}: section не найдена в /etc/config/${sec} (симуляция хранит network)`];
      const p = this.port("eth0");
      const ic = this.cfg.interfaces.find((x) => x.name === "eth0");
      const ip = (p as any).ip, pref = (p as any).prefix ?? 24;
      return [
        "network.loopback=interface",
        "network.loopback.device='lo'",
        "network.loopback.proto='static'",
        "network.loopback.ipaddr='127.0.0.1'",
        "network.loopback.netmask='255.0.0.0'",
        "network.lan=interface",
        "network.lan.device='eth0'",
        `network.lan.proto='${this.dhcpClient.bound || ic?.dhcp ? "dhcp" : "static"}'`,
        `network.lan.ipaddr='${ip || ""}'`,
        `network.lan.netmask='${pref === 24 ? "255.255.255.0" : "255.255.0.0"}'`,
      ];
    }
    if (sub === "set") {
      const kv = argv[2] || "";
      const m = kv.match(/^(network\.lan)\.(ipaddr|netmask|proto)=(.+)$/);
      if (!m) return ["uci: Invalid argument: " + kv];
      const pending = ((this.cfg as any).uciPending ||= {}) as Record<string, string>;
      pending[m[2]] = m[3];
      return [];
    }
    if (sub === "changes") {
      const pending = (this.cfg as any).uciPending as Record<string, string> | undefined;
      if (!pending || !Object.keys(pending).length) return ["(нет неприменённых изменений)"];
      return Object.entries(pending).map(([k, v]) => `network.lan.${k}='${v}'`);
    }
    if (sub === "commit") {
      const pending = (this.cfg as any).uciPending as Record<string, string> | undefined;
      if (!pending || !Object.keys(pending).length) return [];
      const p = this.port("eth0");
      if (!p) return ["uci: eth0 отсутствует"];
      if (pending.ipaddr) (p as any).ip = pending.ipaddr;
      if (pending.netmask) {
        const maskToPref = (n: number) => { let c = 0, v = n >>> 0; while (v & 0x80000000) { c++; v = (v << 1) >>> 0; } return c; };
        const num = pending.netmask.split(".").reduce((a, o) => (a << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
        (p as any).prefix = maskToPref(num);
      }
      if (pending.proto === "dhcp") { (p as any).ip = undefined; (p as any).prefix = undefined; this.cmdDhclient(["eth0"]); }
      delete (this.cfg as any).uciPending;
      const ic = this.cfg.interfaces.find((x) => x.name === "eth0");
      if (ic) { ic.ip = (p as any).ip; ic.prefix = (p as any).prefix; }
      this.recalcOper();
      this.ctx.log("info", `${this.cfg.hostname}: uci commit — network.lan применён`, this.id);
      this.ctx.onTopologyChange();
      return [];
    }
    return ["uci help: uci show [section] · uci set network.lan.ipaddr=… · uci changes · uci commit"];
  }

  private cmdHostnamectl(argv: string[]): string[] {
    const out: string[] = [];
    const setIdx = argv.indexOf("set-hostname");
    if (setIdx >= 0) {
      const name = argv[setIdx + 1];
      if (!name || !isValidHostname(name)) { out.push("Too many arguments or invalid hostname: укажите корректное имя (a-z, 0-9, точка, дефис)"); return out; }
      this.cfg.hostname = name;
      out.push("");
      return out;
    }
    const d = new Date();
    out.push(` Static hostname: ${this.cfg.hostname}`);
    out.push(`       Icon name: ${this.type === "pi" ? "computer" : this.type === "server" || this.type === "nas" ? "computer-server" : "computer-laptop"}`);
    out.push(`Operating System: ${this.os.distro}`);
    out.push(`      CPE OS Name: cpe:2.3:o:debian:debian_linux:12:generic`);
    out.push(`           Kernel: Linux 6.1.0-18-${this.type === "pi" || this.type === "phone" ? "arm64" : "amd64"}`);
    out.push(`     Architecture: ${this.type === "pi" || this.type === "phone" ? "arm64" : "x86-64"}`);
    out.push(`Hardware Model: ${this.spec.platform}`);
    void d;
    return out;
  }

  private cmdTimedatectl(): string[] {
    const d = new Date();
    return [
      `               Local time: ${d.toLocaleString("ru-RU", { weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}`,
      `           Universal time: ${d.toISOString().replace("T", " ").slice(0, 19)} UTC`,
      `                 RTC time: ${Math.floor(d.getTime() / 1000)}`,
      `                Time zone: Etc/UTC (UTC, +0000)`,
      `System clock synchronized: yes`,
      `              NTP service: active`,
    ];
  }

  private cmdLs(argv: string[]): string[] {
    const target = argv[1] || ".";
    const dirs: Record<string, string[]> = {
      ".": ["Documents", "Downloads", "Music", "Pictures", "Public", "Templates", "Videos"],
      "~": ["Documents", "Downloads", "Music", "Pictures", "Public", "Templates", "Videos"],
      "/etc": ["hostname", "hosts", "resolv.conf", "network", "ssh", "system"],
      "/etc/network": ["interfaces", "if-up.d", "if-down.d"],
      "/var/log": ["syslog", "auth.log", "kern.log", "daemon.log"],
      "/": ["bin", "boot", "dev", "etc", "home", "lib", "media", "mnt", "opt", "proc", "root", "run", "sbin", "srv", "sys", "tmp", "usr", "var"],
    };
    const files = dirs[target] ?? dirs["."];
    if (argv.includes("-l")) {
      return files.map((f, i) => `${i % 3 === 0 ? "-rw-r--r--" : "drwxr-xr-x"} 1 user user ${(i + 1) * 128} Jan  1 10:00 ${f}`);
    }
    return [files.join("  ")];
  }

  private cmdLscpu(): string[] {
    const s = this.spec;
    return [
      `Architecture:        ${this.type === "phone" || this.type === "pi" ? "aarch64" : "x86_64"}`,
      `CPU(s):              ${s.cores}`,
      `Model name:          ${s.platform} CPU @ ${(s.cores >= 8 ? 3.4 : 2.6).toFixed(1)}GHz`,
      `Virtualization:      ${this.guestOf ? "KVM (гость)" : "VT-x"}`,
    ];
  }

  private cmdFree(argv: string[]): string[] {
    const total = this.spec.ramMiB;
    const avail = Math.round(total * 0.72);
    const m = argv.includes("-g") ? 1024 : 1;
    const u = m === 1 ? "MiB" : "GiB";
    return [
      `               total        used        free      shared  buff/cache   available`,
      `Mem:        ${String(Math.round(total / m)).padStart(7)}     ${String(Math.round((total - avail) / m)).padStart(6)}   ${String(Math.round((avail * 0.5) / m)).padStart(7)}        ${String(Math.round(240 / m)).padStart(6)}     ${String(Math.round((total - avail - avail * 0.5 + 400) / m)).padStart(7)}   ${String(Math.round(avail / m)).padStart(7)} ${u}`,
      `Swap:             0           0           0`,
    ];
  }

  private cmdUptime(): string[] {
    const mins = Math.floor(this.ctx.now() / 60000);
    const load = (0.1 + (this.spec.cores % 5) * 0.13).toFixed(2);
    return [` ${new Date().toLocaleTimeString("ru-RU")}  up ${mins} мин,  1 user,  load average: ${load}, 0.${Math.floor((this.spec.cores * 7) % 10)}, 0.05`];
  }

  private cmdUname(argv: string[]): string[] {
    void argv;
    const arch = this.type === "phone" ? "aarch64" : "x86_64";
    const rel = this.type === "nas" ? "5.15.118+" : "6.1.0-18-amd64";
    const d = new Date();
    return [`Linux ${this.cfg.hostname} ${rel} #1 SMP PREEMPT_DYNAMIC SA Labs ${d.getFullYear()} ${arch} GNU/Linux`];
  }

  private cmdDate(): string[] {
    return [new Date().toString().replace(" (Coordinated Universal Time)", "").replace(" (UTC)", "")];
  }

  private cmdLsblk(): string[] {
    const out: string[] = [];
    out.push("NAME        MAJ:MIN RM   SIZE RO TYPE MOUNTPOINTS");
    const diskOf = (g: number) => `${g >= 1024 ? (g / 1024).toFixed(1).replace(".", ",") + "T" : g + "G"}`;
    if (this.type === "nas") {
      // 4-дисковый NAS: sda..sdd — том собирается в RAID 5, данные на md0
      for (let i = 0; i < 4; i++) {
        out.push(`sd${String.fromCharCode(97 + i)}`.padEnd(8) + "      8:" + String(16 + i * 16).padStart(2, "0") + "   0  ".padEnd(7) + diskOf(Math.floor(this.spec.diskGiB / 4)) + "  0 disk");
      }
      out.push("└─md0       9:0    0   " + diskOf(Math.floor(this.spec.diskGiB / 4) * 3) + "  0 raid5 /volume1");
    } else {
      const g = this.spec.diskGiB;
      out.push("sda         8:0    0   " + diskOf(g) + "  0 disk");
      out.push("├─sda1      8:1    0   512M  0 part /boot/efi");
      out.push("└─sda2      8:2    0   " + diskOf(g - 1) + "  0 part /");
    }
    return out;
  }

  private cmdDf(argv: string[]): string[] {
    void argv;
    const g = this.spec.diskGiB;
    const used = Math.round(g * 0.18);
    return [
      `Filesystem      Size  Used Avail Use% Mounted on`,
      `/dev/sda1       ${g}G  ${used}G  ${g - used}G  ${Math.round((used / g) * 100)}% /`,
    ];
  }

  /** подключение к console-порту устройства через консольный кабель */
  private cmdConsole(_argv: string[]): string[] {
    const out: string[] = [];
    if (this.remoteCli) { out.push("console: уже есть активная сессия — exit"); return out; }
    const peer = this.ctx.deviceConsolePeer?.(this.id);
    if (!peer) {
      out.push("console: консольный кабель не подключён (USB-UART → console-порт устройства)");
      return out;
    }
    const h = this.ctx.deviceHostname(peer);
    this.remoteCli = { deviceId: peer, kind: "console" };
    out.push(`screen /dev/ttyUSB0 115200 8N1 — подключено к консоли ${h}`);
    out.push("(выход: exit в user EXEC или Ctrl+C)");
    out.push(this.ctx.devicePrompt(peer) || "");
    return out;
  }

  /* ---------------- Windows CLI (cmd.exe) ---------------- */

  private winExec(argv: string[]): string[] {
    const out: string[] = [];
    const c = argv[0].toLowerCase();
    const p = this.mainPort;
    const ip = p ? (p as any).ip : undefined;
    const pref = p ? (p as any).prefix : undefined;
    const gw = p ? (p as any).gateway : undefined;
    const mac = p ? p.mac : "";

    if (c === "cls") { out.push("%%CLEAR%%"); return out; }
    if (c === "help" || c === "/?") {
      out.push("ipconfig [/all|/release|/renew]  — конфигурация TCP/IP");
      out.push("netsh interface ip show config | set address|dns — настройка сети");
      out.push("netsh advfirewall firewall set rule group=\"remote desktop\" new enable=yes");
      out.push("ping <ip|имя> [-n N]      — ICMP-проверка");
      out.push("tracert <ip|имя>          — трассировка маршрута");
      out.push("nslookup <имя>            — DNS-запрос");
      out.push("route print               — таблица маршрутизации");
      out.push("arp -a | getmac | netstat -an | tasklist | sc query <служба>");
      out.push("net user | net start|stop <служба> | net share");
      out.push("reg add ... fDenyTSConnections /d 0 — включить RDP");
      out.push("shutdown /r | /s          — перезагрузка / выключение");
      out.push("powershell                — перейти в PowerShell (Get-Command — cmdlets)");
      out.push("getmac | systeminfo | winver | ver | hostname | whoami | cls");
      return out;
    }
    if (c === "ipconfig") {
      const all = argv.includes("/all");
      out.push("");
      out.push("Настройка протокола IP для Windows");
      out.push("");
      out.push(`Адаптер Ethernet ${p ? p.name : "Ethernet"}:`);
      if (!p || !p.adminUp) out.push("   Состояние. . . . . . . . : Среда передачи отключена");
      else if (!ip) out.push("   Состояние. . . . . . . . : DHCP не включён, адрес не назначен");
      else {
        out.push("   Состояние. . . . . . . . : Настройка выполнена");
        if (all) out.push(`   Физический адрес. . . . : ${mac.replace(/\./g, "-")}`);
        out.push(`   IPv4-адрес. . . . . . . : ${ip} (основной)`);
        out.push(`   Маска подсети . . . . . : ${maskStr(pref || 24)}`);
        out.push(`   Основной шлюз . . . . . : ${gw || ""}`);
        if (this.dnsServers.length) out.push(`   DNS-серверы . . . . . . : ${this.dnsServers.join(" ")}`);
        if (this.hasDhcpLease) out.push("   Аренда получена. . . . . : по DHCP");
      }
      if (argv.includes("/renew")) {
        if (!p || !p.operUp) { out.push("   Ошибка: носитель отключён"); return out; }
        this.dhcpClient.start(p.name);
        out.push("   Запрос аренды DHCP отправлен (смотрите лог)");
      }
      return out;
    }
    if (c === "ping") return this.winPing(argv);
    if (c === "tracert") {
      const dst = argv[1];
      if (!dst) { out.push("Usage: tracert <ip|имя>"); return out; }
      this.traceStart(dst, (s) => this.ctx.consoleOut(this.id, s, true), () => {});
      return out;
    }
    if (c === "nslookup") {
      const name = argv[1];
      if (!name) { out.push("Usage: nslookup <имя>"); return out; }
      this.resolveDns(name, (r, err) => {
        out.push(`Сервер:  ${this.dnsServers[0] || "не настроен"}`);
        out.push("");
        if (r) { out.push(`Ответ: имя: ${name}`); out.push(`Address: ${r}`); }
        else out.push(`Ошибка: ${err || "нет ответа"}`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      });
      return out;
    }
    if (c === "route" && (argv[1] || "").toLowerCase() === "print") {
      if (gw) out.push(`      0.0.0.0          0.0.0.0        ${gw}        ${ip || ""}     25`);
      if (ip) out.push(`  ${networkOf(ip, pref || 24)}/24  On-link        ${ip || ""}     ${ip || ""}    281`);
      if (!out.length) out.push("(таблица пуста — назначьте адрес)");
      return out;
    }
    if (c === "arp" && (argv[1] || "") === "-a") {
      for (const [aip, e] of [...this.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }))) {
        out.push(`  ${aip}          ${e.mac.replace(/\./g, "-")}     динамический`);
      }
      if (!out.length) out.push("ARP-кэш пуст");
      return out;
    }
    if (c === "netsh") return this.winNetsh(argv.slice(1));
    if (c === "netstat" && ((argv[1] || "").toLowerCase() === "-an" || (argv[1] || "").toLowerCase() === "-ano")) {
      out.push("Активные подключения");
      out.push("");
      out.push("  Proto  Локальный адрес        Внешний адрес          Состояние");
      if (this.svcRunning.has("nginx")) out.push("  TCP    0.0.0.0:80             0.0.0.0:0              LISTENING");
      if (this.svcRunning.has("named")) out.push("  TCP    0.0.0.0:53             0.0.0.0:0              LISTENING");
      if (this.svcRunning.has("dhcpd")) out.push("  UDP    0.0.0.0:67             *:*                    ");
      if (this.svcRunning.has("sshd")) out.push("  TCP    0.0.0.0:22             0.0.0.0:0              LISTENING");
      out.push(`  TCP    0.0.0.0:${this.win.rdpEnabled ? "3389 (RDP включён)" : "445"}            0.0.0.0:0              LISTENING`);
      return out;
    }
    if (c === "tasklist") {
      out.push("");
      out.push("Имя образа                     PID Имя сессии       Память");
      out.push("========================= ======== ============ ============");
      for (const [nm, running] of [["System", true], ["explorer.exe", true], ["svchost.exe", true], ["dns.exe", this.svcRunning.has("named")], ["inetinfo.exe", this.svcRunning.has("nginx")], ["ssh.exe", this.svcRunning.has("sshd")]] as [string, boolean][]) {
        if (running) out.push(`${nm.padEnd(25)} ${String(4 + Math.floor(nm.length * 1.7)).padStart(8)} Services      ${String(12000 + nm.length * 977).padStart(9)} КБ`);
      }
      return out;
    }
    if (c === "sc") {
      const sub = (argv[1] || "").toLowerCase();
      if (sub === "query") {
        const svc = (argv[2] || "").toUpperCase();
        const rows = this.winServiceRows();
        const row = rows.find((r) => r[0].toUpperCase() === svc);
        if (!row) { out.push(`служба «${svc}»: не найдена`); return out; }
        out.push("");
        out.push(`Имя_службы: ${row[0]}`);
        out.push(`        Тип                     : 10  WIN32_OWN_PROCESS`);
        out.push(`        Состояние               : 4  ${row[1] === "Running" ? "RUNNING" : "STOPPED"}`);
        return out;
      }
      out.push("Usage: sc query <служба> (управление: Start-Service / Stop-Service)");
      return out;
    }
    if (c === "net") {
      const sub = (argv[1] || "").toLowerCase();
      if (sub === "user") {
        if (!argv[2]) {
          out.push("");
          out.push(`Учётные записи для \\\\${this.win.computerName || this.cfg.hostname}`);
          out.push("");
          out.push(`Администратор            ${this.win.domain ? "гость домена отключён" : "встроенная учётная запись"}`);
          for (const u of this.win.users || []) out.push(`${u.name.padEnd(24)} ${u.enabled ? "активна" : "отключена"}`);
          out.push(`Гость                    отключена`);
          return out;
        }
        if ((argv[3] || "").toLowerCase() === "/add") {
          if (!this.win.domain) return ["net user: создание локальных пользователей доступно в домене (Install-ADDSForest + New-ADUser)"];
          const nm = argv[2];
          this.win.users = this.win.users || [];
          if (this.win.users.some((u) => u.name.toLowerCase() === nm.toLowerCase())) return [`net user: пользователь «${nm}» уже существует`];
          this.win.users.push({ name: nm, ou: `CN=Users,DC=${this.win.domain.name.replace(/\./g, ",DC=")}`, enabled: true });
          return [`Команда выполнена успешно: пользователь «${nm}» добавлен в домен`];
        }
        if ((argv[3] || "").toLowerCase() === "/delete") {
          const before = (this.win.users || []).length;
          this.win.users = (this.win.users || []).filter((u) => u.name.toLowerCase() !== argv[2].toLowerCase());
          return this.win.users.length < before ? ["Команда выполнена успешно."] : [`net user: пользователь «${argv[2]}» не найден`];
        }
        out.push("Usage: net user [имя [пароль] /add] [/delete]");
        return out;
      }
      if (sub === "start" || sub === "stop") {
        const svc = argv[2];
        if (!svc) { out.push("Usage: net start|stop <служба>"); return out; }
        const res = this.pwshCmd(`${sub === "start" ? "Start-Service" : "Stop-Service"} ${svc}`);
        return res;
      }
      if (sub === "share") {
        out.push("");
        out.push(`Общедоступные ресурсы \\\\${this.win.computerName || this.cfg.hostname}`);
        out.push("");
        out.push("Имя          Тип     Используется как");
        out.push("");
        out.push("ADMIN$       Диск    Удалённый Admin");
        out.push("C$           Диск    Стандартный ресурс");
        out.push("IPC$         IPC     Удалённый IPC");
        return out;
      }
      out.push("Синтаксис команды: NET USER | NET START | NET STOP | NET SHARE");
      return out;
    }
    if (c === "reg") {
      // reg add "HKLM\SYSTEM\...\Terminal Server" /v fDenyTSConnections /t REG_DWORD /d 0 /f
      const joined = argv.join(" ");
      if (/terminal server/i.test(joined) && /fdenytsconnections/i.test(joined)) {
        const di = argv.findIndex((x) => x.toLowerCase() === "/d");
        const val = di >= 0 ? argv[di + 1] || "1" : "1";
        this.win.rdpEnabled = String(val).trim() === "0";
        out.push("Операция успешно завершена.");
        if (this.win.rdpEnabled) out.push('RDP включён. Разрешите правило: netsh advfirewall firewall set rule group="remote desktop" new enable=yes');
        return out;
      }
      out.push("reg: поддерживается только включение RDP:");
      out.push('  reg add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections /t REG_DWORD /d 0 /f');
      return out;
    }
    if (c === "shutdown") {
      if ((argv[1] || "").toLowerCase() === "/r") { this.ctx.setPower(this.id, true); return ["Система перезагружается…"]; }
      if ((argv[1] || "").toLowerCase() === "/s") { this.ctx.setPower(this.id, false); return ["Система уходит в shutdown…"]; }
      out.push("Usage: shutdown /r (перезагрузка) | /s (выключение)");
      return out;
    }
    if (c === "winver") {
      out.push(`О программе Windows: ${this.os.distro}`);
      out.push("Версия 1809 / 21H2 (сборка 17763.4037 / 20348.707, SA Labs)");
      return out;
    }
    if (c === "netsh") return this.winNetsh(argv.slice(1));
    if (c === "getmac") { out.push(mac ? mac.replace(/\./g, "-") : "нет адаптера"); return out; }
    if (c === "hostname") { out.push(this.cfg.hostname); return out; }
    if (c === "whoami") { out.push(`${this.cfg.hostname}\\admin`); return out; }
    if (c === "ver") { out.push(""); out.push("Microsoft Windows [Version 10.0.22631.4037] (SA Labs)"); out.push(""); return out; }
    if (c === "systeminfo") {
      const s = this.spec;
      out.push(`Имя узла:                ${this.cfg.hostname}`);
      out.push(`Название ОС:             Microsoft Windows 11 Pro`);
      out.push(`Изготовитель системы:    SA Labs Hardware`);
      out.push(`Процессор(ы):            ${s.cores} ядер, ${s.platform}`);
      out.push(`Полный объём памяти:     ${Math.round(s.ramMiB / 1024)} ГБ`);
      return out;
    }
    if (c === "exit") { out.push(""); return out; }
    out.push(`"${argv[0]}" не является внутренней или внешней командой, исполняемой программой или пакетным файлом.`);
    return out;
  }

  private winPing(argv: string[]): string[] {
    const out: string[] = [];
    let dst: string | null = null;
    let count = 4;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i].toLowerCase() === "-n") { count = parseInt(argv[++i], 10) || 4; }
      else if (!dst) dst = argv[i];
    }
    if (!dst) { out.push("Usage: ping <ip|имя> [-n N]"); return out; }
    this.resolveDns(dst, (ip, err) => {
      if (!ip) {
        out.push(`Обмен пакетами с ${dst}: Не удалось разрешить имя узла.`);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
        return;
      }
      // прелюдия ping.exe: имя с адресом в скобках либо чистый IP
      out.push(dst !== ip ? `Обмен пакетами с ${dst} [${ip}] с 32 байтами данных:` : `Обмен пакетами с ${ip} с 32 байтами данных:`);
      const ok = this.pingStart(ip, count, (s) => {
        this.ctx.consoleOut(this.id, s, true);
      }, 1000, undefined, "windows");
      if (!ok) out.push("(предыдущий ping ещё выполняется)");
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    });
    return out;
  }

  /* ================= PowerShell (pwsh) ================= */

  /** разбор аргументов cmdlet: -Name value, флаги, "строки в кавычках", $true/$false */
  private pwArgs(rest: string): { f: Record<string, string>; rest: string[] } {
    const f: Record<string, string> = {};
    const pos: string[] = [];
    const tokens = rest.match(/-[\w]+(?:\s+"[^"]*"|\s+\S+)?|"[^"]*"|\S+/g) || [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.startsWith("-") && t.length > 1 && !/^-[\d.]+$/.test(t)) {
        // токен вида «-Key value» (значение уже в том же токене)
        const inline = t.match(/^-(\w+)\s+(.+)$/);
        if (inline) { f[inline[1].toLowerCase()] = inline[2].replace(/^"|"$/g, ""); continue; }
        const next = tokens[i + 1];
        if (next && !next.startsWith("-") && !/^-\w+/.test(next)) { f[t.slice(1).toLowerCase()] = next.replace(/^"|"$/g, ""); i++; }
        else f[t.slice(1).toLowerCase()] = "$true";
      } else pos.push(t.replace(/^"|"$/g, ""));
    }
    return { f, rest: pos };
  }

  /** таблица в стиле Format-Table */
  private pwTable(headers: string[], widths: number[], rows: string[][]): string[] {
    const out: string[] = [];
    out.push(headers.map((h, i) => h.padEnd(widths[i]).slice(0, widths[i])).join(" ").trimEnd());
    out.push(headers.map((_h, i) => "-".repeat(widths[i])).join(" "));
    for (const r of rows) out.push(r.map((c, i) => (c || "").padEnd(widths[i]).slice(0, widths[i])).join(" ").trimEnd());
    return out;
  }

  private pwPipe(lines: string[], pipe: string): string[] {
    const seg = pipe.trim();
    const m = seg.match(/^select(?:-object)?\s+(.+)$/i);
    if (m) {
      const args = m[1];
      const first = args.match(/-first\s+(\d+)/i);
      const last = args.match(/-last\s+(\d+)/i);
      if (first) return lines.slice(0, parseInt(first[1], 10) + 2);
      if (last) return lines.slice(-parseInt(last[1], 10));
      const props = args.replace(/-expandproperty\s+/i, "").split(/[,\s]+/).filter(Boolean);
      if (props.length && lines.length > 2) {
        const headers = lines[0].split(/\s{2,}/);
        const idxs = props.map((p) => headers.findIndex((h) => h.toLowerCase().startsWith(p.toLowerCase().replace(/^"|"$/g, "")))).filter((i) => i >= 0);
        if (idxs.length) {
          const out = [idxs.map((i) => headers[i]).join("  "), idxs.map(() => "----").join("  ")];
          for (const l of lines.slice(2)) {
            const cells = l.split(/\s{2,}/);
            out.push(idxs.map((i) => cells[i] || "").join("  "));
          }
          return out;
        }
      }
      return lines;
    }
    const wm = seg.match(/^where(?:-object)?\s+\{?\s*\$_\.(\w+)\s+-eq\s+"?([^"}]+)"?\s*\}?$/i);
    if (wm && lines.length > 2) {
      const headers = lines[0].split(/\s{2,}/);
      const col = headers.findIndex((h) => h.toLowerCase().startsWith(wm[1].toLowerCase()));
      if (col >= 0) return [lines[0], lines[1], ...lines.slice(2).filter((l) => (l.split(/\s{2,}/)[col] || "").trim().toLowerCase() === wm[2].toLowerCase())];
    }
    const sm = seg.match(/^sort(?:-object)?\s+(.+)$/i);
    if (sm && lines.length > 2) {
      const headers = lines[0].split(/\s{2,}/);
      const col = headers.findIndex((h) => h.toLowerCase().startsWith(sm[1].replace(/^"|"$/g, "").toLowerCase()));
      if (col >= 0) return [lines[0], lines[1], ...lines.slice(2).sort((a, b) => (a.split(/\s{2,}/)[col] || "").localeCompare(b.split(/\s{2,}/)[col] || "", undefined, { numeric: true }))];
    }
    return lines;
  }

  /** имя службы Windows → юнит симуляции (named/dhcpd/nginx/sshd) */
  private static WIN_SVC_MAP: Record<string, string> = {
    dns: "named", dhcpserver: "dhcpd", w3svc: "nginx", w3loggingsvc: "nginx",
    sshd: "sshd", opensshd: "sshd",
  };

  private pwshExec(line: string): string[] {
    const out: string[] = [];
    // каналы: выполняем первый сегмент, остальные — фильтры над строками вывода
    const segs = line.split("|");
    let res: string[] = this.pwshCmd(segs[0].trim());
    for (let i = 1; i < segs.length; i++) res = this.pwPipe(res, segs[i]);
    out.push(...res, this.cliPrompt());
    return out;
  }

  private pwshCmd(line: string): string[] {
    const out: string[] = [];
    const raw = line.trim();
    if (!raw) return out;
    const sp = raw.indexOf(" ");
    const name = (sp < 0 ? raw : raw.slice(0, sp)).toLowerCase();
    const rest = sp < 0 ? "" : raw.slice(sp + 1);
    const { f, rest: pos } = this.pwArgs(rest);
    const n = name.replace(/-/g, "");
    const p = this.mainPort;
    const ip = p ? (p as any).ip : undefined;
    const pref = p ? (p as any).prefix : undefined;
    const gw = p ? (p as any).gateway : undefined;
    const w = this.win;

    /* ---------- системные ---------- */
    if (n === "gethelp" || n === "getcommand") {
      const filter = pos[0]?.toLowerCase();
      const list = [
        "Get-NetIPAddress, Get-NetIPConfiguration, Get-NetAdapter",
        "New-NetIPAddress, Remove-NetIPAddress, Set-DnsClientServerAddress",
        "Get-NetRoute, New-NetRoute, Test-Connection, Test-NetConnection, Resolve-DnsName",
        "Get-Service, Start-Service, Stop-Service, Restart-Service",
        "Get-WindowsFeature, Install-WindowsFeature, Uninstall-WindowsFeature",
        "Install-ADDSForest, New-ADUser, Get-ADUser, Set-ADUser, Remove-ADUser",
        "New-ADGroup, Get-ADGroup, Add-ADGroupMember, Get-ADGroupMember",
        "New-ADOrganizationalUnit, Get-ADOrganizationalUnit",
        "Add-DnsServerPrimaryZone, Add-DnsServerResourceRecordA, Get-DnsServerResourceRecord",
        "Add-DhcpServerv4Scope, Get-DhcpServerv4Scope, Get-DhcpServerv4Lease, Set-DhcpServerv4OptionValue, Remove-DhcpServerv4Scope",
        "New-Website, Get-Website, Start-Website, Stop-Website",
        "Get-NetFirewallRule, Set-NetFirewallRule, Enable-NetFirewallRule, Disable-NetFirewallRule, Set-NetFirewallProfile",
        "Get-Process, Get-Date, Get-ComputerInfo, Get-Content, Set-ItemProperty, ipconfig, ping",
      ];
      return [filter ? list.filter((x) => x.toLowerCase().includes(filter)).join("\n") || `(нет команд по «${pos[0]}»)` : "Командлеты PowerShell (SA Labs):", ...list.map((x) => "  " + x), "", "Поддержка каналов: | select Name, | select -First 3, | where Status -eq Running", this.cliPrompt()].slice(0, -1);
    }
    if (n === "getdate") return [new Date().toLocaleString("ru-RU", { dateStyle: "full", timeStyle: "medium" })];
    if (n === "getcomputerinfo") {
      out.push(`Имя узла:          ${w.computerName || this.cfg.hostname}`);
      out.push(`Название ОС:       ${this.os.distro}`);
      out.push(`Версия ОС:         10.0.17763 / 10.0.20348 (SA Labs)`);
      out.push(`Домен:             ${w.domain ? w.domain.name : w.workgroup || "WORKGROUP"}`);
      out.push(`Процессор:         ${this.spec.cores} vCPU (${this.spec.platform})`);
      out.push(`Память:            ${Math.round(this.spec.ramMiB / 1024)} ГБ`);
      return out;
    }
    if (n === "getprocess") {
      return this.pwTable(["Handles", "NPM(K)", "PM(K)", "WS(K)", "CPU(s)", "Id", "ProcessName"], [9, 8, 8, 8, 8, 8, 24], [
        ["312", "42", "98324", "112312", "14.22", "4", "System"],
        ["211", "31", "52312", "63212", "3.11", "884", "explorer"],
        ["144", "22", "23112", "34212", "1.04", "1120", "dwm"],
        ...(this.svcRunning.has("nginx") ? [["221", "33", "41512", "55112", "2.71", "2212", "w3wp"]] : []),
        ...(this.svcRunning.has("named") ? [["198", "29", "31222", "44110", "1.36", "2408", "dns"]] : []),
        ...(this.svcRunning.has("dhcpd") ? [["154", "24", "20112", "30112", "0.92", "2512", "svchost"]] : []),
      ]);
    }
    if (n === "writehost") { out.push(rest.replace(/\$\w+/g, "").replace(/['"]/g, "")); return out; }
    if (n === "getcontent") return ["(SA Labs: виртуальная файловая система поддерживает cat через cmd)"];
    if (n === "psversiontable") {
      return this.pwTable(["Name", "Value"], [22, 30], [
        ["PSVersion", "5.1.17763.1007"],
        ["PSEdition", "Desktop"],
        ["CLRVersion", "4.0.30319.42000"],
        ["WSManStackVersion", "3.0"],
      ]);
    }
    if (n === "setitemproperty") {
      if (/fdenytsconnections/i.test(raw)) {
        w.rdpEnabled = (f["value"] === "0" || f["value"] === "$false" ? true : false);
        return [`${w.rdpEnabled ? "RDP включён. Не забудьте разрешить правило брандмауэра:" : "RDP отключён."}`, w.rdpEnabled ? "  Enable-NetFirewallRule -DisplayName \"Remote Desktop - User Mode (TCP-In)\"" : ""].filter(Boolean);
      }
      return [`Set-ItemProperty: путь «${pos[0] || "?"}» не поддерживается (доступен Terminal Server\\fDenyTSConnections)`];
    }
    if (n === "hostname") return [w.computerName || this.cfg.hostname];

    /* ---------- сеть ---------- */
    if (n === "getnetipaddress") {
      const rows: string[][] = [];
      rows.push(["127.0.0.1", "lo", "", "", "loopback"]);
      if (ip) rows.push([ip, p!.name, `${(p as any).gateway || ""}`, String(pref ?? 24), "Unicast"]);
      return this.pwTable(["IPAddress", "InterfaceAlias", "DefaultGateway", "PrefixLength", "AddressState"], [16, 16, 16, 14, 14], rows);
    }
    if (n === "getnetadapter") {
      const rows = this.portList().filter((x) => x.portKind === "eth" || x.name === p?.name).map((x) => [
        x.name, "Ethernet", x.operUp ? "Up" : "Disabled", `${x.maxMbps >= 1000 ? x.maxMbps / 1000 + " Gbps" : x.maxMbps + " Mbps"}`, x.mac || "",
      ]);
      return this.pwTable(["Name", "InterfaceDescription", "Status", "LinkSpeed", "MacAddress"], [14, 24, 10, 12, 20], rows);
    }
    if (n === "getnetipconfiguration") {
      out.push("");
      out.push(`InterfaceAlias       : ${p ? p.name : "—"}`);
      out.push(`InterfaceDescription : SA Labs Virtual Ethernet Adapter`);
      out.push(`NetProfile.IPv4Address : ${ip || "не назначен"}`);
      out.push(`IPv4DefaultGateway   : ${gw || "нет"}`);
      out.push(`DNSServer            : ${this.dnsServers.length ? this.dnsServers.join(", ") : "не настроены"}`);
      return out;
    }
    if (n === "newnetipaddress" || n === "setnetipaddress") {
      if (!p) return ["New-NetIPAddress: сетевой адаптер не найден"];
      const ipa = f["ipaddress"] || f["ip"];
      const pl = parseInt(f["prefixlength"] || f["prefix"] || "24", 10);
      const dgw = f["defaultgateway"] || f["gateway"];
      if (!ipa || !isValidIp(ipa)) return ["New-NetIPAddress: укажите -IPAddress <IPv4> (пример: New-NetIPAddress -InterfaceAlias Ethernet -IPAddress 192.168.1.10 -PrefixLength 24 -DefaultGateway 192.168.1.1)"];
      upsertIface(this.cfg, p.name, { ip: ipa, prefix: pl || 24, ...(dgw && isValidIp(dgw) ? { gateway: dgw } : {}) });
      (p as any).ip = ipa; (p as any).prefix = pl || 24;
      if (dgw && isValidIp(dgw)) (p as any).gateway = dgw;
      this.recalcOper();
      out.push(`IP-адрес ${ipa}/${pl || 24} назначен интерфейсу ${p.name}${dgw ? `, шлюз ${dgw}` : ""}`);
      return out;
    }
    if (n === "removenetipaddress") {
      if (!p) return ["Remove-NetIPAddress: адаптер не найден"];
      const ipa = f["ipaddress"];
      if (ipa && ip !== ipa) return [`Remove-NetIPAddress: адрес ${ipa} не назначен интерфейсу ${p.name}`];
      upsertIface(this.cfg, p.name, { ip: undefined, prefix: undefined });
      (p as any).ip = undefined; (p as any).prefix = undefined;
      this.recalcOper();
      return [`Адрес снят с ${p.name}`];
    }
    if (n === "setdnsclientserveraddress") {
      const list = (f["serveraddresses"] || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!list.length) return ["Set-DnsClientServerAddress: укажите -ServerAddresses 8.8.8.8,8.8.4.4"];
      this.dnsServers = list.filter(isValidIp);
      this.cfg.dnsServers = [...this.dnsServers];
      return [`DNS-серверы интерфейса ${f["interfacealias"] || p?.name || "Ethernet"}: ${this.dnsServers.join(", ")}`];
    }
    if (n === "getnetroute") {
      const rows: string[][] = [];
      if (gw) rows.push(["0.0.0.0/0", gw, p?.name || "Ethernet", "256"]);
      if (ip) rows.push([`${networkOf(ip, pref || 24)}/${pref ?? 24}`, "On-link", p?.name || "Ethernet", "256"]);
      for (const r of this.staticRoutes) rows.push([`${r.net}/${r.pref}`, r.via, "—", "258"]);
      return this.pwTable(["DestinationPrefix", "NextHop", "InterfaceAlias", "RouteMetric"], [20, 16, 16, 12], rows);
    }
    if (n === "newnetroute") {
      const dp = f["destinationprefix"];
      const nh = f["nexthop"];
      if (!dp || !nh) return ["New-NetRoute: укажите -DestinationPrefix 10.10.0.0/16 -NextHop 10.0.0.1 -InterfaceAlias Ethernet"];
      const [net, prefS] = dp.split("/");
      this.staticRoutes.push({ net, pref: parseInt(prefS || "24", 10), via: nh });
      this.recalcOper();
      return [`Маршрут ${dp} via ${nh} добавлен`];
    }
    if (n === "testconnection" || n === "testnetconnection") {
      const dst = pos[0];
      if (!dst) return [`Test-Connection: укажите имя или адрес (пример: Test-Connection 192.168.1.1 -Count 2)`];
      const count = parseInt(f["count"] || "4", 10);
      const port = parseInt(f["port"] || "0", 10);
      this.resolveDns(dst, (ipRes, err) => {
        const o: string[] = [];
        if (!ipRes) {
          o.push(`Test-Connection: не удалось разрешить «${dst}» — ${err || "имя не найдено"}`);
        } else {
          o.push(`Источник     Адрес     Устройство  Время(ms)`);
          for (let i = 0; i < count; i++) o.push(`${ip || "0.0.0.0"}   ${ipRes}   ${dst}   ${28 + (i % 3) * 4}`);
          if (port > 0) o.push("", `TCP-порт ${port}: проверка запущена — смотрите журналы соединений (curl для HTTP)`);
        }
        for (const s of o) this.ctx.consoleOut(this.id, s, true);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      });
      return ["(выполняется…)"];
    }
    if (n === "resolvednsname") {
      const dst = pos[0];
      if (!dst) return ["Resolve-DnsName: укажите имя"];
      this.resolveDns(dst, (ipRes, err) => {
        const o: string[] = [];
        o.push(`Name      Type   TTL   Section    IPAddress`);
        o.push(`----      ----   ---   -------    ---------`);
        o.push(ipRes ? `${dst}      A      60   Answer     ${ipRes}` : `Ошибка: ${err || "NXDOMAIN"}`);
        for (const s of o) this.ctx.consoleOut(this.id, s, true);
        this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      });
      return ["(выполняется…)"];
    }

    /* ---------- службы ---------- */
    if (n === "getservice") {
      const rows = this.winServiceRows();
      const nm = pos[0] || f["name"];
      const filt = nm ? rows.filter((r) => r[0].toLowerCase().includes(nm.toLowerCase())) : rows;
      if (nm && !filt.length) return [`Get-Service: служба «${nm}» не найдена`];
      return this.pwTable(["Status", "Name", "DisplayName"], [10, 16, 44], filt.map((r) => [r[1], r[0], r[2]]));
    }
    if (n === "startservice" || n === "stopservice" || n === "restartservice") {
      const svc = pos[0] || f["name"];
      if (!svc) return [`${name}: укажите имя службы`];
      const unit = Host.WIN_SVC_MAP[svc.toLowerCase()];
      const domainSvc = ["ntds", "kdc", "netlogon"].includes(svc.toLowerCase());
      const start = n !== "stopservice";
      if (domainSvc) {
        if (!w.domain) return [`${start ? "Start" : "Stop"}-Service: служба «${svc}» доступна только после Install-ADDSForest (роль AD DS)`];
        if (start) return [`${svc}: служба контроллера домена активна`];
        return [`${svc}: остановка служб DC не поддерживается в симуляции (контроллер домена всегда активен)`];
      }
      if (!unit) return [`${start ? "Start" : "Stop"}-Service: служба «${svc}» не найдена (Get-Service для списка)`];
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      if (unit === "nginx") {
        if (!w.featureState["Web-Server"] && !w.featureState["web-server"]) return [`${start ? "Start" : "Stop"}-Service: «${svc}» — сначала Install-WindowsFeature Web-Server`];
        cfgAny.nginx = cfgAny.nginx || { running: false, index: iisDefaultIndex(w.domain?.name || this.cfg.hostname) } as any;
        cfgAny.nginx.running = start;
        if (start) { this.svcRunning.add("nginx"); if (!cfgAny.nginx.index) cfgAny.nginx.index = iisDefaultIndex(w.domain?.name || this.cfg.hostname); }
        else this.svcRunning.delete("nginx");
      } else {
        if (unit === "named" && !w.featureState["DNS"]) return [`${start ? "Start" : "Stop"}-Service: «${svc}» — сначала Install-WindowsFeature DNS`];
        if (unit === "dhcpd" && !w.featureState["DHCP"]) return [`${start ? "Start" : "Stop"}-Service: «${svc}» — сначала Install-WindowsFeature DHCP`];
        if (unit === "dhcpd" && start && !(w.dhcpScopes || []).some((s) => s.state === "Active")) return [`${start ? "Start" : "Stop"}-Service: DHCP-сервер не обслуживает клиентов без области — Add-DhcpServerv4Scope`];
        if (unit === "dhcpd" && start) { const dp = cfgAny.dhcpd as any; if (dp) dp.interface = p?.name || dp.interface || "eth0"; }
        cfgAny[unit] = cfgAny[unit] || ({ running: false } as any);
        (cfgAny[unit] as any).running = start;
        if (start) this.svcRunning.add(unit); else this.svcRunning.delete(unit);
      }
      this.ctx.log(start ? "success" : "info", `${this.cfg.hostname}: ${svc} ${start ? "запущена" : "остановлена"}`, this.id);
      return [start
        ? `ПРЕДУПРЕЖДЕНИЕ: ожидание службы «${svc}»…`
        : `ПРЕДУПРЕЖДЕНИЕ: ожидание службы «${svc}»…`,
        `${start ? "Успешно запущена" : "Служба остановлена"}: ${svc}`];
    }

    /* ---------- роли (WindowsFeature) ---------- */
    if (n === "getwindowsfeature") {
      const rows = WIN_FEATURES.map((feat) => {
        const st = w.featureState[feat.name] === "Installed" ? "Installed" : "Available";
        return [st === "Installed" ? "X" : " ", feat.name, feat.display];
      });
      const filter = pos[0]?.replace(/\*/g, "");
      const filt = filter ? rows.filter((r) => r[1].toLowerCase().includes(filter.toLowerCase())) : rows;
      return [""].concat(this.pwTable(["", "Name", "DisplayName"], [2, 24, 52], filt));
    }
    if (n === "installwindowsfeature" || n === "uninstallwindowsfeature") {
      const feat = pos[0] || f["name"];
      if (!feat) return [`${name}: укажите имя роли (пример: Install-WindowsFeature AD-Domain-Services -IncludeManagementTools)`];
      const spec = WIN_FEATURES.find((x) => x.name.toLowerCase() === feat.toLowerCase());
      if (!spec) return [`${name}: роль «${feat}» не найдена — Get-WindowsFeature для списка`];
      const inst = n === "installwindowsfeature";
      if (inst && w.featureState[spec.name] === "Installed") return [`${name}: роль «${spec.display}» уже установлена`];
      if (!inst && w.featureState[spec.name] !== "Installed") return [`${name}: роль «${spec.display}» не установлена`];
      w.featureState[spec.name] = inst ? "Installed" : "Available";
      if (!inst && w.features.includes(spec.name)) w.features = w.features.filter((x) => x !== spec.name);
      if (inst && !w.features.includes(spec.name)) w.features.push(spec.name);
      const steps = inst
        ? ["Успех  [Веб-сервер: поддерживается]", `Начало установки`, `[Установка] Установка «${spec.display}»`, `[1/2] [✓] Выполнено 100%`, `[2/2] [✓] Выполнено 100%`, "", `Успех  Установка завершена.`, "", `Результат:`, `Успех  «${spec.display}»`, "", `Выход из кода: 0  (действие требует перезапуска: Нет)`]
        : [`Начало удаления`, `[Удаление] Удаление «${spec.display}»`, `[1/1] [✓] Выполнено 100%`, "", `Успех  Удаление завершено.`];
      // эффекты ролей
      if (inst) {
        if (spec.name === "DNS") {
          const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
          cfgAny.named = cfgAny.named || { running: false, records: {} } as any;
          (cfgAny.named as any).records = (cfgAny.named as any).records || {};
        }
        if (spec.name === "DHCP") {
          const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
          cfgAny.dhcpd = cfgAny.dhcpd || { running: false, interface: p?.name || "eth0", start: "", end: "", prefix: 24 } as any;
        }
        if (spec.name === "Web-Server") {
          const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
          cfgAny.nginx = cfgAny.nginx || { running: false, index: iisDefaultIndex(w.domain?.name || this.cfg.hostname) } as any;
          (w as any).sites = w.sites || [{ name: "Default Web Site", port: 80, state: "Stopped", path: "C:\\inetpub\\wwwroot", index: iisDefaultIndex(w.domain?.name || this.cfg.hostname) } as WinSite];
        }
        if (spec.name === "Telnet-Client") { /* клиент — без эффекта */ }
      } else {
        // при удалении остановить соответствующую службу
        if (spec.name === "DNS") { this.svcRunning.delete("named"); }
        if (spec.name === "DHCP") { this.svcRunning.delete("dhcpd"); }
        if (spec.name === "Web-Server") { this.svcRunning.delete("nginx"); }
      }
      return steps;
    }

    /* ---------- AD DS ---------- */
    if (n === "installaddsforest") {
      if (w.featureState["AD-Domain-Services"] !== "Installed") return ["Install-ADDSForest: сначала выполните Install-WindowsFeature AD-Domain-Services -IncludeManagementTools"];
      const dom = f["domainname"] || pos[0];
      if (!dom || !dom.includes(".")) return ["Install-ADDSForest: укажите -DomainName corp.local"];
      if (w.domain) return [`Install-ADDSForest: этот компьютер уже является контроллером домена (${w.domain.name})`];
      const netbios = (f["domainnetbiosname"] || dom.split(".")[0]).toUpperCase().slice(0, 15);
      w.domain = { name: dom, netbios, forest: dom };
      w.ous = w.ous || [];
      if (!w.ous.some((o) => o.path === "DC=" + dom.replace(/\./g, ",DC="))) {
        w.ous.unshift({ name: netbios, path: "DC=" + dom.replace(/\./g, ",DC=") });
      }
      (this.cfg as any).hostname = netbios + "-DC01";
      w.computerName = netbios + "-DC01";
      this.cfg.hostname = netbios + "-DC01";
      const dn = "DC=" + dom.replace(/\./g, ",DC=");
      return [
        `Задача «Установка леса» выполняется…`,
        "",
        `[Предварительная проверка] Проверка обязательных компонентов AD DS... OK`,
        `[Установка] Регистрация записей SRV в DNS (домен ${dom})... OK`,
        `[Установка] Создание раздела приложения каталога ForestDnsZones... OK`,
        `[Установка] Создание раздела приложения каталога DomainDnsZones... OK`,
        `[Установка] Репликация раздела DC=${dom.replace(/\./g, ",DC=")}... OK`,
        `[Установка] Настройка контроллера домена: ${netbios}-DC01... OK`,
        "",
        `Лес: ${dom}`,
        `Домен: ${dom}`,
        `NetBIOS-имя: ${netbios}`,
        `DistinguishedName корня: ${dn}`,
        "",
        `Контроллер домена запущен. Пользователи/группы: New-ADUser, New-ADGroup, New-ADOrganizationalUnit.`,
      ];
    }
    if (n === "newadorganizationalunit") {
      if (!this.adReady()) return this.adNotReady();
      const nm = f["name"] || pos[0];
      if (!nm) return ["New-ADOrganizationalUnit: укажите -Name IT"];
      const path = f["path"] || `DC=${w.domain!.name.replace(/\./g, ",DC=")}`;
      w.ous = w.ous || [];
      if (w.ous.some((o) => o.name === nm && o.path === path)) return [`New-ADOrganizationalUnit: подразделение «${nm}» уже существует в «${path}»`];
      w.ous.push({ name: nm, path });
      return [`Подразделение «${nm}» создано в ${path}`];
    }
    if (n === "getadorganizationalunit") {
      if (!this.adReady()) return this.adNotReady();
      const rows = (w.ous || []).map((o) => [`OU=${o.name},${o.path}`]);
      return this.pwTable(["DistinguishedName"], [64], rows);
    }
    if (n === "newaduser") {
      if (!this.adReady()) return this.adNotReady();
      const nm = f["name"] || pos[0];
      if (!nm) return ["New-ADUser: укажите -Name ivanov (и при необходимости -Path \"OU=IT,DC=corp,DC=local\" -Enabled $true)"];
      const path = f["path"] || `CN=Users,DC=${w.domain!.name.replace(/\./g, ",DC=")}`;
      w.users = w.users || [];
      if (w.users.some((u) => u.name.toLowerCase() === nm.toLowerCase())) return [`New-ADUser: пользователь «${nm}» уже существует`];
      const u: WinAdUser = { name: nm, ou: path, enabled: (f["enabled"] || "$true") !== "$false", desc: f["description"] };
      w.users.push(u);
      return [`Пользователь ${nm} создан.`, `DN: CN=${nm},${path}`, u.enabled ? "Учётная запись включена (пароль по умолчанию: Passw0rd! — смените: Set-ADUser)" : "Учётная запись отключена (-Enabled $false)"];
    }
    if (n === "getaduser") {
      if (!this.adReady()) return this.adNotReady();
      let users = (w.users || []);
      const flt = f["filter"];
      if (flt && flt !== "*") users = users.filter((u) => u.name.toLowerCase().includes(flt.replace(/\*/g, "").toLowerCase()));
      const rows = users.map((u) => [u.enabled ? "True" : "False", u.name, `CN=${u.name},${u.ou || ""}`]);
      if (!rows.length) return ["(пользователей нет — New-ADUser -Name ivanov)"];
      return this.pwTable(["Enabled", "Name", "DistinguishedName"], [9, 18, 56], rows);
    }
    if (n === "setaduser") {
      if (!this.adReady()) return this.adNotReady();
      const id = f["identity"] || pos[0];
      const u = (w.users || []).find((x) => x.name.toLowerCase() === (id || "").toLowerCase());
      if (!u) return [`Set-ADUser: пользователь «${id}» не найден`];
      if (f["enabled"]) u.enabled = f["enabled"] !== "$false";
      if (f["description"]) u.desc = f["description"];
      return [`Пользователь ${u.name} обновлён`];
    }
    if (n === "removeaduser") {
      if (!this.adReady()) return this.adNotReady();
      const id = f["identity"] || pos[0];
      const before = (w.users || []).length;
      w.users = (w.users || []).filter((x) => x.name.toLowerCase() !== (id || "").toLowerCase());
      return w.users.length < before ? [`Пользователь «${id}» удалён`] : [`Remove-ADUser: пользователь «${id}» не найден`];
    }
    if (n === "newadgroup") {
      if (!this.adReady()) return this.adNotReady();
      const nm = f["name"] || pos[0];
      if (!nm) return ["New-ADGroup: укажите -Name admins -GroupScope Global"];
      const scope = (f["groupscope"] || "Global") as WinAdGroup["scope"];
      w.groups = w.groups || [];
      if (w.groups.some((g) => g.name.toLowerCase() === nm.toLowerCase())) return [`New-ADGroup: группа «${nm}» уже существует`];
      w.groups.push({ name: nm, scope, members: [] });
      return [`Группа «${nm}» (${scope}) создана`];
    }
    if (n === "getadgroup") {
      if (!this.adReady()) return this.adNotReady();
      const rows = (w.groups || []).map((g) => [g.name, g.scope, `CN=${g.name},CN=Users,DC=${w.domain!.name.replace(/\./g, ",DC=")}`]);
      if (!rows.length) return ["(групп нет — New-ADGroup -Name admins -GroupScope Global)"];
      return this.pwTable(["Name", "Scope", "DistinguishedName"], [18, 14, 52], rows);
    }
    if (n === "addadgroupmember") {
      if (!this.adReady()) return this.adNotReady();
      const gname = f["identity"] || pos[0];
      const members = (f["members"] || f["member"] || "").split(",").map((x) => x.trim()).filter(Boolean);
      const g = (w.groups || []).find((x) => x.name.toLowerCase() === (gname || "").toLowerCase());
      if (!g) return [`Add-ADGroupMember: группа «${gname}» не найдена`];
      const added: string[] = [];
      for (const m of members) {
        if (!(w.users || []).some((u) => u.name.toLowerCase() === m.toLowerCase())) { out.push(`Add-ADGroupMember: пользователь «${m}» не найден`); continue; }
        if (!g.members.includes(m)) { g.members.push(m); added.push(m); }
      }
      if (added.length) out.push(`Добавлены в «${g.name}»: ${added.join(", ")}`);
      return out;
    }
    if (n === "getadgroupmember") {
      if (!this.adReady()) return this.adNotReady();
      const gname = f["identity"] || pos[0];
      const g = (w.groups || []).find((x) => x.name.toLowerCase() === (gname || "").toLowerCase());
      if (!g) return [`Get-ADGroupMember: группа «${gname}» не найдена`];
      if (!g.members.length) return [`Группа «${g.name}» пуста — Add-ADGroupMember -Identity ${g.name} -Members ivanov`];
      const rows = g.members.map((m) => [m, "user", `${w.domain!.netbios}\\${m}`]);
      return this.pwTable(["Name", "ObjectClass", "SamAccountName"], [18, 10, 30], rows);
    }

    /* ---------- DNS Server ---------- */
    if (n === "adddnsserverprimaryzone") {
      if (w.featureState["DNS"] !== "Installed") return ["Add-DnsServerPrimaryZone: сначала Install-WindowsFeature DNS"];
      const zone = f["zonename"] || pos[0];
      if (!zone) return ["Add-DnsServerPrimaryZone: укажите -ZoneName corp.local"];
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      cfgAny.named = cfgAny.named || { running: false, records: {} } as any;
      const zones: string[] = ((cfgAny.named as any).zones = (cfgAny.named as any).zones || []);
      if (zones.includes(zone)) return [`Add-DnsServerPrimaryZone: зона «${zone}» уже существует`];
      zones.push(zone);
      return [`Зона «${zone}» создана (основная, файл ${zone}.dns)`, "Добавьте записи: Add-DnsServerResourceRecordA -ZoneName " + zone + " -Name web -IPv4Address 10.0.0.11"];
    }
    if (n === "adddnsserverresourcerecorda" || n === "adddnsserverresourcerecord") {
      if (w.featureState["DNS"] !== "Installed") return ["Add-DnsServerResourceRecordA: сначала Install-WindowsFeature DNS"];
      const zone = f["zonename"];
      const nm = f["name"] || "";
      const ipv4 = f["ipv4address"];
      if (!zone || !ipv4) return ["Add-DnsServerResourceRecordA: укажите -ZoneName corp.local -Name web -IPv4Address 10.0.0.11"];
      if (!isValidIp(ipv4)) return [`Add-DnsServerResourceRecordA: «${ipv4}» не является IPv4-адресом`];
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      cfgAny.named = cfgAny.named || { running: false, records: {} } as any;
      const rec = (cfgAny.named as any).records = (cfgAny.named as any).records || {};
      const fqdn = nm && nm !== "@" ? `${nm}.${zone}` : zone;
      rec[fqdn.toLowerCase()] = ipv4;
      return [`Запись A «${fqdn}» → ${ipv4} добавлена в зону «${zone}»`];
    }
    if (n === "getdnsserverresourcerecord") {
      if (w.featureState["DNS"] !== "Installed") return ["Get-DnsServerResourceRecord: сначала Install-WindowsFeature DNS"];
      const zone = f["zonename"];
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      const rec: Record<string, string> = (cfgAny.named as any)?.records || {};
      const rows = Object.entries(rec)
        .filter(([fq]) => !zone || fq.toLowerCase().endsWith(zone.toLowerCase()))
        .map(([fq, ipv]) => [fq, "A", "60", ipv]);
      if (!rows.length) return ["(записей нет — Add-DnsServerResourceRecordA)"];
      return this.pwTable(["HostName", "RecordType", "TTL", "IPv4Address"], [30, 12, 6, 16], rows);
    }

    /* ---------- DHCP Server ---------- */
    if (n === "adddhcpserverv4scope") {
      if (w.featureState["DHCP"] !== "Installed") return ["Add-DhcpServerv4Scope: сначала Install-WindowsFeature DHCP"];
      const nm = f["name"] || pos[0] || "Scope";
      const sr = f["startrange"], er = f["endrange"], sm = f["subnetmask"];
      if (!sr || !er || !sm || !isValidIp(sr) || !isValidIp(er) || !isValidIp(sm)) return ["Add-DhcpServerv4Scope: укажите -Name LAN -StartRange 10.0.0.100 -EndRange 10.0.0.200 -SubnetMask 255.255.255.0"];
      const pref = sm.split(".").map((o) => (parseInt(o, 10).toString(2).match(/1/g) || []).length).reduce((a, b) => a + b, 0);
      w.dhcpScopes = w.dhcpScopes || [];
      if (w.dhcpScopes.some((s) => s.start === sr && s.end === er)) return ["Add-DhcpServerv4Scope: область с таким диапазоном уже существует"];
      const scope: WinDhcpScope = { name: nm, start: sr, end: er, prefix: pref, state: "Active", gateway: f["router"], dns: f["dnsserver"]?.split(",").map((x) => x.trim()) };
      w.dhcpScopes.push(scope);
      // скоуп пишется в cfg.services.dhcpd — реальный DHCP-движок начинает отвечать после Start-Service DHCPServer
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      cfgAny.dhcpd = cfgAny.dhcpd || { running: false, interface: p?.name || "eth0" } as any;
      (cfgAny.dhcpd as any).start = sr;
      (cfgAny.dhcpd as any).end = er;
      (cfgAny.dhcpd as any).prefix = pref;
      (cfgAny.dhcpd as any).gateway = scope.gateway;
      (cfgAny.dhcpd as any).dns = scope.dns;
      return [
        `Область «${nm}» создана:`,
        `  Диапазон     : ${sr} — ${er}`,
        `  Маска        : ${sm} (/${pref})`,
        scope.gateway ? `  Маршрутизатор: ${scope.gateway}` : "  Маршрутизатор: не задан (Set-DhcpServerv4OptionValue -Router …)",
        "",
        "Запустите службу: Start-Service DHCPServer (и авторизуйте в DC, если он есть).",
      ];
    }
    if (n === "setdhcpserverv4optionvalue") {
      const scope = w.dhcpScopes?.[parseInt(f["scopeid"] || "0", 10) === 0 ? w.dhcpScopes!.length - 1 : parseInt(f["scopeid"], 10) - 1] || w.dhcpScopes?.[0];
      if (!scope) return ["Set-DhcpServerv4OptionValue: нет областей — Add-DhcpServerv4Scope"];
      if (f["router"]) scope.gateway = f["router"];
      if (f["dnsserver"]) scope.dns = f["dnsserver"].split(",").map((x) => x.trim());
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      if (cfgAny.dhcpd) { (cfgAny.dhcpd as any).gateway = scope.gateway; (cfgAny.dhcpd as any).dns = scope.dns; }
      return [`Параметры области «${scope.name}»: Router=${scope.gateway || "—"} DNS=${scope.dns?.join(", ") || "—"}`];
    }
    if (n === "getdhcpserverv4scope") {
      if (w.featureState["DHCP"] !== "Installed") return ["Get-DhcpServerv4Scope: сначала Install-WindowsFeature DHCP"];
      const rows = (w.dhcpScopes || []).map((s) => [s.name, s.start, s.end, maskStr(s.prefix), s.state]);
      if (!rows.length) return ["(областей нет — Add-DhcpServerv4Scope)"];
      return this.pwTable(["Name", "StartRange", "EndRange", "SubnetMask", "State"], [16, 15, 15, 16, 9], rows);
    }
    if (n === "getdhcpserverv4lease") {
      const rows = [...this.dhcpLeases.entries()].map(([mac, l]) => [l.ip, mac, l.hostname || "—", "Active"]);
      if (!rows.length) return ["(аренд нет — клиенты получат адреса после Start-Service DHCPServer)"];
      return this.pwTable(["IPAddress", "ClientId", "Hostname", "AddressState"], [15, 18, 18, 12], rows);
    }
    if (n === "removedhcpserverv4scope") {
      const nm = pos[0] || f["name"];
      const before = (w.dhcpScopes || []).length;
      w.dhcpScopes = (w.dhcpScopes || []).filter((s) => s.name !== nm);
      return w.dhcpScopes.length < before ? [`Область «${nm}» удалена`] : [`Remove-DhcpServerv4Scope: область «${nm}» не найдена`];
    }

    /* ---------- IIS ---------- */
    if (n === "newwebsite") {
      if (w.featureState["Web-Server"] !== "Installed") return ["New-Website: сначала Install-WindowsFeature Web-Server -IncludeManagementTools"];
      const nm = f["name"] || pos[0] || "WebSite";
      const port = parseInt(f["port"] || "80", 10);
      const path = f["physicalpath"] || `C:\\inetpub\\${nm}`;
      w.sites = w.sites || [];
      if (w.sites.some((s) => s.port === port && s.state === "Started")) return [`New-Website: порт ${port} уже занят сайтом «${w.sites.find((s) => s.port === port)!.name}»`];
      const site: WinSite = { name: nm, port, state: "Started", path, index: iisDefaultIndex(w.domain?.name || this.cfg.hostname) };
      w.sites.push(site);
      const cfgAny = this.cfg.services || (this.cfg.services = {} as any);
      cfgAny.nginx = cfgAny.nginx || { running: false } as any;
      cfgAny.nginx.index = site.index;
      cfgAny.nginx.running = true;
      this.svcRunning.add("nginx");
      return [`Сайт «${nm}» создан (порт ${port}, путь ${path}) и запущен.`, `Проверка: curl http://${ip || "localhost"}:${port}`];
    }
    if (n === "getwebsite") {
      if (w.featureState["Web-Server"] !== "Installed") return ["Get-Website: сначала Install-WindowsFeature Web-Server"];
      const rows = (w.sites || []).map((s) => [s.name, "IIS", String(s.port), s.path, s.state]);
      if (!rows.length) return ["(сайтов нет — New-Website -Name site1 -Port 80)"];
      return this.pwTable(["Name", "ApplicationPool", "Port", "PhysicalPath", "State"], [18, 10, 6, 26, 9], rows);
    }
    if (n === "startwebsite" || n === "stopwebsite") {
      const nm = pos[0] || f["name"];
      const s = (w.sites || []).find((x) => x.name === nm);
      if (!s) return [`${name}: сайт «${nm}» не найден`];
      s.state = n === "startwebsite" ? "Started" : "Stopped";
      if ((w.sites || []).some((x) => x.state === "Started")) { this.svcRunning.add("nginx"); this.cfg.services!.nginx!.running = true; }
      else { this.svcRunning.delete("nginx"); this.cfg.services!.nginx!.running = false; }
      return [`Сайт «${s.name}»: ${s.state === "Started" ? "запущен" : "остановлен"}`];
    }

    /* ---------- файрвол ---------- */
    if (n === "getnetfirewallrule" || n === "getnetfirewallprofile") {
      const fw = w.firewall!;
      const rows = fw.rules.map((r) => [r.enabled ? "True" : "False", r.action, r.direction, String(r.port ?? "Any"), r.name]);
      return [""].concat(
        [`Профиль: ${fw.profile} · Файрвол: ${fw.enabled ? "включён" : "ВЫКЛЮЧЕН"}`],
        this.pwTable(["Enabled", "Action", "Direction", "Port", "DisplayName"], [9, 7, 10, 5, 52], rows),
      );
    }
    if (n === "setnetfirewallrule" || n === "enablenetfirewallrule" || n === "disablenetfirewallrule") {
      const fw = w.firewall!;
      const disp = f["displayname"] || pos[0] || "";
      const rules = fw.rules.filter((r) => r.name.toLowerCase().includes(disp.toLowerCase()) || r.name === disp);
      if (!rules.length) return [`${name}: правило «${disp}» не найдено (Get-NetFirewallRule)`];
      if (n === "setnetfirewallrule" && f["action"]) for (const r of rules) r.action = (f["action"] === "Allow" ? "Allow" : "Block") as WinFirewallRule["action"];
      if (n === "disablenetfirewallrule" || f["enabled"] === "$false" || f["enabled"] === "False") for (const r of rules) r.enabled = false;
      if (n === "enablenetfirewallrule" || f["enabled"] === "$true" || f["enabled"] === "True") for (const r of rules) r.enabled = true;
      return rules.map((r) => [`Правило «${r.name}»: ${r.enabled ? "включено" : "отключено"}, действие ${r.action}`]).flat();
    }
    if (n === "newnetfirewallrule") {
      const fw = w.firewall!;
      const disp = f["displayname"] || pos[0] || "Custom rule";
      const rule: WinFirewallRule = {
        name: disp,
        enabled: (f["enabled"] || "$true") !== "$false",
        action: (f["action"] || "Allow") === "Block" ? "Block" : "Allow",
        direction: (f["direction"] || "Inbound") === "Outbound" ? "Outbound" : "Inbound",
        port: f["localport"] ? parseInt(f["localport"], 10) : undefined,
        profile: f["profile"] || "Any",
      };
      fw.rules.push(rule);
      return [`Правило «${disp}» создано (${rule.action} ${rule.direction}${rule.port ? ` порт ${rule.port}` : ""})`];
    }
    if (n === "setnetfirewallprofile") {
      const fw = w.firewall!;
      if (f["enabled"] === "$false" || f["enabled"] === "False") { fw.enabled = false; return ["Брандмауэр Windows: включённое состояние → ВЫКЛЮЧЕНО (все входящие разрешены)"]; }
      if (f["enabled"] === "$true" || f["enabled"] === "True") { fw.enabled = true; return ["Брандмауэр Windows включён"]; }
      if (f["profile"] || f["name"]) fw.profile = (f["profile"] || f["name"]) as any;
      return [`Профиль файрвола: ${fw.profile}`];
    }

    /* ---------- прочее ---------- */
    if (n === "whoami") return [w.domain ? `${w.domain.netbios}\\administrator` : `${w.computerName || "pc"}\\admin`];
    if (n === "cls" || n === "clear") return ["%%CLEAR%%"];

    // внешние exe из PATH работают и в PowerShell (netsh, reg, ipconfig, ping…)
    const EXTERNAL = ["netsh", "reg", "net", "sc", "ipconfig", "ping", "tracert", "tasklist", "netstat", "arp", "getmac", "route", "shutdown", "hostname", "ver", "systeminfo", "dism", "winver", "nslookup"];
    if (EXTERNAL.includes(n)) {
      const argv = line.trim().split(/\s+/).filter(Boolean);
      if (n === "ping") return this.winPing(argv);
      if (n === "ipconfig") { const r = this.winExec(argv); return r; }
      const r = this.winExec(argv);
      return r;
    }

    out.push(`${name} : Имя «${name.replace(/-/g, "-")}» не распознано как имя командлета, функции, файла скрипта или исполняемой программы.`);
    out.push("Проверьте правильность написания имени или Get-Command для списка командлетов.");
    return out;
  }

  private adReady(): boolean {
    return this.win.featureState["AD-Domain-Services"] === "Installed" && !!this.win.domain;
  }

  private adNotReady(): string[] {
    if (this.win.featureState["AD-Domain-Services"] !== "Installed") {
      return ["Модуль Active Directory недоступен: установите роль — Install-WindowsFeature AD-Domain-Services -IncludeManagementTools"];
    }
    return ["Компьютер не является контроллером домена: выполните Install-ADDSForest -DomainName corp.local"];
  }

  /** строки служб Windows для Get-Service/таблиц */
  private winServiceRows(): [string, string, string][] {
    const w = this.win;
    const st = (u: string) => (this.svcRunning.has(u) ? "Running" : "Stopped");
    const rows: [string, string, string][] = [
      ["EventLog", st("eventlog"), "Windows Event Log"],
      ["LanmanServer", "Running", "Server"],
      ["LanmanWorkstation", "Running", "Workstation"],
      ["Spooler", st("spooler"), "Print Spooler"],
      ["Dhcp", this.hasDhcpLease ? "Running" : "Stopped", "DHCP Client"],
      ["Dnscache", "Running", "DNS Client"],
      ["WSearch", "Running", "Windows Search"],
    ];
    if (w.featureState["DNS"] === "Installed") rows.push(["DNS", st("named"), "DNS Server"]);
    if (w.featureState["DHCP"] === "Installed") rows.push(["DHCPServer", st("dhcpd"), "DHCP Server"]);
    if (w.featureState["Web-Server"] === "Installed") rows.push(["W3SVC", st("nginx"), "World Wide Web Publishing Service (IIS)"]);
    if (w.featureState["AD-Domain-Services"] === "Installed") {
      rows.push(["NTDS", w.domain ? "Running" : "Stopped", "Active Directory Domain Services"]);
      rows.push(["kdc", w.domain ? "Running" : "Stopped", "Kerberos Key Distribution Center"]);
      rows.push(["Netlogon", w.domain ? "Running" : "Stopped", "Netlogon"]);
    }
    if (w.featureState["OpenSSH-Server"] === "Installed") rows.push(["sshd", st("sshd"), "OpenSSH SSH Server"]);
    return rows;
  }

  /** netsh interface ip — настройка адресов/DNS из cmd */
  private winNetsh(argv: string[]): string[] {
    const out: string[] = [];
    const a = argv.map((x) => x.toLowerCase());
    const p = this.mainPort;
    if (a[0] === "advfirewall") {
      const raw = argv.join(" ").toLowerCase();
      const enable = /\benable\s*=\s*yes\b/.test(raw);
      if (/remote desktop/.test(raw)) {
        const r = this.win.firewall!.rules.find((x) => x.name.includes("Remote Desktop"));
        if (r) r.enabled = enable;
        out.push(`Обновление правила групповой политики: «Remote Desktop» — ${enable ? "включено" : "отключено"}.`);
        out.push("Обновлено правило: 1 из 1.");
        return out;
      }
      if (/echo request|icmp/.test(raw)) {
        const r = this.win.firewall!.rules.find((x) => x.name.includes("Echo Request"));
        if (r) r.enabled = enable;
        out.push(`Правило ICMPv4-In — ${enable ? "включено" : "отключено"}.`);
        return out;
      }
      out.push(`Брандмауэр Windows: ${enable ? "правила включены" : "правила отключены"}.`);
      return out;
    }
    if (a[0] === "interface" && a[1] === "ip") {
      const sub = a[2];
      if (sub === "show" && (a[3] === "config" || a[3] === "address")) {
        out.push("");
        out.push(`Настройка интерфейса "${p ? p.name : "Ethernet"}"`);
        out.push(`   DHCP включен:                     ${(this as any).hasDhcpLease ? "Да" : "Нет"}`);
        out.push(`   IP-адрес:                         ${(p as any)?.ip || "не назначен"}`);
        out.push(`   Маска подсети:                    ${(p as any)?.prefix != null ? maskStr((p as any).prefix) : ""}`);
        out.push(`   Основной шлюз:                    ${(p as any)?.gateway || ""}`);
        out.push(`   Настройка DNS-серверов:            ${this.dnsServers.join(", ") || "не настроены"}`);
        return out;
      }
      if (sub === "set" && a[3] === "address") {
        if (!p) return ["netsh: интерфейс не найден"];
        const mode = a.find((x) => x === "static" || x === "dhcp");
        if (mode === "dhcp") {
          upsertIface(this.cfg, p.name, { ip: undefined, prefix: undefined, dhcp: true });
          (p as any).ip = undefined; (p as any).prefix = undefined;
          this.dhcpClient.start(p.name);
          out.push("Запрос аренды DHCP отправлен (смотрите журналы).");
          return out;
        }
        const raw = argv.filter((x, i) => a[i] === "static" || /^[0-9.]+$/.test(x) || x.startsWith('"'));
        const ips = argv.filter((x) => /^(\d{1,3}\.){3}\d{1,3}$/.test(x));
        if (mode === "static" && ips.length >= 1) {
          const ip = ips[0];
          const gw = ips.length >= 3 ? ips[2] : undefined;
          const pref = ips.length >= 2 ? ipToPrefix(ips[1]) : 24;
          if (!isValidIp(ip)) return [`netsh: «${ip}» не является допустимым IPv4-адресом`];
          upsertIface(this.cfg, p.name, { ip, prefix: pref, ...(gw && isValidIp(gw) ? { gateway: gw } : {}), dhcp: undefined });
          (p as any).ip = ip; (p as any).prefix = pref;
          if (gw && isValidIp(gw)) (p as any).gateway = gw;
          this.recalcOper();
          out.push("ОК.");
          out.push("");
          out.push(`Адрес ${ip}/${pref}${gw ? `, шлюз ${gw}` : ""} назначен интерфейсу ${p.name}.`);
          return out;
        }
        out.push('Usage: netsh interface ip set address "Ethernet" static <ip> <маска> <шлюз>');
        out.push('       netsh interface ip set address "Ethernet" dhcp');
        return out;
      }
      if (sub === "set" && a[3] === "dns") {
        const ips = argv.filter((x) => /^(\d{1,3}\.){3}\d{1,3}$/.test(x));
        if (!ips.length) { out.push('Usage: netsh interface ip set dns "Ethernet" static 8.8.8.8'); return out; }
        this.dnsServers = ips.filter(isValidIp);
        this.cfg.dnsServers = [...this.dnsServers];
        out.push("ОК. DNS-серверы: " + this.dnsServers.join(", "));
        return out;
      }
      if (sub === "set" && (a[3] === "firewall" || a[3] === "advfirewall")) {
        // netsh advfirewall firewall set rule group="remote desktop" new enable=yes
        const raw = argv.join(" ").toLowerCase();
        if (raw.includes("remote desktop")) {
          const r = this.win.firewall!.rules.find((x) => x.name.includes("Remote Desktop"));
          const enable = /\benable\s*=\s*yes\b/.test(raw);
          if (r) r.enabled = enable;
          out.push(`Обновление правила групповой политики: «Remote Desktop» — ${enable ? "включено" : "отключено"}.`);
          out.push("Обновлено правило: 1 из 1.");
          return out;
        }
        if (raw.includes("icmp")) {
          const r = this.win.firewall!.rules.find((x) => x.name.includes("Echo Request"));
          const enable = /\benable\s*=\s*yes\b/.test(raw);
          if (r) r.enabled = enable;
          out.push(`Правило ICMPv4-In — ${enable ? "включено" : "отключено"}.`);
          return out;
        }
        out.push('Usage: netsh advfirewall firewall set rule group="remote desktop" new enable=yes');
        return out;
      }
    }
    out.push('Usage: netsh interface ip { show config | set address | set dns }');
    out.push('       netsh advfirewall firewall set rule group="remote desktop" new enable=yes');
    return out;
  }

  private cmdAddr(argv: string[], v6 = false): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix;
    const ip6 = (p as any).ip6 as string | undefined;
    const pref6 = (p as any).prefix6 as number | undefined;
    const ll6 = this.linkLocalOfPort(p);
    // ip -br addr — краткий формат
    if (argv[0] === "-br" || argv[0] === "-brief") {
      out.push(`lo               UNKNOWN        127.0.0.1/8`);
      out.push(`${p.name.padEnd(16)} ${this.portStateStr(p).padEnd(14)} ${ip ? `${ip}/${pref}` : ""}`);
      for (const extra of this.portList().filter((x) => x.portKind === "eth" && x.name !== p.name)) {
        out.push(`${extra.name.padEnd(16)} ${this.portStateStr(extra).padEnd(14)} ${(extra as any).ip ? `${(extra as any).ip}/${(extra as any).prefix}` : ""}`);
      }
      return out;
    }
    const sub = !argv[0] || argv[0] === "show" ? "show" : argv[0];

    if (sub === "show") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000");
      out.push("    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00");
      out.push("    inet 127.0.0.1/8 scope host lo");
      out.push("       valid_lft forever preferred_lft forever");
      const flags = `BROADCAST,MULTICAST,${p.adminUp ? (p.operUp ? "UP,LOWER_UP" : "UP") : "DOWN"}`;
      out.push(`2: ${p.name}: <${flags}> mtu 1500 qdisc fq state ${this.portStateStr(p)} group default qlen 1000`);
      out.push(`    link/ether ${p.mac} brd ff:ff:ff:ff:ff:ff`);
      if (ip) {
        out.push(`    inet ${ip}/${pref} brd ${broadcastOf(ip, pref)} scope global ${p.name}${this.hasDhcpLease ? " dynamic" : ""}`);
        out.push("       valid_lft forever preferred_lft forever");
      }
      if (ip6) {
        out.push(`    inet6 ${ip6}/${pref6 ?? 64} scope global ${p.name}`);
        out.push("       valid_lft forever preferred_lft forever");
      }
      if (ll6) {
        out.push(`    inet6 ${ll6}/64 scope link`);
        out.push("       valid_lft forever preferred_lft forever");
      }
      return out;
    }

    if (sub === "add" || sub === "del") {
      const cidr = argv[1], dev = argv[3];
      // IPv6: ip -6 addr add 2001:db8:10::23/64 dev eth0
      if (v6) {
        const s = cidr ? splitIp6(cidr) : null;
        if (!s || dev !== p.name) { out.push('Usage: ip -6 addr { add | del } <X::Y/64> dev eth0'); return out; }
        if (sub === "add") {
          if (ip6) { out.push("RTNETLINK answers: File exists"); return out; }
          (p as any).ip6 = s.addr;
          (p as any).prefix6 = Math.min(128, Math.max(1, s.prefix || 64));
          upsertIface(this.cfg, p.name, { ip6: s.addr, prefix6: (p as any).prefix6 });
        } else {
          if (!ip6) { out.push("RTNETLINK answers: No such process"); return out; }
          (p as any).ip6 = undefined;
          (p as any).prefix6 = undefined;
          upsertIface(this.cfg, p.name, { ip6: undefined, prefix6: undefined });
        }
        out.push("");
        return out;
      }
      if (!cidr || dev !== p.name || !/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(cidr)) {
        out.push('Usage: ip addr { add | del } <ip>/<prefix> dev eth0');
        return out;
      }
      const [a, pl] = cidr.split("/");
      const prefix = parseInt(pl, 10);
      if (prefix < 1 || prefix > 32) { out.push("Error: inet prefix is invalid"); return out; }
      if (sub === "add") {
        if (ip) { out.push("RTNETLINK answers: File exists"); return out; }
        (p as any).ip = a; (p as any).prefix = prefix;
        this.hasDhcpLease = false;
        upsertIface(this.cfg, p.name, { ip: a, prefix, dhcp: undefined });
      } else {
        if (!ip || ip !== a || prefix !== (p as any).prefix) {
          out.push("Cannot assign specified address: Requested address not available");
          return out;
        }
        (p as any).ip = undefined; (p as any).prefix = undefined;
        (p as any).gateway = undefined;
        upsertIface(this.cfg, p.name, { ip: undefined, prefix: undefined, gateway: undefined, dhcp: undefined });
      }
      this.ctx.onTopologyChange();
      out.push("");
      return out;
    }

    out.push('Usage: ip addr [ show | add | del <ip>/<prefix> dev eth0 ]');
    return out;
  }

  private cmdLink(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    if (!argv.length || argv[0] === "show") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default qlen 1000");
      out.push(`2: ${p.name}: <BROADCAST,MULTICAST,${p.adminUp && p.operUp ? "UP,LOWER_UP" : p.adminUp ? "UP" : "DOWN"}> mtu 1500 qdisc fq state ${this.portStateStr(p)} mode DEFAULT group default qlen 1000`);
      out.push(`    link/ether ${p.mac} brd ff:ff:ff:ff:ff:ff`);
      return out;
    }
    if (argv[0] === "set") {
      const dev = argv[1];
      if (dev !== p.name) { out.push(`Cannot find device "${dev}"`); return out; }
      if (argv[2] === "up") { p.adminUp = true; upsertIface(this.cfg, p.name, { up: true }); this.recalcOper(); this.ctx.onTopologyChange(); out.push(""); return out; }
      if (argv[2] === "down") { p.adminUp = false; upsertIface(this.cfg, p.name, { up: false }); this.recalcOper(); this.ctx.onTopologyChange(); out.push(""); return out; }
      out.push('Usage: ip link set eth0 { up | down }');
      return out;
    }
    out.push('Usage: ip link [ show | set eth0 { up | down } ]');
    return out;
  }

  private cmdRoute(argv: string[], v6 = false): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix, gw = (p as any).gateway;
    const ip6 = (p as any).ip6 as string | undefined;
    const pref6 = (p as any).prefix6 as number | undefined;
    const sub = !argv[0] || argv[0] === "show" ? "show" : argv[0];

    if (v6) {
      if (sub === "show") {
        for (const r of this.staticRoutes6) out.push(`${r.net6 === "::" && r.pref6 === 0 ? "default" : `${r.net6}/${r.pref6}`} via ${r.via} dev ${p.name}`);
        if (ip6) out.push(`${networkOf6(ip6, pref6 ?? 64)}/${pref6 ?? 64} dev ${p.name} proto kernel metric 256 src ${ip6}`);
        if (out.length === 0 || (!ip6 && this.staticRoutes6.length === 0)) out.push("(таблица IPv6 пуста — задайте ip -6 addr …)");
        return out;
      }
      if (sub === "add") {
        const rest = argv.slice(1);
        let net6: string | null = null, pl6: number | null = null, via: string | null = null;
        const isDefault = rest[0] === "default";
        if (!isDefault) {
          const s = rest[0] ? splitIp6(rest[0]) : null;
          if (!s) { out.push('Usage: ip -6 route add [ default | <net>/<prefix> ] via <X::Y>'); return out; }
          net6 = networkOf6(s.addr, s.prefix);
          pl6 = s.prefix;
        }
        const vi = rest.indexOf("via");
        if (vi >= 0 && rest[vi + 1]) via = rest[vi + 1];
        if (!via || !splitIp6(via) || splitIp6(via)!.prefix !== 128) { out.push('Usage: ip -6 route add [ default | <net>/<prefix> ] via <X::Y>'); return out; }
        if (isDefault) { net6 = "::"; pl6 = 0; }
        if (this.staticRoutes6.some((r) => r.net6 === net6 && r.pref6 === pl6)) { out.push("RTNETLINK answers: File exists"); return out; }
        this.staticRoutes6.push({ net6: net6!, pref6: pl6!, via });
        out.push("");
        return out;
      }
      if (sub === "del" || sub === "delete") {
        const rest = argv.slice(1);
        if (rest[0] === "default") {
          const idx = this.staticRoutes6.findIndex((r) => r.net6 === "::" && r.pref6 === 0);
          if (idx < 0) { out.push("RTNETLINK answers: No such process"); return out; }
          this.staticRoutes6.splice(idx, 1);
          out.push("");
          return out;
        }
        const s = rest[0] ? splitIp6(rest[0]) : null;
        if (!s) { out.push('Usage: ip -6 route del [ default | <net>/<prefix> ]'); return out; }
        const net6 = networkOf6(s.addr, s.prefix);
        const idx = this.staticRoutes6.findIndex((r) => r.net6 === net6 && r.pref6 === s.prefix);
        if (idx < 0) { out.push("RTNETLINK answers: No such process"); return out; }
        this.staticRoutes6.splice(idx, 1);
        out.push("");
        return out;
      }
      out.push('Usage: ip -6 route [ show | add | del ]');
      return out;
    }

    if (sub === "show") {
      if (gw) out.push(`default via ${gw} dev ${p.name}`);
      for (const r of this.staticRoutes) out.push(`${r.net}/${r.pref} via ${r.via} dev ${p.name}`);
      if (ip) out.push(`${networkOf(ip, pref)}/${pref} dev ${p.name} proto kernel scope link src ${ip}`);
      if (!out.length) out.push("(таблица маршрутизации пуста — назначьте адрес интерфейсу)");
      return out;
    }

    if (sub === "add") {
      if (!ip) { out.push("RTNETLINK answers: Network is unreachable"); return out; }
      const rest = argv.slice(1);
      let net: string | null = null, pl: number | null = null, via: string | null = null, isDefault = false;
      if (rest[0] === "default") isDefault = true;
      else if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(rest[0] || "")) { const [a, b] = rest[0].split("/"); net = a; pl = parseInt(b, 10); }
      else { out.push('Usage: ip route add [ default | <net>/<prefix> ] via <ip>'); return out; }
      const vi = rest.indexOf("via");
      if (vi >= 0 && rest[vi + 1]) via = rest[vi + 1];
      if (!via || !/^\d+\.\d+\.\d+\.\d+$/.test(via)) { out.push('Usage: ip route add [ default | <net>/<prefix> ] via <ip>'); return out; }
      if (isDefault) {
        (p as any).gateway = via;
        upsertIface(this.cfg, p.name, { gateway: via });
        this.ctx.onTopologyChange();
        out.push("");
        return out;
      }
      if (this.staticRoutes.some((r) => r.net === net && r.pref === pl)) { out.push("RTNETLINK answers: File exists"); return out; }
      this.staticRoutes.push({ net: net!, pref: pl!, via });
      out.push("");
      return out;
    }

    if (sub === "del" || sub === "delete") {
      const rest = argv.slice(1);
      if (rest[0] === "default") {
        if (!gw) { out.push("RTNETLINK answers: No such process"); return out; }
        (p as any).gateway = undefined;
        upsertIface(this.cfg, p.name, { gateway: undefined });
        this.ctx.onTopologyChange();
        out.push("");
        return out;
      }
      if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(rest[0] || "")) {
        const [a, b] = rest[0].split("/");
        const idx = this.staticRoutes.findIndex((r) => r.net === a && r.pref === parseInt(b, 10));
        if (idx < 0) { out.push("RTNETLINK answers: No such process"); return out; }
        this.staticRoutes.splice(idx, 1);
        out.push("");
        return out;
      }
      out.push('Usage: ip route del [ default | <net>/<prefix> ]');
      return out;
    }

    out.push('Usage: ip route [ show | add | del ]');
    return out;
  }

  private cmdNeigh(argv: string[], v6 = false): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    if (argv.includes("flush")) {
      this.arp.clear();
      this.nd.clear();
      out.push("");
      return out;
    }
    if (v6) {
      const now2 = this.ctx.now();
      for (const [addr, e] of [...this.nd.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
        const state = e.expires > now2 ? "REACHABLE" : "STALE";
        out.push(`${fmt6(addr)} dev ${e.port} lladdr ${e.mac} used ${state}`);
      }
      if (out.length === 0) out.push("(NDP-кэш пуст — соседи появятся после первого пакета IPv6)");
      return out;
    }
    const now = this.ctx.now();
    for (const [ip, e] of [...this.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }))) {
      const state = e.expires > now ? "REACHABLE" : "STALE";
      out.push(`${ip} dev ${p.name} lladdr ${e.mac} ${state}`);
    }
    return out;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    // Windows: cmd-команды и командлеты PowerShell
    if (this.os.kind === "windows") {
      const tokens = line.split(/\s+/);
      const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
      if (this.pwsh) {
        const CMDLETS = ["Get-NetIPAddress", "Get-NetIPConfiguration", "Get-NetAdapter", "Get-NetRoute", "New-NetIPAddress", "New-NetRoute", "Remove-NetIPAddress", "Set-DnsClientServerAddress", "Test-Connection", "Test-NetConnection", "Resolve-DnsName", "Get-Service", "Start-Service", "Stop-Service", "Restart-Service", "Get-WindowsFeature", "Install-WindowsFeature", "Uninstall-WindowsFeature", "Install-ADDSForest", "New-ADUser", "Get-ADUser", "Set-ADUser", "Remove-ADUser", "New-ADGroup", "Get-ADGroup", "Add-ADGroupMember", "Get-ADGroupMember", "New-ADOrganizationalUnit", "Get-ADOrganizationalUnit", "Add-DnsServerPrimaryZone", "Add-DnsServerResourceRecordA", "Get-DnsServerResourceRecord", "Add-DhcpServerv4Scope", "Get-DhcpServerv4Scope", "Get-DhcpServerv4Lease", "Set-DhcpServerv4OptionValue", "Remove-DhcpServerv4Scope", "New-Website", "Get-Website", "Start-Website", "Stop-Website", "Get-NetFirewallRule", "Set-NetFirewallRule", "Enable-NetFirewallRule", "Disable-NetFirewallRule", "Set-NetFirewallProfile", "Get-Process", "Get-Date", "Get-ComputerInfo", "Get-Command", "ipconfig", "ping", "exit"];
        const cands = CMDLETS.filter((x) => x.toLowerCase().startsWith(last));
        if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
        return {};
      }
      const CMDSW = ["arp", "getmac", "help", "hostname", "ipconfig", "net", "netsh", "netstat", "nslookup", "ping", "powershell", "reg", "route", "sc", "shutdown", "systeminfo", "tasklist", "tracert", "ver", "whoami", "winver", "cls"];
      if (tokens.length <= 1) {
        const cands = CMDSW.filter((x) => x.startsWith(last));
        if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
        return {};
      }
      return {};
    }
    const CMDS = this.isServer
      ? ["ip", "ping", "help", "clear", "hostname", "arp", "dig", "curl", "traceroute", "ssh", "telnet", "dhclient", "systemctl", "resolv", "cat", "named", "dhcpd", "nginx", "iperf3", "ss", "ps", "journalctl", "hostnamectl", "timedatectl", "exit"]
      : ["ip", "ping", "help", "clear", "hostname", "arp", "dig", "curl", "traceroute", "ssh", "telnet", "dhclient", "resolv", "cat", "iperf3", "ss", "ps", "journalctl", "hostnamectl", "timedatectl", "uci", "exit"];
    const tokens = line.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
    if (tokens.length <= 1) {
      const cands = CMDS.filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
      if (cands.length > 1) return { lines: cands };
      return {};
    }
    const t0 = tokens[0];
    if (t0 === "ip") {
      const objs = ["addr", "link", "route", "neigh"];
      if (tokens.length === 2) {
        const cands = objs.filter((o) => o.startsWith(last));
        if (cands.length === 1) return { completed: tokens[0] + " " + cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
        return {};
      }
      const sub = tokens[1];
      if (tokens.length === 3 && objs.includes(sub)) {
        const acts = sub === "link" ? ["set"] : sub === "neigh" ? ["show", "flush"] : ["show", "add", "del"];
        const cands = acts.filter((a) => a.startsWith(last));
        if (cands.length === 1) return { completed: tokens.slice(0, 2).join(" ") + " " + cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
      }
      return {};
    }
    if (t0 === "ping" || t0 === "dig" || t0 === "curl" || t0 === "traceroute") {
      if (tokens.length === 2 && "-c".startsWith(last) && last && t0 === "ping") return { completed: "-c ", lines: [] };
      return {};
    }
    if (t0 === "systemctl" && tokens.length === 2) {
      const acts = ["status", "start", "stop", "restart", "list-units"].filter((a) => a.startsWith(last));
      if (acts.length === 1) return { completed: tokens[0] + " " + acts[0] + " ", lines: [] };
      if (acts.length > 1) return { lines: acts };
      return {};
    }
    if (t0 === "systemctl" && tokens.length === 3) {
      const units = ["sshd", "nginx", "named", "dhcpd"].filter((a) => a.startsWith(last));
      if (units.length === 1) return { completed: tokens.slice(0, 2).join(" ") + " " + units[0] + " ", lines: [] };
      if (units.length > 1) return { lines: units };
      return {};
    }
    const cands = CMDS.filter((x) => x.startsWith(line.trim().toLowerCase()));
    if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
    if (cands.length > 1) return { lines: cands };
    return {};
  }

  cliHelp(line: string): string[] {
    const tokens = line.replace(/\?$/, "").trim().split(/\s+/).filter(Boolean);
    if (tokens.length <= 1) {
      const base = [
        "ip         — адреса, линки, маршруты, ARP",
        "ping       — ICMP-проверка связности (Ctrl+C — остановить)",
        "dhclient   — получить/освободить адрес по DHCP",
        "dig        — DNS-запрос (nslookup — синоним)",
        "resolv     — правка /etc/resolv.conf",
        "curl       — HTTP-запрос через TCP",
        "traceroute — путь до узла по TTL",
        "ssh/telnet — сессия CLI удалённого устройства",
        "cat        — /etc/resolv.conf, /etc/hosts",
        "arp        — ARP-таблица",
        "hostname   — имя узла",
        "clear      — очистить экран",
      ];
      if (this.isServer) base.push("systemctl  — службы: sshd, nginx, named, dhcpd");
      return base;
    }
    if (tokens[0] === "ip") return [
      "ip addr   [show|add <ip>/<prefix> dev eth0|del <ip>/<prefix> dev eth0]",
      "ip link   [show|set eth0 up|down]",
      "ip route  [show|add default via <ip>|add <net>/<prefix> via <ip>|del ...]",
      "ip neigh  [show|flush]",
    ];
    if (tokens[0] === "ping") return ["ping <ip|имя> [-c N] — отправить ICMP-запросы"];
    if (tokens[0] === "dig") return ["dig <имя> [@сервер] — A-запрос к DNS"];
    if (tokens[0] === "curl") return ["curl <url> — GET-запрос, вывод статуса и тела ответа"];
    if (tokens[0] === "traceroute") return ["traceroute <ip|имя> — трассировка пути (TTL 1…8)"];
    if (tokens[0] === "iperf3") return ["iperf3 -s — сервер (порт 5201) · iperf3 -c <ip|имя> [-t сек] — тест скорости по реальному пути"];
    if (tokens[0] === "ssh") return ["ssh [user@]<ip> — подключиться к CLI устройства"];
    if (tokens[0] === "systemctl") return [
      "systemctl [status|start|stop|restart|list-units] <unit>",
      "юниты: sshd, nginx (веб), named (DNS bind9), dhcpd (DHCP-сервер)",
    ];
    if (tokens[0] === "named") return ["named record [add <имя> <ip>|del <имя>|list]"];
    if (tokens[0] === "dhcpd") return ["dhcpd [range <a> <b>|gateway <ip>|dns <ip>|prefix <n>|interface|leases]"];
    if (tokens[0] === "resolv") return ["resolv [show|add <ip>|del <ip>] — /etc/resolv.conf"];
    return [];
  }

  serviceState(unit: string): boolean { return this.svcRunning.has(unit); }
}

const SERVICE_DESC: Record<string, string> = {
  sshd: "OpenSSH server daemon",
  nginx: "high performance web server",
  named: "domain name server (bind9)",
  dhcpd: "ISC DHCP server",
};

function upsertIface(cfg: NodeCfg, name: string, patch: any): void {
  let ic = cfg.interfaces.find((x: any) => x.name === name);
  if (!ic) {
    ic = { name } as IfaceCfg;
    cfg.interfaces.push(ic);
  }
  Object.assign(ic, patch);
  for (const k of Object.keys(ic)) if ((ic as any)[k] === undefined) delete (ic as any)[k];
}

function broadcastOf(ip: string, pref: number): string {
  const n = ip.split(".").reduce((acc, o) => (acc << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
  const mask = pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0;
  const b = (n | (~mask >>> 0)) >>> 0;
  return [(b >>> 24) & 255, (b >>> 16) & 255, (b >>> 8) & 255, b & 255].join(".");
}



function maskStr(pref: number): string {
  const n = pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0;
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
}

/* ---------- каталог ролей Windows Server ---------- */

export const WIN_FEATURES: { name: string; display: string }[] = [
  { name: "AD-Domain-Services", display: "Active Directory Domain Services" },
  { name: "DNS", display: "DNS Server" },
  { name: "DHCP", display: "DHCP Server" },
  { name: "Web-Server", display: "Web Server (IIS)" },
  { name: "Web-Mgmt-Console", display: "IIS Management Console" },
  { name: "File-Services", display: "File and Storage Services" },
  { name: "Print-Server", display: "Print and Document Services" },
  { name: "Telnet-Client", display: "Telnet Client" },
  { name: "OpenSSH-Server", display: "OpenSSH Server" },
  { name: "NET-Framework-45-Core", display: ".NET Framework 4.5 Features" },
  { name: "RSAT-AD-Tools", display: "Remote Server Administration Tools (AD)" },
  { name: "Windows-Defender", display: "Windows Defender" },
];

/** стандартная страница IIS (Welcome) */
function iisDefaultIndex(domain: string): string {
  return [
    "<!doctype html>",
    "<html>",
    "  <head>",
    "    <title>Internet Information Services</title>",
    "  </head>",
    "  <body>",
    "    <table align=center cellpadding=0 cellspacing=0 border=0 width=\"600\">",
    "      <tr><td>",
    "      <h1>Страница приветствия служб IIS (Microsoft-IIS/10.0)</h1>",
    "      <hr>",
    `      <p>Этот веб-сервер (${domain}) запущен в SA Labs и обслуживает HTTP на порту 80.</p>`,
    "      <ul>",
    "        <li>Создайте свой сайт: <code>New-Website -Name site1 -Port 80 -PhysicalPath C:\\inetpub\\site1</code></li>",
    "        <li>Управление: <code>Get-Website</code>, <code>Start-Website</code>, <code>Stop-Website</code></li>",
    "      </ul>",
    "      </td></tr>",
    "    </table>",
    "  </body>",
    "</html>",
  ].join("\n");
}

/** маска вида 255.255.255.0 → длина префикса */
function ipToPrefix(mask: string): number {
  return mask.split(".").map((o) => (parseInt(o, 10).toString(2).match(/1/g) || []).length).reduce((a, b) => a + b, 0);
}
