/* SA Labs — роутер (Cisco IOS): ARP, IPv4, ICMP, статическая маршрутизация,
   VLAN-транзит, DHCP-пулы (ip dhcp pool), NAT/PAT, ACL, traceroute. */
import {
  Frame, IcmpPacket, NodeCfg, inSubnet, ip2n, maskFromPrefix, networkOf, wildcardMatch,
  PORT_DHCP_CLIENT, PORT_DHCP_SERVER, NAT_TIMEOUT_ICMP_MS, NAT_TIMEOUT_TCP_MS, NAT_TIMEOUT_UDP_MS,
  DhcpMsg, AclRule, OSPF, OSPF3, eui64LinkLocal, networkOf6, inSubnet6, isMulticast6, norm6,
  vrrpVirtualMac, VrrpGroupCfg,
} from "../core";
import { IosPingDevice, Port, mkPort } from "./base";
import { handleIosLine, iosComplete, iosHelp } from "../cli/ios";
import { DhcpClient, DhcpLease, poolForNetwork, leaseFromPool, existingLease, serverReply, poolPrefix, poolNetwork, ipInPoolNet, poolInRange, LeaseEntry } from "./dhcp";
import { OspfProcess } from "../protocols/ospf";
import { Ospf3Process, OspfRoute6 } from "../protocols/ospf3";
import { VrrpManager } from "../protocols/vrrp";

export interface RouteEntry {
  net: string;
  prefix: number;
  iface?: string;
  nextHop?: string;
  ad: number;
  metric: number;
  type: "C" | "L" | "S" | "O";
}

export interface RouteEntry6 {
  net6: string;
  prefix6: number;
  iface?: string;
  nextHop6?: string;      // link-local соседа для маршрутов O
  ad: number;
  metric: number;
  type: "C" | "L" | "O";
}

export interface AclEntry { num: number; rules: AclRule[] }

export interface NatEntry {
  proto: "icmp" | "udp" | "tcp";
  insideIp: string;
  insidePort: number;          // для icmp — id, для tcp/udp — srcPort
  outsideIp: string;
  outsidePort: number;
  dstIp: string;
  dstPort: number;
  static?: boolean;
  expires: number;
}

interface Ipv4In {
  srcIp: string; dstIp: string; ttl: number; icmp?: IcmpPacket; udp?: any; tcp?: any;
  inPort: string; size: number;
}

export class Router extends IosPingDevice {
  routes: RouteEntry[] = [];
  routes6: RouteEntry6[] = [];
  acls = new Map<number, AclRule[]>();
  natStatic: { local: string; global: string }[] = [];
  natOverload: { acl: number; outsideIf: string } | null = null;
  natTable = new Map<string, NatEntry>();
  natPortSeq = 1024;
  dhcpLeases = new Map<string, LeaseEntry>();
  dhcpClients = new Map<string, DhcpClient>(); // iface → client
  trace: {
    dst: string; ttl: number; maxTtl: number; sentAt: number; out: (s: string) => void; finished: boolean;
  } | null = null;

  private _ospf?: OspfProcess;
  get ospf(): OspfProcess {
    if (!this._ospf) this._ospf = new OspfProcess(this.makeOspfApi());
    return this._ospf;
  }

  private _ospf3?: Ospf3Process;
  get ospf3(): Ospf3Process {
    if (!this._ospf3) this._ospf3 = new Ospf3Process(this.makeOspf3Api());
    return this._ospf3;
  }

  private _vrrp?: VrrpManager;
  get vrrp(): VrrpManager {
    if (!this._vrrp) this._vrrp = new VrrpManager(this.makeVrrpApi());
    return this._vrrp;
  }

