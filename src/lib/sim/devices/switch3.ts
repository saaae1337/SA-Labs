/* SA Labs — коммутатор L3 (Cisco IOS): всё из switch-l2 (MAC, VLAN 802.1Q, STP)
   плюс SVI-интерфейсы (interface vlan N), ip routing и маршрутизация между VLAN.
   OSPF доступен на SVI через общий процесс protocols/ospf. */
import {
  Frame, IcmpPacket, NodeCfg, OSPF, inSubnet, ip2n, networkOf, prefixFromMask,
} from "../core";
import { Port, mkPort } from "./base";
import { SwitchL2 } from "./switch";
import { handleIosLine, iosComplete, iosHelp, normalizeSviName } from "../cli/ios";
import { OspfProcess } from "../protocols/ospf";
import { VrrpManager } from "../protocols/vrrp";

export interface L3Route {
  net: string;
  prefix: number;
  iface?: string;   // имя SVI ("Vl10")
  nextHop?: string;
  ad: number;
  metric: number;
  type: "C" | "L" | "S" | "O";
}

export class SwitchL3 extends SwitchL2 {
  routes: L3Route[] = [];

  private _ospf?: OspfProcess;
  get ospf(): OspfProcess {
    if (!this._ospf) this._ospf = new OspfProcess(this.makeOspfApi());
    return this._ospf;
  }

  private _vrrp?: VrrpManager;
  get vrrp(): VrrpManager {
    if (!this._vrrp) this._vrrp = new VrrpManager(this.makeVrrpApi());
    return this._vrrp;
  }

  applyLabConfig(cfg: NodeCfg): void {
    super.applyLabConfig(cfg);
    for (const ic of cfg.interfaces) {
      const m = /^Vl(\d+)$/.exec(ic.name);
      if (!m) continue;
      const vlan = parseInt(m[1], 10);
      if (!(cfg.vlans || []).some((v) => v.id === vlan)) {
        cfg.vlans = cfg.vlans || [];
        cfg.vlans.push({ id: vlan, name: `VLAN00${vlan}` });
      }
      this.ensureSvi(vlan);
      const p = this.ports.get(ic.name)!;
      if (ic.ip) { (p as any).ip = ic.ip; (p as any).prefix = ic.prefix || 24; }
      else { (p as any).ip = undefined; (p as any).prefix = undefined; }
      p.adminUp = ic.up !== false;
      p.description = ic.description;
    }
    // статические маршруты L3-коммутатора (как на роутере)
    for (const r of cfg.routes || []) {
      if (!r.nextHop) continue;
      this.routes.push({
        net: r.dest, prefix: prefixFromMask(r.mask),
        nextHop: r.nextHop, ad: r.distance ?? 1, metric: 0, type: "S",
      });
    }
    this.ospf.stopAll();
    if (cfg.ospf) {
      this.ospf.setPid(cfg.ospf.pid || 1);
      if (cfg.ospf.routerId) this.ospf.setRouterId(cfg.ospf.routerId);
      for (const n of cfg.ospf.networks || []) this.ospf.addNetwork(n.net, n.prefix, n.area);
      for (const p of cfg.ospf.passive || []) this.ospf.setPassive(p, true);
      this.ctx.scheduleLocal(100, this.id, () => this.ospf.syncNow(), `ospf-boot:${this.id}`);
    }
    // VRRP из сохранённой конфигурации: группы на SVI
    this.vrrp.stopAll();
    if (cfg.vrrp?.length) {
      for (const g of cfg.vrrp) this.vrrp.setGroup({ ...g });
      this.ctx.scheduleLocal(100, this.id, () => this.vrrp.syncNow(), `vrrp-boot:${this.id}`);
    }
    this.recomputeConnected();
  }

  /* ---------------- SVI ---------------- */

