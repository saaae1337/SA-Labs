/* SA Labs — базовая модель устройства + общий IOS ping */
import { Frame, NodeCfg, NodeType, PortView, GuestCfg, LldpPayload, LLDP, macLldp, solicitedNode6, norm6, isMulticast6 } from "../core";
import { Connector, PortHw, specOf, specWithHw, type HwOverride } from "../hardware";

export interface Port {
  name: string;
  mac: string;
  adminUp: boolean;
  operUp: boolean;
  linkId?: string;
  peer?: { node: string; port: string };
  counters: { rx: number; tx: number; errors: number; drops: number };
  mode?: "access" | "trunk";
  vlan?: number;
  trunkAllowed?: Set<number> | "all";
  description?: string;
  connector: Connector;          // аппаратный разъём
  portKind: "eth" | "mgmt" | "power";     // eth — данные, mgmt — console/usb, power — IEC
  maxMbps: number;               // максимально поддерживаемая скорость
  zone?: string;                 // WAN/LAN/DMZ
  /** STP */
  stpRole?: "root" | "designated" | "alternate" | "disabled";
  stpState?: "blocking" | "listening" | "learning" | "forwarding" | "disabled";
  stpPortfast?: boolean;
}

export function mkPort(hw: PortHw): Port {
  return {
    name: hw.name, mac: "", adminUp: true, operUp: false,
    counters: { rx: 0, tx: 0, errors: 0, drops: 0 },
    connector: hw.connector, portKind: hw.kind, maxMbps: hw.maxMbps, zone: hw.zone,
  };
}

export interface CliSession {
  mode: string;
  ifSel?: string;
  vlanSel?: number;
  history: string[];
}

export interface DeviceCtx {
  now(): number;
  rng(): number;
  sendFrame(nodeId: string, port: string, frame: Frame): void;
  scheduleLocal(delay: number, node: string, fn: () => void, key?: string): void;
  removeLocal(key: string): void;
  capture(r: {
    srcNode: string; srcPort: string; dstNode: string; dstPort: string;
    outcome: "sent" | "dropped" | "processed"; dropReason?: string;
    proto: string; summary: string; length: number; frame: Frame;
  }): void;
  log(severity: "info" | "warning" | "error" | "success", text: string, node?: string): void;
  consoleOut(nodeId: string, text: string, nl?: boolean): void;
  onTopologyChange(): void;
  /** удалённые CLI-сессии (ssh/telnet): выполнить команду на другом устройстве */
  deviceExec(nodeId: string, line: string): string[] | null;
  devicePrompt(nodeId: string): string | null;
  deviceMode(nodeId: string): string | null;
  deviceHostname(nodeId: string): string | null;
  deviceIsServer(nodeId: string): boolean;
  deviceType(nodeId: string): string | null;
  deviceServiceRunning(nodeId: string, unit: string): boolean | null;
  /** проверка достижимости L3 до устройства с адресом dstIp (для ssh/telnet) */
  deviceProbe(fromNode: string, dstIp: string): { ok: boolean; reason?: "no-route" | "no-device" | "down"; deviceId?: string };
  /** включение/выключение питания (poweroff/reboot из CLI и из UI) */
  setPower(nodeId: string, on: boolean): void;
  /** узел на другом конце консольного кабеля (USB-UART → console-порт), если он есть */
  deviceConsolePeer(nodeId: string): string | null;
  /** iperf3: слушает ли узел порт 5201 (серверный режим) */
  deviceIperfServer(nodeId: string): boolean;
  /** пропускная способность реального пути между узлами (узкое место, Мбит/с; 0 — пути нет) */
  pathBandwidth(fromNode: string, toNode: string): number;
  /** остаток очереди на линке порта, мс виртуального времени (Infinity — линка нет) — для ECMP */
  linkLoad(nodeId: string, port: string): number;
  /** физические параметры линка: кабель, согласованная скорость, длина, пир */
  linkInfoOf(nodeId: string, port: string): { cableName: string; cableId?: string; speedMbps: number; length: number; peer?: string; peerPort?: string } | null;
  /** создать/удалить/запустить гостя Proxmox */
  guestCreate(parentId: string, g: GuestCfg): boolean;
  guestRemove(parentId: string, vmid: number): boolean;
  guestState(parentId: string, vmid: number, state: "stopped" | "running"): boolean;
  /** снимки ВМ/CT (qm snapshot / rollback) */
  guestSnapshot(parentId: string, vmid: number, name: string): boolean;
  guestRollback(parentId: string, vmid: number, name: string): { ok: boolean; reason?: string };
  /** Wi-Fi: сети вокруг, подключение, отключение */
  wifiNetworks(fromId: string): { apId: string; ssid: string; secure: boolean; strength: number }[];
  wifiConnect(fromId: string, apId: string, password?: string): { ok: boolean; reason?: string };
  wifiDisconnect(fromId: string): { ok: boolean; reason?: string };
}