  applyLabConfig(cfg: NodeCfg): void {
    this.routes = [];
    this.routes6 = [];
    this.arp.clear();
    this.nd.clear();
    this.natTable.clear();
    this.trace = null;
    for (const [, c] of this.dhcpClients) c.stop(true);
    this.dhcpClients.clear();
    this.dhcpLeases.clear();
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) {
        this.ports.set(hw.name, mkPort(hw));
        const p = this.ports.get(hw.name)!;
        p.adminUp = false;
      }
    }
    for (const ic of cfg.interfaces) {
      const p = this.ports.get(ic.name);
      if (!p) continue;
      if (ic.mac) p.mac = ic.mac;
      if (ic.dhcp) {
        // адрес появится по DHCP после старта
        (p as any).ip = undefined;
        (p as any).prefix = undefined;
      } else {
        (p as any).ip = ic.ip || undefined;
        (p as any).prefix = ic.prefix || (ic.ip ? 24 : undefined);
      }
      (p as any).ip6 = ic.ip6 || undefined;
      (p as any).prefix6 = ic.ip6 ? (ic.prefix6 ?? 64) : undefined;
      (p as any).ospf6 = ic.ospf6 ? { ...ic.ospf6 } : undefined;
      p.description = ic.description;
      p.adminUp = ic.up !== false;
    }
    for (const r of cfg.routes || []) {
      this.routes.push({
        net: r.dest, prefix: prefixOfMask(r.mask),
        nextHop: r.nextHop, ad: r.distance ?? 1, metric: 0, type: "S",
      });
    }
    this.acls.clear();
    for (const [num, rules] of Object.entries(cfg.acls || {})) {
      // нормализация «any» из JSON-лаб: CLI хранит 0.0.0.0/255.255.255.255
      const norm = (v: string, def: string) => (v.trim().toLowerCase() === "any" ? def : v);
      this.acls.set(parseInt(num, 10), rules.map((r) => ({
        ...r,
        src: norm(r.src, "0.0.0.0"), srcWc: norm(r.srcWc, "255.255.255.255"),
        dst: norm(r.dst, "0.0.0.0"), dstWc: norm(r.dstWc, "255.255.255.255"),
      })));
    }
    this.natStatic = (cfg.natStatic || []).map((x) => ({ ...x }));
    this.natOverload = cfg.natOverload ? { ...cfg.natOverload } : null;
    this.recomputeConnected();
    this.cli.mode = "user";
    for (const ic of cfg.interfaces) {
      if (ic.dhcp && this.ports.has(ic.name)) {
        const client = new DhcpClient(this.makeDhcpOwner(ic.name));
        this.dhcpClients.set(ic.name, client);
        const p = this.ports.get(ic.name)!;
        this.ctx.scheduleLocal(400, this.id, () => {
          if (p.adminUp && p.operUp && !client.bound) client.start(ic.name);
        }, `dhcp-boot:${this.id}:${ic.name}`);
      }
    }
    // OSPF из сохранённой конфигурации
    this.ospf.stopAll();
    if (cfg.ospf) {
      this.ospf.setPid(cfg.ospf.pid || 1);
      if (cfg.ospf.routerId) this.ospf.setRouterId(cfg.ospf.routerId);
      for (const n of cfg.ospf.networks || []) this.ospf.addNetwork(n.net, n.prefix, n.area);
      for (const p of cfg.ospf.passive || []) this.ospf.setPassive(p, true);
      this.ctx.scheduleLocal(100, this.id, () => this.ospf.syncNow(), `ospf-boot:${this.id}`);
    }
    this.syncOspfRoutes();
    // OSPFv3 из сохранённой конфигурации (router-id на процессе, area — на интерфейсах)
    this.ospf3.stopAll();
    if (cfg.ospf3) {
      this.ospf3.setPid(cfg.ospf3.pid || 1);
      if (cfg.ospf3.routerId) this.ospf3.setRouterId(cfg.ospf3.routerId);
      this.recomputeConnected6();
      this.ctx.scheduleLocal(100, this.id, () => this.ospf3.syncNow(), `ospf3-boot:${this.id}`);
    } else {
      this.recomputeConnected6();
    }
    // VRRP из сохранённой конфигурации: группы резервного шлюза
    this.vrrp.stopAll();
    if (cfg.vrrp?.length) {
      for (const g of cfg.vrrp) this.vrrp.setGroup({ ...g });
      this.ctx.scheduleLocal(100, this.id, () => this.vrrp.syncNow(), `vrrp-boot:${this.id}`);
    }
  }

  /* ---------------- OSPF ---------------- */

  private makeOspfApi() {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      now: () => this.ctx.now(),
      log: (sev: "info" | "warning" | "success", text: string) => this.ctx.log(sev, text, this.id),
      schedule: (delay: number, fn: () => void, key?: string) => this.ctx.scheduleLocal(delay, this.id, fn, key),
      remove: (key: string) => this.ctx.removeLocal(key),
      send: (frame: Frame, iface: string) => this.ctx.sendFrame(this.id, iface, frame),
      l3Interfaces: () => [...this.ports.values()]
        .filter((p) => (p as any).ip && p.adminUp)
        .map((p) => ({ name: p.name, ip: (p as any).ip, prefix: (p as any).prefix ?? 24, adminUp: p.adminUp, operUp: p.operUp })),
      ifaceCost: (_name: string) => OSPF.cost,
      onRoutesChanged: () => this.syncOspfRoutes(),
    };
  }

  /** перенести OSPF-маршруты в общую таблицу маршрутизации */
  syncOspfRoutes(): void {
    this.routes = this.routes.filter((r) => r.type !== "O");
    for (const r of this.ospf.routes) {
      this.routes.push({
        net: r.net, prefix: r.prefix, iface: r.iface, nextHop: r.nextHop,
        ad: OSPF.ad, metric: r.cost, type: "O",
      });
    }
    this.syncOspf3Routes();
  }

  private syncOspf3Routes(): void {
    this.routes6 = this.routes6.filter((r) => r.type !== "O");
    for (const r of this.ospf3.routes) {
      this.routes6.push({
        net6: r.net6, prefix6: r.prefix6, iface: r.iface, nextHop6: r.nextHop6,
        ad: OSPF3.ad, metric: r.cost, type: "O",
      });
    }
  }

  /** сохранить текущее состояние OSPF в cfg (для running/startup/export) */
  syncOspfCfg(): void {
    const o = this.ospf;
    if (!o.active) { delete this.cfg.ospf; return; }
    this.cfg.ospf = {
      pid: o.pid,
      routerId: o.routerId || undefined,
      networks: o.networks.map((n) => ({ net: n.net, prefix: n.wildcardPrefix, area: n.area })),
      passive: [...o.passive].sort(),
    };
  }

  /* ---------------- VRRP ---------------- */

  private makeVrrpApi() {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      now: () => this.ctx.now(),
      log: (sev: "info" | "warning" | "success", text: string) => this.ctx.log(sev, text, this.id),
      schedule: (delay: number, fn: () => void, key?: string) => this.ctx.scheduleLocal(delay, this.id, fn, key),
      remove: (key: string) => this.ctx.removeLocal(key),
      send: (frame: Frame, iface: string) => this.ctx.sendFrame(this.id, iface, frame),
      ifaceIp: (iface: string) => (this.ports.get(iface) as any)?.ip || "",
      ifaceReady: (iface: string) => {
        const p = this.ports.get(iface);
        return !!p && p.adminUp && p.operUp && !!this.powered;
      },
    };
  }

  /** сохранить текущее состояние VRRP в cfg (для running/startup/export) */
  syncVrrpCfg(): void {
    if (!this.vrrp.active) { delete this.cfg.vrrp; return; }
    this.cfg.vrrp = this.vrrp.cfgOut();
  }

  /** группа VRRP на порту, чей VIP равен ip, и только если мы мастер */
  private vrrpMasterFor(p: Port, ip: string) {
    const g = this.vrrp.groupForVip(p.name, ip);
    return g && this.vrrp.isMaster(g) ? g : null;
  }

  linkMsg(p: Port, up: boolean): string | null {
    return `%LINK-3-UPDOWN: Interface ${p.name}, changed state to ${up ? "up" : "down"}`;
  }

  ipOfPort(p: Port): string | undefined { return (p as any).ip; }
  prefixOfPort(p: Port): number | undefined { return (p as any).prefix; }
  myIpOnPort(p: Port): string[] { return (p as any).ip ? [(p as any).ip] : []; }

  ip6OfPort(p: Port): string | undefined { return (p as any).ip6; }
  prefix6OfPort(p: Port): number | undefined { return (p as any).prefix6; }

  /** link-local EUI-64 — есть на любом L3-интерфейсе всегда (RFC 4291) */
  override linkLocalOfPort(p: Port): string | undefined {
    if (!p.mac || (!p.adminUp && !this.powered)) return undefined;
    return eui64LinkLocal(p.mac);
  }

  protected override ownsIpv6(addr: string, p: Port): boolean {
    const a = norm6(addr);
    const g = (p as any).ip6 ? norm6((p as any).ip6) : null;
    const ll = this.linkLocalOfPort(p);
    return (!!a && !!g && a === g) || (!!a && !!ll && a === norm6(ll));
  }

  onIfOperChange(_p: Port): void {
    this.recomputeConnected();
    this.ospf.syncNow();
    this.ospf3.syncNow();
    this.vrrp.syncNow();
  }

  /** хук подклассов (MikroTik: default route от DHCP-клиента) */
  protected onDhcpLease(_iface: string, _lease: DhcpLease): void {}

  recomputeConnected(): void {
    this.routes = this.routes.filter((r) => r.type === "S");
    for (const p of this.ports.values()) {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (!ip || !pref || !p.adminUp) continue;
      this.routes.push({ net: networkOf(ip, pref), prefix: pref, iface: p.name, ad: 0, metric: 0, type: "C" });
      this.routes.push({ net: ip, prefix: 32, iface: p.name, ad: 0, metric: 0, type: "L" });
    }
    this.syncOspfRoutes();
  }

  lookup(dstIp: string): RouteEntry | undefined {
    let best: RouteEntry | undefined;
    let equals: RouteEntry[] = [];
    for (const r of this.routes) {
      const m = maskFromPrefix(r.prefix);
      if (((ip2n(dstIp) & m) >>> 0) !== ((ip2n(r.net) & m) >>> 0)) continue;
      if (!best) { best = r; equals = [r]; continue; }
      if (r.prefix > best.prefix) { best = r; equals = [r]; continue; }
      if (r.prefix < best.prefix) continue;
      if (r.ad < best.ad) { best = r; equals = [r]; continue; }
      if (r.ad > best.ad) continue;
      if (r.metric < best.metric) { best = r; equals = [r]; continue; }
      if (r.metric > best.metric) continue;
      equals.push(r);
    }
    if (equals.length <= 1) return best;
    // ECMP (равная стоимость): выбираем next-hop с наименее занятым исходящим линком —
    // пакеты уходят обходным равнозначным путём, пока основной переваривает очередь
    let chosen = best;
    let bestLoad = Infinity;
    for (const r of equals) {
      const iface = r.iface || this.ifaceForNextHop(r.nextHop || "")?.name;
      const p = iface ? this.ports.get(iface) : undefined;
      if (!p || !p.operUp) continue;
      const load = this.ctx.linkLoad(this.id, p.name);
      if (load < bestLoad) { bestLoad = load; chosen = r; }
    }
    return chosen;
  }

  ifaceForNextHop(nextHop: string): Port | undefined {
    for (const p of this.ports.values()) {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (!ip || !pref || !p.adminUp) continue;
      if (inSubnet(nextHop, ip, pref)) return p;
    }
    return undefined;
  }

  /* ================= IPv6 (RFC 8200) + OSPFv3 ================= */

  private makeOspf3Api() {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      now: () => this.ctx.now(),
      log: (sev: "info" | "warning" | "success", text: string) => this.ctx.log(sev, text, this.id),
      schedule: (delay: number, fn: () => void, key?: string) => this.ctx.scheduleLocal(delay, this.id, fn, key),
      remove: (key: string) => this.ctx.removeLocal(key),
      send: (frame: Frame, iface: string) => this.ctx.sendFrame(this.id, iface, frame),
      l3Interfaces6: () => [...this.ports.values()]
        .filter((p) => (p as any).ip6 && (p as any).ospf6 && (p as any).ospf6.pid === this.ospf3.pid && p.adminUp)
        .map((p) => ({
          name: p.name,
          ip6: (p as any).ip6,
          prefix6: (p as any).prefix6 ?? 64,
          linkLocal: this.linkLocalOfPort(p) || eui64LinkLocal(p.mac || "02:00:00:00:00:01"),
          area: (p as any).ospf6.area,
          adminUp: p.adminUp,
          operUp: p.operUp,
        })),
      ifaceCost: (_name: string) => OSPF3.cost,
      onRoutesChanged: () => this.syncOspf3Routes(),
    } as any;
  }

  /** сохранить состояние OSPFv3 в cfg (running/startup/export) */
  syncOspf3Cfg(): void {
    const o = this.ospf3;
    if (!o.started) { delete this.cfg.ospf3; return; }
    this.cfg.ospf3 = { pid: o.pid, routerId: o.routerId || undefined };
  }

  /** связанные (C) и локальные (L) маршруты IPv6 из портов */
  recomputeConnected6(): void {
    this.routes6 = this.routes6.filter((r) => r.type === "O");
    for (const p of this.ports.values()) {
      const ip6 = (p as any).ip6, pref6 = (p as any).prefix6;
      if (!ip6 || !pref6 || !p.adminUp) continue;
      this.routes6.push({ net6: networkOf6(ip6, pref6), prefix6: pref6, iface: p.name, ad: 0, metric: 0, type: "C" });
      this.routes6.push({ net6: ip6, prefix6: 128, iface: p.name, ad: 0, metric: 0, type: "L" });
    }
    this.syncOspf3Routes();
  }

  lookup6(dst6: string): RouteEntry6 | undefined {
    let best: RouteEntry6 | undefined;
    for (const r of this.routes6) {
      if (!inSubnet6(dst6, r.net6, r.prefix6)) continue;
      if (!best || r.prefix6 > best.prefix6 || (r.prefix6 === best.prefix6 && r.ad < best.ad)) best = r;
    }
    return best;
  }

  ifaceForNextHop6(nextHop6: string): Port | undefined {
    const nh = norm6(nextHop6) || nextHop6;
    for (const p of this.ports.values()) {
      const ip6 = (p as any).ip6, pref6 = (p as any).prefix6;
      if (!ip6 || !pref6 || !p.adminUp) continue;
      if (inSubnet6(nh, ip6, pref6)) return p;
      // OSPFv3 next-hop — link-local соседа: интерфейс подсказывает процесс
      const nb = [...this.ospf3.neighbors.values()].find((n) => n.ip6 === nextHop6);
      if (nb && nb.iface === p.name) return p;
    }
    return undefined;
  }

  /** входящий IPv6-кадр: OSPFv3 / NDP / локальная доставка / транзитная пересылка */
  protected handleIpv6(frame: Frame, p: Port): void {
    const ip6 = frame.ip6!;

    // OSPFv3: multicast-протокол, обрабатывается до остального стека
    if (ip6.proto6 === "ospfv3" && ip6.ospfv3) {
      const ll = this.linkLocalOfPort(p);
      const myIp6 = (p as any).ip6;
      const myPref6 = (p as any).prefix6 ?? 64;
      this.ospf3.onPacket(ip6.ospfv3, p.name, ll || eui64LinkLocal(p.mac || ""), myIp6 || "::", myIp6 ? myPref6 : 64);
      return;
    }

    // NDP: NS/NA — разрешение адресов
    const icmp6 = ip6.icmpv6;
    if (icmp6?.type === "ns" || icmp6?.type === "na") {
      this.handleNdp(frame, p);
      return;
    }

    const myIp6 = (p as any).ip6 ? norm6((p as any).ip6) : null;
    const myLl = this.linkLocalOfPort(p);
    const dst = norm6(ip6.dstIp6)!;
    const forMe = dst === myIp6 || dst === (myLl ? norm6(myLl) : null) || isMulticast6(dst);

    if (forMe) {
      if (icmp6?.type === "echo") {
        this.ctx.scheduleLocal(0.6, this.id, () => {
          if (p.operUp) this.sendIcmp6(p, ip6.srcIp6, { type: "echo-reply", id: icmp6.id, seq: icmp6.seq, size: icmp6.size });
        });
      } else if (icmp6?.type === "echo-reply") {
        if (this.trace && !this.trace.finished) this.onTraceReply6(ip6.srcIp6);
        this.onPingReply(icmp6.seq, ip6.hopLimit, ip6.srcIp6);
      } else if (icmp6?.type === "unreachable") {
        this.onPingUnreachable(icmp6.seq);
      } else if (icmp6?.type === "time-exceeded") {
        if (this.trace && !this.trace.finished) this.onTraceTimeExceeded6(ip6.srcIp6);
      }
      return;
    }

    // транзит — только с ipv6 unicast-routing
    if (!this.cfg.ip6Routing) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: "ipv6 routing disabled",
        proto: protoNameOf(frame), summary: `${this.cfg.hostname}: пересылка IPv6 выключена (ipv6 unicast-routing)`,
        length: frame.bytes, frame,
      });
      return;
    }
    if (ip6.hopLimit <= 1) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: "Hop limit exceeded",
        proto: protoNameOf(frame), summary: `Hop limit истёк на ${this.cfg.hostname} (${ip6.srcIp6} → ${ip6.dstIp6})`,
        length: frame.bytes, frame,
      });
      this.sendIcmp6(p, ip6.srcIp6, { type: "time-exceeded", code: "net", id: icmp6?.id ?? 0, seq: icmp6?.seq ?? 0, size: icmp6?.size ?? 0 });
      return;
    }

    const route = this.lookup6(dst);
    if (!route) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: "no route",
        proto: protoNameOf(frame), summary: `${this.cfg.hostname}: нет маршрута IPv6 к ${ip6.dstIp6} — отправлен ICMPv6 unreachable`,
        length: frame.bytes, frame,
      });
      this.sendIcmp6(p, ip6.srcIp6, { type: "unreachable", code: "net", id: icmp6?.id ?? 0, seq: icmp6?.seq ?? 0, size: icmp6?.size ?? 0 });
      return;
    }

    let egress: Port | undefined;
    let nextHop6: string | undefined;
    if (route.type === "C" || route.type === "L") {
      egress = this.ports.get(route.iface!);
      nextHop6 = ip6.dstIp6;
    } else if (route.nextHop6) {
      egress = this.ifaceForNextHop6(route.nextHop6);
      nextHop6 = route.nextHop6;
    }
    if (!egress || !nextHop6 || !egress.adminUp || !egress.operUp) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: "egress down",
        proto: protoNameOf(frame), summary: `${this.cfg.hostname}: исходящий интерфейс IPv6 недоступен (${route.net6}/${route.prefix6})`,
        length: frame.bytes, frame,
      });
      return;
    }

    const fwd: Frame = {
      srcMac: egress.mac, dstMac: "00:00:00:00:00:00", ethType: "ipv6",
      bytes: frame.bytes,
      ip6: { ...ip6, hopLimit: ip6.hopLimit - 1 },
    };
    this.ndSend(egress.name, nextHop6, fwd);
  }

  private sendIcmp6(from: Port, dstIp6: string, icmp6: any): void {
    const ll = this.linkLocalOfPort(from);
    if (!ll || !from.operUp) return;
    const frame: Frame = {
      srcMac: from.mac, dstMac: "00:00:00:00:00:00", ethType: "ipv6",
      bytes: 14 + 40 + 8 + (icmp6.size ?? 0),
      ip6: { srcIp6: ll, dstIp6, hopLimit: 64, proto6: "icmpv6", icmpv6: icmp6 },
    };
    this.ndSend(from.name, dstIp6, frame);
  }

  private onTraceReply6(src6: string): void {
    // завершение IPv6-трассировки: эхо-ответ дошёл до источника
    if (!this.trace || this.trace.finished || !this.trace.dst.includes(":")) return;
    this.onTraceReply(src6);
  }
  private onTraceTimeExceeded6(from6: string): void {
    const t = this.trace;
    if (!t || t.finished) return;
    const dt = Math.max(1, this.ctx.now() - t.sentAt);
    t.out(`  ${t.ttl}  ${from6}  ${dt} ms`);
    t.ttl += 1;
    this.ctx.scheduleLocal(50, this.id, () => this.traceProbe());
  }

  /* ---------------- DHCP ---------------- */

  private makeDhcpOwner(ifName: string) {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      ctx: this.ctx,
      chaddr: () => this.ports.get(ifName)?.mac || "",
      sendUdpBroadcast: (udp: any) => {
        const p = this.ports.get(ifName);
        if (!p || !p.adminUp || !p.operUp) return;
        const frame: Frame = {
          srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4", bytes: 14 + 20 + 8 + 120,
          ip: { srcIp: (p as any).ip || "0.0.0.0", dstIp: "255.255.255.255", ttl: 64, proto: "udp", udp },
        };
        this.ctx.sendFrame(this.id, ifName, frame);
      },
      applyLease: (lease: DhcpLease, iface: string) => {
        const p = this.ports.get(iface);
        if (!p) return;
        (p as any).ip = lease.ip;
        (p as any).prefix = lease.prefix;
        const ic = this.cfg.interfaces.find((x) => x.name === iface);
        if (ic) { ic.ip = lease.ip; ic.prefix = lease.prefix; ic.dhcp = true; }
        this.ctx.log("success", `${this.cfg.hostname}: интерфейс ${iface} получил ${lease.ip}/${lease.prefix} по DHCP`, this.id);
        this.onDhcpLease(iface, lease);
        this.recomputeConnected();
        this.ctx.onTopologyChange();
        // gratuitous ARP: объявить новый адрес соседям (как реальные стеки)
        this.ctx.scheduleLocal(50, this.id, () => this.arpAnnounce(iface));
      },
      leaseLost: () => {
        const ic = this.cfg.interfaces.find((x) => x.dhcp);
        const p = ic ? this.ports.get(ic.name) : undefined;
        if (ic && p) {
          (p as any).ip = undefined; (p as any).prefix = undefined;
          ic.ip = undefined; ic.prefix = undefined;
          this.recomputeConnected();
          this.ctx.log("warning", `${this.cfg.hostname}: DHCP-аренда на ${ic.name} истекла`, this.id);
          this.ctx.onTopologyChange();
        }
      },
      clientLog: (t: string) => this.ctx.consoleOut(this.id, t, true),
    };
  }

  private dhcpServerHandle(msg: DhcpMsg, frame: Frame, inPort: Port): void {
    const pools = this.cfg.dhcpPools || [];
    if (!pools.length) return;
    const myIp = (inPort as any).ip, pref = (inPort as any).prefix;
    const ifaceNet = myIp && pref ? networkOf(myIp, pref) : null;
    const pool = poolForNetwork(pools, ifaceNet);
    if (!pool) return;
    const now = this.ctx.now();
    for (const [mac, l] of [...this.dhcpLeases.entries()]) if (l.expires <= now) this.dhcpLeases.delete(mac);
    const clientMac = msg.clientMac || frame.srcMac;
    const taken = new Set<string>();
    for (const [mac, l] of this.dhcpLeases.entries()) if (mac !== clientMac) taken.add(l.ip);
    taken.add(myIp || "");
    if (pool.defaultRouter) taken.add(pool.defaultRouter);
    const reply = (dhcp: DhcpMsg) => {
      const f: Frame = {
        srcMac: inPort.mac, dstMac: clientMac,
        ethType: "ipv4", bytes: 14 + 20 + 8 + 130,
        ip: { srcIp: myIp || "0.0.0.0", dstIp: "255.255.255.255", ttl: 64, proto: "udp", udp: { srcPort: PORT_DHCP_SERVER, dstPort: PORT_DHCP_CLIENT, dhcp } },
      };
      this.ctx.scheduleLocal(1, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    };
    if (msg.op === "discover") {
      const prev = existingLease([...this.dhcpLeases.entries()].map(([mac, l]) => ({ ...l, mac })), clientMac);
      const ip = prev ? prev.ip : (leaseFromPool(pool, taken) || "");
      if (!ip) { reply({ op: "nak", xid: msg.xid, clientMac }); return; }
      this.dhcpLeases.set(clientMac, { ip, mac: clientMac, hostname: msg.hostname, expires: now + (pool.leaseMin ?? 60) * 60_000 });
      reply(serverReply(pool, ip, myIp || "0.0.0.0", "offer", msg.xid, clientMac, msg.hostname));
      this.ctx.log("info", `dhcpd[${pool.id}]: OFFER ${ip} → ${clientMac}`, this.id);
      return;
    }
    if (msg.op === "request") {
      const prev = existingLease([...this.dhcpLeases.entries()].map(([mac, l]) => ({ ...l, mac })), clientMac);
      const want = msg.requestedIp || prev?.ip || "";
      if (!want || !ipInPoolNet(pool, want) || !poolInRange(pool, want) ||
        (taken.has(want) && prev?.ip !== want)) {
        reply({ op: "nak", xid: msg.xid, clientMac });
        return;
      }
      this.dhcpLeases.set(clientMac, { ip: want, mac: clientMac, hostname: msg.hostname, expires: now + (pool.leaseMin ?? 60) * 60_000 });
      reply(serverReply(pool, want, myIp || "0.0.0.0", "ack", msg.xid, clientMac, msg.hostname));
      this.ctx.log("success", `dhcpd[${pool.id}]: ACK ${want} → ${clientMac}`, this.id);
    }
  }

  /* ---------------- ICMP ---------------- */

  /** proxy-ARP для статических NAT-адресов: роутер отвечает за опубликованные хосты.
      Также мастер VRRP отвечает на ARP-запросы к виртуальному IP — с виртуальным MAC. */
  protected handleArp(frame: Frame, inPort: Port): void {
    super.handleArp(frame, inPort);
    const a = frame.arp!;
    if (a.op === "request" && a.targetIp) {
      const st = this.natStatic.find((s) => s.global === a.targetIp);
      const g = this.vrrpMasterFor(inPort, a.targetIp);
      if ((st || g) && inPort.operUp) {
        const repMac = g ? this.vrrp.vMacOf(g) : inPort.mac;
        const rep: Frame = {
          srcMac: repMac, dstMac: a.senderMac, ethType: "arp", bytes: 42,
          arp: { op: "reply", senderIp: a.targetIp, senderMac: repMac, targetIp: a.senderIp, targetMac: a.senderMac },
        };
        this.ctx.scheduleLocal(0.3, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, rep); });
      }
    }
  }

  /** ARP на next-hop не разрезолвился: кадры погибли в очереди ARP —
      сообщаем источникам ICMP host unreachable (поведение реального роутера) */
  protected onArpFailed(ip: string, pending: { frames: Frame[]; port: string }[]): void {
    const notified = new Set<string>();
    for (const item of pending) {
      for (const f of item.frames) {
        if (!f.ip) continue;
        const srcIp = f.ip.srcIp;
        if (notified.has(srcIp)) continue;
        notified.add(srcIp);
        const seq = f.ip.icmp?.seq ?? 0;
        const id = f.ip.icmp?.id ?? 0;
        this.sendIcmp(item.port, srcIp, { type: "unreachable", code: "host", id, seq, size: f.ip.icmp?.size ?? 0 });
        this.ctx.capture({
          srcNode: this.id, srcPort: item.port, dstNode: srcIp, dstPort: "?",
          outcome: "processed", proto: "ICMP Unreachable",
          summary: `${this.cfg.hostname}: ARP для ${ip} не разрезолвился за 3 запроса → источнику ${srcIp} отправлен ICMP host unreachable`,
          length: 70, frame: f,
        });
      }
    }
  }

  protected sendIcmp(fromPortName: string, dstIp: string, icmp: IcmpPacket, ttl = 255, srcOverride?: string): void {
    const fromPort = this.ports.get(fromPortName);
    if (!fromPort) return;
    let srcIp = srcOverride || (fromPort as any).ip;
    let egress = fromPort;
    if (!srcIp) {
      const r = this.lookup(dstIp);
      if (!r?.iface) return;
      egress = this.ports.get(r.iface)!;
      srcIp = (egress as any).ip;
      if (!srcIp) return;
    }
    const r = this.lookup(dstIp);
    const nextHop = r && r.type === "C" ? dstIp : r?.nextHop;
    if (!nextHop) return;
    const frame: Frame = {
      srcMac: egress.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 14 + 20 + (icmp.size || 56),
      ip: { srcIp, dstIp, ttl, proto: "icmp", icmp },
    };
    this.arpSend(egress.name, nextHop, frame, srcIp);
  }

  /* ---------------- ACL ---------------- */

  aclForIface(p: Port, dir: "in" | "out"): { num: number; rules: AclRule[] } | null {
    const ic = this.cfg.interfaces.find((x) => x.name === p.name);
    const num = dir === "in" ? ic?.aclIn : ic?.aclOut;
    if (!num) return null;
    const rules = this.acls.get(num);
    if (!rules) return null;
    return { num, rules };
  }

  aclCheck(rules: AclRule[], pkt: { proto: string; srcIp: string; dstIp: string; dstPort?: number; srcPort?: number; ackFlag?: boolean }): AclRule | null {
    for (const r of rules) {
      if (r.proto !== "ip" && r.proto !== pkt.proto) continue;
      if (!wildcardMatch(pkt.srcIp, r.src, r.srcWc)) continue;
      if (!wildcardMatch(pkt.dstIp, r.dst, r.dstWc)) continue;
      if (r.eqPort != null && (r.proto === "tcp" || r.proto === "udp")) {
        if (pkt.dstPort !== r.eqPort) continue;
      }
      if (r.ack && r.proto === "tcp" && !pkt.ackFlag) continue;
      return r;
    }
    return null; // неявный deny any
  }

  private pktMeta(frame: Frame): { proto: string; srcIp: string; dstIp: string; dstPort?: number; srcPort?: number; ackFlag?: boolean } {
    const ip = frame.ip!;
    if (ip.proto === "tcp") return { proto: "tcp", srcIp: ip.srcIp, dstIp: ip.dstIp, dstPort: ip.tcp!.dstPort, srcPort: ip.tcp!.srcPort, ackFlag: ip.tcp!.flags.includes("ack") };
    if (ip.proto === "udp") return { proto: "udp", srcIp: ip.srcIp, dstIp: ip.dstIp, dstPort: ip.udp!.dstPort, srcPort: ip.udp!.srcPort };
    return { proto: "icmp", srcIp: ip.srcIp, dstIp: ip.dstIp };
  }

  /* ---------------- NAT ---------------- */

  natKey(e: Pick<NatEntry, "proto" | "outsideIp" | "outsidePort" | "dstIp" | "dstPort">): string {
    return `${e.proto}:${e.outsideIp}:${e.outsidePort}:${e.dstIp}:${e.dstPort}`;
  }

  private natInsideRole(p: Port): "inside" | "outside" | null {
    const ic = this.cfg.interfaces.find((x) => x.name === p.name);
    return ic?.nat || null;
  }

  private aclPermits(num: number, meta: { srcIp: string; dstIp: string; proto: string; dstPort?: number }): boolean {
    const rules = this.acls.get(num);
    if (!rules) return false;
    const hit = this.aclCheck(rules, { ...meta, proto: meta.proto });
    return !!hit && hit.action === "permit";
  }

  /** перевод пакета при движении inside → outside */
  private natTranslateOut(frame: Frame, inPort: Port, outPort: Port): Frame | null {
    const ip = frame.ip!;
    const meta = this.pktMeta(frame);
    // статические правила
    const st = this.natStatic.find((s) => s.local === ip.srcIp);
    if (st) {
      this.touchNat({
        proto: ip.proto as any, insideIp: ip.srcIp, insidePort: meta.srcPort ?? 0,
        outsideIp: st.global, outsidePort: meta.srcPort ?? 0,
        dstIp: ip.dstIp, dstPort: meta.dstPort ?? 0, static: true, expires: 0,
      });
      return this.rewriteSrc(frame, st.global, meta.srcPort ?? 0);
    }
    // PAT
    if (this.natOverload && this.natOverload.outsideIf === outPort.name) {
      const outIp = (outPort as any).ip;
      if (!outIp) return null;
      const permitted = this.aclPermits(this.natOverload.acl, { srcIp: ip.srcIp, dstIp: ip.dstIp, proto: meta.proto, dstPort: meta.dstPort });
      if (!permitted) return null;
      const inner = meta.srcPort ?? ip.icmp?.id ?? 0;
      const e = this.findNatByInside(ip.proto, ip.srcIp, inner, ip.dstIp, meta.dstPort ?? 0);
      const port = e ? e.outsidePort : this.allocPort();
      this.touchNat({
        proto: ip.proto as any, insideIp: ip.srcIp, insidePort: inner,
        outsideIp: outIp, outsidePort: port, dstIp: ip.dstIp, dstPort: meta.dstPort ?? 0, expires: 0,
      });
      return this.rewriteSrc(frame, outIp, port);
    }
    return null;
  }

  /** обратный перевод outside → inside */
  private natTranslateIn(frame: Frame, outPort: Port): Frame | null {
    const ip = frame.ip!;
    const meta = this.pktMeta(frame);
    // статика: dst == глобальный адрес
    const st = this.natStatic.find((s) => s.global === ip.dstIp);
    if (st) {
      this.touchNat({
        proto: ip.proto as any, insideIp: st.local, insidePort: meta.dstPort ?? 0,
        outsideIp: st.global, outsidePort: meta.dstPort ?? 0,
        dstIp: ip.srcIp, dstPort: meta.srcPort ?? 0, static: true, expires: 0,
      });
      return this.rewriteDst(frame, st.local);
    }
    // PAT: поиск записи по (proto, outsidePort, источник)
    if (this.natOverload && this.natOverload.outsideIf === outPort.name) {
      const key = ip.proto === "icmp"
        ? [...this.natTable.entries()].find(([_, e]) => e.proto === "icmp" && e.outsideIp === (outPort as any).ip && e.dstIp === ip.srcIp && e.outsidePort === (ip.icmp?.id ?? -1))
        : [...this.natTable.entries()].find(([_, e]) => e.proto === ip.proto && e.outsideIp === (outPort as any).ip && e.outsidePort === (meta.dstPort ?? -1) && e.dstIp === ip.srcIp);
      if (key) {
        const e = key[1];
        this.touchNat(e);
        const f2 = this.rewriteDst(frame, e.insideIp);
        if (ip.proto === "icmp" && f2.ip?.icmp) {
          f2.ip.icmp = { ...f2.ip.icmp, id: e.insidePort };
        } else if (f2.ip?.udp) {
          f2.ip.udp = { ...f2.ip.udp, dstPort: e.insidePort };
        } else if (f2.ip?.tcp) {
          f2.ip.tcp = { ...f2.ip.tcp, dstPort: e.insidePort };
        }
        return f2;
      }
    }
    return null;
  }

  private rewriteSrc(frame: Frame, newIp: string, newPort: number): Frame {
    const ip = frame.ip!;
    const f: Frame = { ...frame, ip: { ...ip, srcIp: newIp } };
    if (ip.proto === "icmp" && f.ip!.icmp) f.ip!.icmp = { ...f.ip!.icmp, id: newPort };
    if (ip.proto === "udp" && f.ip!.udp) f.ip!.udp = { ...f.ip!.udp, srcPort: newPort };
    if (ip.proto === "tcp" && f.ip!.tcp) f.ip!.tcp = { ...f.ip!.tcp, srcPort: newPort };
    return f;
  }

  private rewriteDst(frame: Frame, newIp: string): Frame {
    const ip = frame.ip!;
    return { ...frame, ip: { ...ip, dstIp: newIp } };
  }

  private allocPort(): number {
    const port = this.natPortSeq++;
    if (this.natPortSeq > 65000) this.natPortSeq = 1024;
    return port;
  }

  private findNatByInside(proto: string, insideIp: string, insidePort: number, dstIp: string, dstPort: number): NatEntry | undefined {
    for (const e of this.natTable.values()) {
      if (e.proto === proto && e.insideIp === insideIp && e.insidePort === insidePort && e.dstIp === dstIp && e.dstPort === dstPort) return e;
    }
    return undefined;
  }

  private touchNat(e: NatEntry): void {
    const timeout = e.proto === "icmp" ? NAT_TIMEOUT_ICMP_MS : e.proto === "udp" ? NAT_TIMEOUT_UDP_MS : NAT_TIMEOUT_TCP_MS;
    e.expires = this.ctx.now() + timeout;
    this.natTable.set(this.natKey(e), e);
    this.ctx.scheduleLocal(timeout, this.id, () => {
      const cur = this.natTable.get(this.natKey(e));
      if (cur && cur.expires <= this.ctx.now()) this.natTable.delete(this.natKey(e));
    }, `nat:${this.natKey(e)}`);
  }

  /* ---------------- кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName)!;
    p.counters.rx += 1;
    if (frame.ethType === "arp") { this.handleArp(frame, p); return; }
    // LLDP: сосед только по прямому линку, не ретранслируется
    if (frame.ethType === "lldp" && frame.lldp) { this.lldpRecv(frame.lldp, inPortName); return; }
    if (frame.ethType === "ipv6" && frame.ip6) { this.handleIpv6(frame, p); return; }
    if (frame.ethType !== "ipv4" || !frame.ip) return;
    let ip = frame.ip;

    // OSPF: multicast-протокол, обрабатывается до остального стека
    if (ip.proto === "ospf" && ip.ospf) {
      this.ospf.onPacket(ip.ospf, inPortName, (p as any).ip, (p as any).prefix ?? 24);
      return;
    }

    // VRRP: multicast-advertisements группы резервного шлюза
    if (ip.proto === "vrrp" && ip.vrrp) {
      this.vrrp.onPacket(ip.vrrp, inPortName, ip.srcIp);
      return;
    }

    // DHCP-клиент роутера (WAN)
    if (ip.udp && ip.udp.dstPort === PORT_DHCP_CLIENT && ip.udp.dhcp) {
      for (const [ifName, client] of this.dhcpClients.entries()) {
        const cp = this.ports.get(ifName);
        if (cp && frame.ip!.dstIp === "255.255.255.255") client.onDhcp(ip.udp.dhcp, this.ctx.now());
      }
      return;
    }

    const myIp = (p as any).ip;

    // широковещательные DHCP-запросы в пулы
    if (ip.dstIp === "255.255.255.255") {
      if (ip.udp?.dstPort === PORT_DHCP_SERVER && ip.udp.dhcp && (this.cfg.dhcpPools?.length)) {
        this.dhcpServerHandle(ip.udp.dhcp, frame, p);
      }
      return;
    }

    // NAT: обратная трансляция на outside-интерфейсе ДО проверки локальной доставки
    // (переведённые пакеты приходят на адрес самого роутера)
    let work = frame;
    let translated = false;
    if (this.natInsideRole(p) === "outside") {
      const t = this.natTranslateIn(frame, p);
      if (t) { work = t; ip = t.ip!; translated = true; }
    }

    if (!translated && ip.dstIp === myIp) {
      if (ip.icmp?.type === "echo") {
        this.ctx.scheduleLocal(0.6, this.id, () => {
          if (p.operUp) this.sendIcmp(p.name, ip.srcIp, { type: "echo-reply", id: ip.icmp!.id, seq: ip.icmp!.seq, size: ip.icmp!.size });
        });
      } else if (ip.icmp?.type === "echo-reply") {
        if (this.trace && !this.trace.finished) this.onTraceReply(ip.srcIp);
        this.onPingReply(ip.icmp.seq, ip.ttl, ip.srcIp);
      } else if (ip.icmp?.type === "unreachable") {
        this.onPingUnreachable(ip.icmp.seq);
      } else if (ip.icmp?.type === "time-exceeded") {
        this.onTraceTimeExceeded(ip.srcIp);
      }
      return;
    }

    // VIP группы VRRP: мастер локально завершает ICMP echo (как реальный роутер)
    const vg = !translated ? this.vrrpMasterFor(p, ip.dstIp) : null;
    if (vg && ip.icmp?.type === "echo") {
      const vip = ip.dstIp;
      this.ctx.scheduleLocal(0.6, this.id, () => {
        if (p.operUp) this.sendIcmp(p.name, ip.srcIp, { type: "echo-reply", id: ip.icmp!.id, seq: ip.icmp!.seq, size: ip.icmp!.size }, 255, vip);
      });
      return;
    }

    // транзитная маршрутизация
    if (ip.ttl <= 1) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "TTL exceeded",
        proto: protoNameOf(frame), summary: `TTL истёк на ${this.cfg.hostname} (${ip.srcIp} → ${ip.dstIp})`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, ip.srcIp, { type: "time-exceeded", code: "net", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    // входящий ACL (транзитные пакеты; для переведённых — по адресу после трансляции)
    const meta = this.pktMeta(work);
    const aclIn = this.aclForIface(p, "in");
    if (aclIn && !translated) {
      const hit = this.aclCheck(aclIn.rules, meta);
      if (!hit || hit.action === "deny") {
        this.ctx.capture({
          srcNode: (frame as any)._srcNode || "?", srcPort: "?",
          dstNode: this.id, dstPort: inPortName,
          outcome: "dropped", dropReason: `ACL ${aclIn.num} deny`,
          proto: protoNameOf(frame), summary: `${this.cfg.hostname}: пакет ${ip.srcIp} → ${ip.dstIp} запрещён ACL ${aclIn.num} (${hit ? hit.action : "implicit deny"}) на ${p.name} in`,
          length: frame.bytes, frame,
        });
        return;
      }
    }

    const route = this.lookup(ip.dstIp);
    if (!route) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "no route",
        proto: protoNameOf(frame), summary: `${this.cfg.hostname}: нет маршрута к ${ip.dstIp} — отправлен ICMP unreachable`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, ip.srcIp, { type: "unreachable", code: "net", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    let egress: Port | undefined;
    let nextHop: string | undefined;
    if (route.type === "C" || route.type === "L") {
      egress = this.ports.get(route.iface!);
      nextHop = ip.dstIp;
    } else if (route.nextHop) {
      egress = this.ifaceForNextHop(route.nextHop);
      nextHop = route.nextHop;
    }
    if (!egress || !nextHop || !egress.adminUp || !egress.operUp || !(egress as any).ip) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "egress down",
        proto: protoNameOf(frame), summary: `${this.cfg.hostname}: исходящий интерфейс недоступен для ${route.net}/${route.prefix}`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, ip.srcIp, { type: "unreachable", code: "host", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    // NAT: прямая трансляция при движении inside → outside
    let fwd: Frame = {
      srcMac: egress.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: frame.bytes,
      ip: { ...ip, ttl: ip.ttl - 1 },
    };
    const inRole = this.natInsideRole(p);
    const outRole = this.natInsideRole(egress);
    if (inRole === "inside" && outRole === "outside") {
      const t = this.natTranslateOut(frame, p, egress);
      if (!t) {
        this.ctx.capture({
          srcNode: (frame as any)._srcNode || "?", srcPort: "?",
          dstNode: this.id, dstPort: inPortName,
          outcome: "dropped", dropReason: "NAT no translation",
          proto: protoNameOf(frame), summary: `${this.cfg.hostname}: нет трансляции NAT для ${ip.srcIp} (${this.natOverload ? `ACL ${this.natOverload.acl} не пропустил` : "нет правила"})`,
          length: frame.bytes, frame,
        });
        return;
      }
      fwd = { ...t, ip: { ...t.ip!, ttl: ip.ttl - 1 } };
    }

    // исходящий ACL
    const aclOut = this.aclForIface(egress, "out");
    if (aclOut) {
      const meta2 = this.pktMeta(fwd);
      const hit = this.aclCheck(aclOut.rules, meta2);
      if (!hit || hit.action === "deny") {
        this.ctx.capture({
          srcNode: (frame as any)._srcNode || "?", srcPort: "?",
          dstNode: this.id, dstPort: egress.name,
          outcome: "dropped", dropReason: `ACL ${aclOut.num} deny`,
          proto: protoNameOf(frame), summary: `${this.cfg.hostname}: пакет ${fwd.ip!.srcIp} → ${fwd.ip!.dstIp} запрещён ACL ${aclOut.num} (${hit ? hit.action : "implicit deny"}) на ${egress.name} out`,
          length: fwd.bytes, frame,
        });
        return;
      }
    }

    this.arpSend(egress.name, nextHop, fwd, (egress as any).ip);
  }

  /* ---------------- IOS ping ---------------- */

  protected sendEcho(dst: string, seq: number): boolean {
    if (dst.includes(":")) return this.sendEcho6(dst, seq);
    const r = this.lookup(dst);
    if (!r) return false;
    let p: Port | undefined;
    let nextHop: string | undefined;
    if (r.type === "C" || r.type === "L") {
      p = this.ports.get(r.iface!);
      nextHop = dst;
    } else {
      p = r.nextHop ? this.ifaceForNextHop(r.nextHop) : undefined;
      nextHop = r.nextHop;
    }
    if (!p || !nextHop) return false;
    const ip = (p as any).ip;
    if (!ip || !p.adminUp || !p.operUp) return false;
    const frame: Frame = {
      srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 114,
      ip: { srcIp: ip, dstIp: dst, ttl: 255, proto: "icmp", icmp: { type: "echo", id: 1, seq, size: 56 } },
    };
    this.arpSend(p.name, nextHop, frame, ip);
    return true;
  }

  /** ICMPv6 echo (ping по IPv6-адресу): маршрут → NDP → кадр */
  private sendEcho6(dst6: string, seq: number): boolean {
    const dst = norm6(dst6);
    if (!dst) return false;
    const r = this.lookup6(dst);
    if (!r) return false;
    let p: Port | undefined;
    let nextHop6: string | undefined;
    if (r.type === "C" || r.type === "L") {
      p = this.ports.get(r.iface!);
      nextHop6 = dst;
    } else {
      p = r.nextHop6 ? this.ifaceForNextHop6(r.nextHop6) : undefined;
      nextHop6 = r.nextHop6;
    }
    if (!p || !nextHop6 || !p.adminUp || !p.operUp) return false;
    const ll = this.linkLocalOfPort(p);
    if (!ll) return false;
    // для C-маршрута к глобальному адресу источником удобнее глобальный адрес порта
    const srcIp6 = (p as any).ip6 || ll;
    const frame: Frame = {
      srcMac: p.mac, dstMac: "00:00:00:00:00:00", ethType: "ipv6",
      bytes: 118,
      ip6: { srcIp6, dstIp6: dst, hopLimit: 255, proto6: "icmpv6", icmpv6: { type: "echo", id: 1, seq, size: 56 } },
    };
    this.ndSend(p.name, nextHop6, frame);
    return true;
  }

  /* ---------------- traceroute ---------------- */

  traceStart(dst: string, out: (s: string) => void): void {
    this.trace = { dst, ttl: 1, maxTtl: 8, sentAt: 0, out, finished: false };
    out(`Type escape sequence to abort.`);
    out(`Tracing the route to ${dst}`);
    this.traceProbe();
  }

  private traceProbe(): void {
    const t = this.trace;
    if (!t || t.finished) return;
    if (t.ttl > t.maxTtl) {
      t.finished = true;
      this.trace = null;
      this.ctx.consoleOut(this.id, this.cliPrompt(), false);
      return;
    }
    const r = this.lookup(t.dst);
    let p: Port | undefined;
    let nextHop: string | undefined;
    if (r && (r.type === "C" || r.type === "L")) { p = this.ports.get(r.iface!); nextHop = t.dst; }
    else { p = r?.nextHop ? this.ifaceForNextHop(r.nextHop) : undefined; nextHop = r?.nextHop; }
    if (!p || !nextHop || !(p as any).ip) {
      t.out(`  ${t.ttl}  * * *`);
      t.ttl += 1;
      this.ctx.scheduleLocal(50, this.id, () => this.traceProbe());
      return;
    }
    const sentAt = this.ctx.now();
    t.sentAt = sentAt;
    if (t.dst.includes(":")) {
      // IPv6-трассировка
      const dst = norm6(t.dst);
      const r = dst ? this.lookup6(dst) : undefined;
      let p: Port | undefined;
      let nextHop6: string | undefined;
      if (r && (r.type === "C" || r.type === "L") && dst) { p = this.ports.get(r.iface!); nextHop6 = dst; }
      else { p = r?.nextHop6 ? this.ifaceForNextHop6(r.nextHop6) : undefined; nextHop6 = r?.nextHop6; }
      const ll = p ? this.linkLocalOfPort(p) : undefined;
      if (!p || !nextHop6 || !ll || !dst) {
        t.out(`  ${t.ttl}  * * *`);
        t.ttl += 1;
        this.ctx.scheduleLocal(50, this.id, () => this.traceProbe());
        return;
      }
      const frame: Frame = {
        srcMac: p.mac, dstMac: "00:00:00:00:00:00", ethType: "ipv6",
        bytes: 94,
        ip6: {
          srcIp6: (p as any).ip6 || ll, dstIp6: dst, hopLimit: t.ttl, proto6: "icmpv6",
          icmpv6: { type: "echo", id: 9, seq: t.ttl, size: 32 },
        },
      };
      this.ndSend(p.name, nextHop6, frame);
    } else {
      const r = this.lookup(t.dst);
      let p: Port | undefined;
      let nextHop: string | undefined;
      if (r && (r.type === "C" || r.type === "L")) { p = this.ports.get(r.iface!); nextHop = t.dst; }
      else { p = r?.nextHop ? this.ifaceForNextHop(r.nextHop) : undefined; nextHop = r?.nextHop; }
      if (!p || !nextHop || !(p as any).ip) {
        t.out(`  ${t.ttl}  * * *`);
        t.ttl += 1;
        this.ctx.scheduleLocal(50, this.id, () => this.traceProbe());
        return;
      }
      const frame: Frame = {
        srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
        bytes: 90,
        ip: { srcIp: (p as any).ip, dstIp: t.dst, ttl: t.ttl, proto: "icmp", icmp: { type: "echo", id: 9, seq: t.ttl, size: 32 } },
      };
      this.arpSend(p.name, nextHop, frame, (p as any).ip);
    }
    this.ctx.scheduleLocal(2000, this.id, () => {
      const t2 = this.trace;
      if (!t2 || t2.finished || t2.ttl !== t.ttl) return;
      t2.out(`  ${t2.ttl}  * * *`);
      t2.ttl += 1;
      this.traceProbe();
    }, `trace:${this.id}:${t.ttl}`);
  }

  protected onTraceTimeExceeded(srcIp: string): void {
    const t = this.trace;
    if (!t || t.finished) return;
    const rtt = Math.max(1, Math.round(this.ctx.now() - t.sentAt));
    t.out(`  ${t.ttl}  ${srcIp}  ${rtt} msec ${rtt} msec ${rtt} msec`);
    this.ctx.removeLocal(`trace:${this.id}:${t.ttl}`);
    t.ttl += 1;
    this.traceProbe();
  }

  protected onTraceReply(srcIp: string): void {
    const t = this.trace;
    if (!t || t.finished) return;
    const rtt = Math.max(1, Math.round(this.ctx.now() - t.sentAt));
    t.out(`  ${t.ttl}  ${srcIp}  ${rtt} msec ${rtt} msec ${rtt} msec`);
    this.ctx.removeLocal(`trace:${this.id}:${t.ttl}`);
    t.finished = true;
    this.trace = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
  }

  /* ---------------- CLI ---------------- */

  cliPrompt(): string {
    const h = this.cfg.hostname;
    switch (this.cli.mode) {
      case "priv": return `${h}#`;
      case "conf": return `${h}(config)#`;
      case "if": return `${h}(config-if)#`;
      case "dhcp": return `${h}(config-dhcp)#`;
      case "ospf": return `${h}(config-router)#`;
      case "ospf3": return `${h}(config-router)#`;
      default: return `${h}>`;
    }
  }

  cliExec(line: string): string[] {
    return handleIosLine(this, line);
  }
  cliComplete(line: string): { completed?: string; lines?: string[] } {
    return iosComplete(this, line);
  }
  cliHelp(line: string): string[] {
    return iosHelp(this, line);
  }

  /* ---- синхронизация состояния NAT/ACL из cfg (после правок через CLI) ---- */

  syncNatAcl(): void {
    this.acls.clear();
    for (const [num, rules] of Object.entries(this.cfg.acls || {})) {
      this.acls.set(parseInt(num, 10), rules.map((r: any) => ({ ...r })));
    }
    this.natStatic = (this.cfg.natStatic || []).map((x: any) => ({ ...x }));
    this.natOverload = this.cfg.natOverload ? { ...this.cfg.natOverload } : null;
    this.natTable.clear();
  }

  startDhcpClient(ifName: string): void {
    if (!this.ports.has(ifName)) return;
    this.stopDhcpClient(ifName);
    const client = new DhcpClient(this.makeDhcpOwner(ifName));
    this.dhcpClients.set(ifName, client);
    client.start(ifName);
  }

  stopDhcpClient(ifName: string): void {
    const c = this.dhcpClients.get(ifName);
    if (c) { c.stop(true); this.dhcpClients.delete(ifName); }
    const ic = this.cfg.interfaces.find((x) => x.name === ifName);
    const p = this.ports.get(ifName);
    if (ic && p) {
      (p as any).ip = undefined;
      (p as any).prefix = undefined;
      ic.ip = undefined;
      ic.prefix = undefined;
      this.recomputeConnected();
      this.ctx.onTopologyChange();
    }
  }
}

function protoNameOf(f: Frame): string {
  if (f.ip?.proto === "udp") return f.ip.udp?.dhcp ? "DHCP" : f.ip.udp?.dns ? "DNS" : "UDP";
  if (f.ip?.proto === "tcp") return f.ip.tcp?.http ? "HTTP" : "TCP";
  if (f.ip?.icmp) {
    const t = f.ip.icmp.type;
    if (t === "echo") return "ICMP Echo";
    if (t === "echo-reply") return "ICMP Reply";
    if (t === "unreachable") return "ICMP Unreachable";
    if (t === "time-exceeded") return "ICMP TimeExceeded";
  }
  return "IPv4";
}

function prefixOfMask(mask: string): number {
  const n = ip2n(mask);
  if (n === 0) return 0;
  const inv = (~n) >>> 0;
  if (((inv + 1) & inv) !== 0) return 24;
  let c = 0, v = n;
  while (v & 0x80000000) { c++; v = (v << 1) >>> 0; }
  return c;
}

void poolPrefix;
void poolNetwork;