  ensureSvi(vlan: number): Port {
    const name = `Vl${vlan}`;
    let p = this.ports.get(name);
    if (!p) {
      p = mkPort({ name, connector: "virtual", maxMbps: 10000, kind: "eth" });
      p.adminUp = true;
      p.stpRole = "disabled"; p.stpState = "disabled";
      p.mac = this.deriveSviMac(vlan);
      this.ports.set(name, p);
      this.recalcOper();
    } else if (!p.mac) {
      p.mac = this.deriveSviMac(vlan);
    }
    return p;
  }

  /** детерминированный MAC для SVI: младший октет физического порта + номер VLAN */
  protected deriveSviMac(vlan: number): string {
    const base = [...this.ports.values()].find((x) => !x.name.startsWith("Vl") && x.mac)?.mac;
    if (base) {
      const last = parseInt(base.slice(-2), 16);
      const next = ((last + vlan) & 0xff).toString(16).padStart(2, "0").toUpperCase();
      return base.slice(0, -2) + next;
    }
    // физические MAC ещё не выданы (применяется до генерации в engine) — детерминированный вариант из id
    let h = 0;
    for (const c of this.id + vlan) h = ((h * 33) + c.charCodeAt(0)) >>> 0;
    const o = (v: number) => (v & 0xff).toString(16).padStart(2, "0").toUpperCase();
    return `${o(h >> 24)}${o(h >> 16)}.${o(h >> 8)}${o(h * 7)}.${o(h * 13)}${o(h * 17 + vlan)}`;
  }

  removeSvi(name: string): void {
    const p = this.ports.get(name);
    if (!p) return;
    (p as any).ip = undefined;
    this.ports.delete(name);
    this.recomputeConnected();
    this.recalcOper();
  }

  private isSvi(p: Port): boolean { return p.name.startsWith("Vl") || p.name.startsWith("vmbr"); }

  private vlanOfSvi(p: Port): number {
    if (p.name.startsWith("vmbr")) return (this.cfg as any).mgmtVlan ?? 1;
    return parseInt(p.name.slice(2), 10);
  }

  /** есть ли активный путь в VLAN (forwarding-порт с этим VLAN) */
  private vlanActive(vlan: number): boolean {
    for (const p of this.ports.values()) {
      if (this.isSvi(p)) continue;
      if (!p.operUp || p.stpState !== "forwarding") continue;
      if (this.carriesVlan(p, vlan)) return true;
    }
    return false;
  }