function ipNum(ip: string): number {
  return ip.split(".").reduce((acc, o) => (acc << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
}
function maskOf(pref: number): number { return pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0; }

export abstract class SimDevice {
  id: string;
  type: NodeType;
  label: string;
  cfg: NodeCfg;             // running-config
  startupCfg: NodeCfg;      // startup-config
  ports = new Map<string, Port>();
  cli: CliSession;
  ctx!: DeviceCtx;
  arp = new Map<string, { mac: string; port: string; expires: number }>();
  pendingArp = new Map<string, { frames: Frame[]; port: string }[]>();
  /** кэш NDP (IPv6): адрес → MAC/порт; ключ — адрес next-hop (глобальный или link-local) */
  nd = new Map<string, { mac: string; port: string; expires: number }>();
  pendingNd = new Map<string, { frames: Frame[]; port: string }[]>();
  /** соседи по LLDP (IEEE 802.1AB): порт → запись о соседе */
  lldpNb = new Map<string, { chassisId: string; portId: string; sysName: string; sysDesc: string; at: number; expires: number }>();
  lastPingStats?: { sent: number; received: number };
  powered = true;                 // питание
  guestOf?: { parentId: string; vmid: number; kind: "vm" | "ct" };  // узел — гость Proxmox

  constructor(id: string, type: NodeType, label: string, cfg: NodeCfg) {
    this.id = id;
    this.type = type;
    this.label = label;
    this.cfg = JSON.parse(JSON.stringify(cfg));
    this.startupCfg = JSON.parse(JSON.stringify(cfg));
    this.cli = { mode: type === "router" || type === "switch-l2" ? "user" : "sh", history: [] };
  }

  get hostname() { return this.cfg.hostname; }

  port(name: string): Port | undefined { return this.ports.get(name); }
  portList(): Port[] { return [...this.ports.values()]; }
  /** свободные eth-порты (для подключения кабелей) */
  freeEthPorts(): Port[] {
    return this.portList().filter((p) => p.portKind === "eth" && !p.linkId);
  }
  firstFreePort(): Port | undefined {
    for (const p of this.ports.values()) if (!p.linkId && p.portKind === "eth") return p;
    return undefined;
  }

  /** спецификация аппаратуры (платформа, порты, ресурсы) с учётом апгрейда из cfg.hw */
  get spec(): ReturnType<typeof specOf> {
    const base = specOf(this.type === "proxmox" ? "proxmox" : this.type, (this.cfg as any).os?.kind);
    return specWithHw(base, (this.cfg as any).hw as HwOverride | undefined);
  }

  /** текущее переопределение железа (для панели апгрейда) */
  get hwOverride(): HwOverride | undefined {
    return (this.cfg as any).hw as HwOverride | undefined;
  }

  /** программное включение/выключение питания */
  setPower(on: boolean): void {
    if (this.powered === on) return;
    this.powered = on;
    if (on) {
      // загрузка: конфигурация из сохранённой (как в жизни — после reboot)
      this.applyStartup();
      this.recalcOper();   // поднять operUp по живым линкам — иначе после power-on не заработают ARP/OSPF/VRRP
      this.ctx.log("success", `${this.cfg.hostname}: питание включено, загрузка завершена`, this.id);
    } else {
      for (const p of this.ports.values()) {
        p.adminUp = false;
        p.operUp = false;
        p.linkId = p.linkId;   // физический кабель остаётся воткнутым
      }
      this.ctx.onTopologyChange();
      this.ctx.log("warning", `${this.cfg.hostname}: питание отключено`, this.id);
    }
    (this as any)._onPowerChange?.(on);
  }

  abstract applyLabConfig(cfg: NodeCfg): void;

  protected linkMsg(_port: Port, _up: boolean): string | null { return null; }

  setAdminUp(name: string, up: boolean): void {
    const p = this.ports.get(name);
    if (!p || p.adminUp === up) return;
    p.adminUp = up;
    this.recalcOper();
  }

  recalcOper(): void {
    for (const p of this.ports.values()) {
      const was = p.operUp;
      const now = this.powered && p.adminUp && !!p.linkId && p.portKind === "eth";
      p.operUp = now;
      if (was !== now) {
        const msg = this.linkMsg(p, now);
        if (msg) this.ctx.log("info", msg, this.id);
        this.ctx.onTopologyChange();
        if (this.type === "switch-l2") (this as any).onPortOperChange?.(p);
        if (this.type === "router") (this as any).onIfOperChange?.(p);
      }
    }
  }

  portView(name: string): PortView {
    const p = this.ports.get(name)!;
    const isHostOrRouter = this.type === "router" || this.type === "pc" || this.type === "server" || this.type === "laptop" || this.type === "phone" || this.type === "firewall";
    const isSvi = (this.type === "switch-l3" || this.type === "proxmox") && (p.name.startsWith("Vl") || p.name.startsWith("vmbr"));
    return {
      name: p.name,
      mac: p.mac,
      adminUp: p.adminUp,
      operUp: p.operUp,
      connected: isSvi ? p.operUp : !!p.linkId,
      connector: p.connector,
      portKind: p.portKind,
      speedMbps: p.maxMbps,
      zone: p.zone,
      ip: (p as any).ip,
      prefix: (p as any).prefix,
      ip6: (p as any).ip6,
      prefix6: (p as any).prefix6,
      gateway: (p as any).gateway,
      mode: isHostOrRouter || isSvi ? "routed" : (p.mode || "access"),
      vlan: p.vlan,
      allowedVlans: p.trunkAllowed instanceof Set ? [...p.trunkAllowed].sort((a, b) => a - b) : undefined,
      stpRole: p.stpRole,
      stpState: p.stpState,
      stpType: p.stpPortfast ? "Edge" : undefined,
      counters: { rx: p.counters.rx, tx: p.counters.tx, errors: p.counters.errors },
    };
  }

  /* ---------------- ARP ---------------- */

  arpLookup(ip: string, _portName?: string): string | undefined {
    const e = this.arp.get(ip);
    if (!e) return undefined;
    if (e.expires <= this.ctx.now()) { this.arp.delete(ip); return undefined; }
    return e.mac;
  }

  arpStore(ip: string, mac: string, port: string): void {
    this.arp.set(ip, { mac, port, expires: this.ctx.now() + 240_000 });
    this.ctx.scheduleLocal(240_000, this.id, () => {
      const e = this.arp.get(ip);
      if (e && e.expires <= this.ctx.now()) this.arp.delete(ip);
    }, `arp-age:${this.id}:${ip}`);
  }

  /** gratuitous ARP (без запроса): объявить свой IP после получения адреса
      (DHCP-аренда, поднятие интерфейса) — как это делают реальные стеки */
  arpAnnounce(portName: string): void {
    const p = this.ports.get(portName);
    if (!p || !p.operUp) return;
    const ip = this.ipOfPort(p);
    if (!ip) return;
    const req: Frame = {
      srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "arp", bytes: 42,
      arp: { op: "request", senderIp: ip, senderMac: p.mac, targetIp: ip },
    };
    this.ctx.sendFrame(this.id, portName, req);
  }

  arpSend(portName: string, nextHopIp: string, frame: Frame, srcIp?: string): void {
    const p = this.ports.get(portName);
    if (!p) return;
    const mac = this.arpLookup(nextHopIp);
    if (mac) {
      frame.dstMac = mac;
      this.ctx.sendFrame(this.id, portName, frame);
      return;
    }
    const isNew = !this.pendingArp.has(nextHopIp);
    const list = this.pendingArp.get(nextHopIp) || [];
    list.push({ frames: [frame], port: portName });
    this.pendingArp.set(nextHopIp, list);
    if (isNew) {
      // RFC 826 на практике: до 3 запросов с интервалом 1 с, таймаут 3 с
      this.arpRequest(portName, nextHopIp, srcIp);
      this.ctx.scheduleLocal(1000, this.id, () => this.arpRetry(portName, nextHopIp, 2), `arp-retry:${this.id}:${nextHopIp}:2`);
      this.ctx.scheduleLocal(2000, this.id, () => this.arpRetry(portName, nextHopIp, 3), `arp-retry:${this.id}:${nextHopIp}:3`);
      this.ctx.scheduleLocal(3000, this.id, () => this.arpTimeout(nextHopIp), `arp-to:${this.id}:${nextHopIp}`);
    }
  }

  private arpRequest(portName: string, nextHopIp: string, srcIp?: string): void {
    const p = this.ports.get(portName);
    if (!p || !p.operUp) return;
    const req: Frame = {
      srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "arp", bytes: 42,
      arp: {
        op: "request",
        senderIp: srcIp || this.ipOfPort(p) || "0.0.0.0",
        senderMac: p.mac,
        targetIp: nextHopIp,
      },
    };
    this.ctx.sendFrame(this.id, portName, req);
  }

  private arpRetry(portName: string, nextHopIp: string, attempt: number): void {
    // повторный запрос — только если ответ так и не пришёл, а очередь ждёт
    if (!this.pendingArp.has(nextHopIp)) return;
    this.arpRequest(portName, nextHopIp);
    void attempt;
  }

  protected handleArp(frame: Frame, inPort: Port): void {
    const a = frame.arp!;
    if (a.op === "request") {
      const myIp = this.ipOfPort(inPort);
      if (a.targetIp && myIp && a.targetIp === myIp) {
        const rep: Frame = {
          srcMac: inPort.mac, dstMac: a.senderMac, ethType: "arp", bytes: 42,
          arp: { op: "reply", senderIp: a.targetIp, senderMac: inPort.mac, targetIp: a.senderIp, targetMac: a.senderMac },
        };
        this.ctx.scheduleLocal(0.3, this.id, () => {
          if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, rep);
        });
      }
      const sip = a.senderIp;
      if (sip && sip !== "0.0.0.0" && myIp && this.sameSubnet(sip, myIp, this.prefixOfPort(inPort) || 32)) {
        this.arpStore(sip, a.senderMac, inPort.name);
      }
    } else {
      const myIp = this.ipOfPort(inPort);
      if (a.senderIp && a.senderIp !== "0.0.0.0" && (!a.targetMac || a.targetMac === inPort.mac || a.targetIp === myIp)) {
        this.arpStore(a.senderIp, a.senderMac, inPort.name);
        this.flushPending(a.senderIp);
      }
    }
  }

  protected flushPending(ip: string): void {
    const list = this.pendingArp.get(ip);
    if (!list) return;
    this.pendingArp.delete(ip);
    this.ctx.removeLocal(`arp-retry:${this.id}:${ip}:2`);
    this.ctx.removeLocal(`arp-retry:${this.id}:${ip}:3`);
    this.ctx.removeLocal(`arp-to:${this.id}:${ip}`);
    const mac = this.arpLookup(ip) || this.arp.get(ip)?.mac;
    if (!mac) return;
    for (const item of list) {
      for (const f of item.frames) {
        f.dstMac = mac;
        if (this.ports.get(item.port)?.operUp) this.ctx.sendFrame(this.id, item.port, f);
      }
    }
  }

  arpTimeout(ip: string): void {
    const list = this.pendingArp.get(ip);
    if (!list) return;
    this.pendingArp.delete(ip);
    this.onArpFailed(ip, list);
  }

  /* ---------------- NDP (IPv6, RFC 4861) ---------------- */

  ndLookup(ip6: string): string | undefined {
    const key = norm6(ip6) || ip6;
    const e = this.nd.get(key);
    if (!e) return undefined;
    if (e.expires <= this.ctx.now()) { this.nd.delete(key); return undefined; }
    return e.mac;
  }

  ndStore(ip6: string, mac: string, port: string): void {
    const key = norm6(ip6) || ip6;
    this.nd.set(key, { mac, port, expires: this.ctx.now() + 240_000 });
    this.ctx.scheduleLocal(240_000, this.id, () => {
      const e = this.nd.get(key);
      if (e && e.expires <= this.ctx.now()) this.nd.delete(key);
    }, `nd-age:${this.id}:${key}`);
  }

  /** отправить IPv6-кадр соседу, разрешив его MAC через NDP (NS/NA) */
  ndSend(portName: string, nextHopIp6: string, frame: Frame): void {
    const p = this.ports.get(portName);
    if (!p) return;
    const mac = this.ndLookup(nextHopIp6);
    if (mac) {
      frame.dstMac = mac;
      this.ctx.sendFrame(this.id, portName, frame);
      return;
    }
    const isNew = !this.pendingNd.has(nextHopIp6);
    const list = this.pendingNd.get(nextHopIp6) || [];
    list.push({ frames: [frame], port: portName });
    this.pendingNd.set(nextHopIp6, list);
    if (isNew) {
      this.ndSolicit(portName, nextHopIp6);
      this.ctx.scheduleLocal(1000, this.id, () => this.ndRetry(portName, nextHopIp6), `nd-retry:${this.id}:${nextHopIp6}:2`);
      this.ctx.scheduleLocal(2000, this.id, () => this.ndRetry(portName, nextHopIp6), `nd-retry:${this.id}:${nextHopIp6}:3`);
      this.ctx.scheduleLocal(3000, this.id, () => this.ndTimeout(nextHopIp6), `nd-to:${this.id}:${nextHopIp6}`);
    }
  }

  private ndSolicit(portName: string, targetIp6: string): void {
    const p = this.ports.get(portName);
    if (!p || !p.operUp) return;
    const srcLinkLocal = this.linkLocalOfPort(p);
    if (!srcLinkLocal) return;
    const sn = solicitedNode6(targetIp6);
    const req: Frame = {
      srcMac: p.mac, dstMac: sn.mac, ethType: "ipv6", bytes: 14 + 40 + 32,
      ip6: {
        srcIp6: srcLinkLocal, dstIp6: sn.addr6, hopLimit: 255, proto6: "icmpv6",
        icmpv6: { type: "ns", id: 0, seq: 0, size: 24, target: targetIp6 },
      },
    };
    this.ctx.sendFrame(this.id, portName, req);
  }

  private ndRetry(portName: string, targetIp6: string): void {
    if (!this.pendingNd.has(targetIp6)) return;
    this.ndSolicit(portName, targetIp6);
  }

  /** входящий NS/NA (вызывается из handleFrame устройства при proto6 icmpv6 ns/na) */
  handleNdp(frame: Frame, inPort: Port): void {
    const c = frame.ip6!.icmpv6!;
    const srcIp6 = frame.ip6!.srcIp6;
    if (c.type === "ns" && c.target) {
      // владелец запрошенного адреса отвечает NA unicast-ом
      if (this.ownsIpv6(c.target, inPort)) {
        const rep: Frame = {
          srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv6", bytes: 14 + 40 + 32,
          ip6: {
            srcIp6: this.linkLocalOfPort(inPort) || srcIp6, dstIp6: srcIp6, hopLimit: 255, proto6: "icmpv6",
            icmpv6: { type: "na", id: 0, seq: 0, size: 24, target: c.target, targetMac: inPort.mac, solicited: true },
          },
        };
        this.ctx.scheduleLocal(0.3, this.id, () => {
          if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, rep);
        });
      }
      // из NS тоже учимся: source link-local → MAC
      if (srcIp6 && !isMulticast6(srcIp6)) this.ndStore(srcIp6, frame.srcMac, inPort.name);
    } else if (c.type === "na" && c.target && c.targetMac) {
      this.ndStore(c.target, c.targetMac, inPort.name);
      this.flushPendingNd(c.target);
    }
  }

  /** владеет ли устройство адресом на этом порту (переопределяется в подклассах) */
  protected ownsIpv6(_addr: string, _port: Port): boolean { return false; }

  protected linkLocalOfPort(_p: Port): string | undefined { return undefined; }

  protected flushPendingNd(ip6: string): void {
    const list = this.pendingNd.get(ip6);
    if (!list) return;
    this.pendingNd.delete(ip6);
    this.ctx.removeLocal(`nd-retry:${this.id}:${ip6}:2`);
    this.ctx.removeLocal(`nd-retry:${this.id}:${ip6}:3`);
    this.ctx.removeLocal(`nd-to:${this.id}:${ip6}`);
    const mac = this.ndLookup(ip6) || this.nd.get(ip6)?.mac;
    if (!mac) return;
    for (const item of list) {
      for (const f of item.frames) {
        f.dstMac = mac;
        if (this.ports.get(item.port)?.operUp) this.ctx.sendFrame(this.id, item.port, f);
      }
    }
  }

  ndTimeout(ip6: string): void {
    const list = this.pendingNd.get(ip6);
    if (!list) return;
    this.pendingNd.delete(ip6);
    for (const item of list) {
      for (const f of item.frames) {
        // кадры погибли: сообщаем подклассу (роутер шлёт ICMPv6 unreachable)
        this.onNdFailed(ip6, item.frames);
      }
    }
  }

  protected onNdFailed(_ip6: string, _frames: Frame[]): void {}

  /** multicast-мак для IPv6-адреса (ff02::1 → 3333.0000.0001 и т.п.) */
  protected static macOfMulticast6(addr6: string): string {
    const n = norm6(addr6);
    const tail = n ? n.replace(/:/g, "").slice(-8) : "00000001";
    const bytes = tail.slice(-6).match(/.{2}/g)!;
    return ("3333" + bytes.join("")).match(/.{4}/g)!.join(".").toUpperCase();
  }

  /** MAC для IPv6 next-hop: multicast — из адреса, unicast — NDP-кэш (заполнит вызывающий) */
  protected macForIp6(addr6: string): string | null {
    if (isMulticast6(addr6)) return SimDevice.macOfMulticast6(addr6);
    return this.ndLookup(addr6) || null;
  }

  /** ARP не разрезолвился за 3 запроса: кадры из очереди погибли.
      Подклассы сообщают источникам/приложениям (роутер шлёт ICMP unreachable). */
  protected onArpFailed(_ip: string, _pending: { frames: Frame[]; port: string }[]): void {}

  /* ---------------- LLDP (802.1AB) ---------------- */

  /** собрать и отправить LLDP-кадр с указанного порта (вызывается движком по таймеру) */
  lldpSend(portName: string): void {
    const p = this.ports.get(portName);
    if (!p || !p.operUp || !p.linkId) return;
    const frame: Frame = {
      srcMac: p.mac, dstMac: macLldp, ethType: "lldp", bytes: 260,
      lldp: {
        chassisId: p.mac,
        portId: p.name,
        sysName: this.cfg.hostname,
        sysDesc: this.lldpSysDesc(),
        ttl: LLDP.ttl,
      },
    };
    this.ctx.sendFrame(this.id, portName, frame);
  }

  protected lldpSysDesc(): string {
    return `${this.type} · SA Labs`;
  }

  /** приём LLDP-кадра: обновить таблицу соседей */
  lldpRecv(payload: LldpPayload, inPortName: string): void {
    this.lldpNb.set(inPortName, {
      chassisId: payload.chassisId,
      portId: payload.portId,
      sysName: payload.sysName,
      sysDesc: payload.sysDesc,
      at: this.ctx.now(),
      expires: this.ctx.now() + payload.ttl,
    });
    this.ctx.scheduleLocal(payload.ttl, this.id, () => {
      const nb = this.lldpNb.get(inPortName);
      if (nb && nb.expires <= this.ctx.now()) this.lldpNb.delete(inPortName);
    }, `lldp-age:${this.id}:${inPortName}`);
  }

  ipOfPort(_p: Port): string | undefined { return undefined; }
  prefixOfPort(_p: Port): number | undefined { return undefined; }
  sameSubnet(a: string, b: string, pref: number): boolean {
    if (!a || !b || pref == null) return false;
    return ((ipNum(a) & maskOf(pref)) >>> 0) === ((ipNum(b) & maskOf(pref)) >>> 0);
  }

  abstract handleFrame(frame: Frame, inPortName: string): void;
  abstract cliExec(line: string): string[];
  abstract cliPrompt(): string;
  abstract cliComplete(line: string): { completed?: string; lines?: string[] };
  abstract cliHelp(line: string): string[];

  applyStartup(): void {
    this.cfg = JSON.parse(JSON.stringify(this.startupCfg));
    this.applyLabConfig(this.cfg);
    this.cli = { mode: this.type === "router" || this.type === "switch-l2" ? "user" : "sh", history: [] };
  }
}

