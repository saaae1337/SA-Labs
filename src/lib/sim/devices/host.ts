/* SA Labs — ПК / Сервер (Linux, iproute2-стиль CLI).
   Новое: DHCP-клиент, DNS-резолвер, TCP/HTTP (curl), traceroute,
   ssh/telnet-сессии, сервисы (sshd, nginx, bind9, dhcpd) на сервере. */
import {
  DhcpMsg, DnsMsg, Frame, HttpMsg, IcmpPacket, IfaceCfg, NodeCfg, TcpPacket, UdpPacket,
  PORT_DHCP_CLIENT, PORT_DHCP_SERVER, PORT_DNS, PORT_HTTP, PORT_SSH, PORT_TELNET,
  DNS_TIMEOUT_MS, TCP_TIMEOUT_MS,
  isValidIp, networkOf, inSubnet, isValidHostname,
} from "../core";
import { Port, SimDevice } from "./base";
import { DhcpClient, DhcpLease } from "./dhcp";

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
  remoteCli: { deviceId: string; kind: "ssh" | "telnet" } | null = null;

  /* сервисы (сервер) */
  svcRunning = new Set<string>();
  dhcpLeases = new Map<string, { ip: string; hostname?: string; expires: number }>(); // server dhcpd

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
    this.arp.clear();
    this.trace = null;
    this.tcp = null;
    this.remoteCli = null;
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
    for (const i of cfg.interfaces) {
      if (!this.ports.has(i.name)) {
        this.ports.set(i.name, {
          name: i.name, mac: "", adminUp: true, operUp: false,
          counters: { rx: 0, tx: 0, errors: 0, drops: 0 },
        });
      }
    }
    for (const i of cfg.interfaces) {
      const p = this.ports.get(i.name)!;
      if (i.mac) p.mac = i.mac;
      (p as any).ip = i.ip || undefined;
      (p as any).prefix = i.prefix || (i.ip ? 24 : undefined);
      (p as any).gateway = i.gateway || undefined;
      p.adminUp = i.up !== false;
    }
    this.dnsServers = cfg.dnsServers ? [...cfg.dnsServers] : [];
    this.initServices();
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
    if (this.type !== "server") return;
    const s = this.cfg.services || (this.cfg.services = {} as any);
    const get = (u: "sshd" | "nginx" | "named" | "dhcpd", def: boolean) => {
      if (!s[u]) (s as any)[u] = { running: def, ...(u === "nginx" ? { index: defaultIndex(this.cfg.hostname) } : {}), ...(u === "named" ? { records: {} } : {}), ...(u === "dhcpd" ? { interface: "eth0", start: "", end: "", prefix: 24, gateway: "" } : {}) };
      return s[u]!;
    };
    get("sshd", true);
    get("nginx", false);
    get("named", false);
    get("dhcpd", false);
    for (const u of ["sshd", "nginx", "named", "dhcpd"] as const) {
      if (s[u]!.running) this.svcRunning.add(u);
    }
  }

  get isServer(): boolean { return this.type === "server"; }

  linkMsg(p: Port, up: boolean): string | null {
    return up ? `${p.name}: link becomes ready` : null;
  }

  get mainPort(): Port | undefined { return this.portList()[0]; }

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
    const res = this.routeSend(t.dst, { type: "echo", id: 9, seq: t.ttl, size: 32 }, 32, t.ttl);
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

  pingStart(dst: string, count: number, out: (s: string) => void, interval = 1000, onDone?: () => void): boolean {
    if (this.activePing && !this.activePing.finished) return false;
    const p = this.mainPort;
    const ip = p ? (p as any).ip : undefined;
    if (!ip) {
      out(`ping: connect: Network is unreachable`);
      if (onDone) onDone();
      return true;
    }
    this.activePing = {
      dst, count, interval, seq: 0, sentAt: new Map(),
      received: 0, times: [], unreachable: 0,
      startedAt: this.ctx.now(), out, onDone, finished: false,
    };
    out(`PING ${dst} (${dst}) 56(84) bytes of data.`);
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
    const res = this.routeSend(ap.dst, { type: "echo", id: 1, seq, size: 56 }, 56);
    if (!res.ok) {
      ap.sentAt.delete(seq);
      ap.unreachable += 1;
      ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination ${res.err === "no-route" ? "Net Unreachable" : "Host Unreachable"}`);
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
    ap.out(`64 bytes from ${from}: icmp_seq=${seq} ttl=${ttl} time=${rtt.toFixed(1)} ms`);
    this.afterSeq(seq, true);
  }

  onUnreachableNotify(seq: number): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    ap.sentAt.delete(seq);
    ap.unreachable += 1;
    ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination Host Unreachable`);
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
    ap.out("");
    ap.out(`--- ${ap.dst} ping statistics ---`);
    ap.out(`${total} packets transmitted, ${ap.received} received, ${loss}% packet loss, time ${dur}ms`);
    if (ap.times.length) {
      const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
      const avg = ap.times.reduce((a, b) => a + b, 0) / ap.times.length;
      ap.out(`rtt min/avg/max = ${mn.toFixed(1)}/${avg.toFixed(1)}/${mx.toFixed(1)} ms`);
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
    if (!cfg || cfg.interface !== inPort.name) return;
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

  private httpdHandle(pkt: TcpPacket, frame: Frame, inPort: Port): void {
    const running = this.svcRunning.has("nginx");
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
      const body = this.cfg.services?.nginx?.index || defaultIndex(this.cfg.hostname);
      const resp: HttpMsg = { kind: "response", status: 200, reason: "OK", server: "nginx (SA Labs)", body };
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 501, ackNum: pkt.seq + 1, http: resp }, 0.6);
      this.ctx.log("info", `nginx: GET ${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 502, ackNum: pkt.seq + 1 });
    }
  }

  /* ---------------- входящие кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName);
    if (!p) return;
    p.counters.rx += 1;
    if (frame.ethType === "arp") { this.handleArp(frame, p); return; }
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

  /* ---------------- CLI (Linux) ---------------- */

  cliPrompt(): string {
    if (this.remoteCli) {
      const h = this.ctx.deviceHostname(this.remoteCli.deviceId);
      const pr = this.ctx.devicePrompt(this.remoteCli.deviceId);
      if (pr) return pr;
      return `${h}> `;
    }
    return `${this.user}@${this.cfg.hostname}:~$ `;
  }

  cliExec(line: string): string[] {
    // активная сессия ssh/telnet — перенаправление в CLI удалённого устройства
    if (this.remoteCli) {
      const t = line.trim();
      const mode = this.ctx.deviceMode(this.remoteCli.deviceId);
      if (/^exit$/i.test(t) && (mode === "user" || mode === "sh")) {
        const h = this.ctx.deviceHostname(this.remoteCli.deviceId);
        this.remoteCli = null;
        return [`${t}`, `Connection to ${h} closed.`];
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

    if (c === "ip") {
      const sub = argv[1];
      if (sub === "addr" || sub === "a" || sub === "address") return this.cmdAddr(argv.slice(2));
      if (sub === "link" || sub === "l") return this.cmdLink(argv.slice(2));
      if (sub === "route" || sub === "r") return this.cmdRoute(argv.slice(2));
      if (sub === "neigh" || sub === "neighbor") return this.cmdNeigh(argv.slice(2));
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
      "  dhclient [-v] [eth0]         — получить адрес по DHCP (DORA)",
      "  dhclient -r                  — освободить аренду",
      "  dig|nslookup <имя> [@сервер] — DNS-запрос",
      "  resolv add|del <ip>          — правка /etc/resolv.conf",
      "  cat /etc/resolv.conf|hosts   — системные файлы",
    ];
    out.push(
      "  traceroute <ip|имя>          — путь до узла по TTL",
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
    out.push("  clear                        — очистить экран");
    return out;
  }

  private cmdPing(argv: string[]): string[] {
    const out: string[] = [];
    let dst: string | null = null;
    let count = 0;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === "-c") {
        count = parseInt(argv[++i], 10);
        if (!(count > 0)) { out.push("ping: bad timing option '-c'"); return out; }
      } else if (!dst) dst = argv[i];
    }
    if (!dst) { out.push("ping: usage error: Destination address required"); return out; }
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
    const atIdx = argv.indexOf("@");
    const explicitServer = atIdx >= 0 ? argv[atIdx + 1] : undefined;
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
      if (ip) {
        out.push(`;; ANSWER SECTION:`);
        out.push(`${name}.                      60      IN      A       ${ip}`);
        out.push(`;; Query time: ${Math.max(1, Math.round(this.ctx.now() % 1000))} msec`);
        out.push(`;; SERVER: ${server}#53`);
        out.push(`;; WHEN: виртуальное время симуляции`);
        out.push(`;; MSG SIZE  received: ${42 + ip.length}`);
      } else if (err === "NXDOMAIN") {
        out.push(`;; status: NXDOMAIN — имя не найдено в зоне`);
        out.push(`;; SERVER: ${server}#53`);
      } else {
        out.push(`;; connection timed out; no servers could be reached`);
        out.push(`;; SERVER: ${server}#53 (проверьте запущена ли служба named)`);
      }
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

  private cmdAddr(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix;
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
      return out;
    }

    if (sub === "add" || sub === "del") {
      const cidr = argv[1], dev = argv[3];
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
      if (argv[2] === "up") { p.adminUp = true; upsertIface(this.cfg, p.name, { up: true }); this.recalcOper(); out.push(""); return out; }
      if (argv[2] === "down") { p.adminUp = false; upsertIface(this.cfg, p.name, { up: false }); this.recalcOper(); out.push(""); return out; }
      out.push('Usage: ip link set eth0 { up | down }');
      return out;
    }
    out.push('Usage: ip link [ show | set eth0 { up | down } ]');
    return out;
  }

  private cmdRoute(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix, gw = (p as any).gateway;
    const sub = !argv[0] || argv[0] === "show" ? "show" : argv[0];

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

  private cmdNeigh(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    if (argv.includes("flush")) {
      this.arp.clear();
      out.push("");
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
    const CMDS = this.isServer
      ? ["ip", "ping", "help", "clear", "hostname", "arp", "dig", "curl", "traceroute", "ssh", "telnet", "dhclient", "systemctl", "resolv", "cat", "named", "dhcpd", "nginx", "exit"]
      : ["ip", "ping", "help", "clear", "hostname", "arp", "dig", "curl", "traceroute", "ssh", "telnet", "dhclient", "resolv", "cat", "exit"];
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

void inSubnet;