  /** физические forwarding-порты, несущие VLAN */
  private vlanPorts(vlan: number): Port[] {
    return [...this.ports.values()]
      .filter((p) => !this.isSvi(p) && p.operUp && p.stpState === "forwarding" && this.carriesVlan(p, vlan))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  private sviForVlan(vlan: number): Port | undefined {
    const p = this.ports.get(`Vl${vlan}`);
    return p && p.adminUp ? p : undefined;
  }

  private sviByIp(ip: string): Port | undefined {
    for (const p of this.ports.values()) {
      if (this.isSvi(p) && (p as any).ip === ip) return p;
    }
    return undefined;
  }

  /* ---------------- состояние линий ---------------- */

  recalcOper(): void {
    for (const p of this.ports.values()) {
      const was = p.operUp;
      if (this.isSvi(p)) {
        p.operUp = p.adminUp && this.vlanActive(this.vlanOfSvi(p));
      } else {
        p.operUp = p.adminUp && !!p.linkId;
      }
      if (was !== p.operUp) {
        const msg = this.linkMsg(p, p.operUp);
        if (msg) this.ctx.log("info", msg, this.id);
        this.ctx.onTopologyChange();
        if (this.isSvi(p)) this.onIfOperChange(p);
        else if (!p.operUp) this.onPortOperChange(p);
      }
    }
  }

  linkMsg(p: Port, up: boolean): string | null {
    return `%LINK-3-UPDOWN: Interface ${p.name}, changed state to ${up ? "up" : "down"}`;
  }

  onPortOperChange(p: Port): void {
    if (!p.operUp) {
      p.stpState = "disabled";
      p.stpRole = "disabled";
      this.flushMacPort(p.name);
    }
    // изменилась активность VLAN → может измениться состояние SVI
    this.recalcOper();
    this.recomputeConnected();
  }

  onIfOperChange(_p: Port): void {
    this.recomputeConnected();
    this.ospf.syncNow();
    this.vrrp.syncNow();
  }

  /* ---------------- маршрутизация ---------------- */

  recomputeConnected(): void {
    this.routes = this.routes.filter((r) => r.type === "S");
    if (this.cfg.ipRouting) {
      for (const p of this.ports.values()) {
        if (!this.isSvi(p) || !p.adminUp) continue;
        const ip = (p as any).ip, pref = (p as any).prefix;
        if (!ip || !pref) continue;
        this.routes.push({ net: networkOf(ip, pref), prefix: pref, iface: p.name, ad: 0, metric: 0, type: "C" });
        this.routes.push({ net: ip, prefix: 32, iface: p.name, ad: 0, metric: 0, type: "L" });
      }
    }
    this.syncOspfRoutes();
  }

  syncOspfRoutes(): void {
    this.routes = this.routes.filter((r) => r.type !== "O");
    for (const r of this.ospf.routes) {
      this.routes.push({
        net: r.net, prefix: r.prefix, iface: r.iface, nextHop: r.nextHop,
        ad: OSPF.ad, metric: r.cost, type: "O",
      });
    }
  }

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

  syncVrrpCfg(): void {
    if (!this.vrrp.active) { delete this.cfg.vrrp; return; }
    this.cfg.vrrp = this.vrrp.cfgOut();
  }

  lookup(dstIp: string): L3Route | undefined {
    let best: L3Route | undefined;
    for (const r of this.routes) {
      const m = (r.prefix <= 0 ? 0 : (0xffffffff << (32 - r.prefix)) >>> 0);
      if (((ip2n(dstIp) & m) >>> 0) !== ((ip2n(r.net) & m) >>> 0)) continue;
      if (!best) { best = r; continue; }
      if (r.prefix > best.prefix ||
        (r.prefix === best.prefix && (r.ad < best.ad ||
          (r.ad === best.ad && r.metric < best.metric)))) best = r;
    }
    return best;
  }

  /* ---------------- OSPF API ---------------- */

  private makeVrrpApi() {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      now: () => this.ctx.now(),
      log: (sev: "info" | "warning" | "success", text: string) => this.ctx.log(sev, text, this.id),
      schedule: (delay: number, fn: () => void, key?: string) => this.ctx.scheduleLocal(delay, this.id, fn, key),
      remove: (key: string) => this.ctx.removeLocal(key),
      send: (frame: Frame, iface: string) => {
        // SVI → multicast в VLAN через физические порты; иначе напрямую
        if (iface.startsWith("Vl")) {
          const vlan = parseInt(iface.slice(2), 10);
          for (const p of this.vlanPorts(vlan)) this.l3Egress(p.name, vlan, frame);
          return;
        }
        this.ctx.sendFrame(this.id, iface, frame);
      },
      ifaceIp: (iface: string) => (this.ports.get(iface) as any)?.ip || "",
      ifaceReady: (iface: string) => {
        const p = this.ports.get(iface);
        return !!p && p.adminUp && p.operUp && !!this.powered;
      },
    };
  }