/* ---------------- Общий IOS ping (роутер и коммутатор) ---------------- */

export interface IosPingState {
  dst: string;
  seq: number;
  count: number;
  interval: number;
  sentAt: Map<number, number>;
  results: boolean[];
  times: number[];
  out: (s: string) => void;
  startedAt: number;
  finished: boolean;
}

export abstract class IosPingDevice extends SimDevice {
  activePing: IosPingState | null = null;
  private pingDoneCb?: () => void;

  pingStart(dst: string, count: number, out: (s: string) => void, interval = 2000, onDone?: () => void): boolean {
    if (this.activePing && !this.activePing.finished) return false;
    this.activePing = {
      dst, seq: 0, count, interval, sentAt: new Map(), results: [], times: [],
      out, startedAt: this.ctx.now(), finished: false,
    };
    out("Type escape sequence to abort.");
    out(`Sending ${count}, 100-byte ICMP Echos to ${dst}, timeout is 2 seconds:`);
    this.pingDoneCb = onDone;
    this.sendNext();
    return true;
  }

  private sendNext(): void {
    const ap = this.activePing!;
    if (ap.finished) return;
    if (ap.seq >= ap.count) { this.pingFinish(); return; }
    const delay = ap.seq === 0 ? 0 : ap.interval;
    this.ctx.scheduleLocal(delay, this.id, () => {
      const ap2 = this.activePing;
      if (!ap2 || ap2.finished) return;
      ap2.seq += 1;
      const seq = ap2.seq;
      const sentAt = this.ctx.now();
      ap2.sentAt.set(seq, sentAt);
      const ok = this.sendEcho(ap2.dst, seq);
      if (!ok) {
        ap2.sentAt.delete(seq);
        ap2.results.push(false);
        ap2.out(".");
        this.pingMaybeNext();
        return;
      }
      this.ctx.scheduleLocal(2000, this.id, () => {
        if (ap2.sentAt.has(seq)) {
          ap2.sentAt.delete(seq);
          ap2.results.push(false);
          ap2.out(".");
          this.pingMaybeNext();
        }
      }, `ios-ping-wait:${this.id}:${seq}`);
    });
  }