  private makeOspfApi() {
    return {
      id: this.id,
      hostname: this.cfg.hostname,
      now: () => this.ctx.now(),
      log: (sev: "info" | "warning" | "success", text: string) => this.ctx.log(sev, text, this.id),
      schedule: (delay: number, fn: () => void, key?: string) => this.ctx.scheduleLocal(delay, this.id, fn, key),
      remove: (key: string) => this.ctx.removeLocal(key),
      send: (frame: Frame, iface: string) => {
        // SVI → multicast в VLAN через физические порты; иначе напрямую
        if (iface.startsWith("Vl")) {
          const vlan = parseInt(iface.slice(2), 10);
          for (const p of this.vlanPorts(vlan)) this.l3Egress(p.name, vlan, frame);
          return;
        }
        this.ctx.sendFrame(this.id, iface, frame);
      },
      l3Interfaces: () => [...this.ports.values()]
        .filter((p) => this.isSvi(p) && (p as any).ip && p.adminUp)
        .map((p) => ({ name: p.name, ip: (p as any).ip, prefix: (p as any).prefix ?? 24, adminUp: p.adminUp, operUp: p.operUp })),
      ifaceCost: (_name: string) => OSPF.cost,
      onRoutesChanged: () => this.syncOspfRoutes(),
    };
  }

  /* ---------------- кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName)!;
    p.counters.rx += 1;

    // LLDP (802.1AB): потребляем сами, не ретранслируем
    if (frame.ethType === "lldp" && frame.lldp) { this.lldpRecv(frame.lldp, inPortName); return; }

    // OSPF: multicast, обрабатывается SVI входящего VLAN
    if (frame.ethType === "ipv4" && frame.ip?.proto === "ospf" && frame.ip.ospf) {
      const vlanIn = p.mode === "trunk" ? (frame.vlan || 1) : (p.vlan ?? 1);
      const svi = this.sviForVlan(vlanIn);
      if (svi && this.ospf.active) {
        this.ospf.onPacket(frame.ip.ospf, svi.name, (svi as any).ip, (svi as any).prefix ?? 24);
      }
      return;
    }

    // VRRP: multicast-advertisements, SVI входящего VLAN
    if (frame.ethType === "ipv4" && frame.ip?.proto === "vrrp" && frame.ip.vrrp) {
      const vlanIn = p.mode === "trunk" ? (frame.vlan || 1) : (p.vlan ?? 1);
      const svi = this.sviForVlan(vlanIn);
      if (svi) this.vrrp.onPacket(frame.ip.vrrp, svi.name, frame.ip.srcIp);
      return;
    }

    // ARP: запросы к SVI отвечаем сами, остальное — L2
    if (frame.ethType === "arp" && frame.arp) {
      const a = frame.arp;
      if (this.cfg.ipRouting) {
        if (a.op === "request" && a.targetIp) {
          const svi = this.sviByIp(a.targetIp);
          if (svi && svi.adminUp) {
            this.handleSviArp(frame, inPortName, svi);
            return;
          }
          // VRRP: запрос к VIP — отвечает только мастер, и только виртуальным MAC
          const vlanIn = p.mode === "trunk" ? (frame.vlan || 1) : (p.vlan ?? 1);
          const sviIn = this.sviForVlan(vlanIn);
          const vg = sviIn && sviIn.adminUp ? this.vrrp.groupForVip(sviIn.name, a.targetIp) : null;
          if (vg && this.vrrp.isMaster(vg)) {
            if (a.senderIp && a.senderIp !== "0.0.0.0") this.arpStore(a.senderIp, a.senderMac, inPortName);
            const vMac = this.vrrp.vMacOf(vg);
            const rep: Frame = {
              srcMac: vMac, dstMac: a.senderMac, ethType: "arp", bytes: 42,
              arp: { op: "reply", senderIp: a.targetIp, senderMac: vMac, targetIp: a.senderIp, targetMac: a.senderMac },
            };
            this.ctx.scheduleLocal(0.3, this.id, () => {
              if (this.ports.get(inPortName)?.operUp) this.ctx.sendFrame(this.id, inPortName, rep);
            });
            return;
          }
        }
        if (a.op === "reply" && a.senderIp && this.arpPendingFor(a.senderIp)) {
          this.arpStore(a.senderIp, a.senderMac, inPortName);
          this.flushSviPending(a.senderIp);
          return;
        }
      }
      super.handleFrame(frame, inPortName);
      return;
    }

    // IP, адресованный SVI: локальная доставка или маршрутизация.
    // на Proxmox SVI называется «vmbr0» (не «Vl<N>») — если по VLAN не нашлось,
    // ищем SVI по MAC-адресу назначения (надёжнее имён)
    if (frame.ethType === "ipv4" && frame.ip && this.cfg.ipRouting) {
      const vlanIn = p.mode === "trunk" ? (frame.vlan || 1) : (p.vlan ?? 1);
      let svi = this.sviForVlan(vlanIn);
      if (!(svi && (svi as any).ip && frame.dstMac === svi.mac)) {
        svi = [...this.ports.values()].find((x) => this.isSvi(x) && x.mac === frame.dstMac && x.adminUp);
      }
      if (svi && (svi as any).ip && frame.dstMac === svi.mac) {
        this.l3Process(frame, inPortName, svi);
        return;
      }
      // VRRP: кадр на виртуальный MAC — принимает только мастер группы
      const vgs = svi && (svi as any).ip ? this.vrrp.groupForVip(svi.name, frame.ip.dstIp) : null;
      if (vgs && this.vrrp.isMaster(vgs) && this.vrrp.vMacOf(vgs) === frame.dstMac && frame.ip.icmp?.type === "echo") {
        const sviIn = svi!;
        const vip = frame.ip.dstIp;
        const id = frame.ip.icmp.id, seq = frame.ip.icmp.seq, size = frame.ip.icmp.size;
        this.ctx.scheduleLocal(0.6, this.id, () => {
          if (sviIn.adminUp && sviIn.operUp) {
            this.sendIcmpFromSvi(sviIn, frame.ip!.srcIp, { type: "echo-reply", id, seq, size }, 255, vip);
          }
        });
        return;
      }
    }

    super.handleFrame(frame, inPortName);
  }

  private arpPendingFor(ip: string): boolean {
    return this.pendingArp.has(ip);
  }

  private handleSviArp(frame: Frame, inPortName: string, svi: Port): void {
    const a = frame.arp!;
    const ip = (svi as any).ip, pref = (svi as any).prefix ?? 24;
    if (a.senderIp && a.senderIp !== "0.0.0.0" && inSubnet(a.senderIp, ip, pref)) {
      this.arpStore(a.senderIp, a.senderMac, inPortName);
    }
    const rep: Frame = {
      srcMac: svi.mac, dstMac: a.senderMac, ethType: "arp", bytes: 42,
      arp: { op: "reply", senderIp: a.targetIp!, senderMac: svi.mac, targetIp: a.senderIp, targetMac: a.senderMac },
    };
    this.ctx.scheduleLocal(0.3, this.id, () => {
      if (this.ports.get(inPortName)?.operUp) this.ctx.sendFrame(this.id, inPortName, rep);
    });
  }

  /** вывод кадра из физического порта с тегом VLAN */
  private l3Egress(portName: string, vlan: number, frame: Frame): void {
    const p = this.ports.get(portName);
    if (!p || !p.operUp || p.stpState !== "forwarding") return;
    const f = this.egressFrame(p, frame, vlan);
    if (!f) return;
    p.counters.tx += 1;
    this.ctx.sendFrame(this.id, portName, f);
  }

  /** отправка кадра от имени SVI в VLAN: unicast через известный ARP, иначе ARP-резолв */
  private l3Send(svi: Port, nextHop: string, frame: Frame): void {
    const vlan = this.vlanOfSvi(svi);
    const ports = this.vlanPorts(vlan);
    if (!ports.length) return;
    const mac = this.arpLookup(nextHop);
    if (mac) {
      const e = this.arp.get(nextHop);
      const target = e && ports.some((x) => x.name === e.port) ? e.port : ports[0].name;
      this.l3Egress(target, vlan, { ...frame, dstMac: mac });
      return;
    }
    const isNew = !this.pendingArp.has(nextHop);
    const list = this.pendingArp.get(nextHop) || [];
    list.push({ frames: [frame], port: ports[0].name });
    this.pendingArp.set(nextHop, list);
    if (isNew) {
      const req: Frame = {
        srcMac: svi.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "arp", bytes: 42,
        arp: { op: "request", senderIp: (svi as any).ip, senderMac: svi.mac, targetIp: nextHop },
      };
      for (const p of ports) this.l3Egress(p.name, vlan, req);
      this.ctx.scheduleLocal(1000, this.id, () => this.arpTimeout(nextHop), `arp-to:${this.id}:${nextHop}`);
    }
  }