  protected abstract sendEcho(dst: string, seq: number): boolean;

  private pingMaybeNext(): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    if (ap.seq >= ap.count && ap.sentAt.size === 0) { this.pingFinish(); return; }
    if (ap.seq < ap.count) this.sendNext();
  }

  onPingReply(seq: number, _ttl: number, _from: string): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    const sentAt = ap.sentAt.get(seq)!;
    ap.sentAt.delete(seq);
    ap.results.push(true);
    ap.times.push(Math.round(Math.max(1, this.ctx.now() - sentAt)));
    ap.out("!");
    this.pingMaybeNext();
  }

  onPingUnreachable(seq: number): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    ap.sentAt.delete(seq);
    ap.results.push(false);
    ap.out("U");
    this.pingMaybeNext();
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
    const ok = ap.results.filter(Boolean).length;
    const pct = Math.round((ok / ap.count) * 100);
    let tail = "";
    if (ap.times.length) {
      const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
      const avg = Math.round(ap.times.reduce((a, b) => a + b, 0) / ap.times.length);
      tail = `, round-trip min/avg/max = ${mn}/${avg}/${mx} ms`;
    }
    ap.out("");
    ap.out(`Success rate is ${pct} percent (${ok}/${ap.count})${tail}`);
    this.lastPingStats = { sent: ap.count, received: ok };
    this.activePing = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    if (this.pingDoneCb) { const cb = this.pingDoneCb; this.pingDoneCb = undefined; cb(); }
  }
}