  private flushSviPending(ip: string): void {
    const list = this.pendingArp.get(ip);
    if (!list) return;
    this.pendingArp.delete(ip);
    const mac = this.arpLookup(ip);
    const e = this.arp.get(ip);
    if (!mac) return;
    for (const item of list) {
      // VLAN пункта назначения определяется SVI-источником кадра
      const vlanMatch = item.frames.map((f) => (f as any)._dstVlan).filter((v) => v != null);
      for (const f of item.frames) {
        const vlan = (f as any)._dstVlan ?? 1;
        const ports = this.vlanPorts(vlan);
        const target = e && ports.some((x) => x.name === e.port) ? e.port : ports[0]?.name;
        if (target) this.l3Egress(target, vlan, { ...f, dstMac: mac });
        else for (const p of ports) this.l3Egress(p.name, vlan, { ...f, dstMac: mac });
      }
    }
  }

  /** обработка IP-кадра, адресованного SVI (локальная доставка / транзит) */
  private l3Process(frame: Frame, _inPortName: string, sviIn: Port): void {
    const ip = frame.ip!;
    const sviIp = (sviIn as any).ip;

    /* отправитель мог резолвить L2 через входящий SVI (транзитный next-hop), а IP
       адресован ДРУГОМУ SVI этого же коммутатора — локальная доставка по любому
       совпадению IP, ответ уходит с адреса того SVI, которому предназначался кадр */
    const localSvi = ip.dstIp === sviIp ? sviIn : this.sviByIp(ip.dstIp);
    if (localSvi && localSvi.adminUp) {
      if (ip.icmp?.type === "echo") {
        this.ctx.scheduleLocal(0.6, this.id, () => {
          if (localSvi.adminUp && localSvi.operUp) {
            this.sendIcmpFromSvi(localSvi, ip.srcIp, { type: "echo-reply", id: ip.icmp!.id, seq: ip.icmp!.seq, size: ip.icmp!.size });
          }
        });
      } else if (ip.icmp?.type === "echo-reply") {
        this.onPingReply(ip.icmp.seq, ip.ttl, ip.srcIp);
      } else if (ip.icmp?.type === "unreachable") {
        this.onPingUnreachable(ip.icmp.seq);
      }
      return;
    }

    if (ip.ttl <= 1) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: sviIn.name,
        outcome: "dropped", dropReason: "TTL exceeded",
        proto: "IPv4", summary: `TTL истёк на ${this.cfg.hostname} (${ip.srcIp} → ${ip.dstIp})`,
        length: frame.bytes, frame,
      });
      this.sendIcmpFromSvi(sviIn, ip.srcIp, { type: "time-exceeded", code: "net", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    const route = this.lookup(ip.dstIp);
    if (!route) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: sviIn.name,
        outcome: "dropped", dropReason: "no route",
        proto: "IPv4", summary: `${this.cfg.hostname}: нет маршрута к ${ip.dstIp} — отправлен ICMP unreachable`,
        length: frame.bytes, frame,
      });
      this.sendIcmpFromSvi(sviIn, ip.srcIp, { type: "unreachable", code: "net", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    const nextHop = route.type === "C" || route.type === "L" ? ip.dstIp : route.nextHop!;
    /* статические маршруты приходят из лабы без iface — выводим SVI из подсети next-hop
       (как это делает Router), и запоминаем на маршруте для последующих кадров */
    let sviOut = route.iface ? this.ports.get(route.iface) : undefined;
    if (!sviOut && route.nextHop) {
      const nh = ip2n(route.nextHop);
      for (const p of this.ports.values()) {
        if (!this.isSvi(p)) continue;
        const pip = (p as any).ip, pref = (p as any).prefix;
        if (!pip || !pref) continue;
        const m = pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0;
        if (((nh & m) >>> 0) === ((ip2n(networkOf(pip, pref)) & m) >>> 0)) {
          route.iface = p.name;
          sviOut = p;
          break;
        }
      }
    }
    if (!sviOut || !sviOut.adminUp || !sviOut.operUp || !(sviOut as any).ip) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: sviIn.name,
        outcome: "dropped", dropReason: "egress down",
        proto: "IPv4", summary: `${this.cfg.hostname}: SVI ${route.iface} недоступен для ${route.net}/${route.prefix}`,
        length: frame.bytes, frame,
      });
      this.sendIcmpFromSvi(sviIn, ip.srcIp, { type: "unreachable", code: "host", id: ip.icmp?.id ?? 0, seq: ip.icmp?.seq ?? 0, size: ip.icmp?.size ?? 0 });
      return;
    }

    const fwd: Frame = {
      srcMac: sviOut.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: frame.bytes,
      ip: { ...ip, ttl: ip.ttl - 1 },
    };
    (fwd as any)._dstVlan = this.vlanOfSvi(sviOut);
    this.l3Send(sviOut, nextHop, fwd);
  }

  private sendIcmpFromSvi(sviSrc: Port, dstIp: string, icmp: IcmpPacket, ttl = 255, srcOverride?: string): void {
    if (!sviSrc.adminUp || !(sviSrc as any).ip) return;
    const r = this.lookup(dstIp);
    if (!r?.iface) return;
    /* исходящий интерфейс определяет маршрут, а не логический источник ответа:
       ответ с IP Vl100 на соседа Vl1 должен уйти в VLAN входа, а не в VLAN100 */
    const sviOut = this.ports.get(r.iface);
    if (!sviOut || !sviOut.adminUp || !sviOut.operUp || !(sviOut as any).ip) return;
    const nextHop = r.type === "C" || r.type === "L" ? dstIp : r.nextHop;
    if (!nextHop) return;
    const frame: Frame = {
      srcMac: sviOut.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 14 + 20 + (icmp.size || 56),
      ip: { srcIp: srcOverride || (sviSrc as any).ip, dstIp, ttl, proto: "icmp", icmp },
    };
    (frame as any)._dstVlan = this.vlanOfSvi(sviOut);
    this.l3Send(sviOut, nextHop, frame);
  }

  /* ---------------- IOS ping ---------------- */

  protected sendEcho(dst: string, seq: number): boolean {
    if (!this.cfg.ipRouting) return false;
    const r = this.lookup(dst);
    if (!r?.iface) return false;
    const svi = this.ports.get(r.iface);
    if (!svi || !svi.adminUp || !svi.operUp || !(svi as any).ip) return false;
    const nextHop = r.type === "C" || r.type === "L" ? dst : r.nextHop!;
    const frame: Frame = {
      srcMac: svi.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 114,
      ip: { srcIp: (svi as any).ip, dstIp: dst, ttl: 255, proto: "icmp", icmp: { type: "echo", id: 1, seq, size: 56 } },
    };
    (frame as any)._dstVlan = this.vlanOfSvi(svi);
    this.l3Send(svi, nextHop, frame);
    return true;
  }

  /* ---------------- CLI ---------------- */

  cliPrompt(): string {
    const h = this.cfg.hostname;
    switch (this.cli.mode) {
      case "priv": return `${h}#`;
      case "conf": return `${h}(config)#`;
      case "if": return `${h}(config-if)#`;
      case "vlan": return `${h}(config-vlan)#`;
      case "ospf": return `${h}(config-router)#`;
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
}

// re-export для CLI-модуля
export { normalizeSviName };
