/* SA Labs — роутер (Cisco IOS): ARP, IPv4, ICMP, статическая маршрутизация */
import {
  Frame, IcmpPacket, NodeCfg, inSubnet, ip2n, maskFromPrefix, networkOf,
} from "../core";
import { IosPingDevice, Port } from "./base";
import { handleIosLine, iosComplete, iosHelp } from "../cli/ios";

export interface RouteEntry {
  net: string;
  prefix: number;
  iface?: string;
  nextHop?: string;
  ad: number;
  metric: number;
  type: "C" | "L" | "S";
}

interface Ipv4In {
  srcIp: string; dstIp: string; ttl: number; icmp: IcmpPacket; inPort: string; size: number;
}

export class Router extends IosPingDevice {
  routes: RouteEntry[] = [];

  applyLabConfig(cfg: NodeCfg): void {
    this.routes = [];
    this.arp.clear();
    for (let i = 0; i < 4; i++) {
      const name = `Gi0/${i}`;
      if (!this.ports.has(name)) {
        this.ports.set(name, {
          name, mac: "", adminUp: false, operUp: false,
          counters: { rx: 0, tx: 0, errors: 0, drops: 0 },
        });
      }
    }
    for (const ic of cfg.interfaces) {
      const p = this.ports.get(ic.name);
      if (!p) continue;
      if (ic.mac) p.mac = ic.mac;
      (p as any).ip = ic.ip || undefined;
      (p as any).prefix = ic.prefix || (ic.ip ? 24 : undefined);
      p.description = ic.description;
      p.adminUp = ic.up !== false;
    }
    for (const r of cfg.routes || []) {
      this.routes.push({
        net: r.dest, prefix: prefixOfMask(r.mask),
        nextHop: r.nextHop, ad: r.distance ?? 1, metric: 0, type: "S",
      });
    }
    this.recomputeConnected();
    this.cli.mode = "user";
  }

  linkMsg(p: Port, up: boolean): string | null {
    return `%LINK-3-UPDOWN: Interface ${p.name}, changed state to ${up ? "up" : "down"}`;
  }

  ipOfPort(p: Port): string | undefined { return (p as any).ip; }
  prefixOfPort(p: Port): number | undefined { return (p as any).prefix; }
  myIpOnPort(p: Port): string[] { return (p as any).ip ? [(p as any).ip] : []; }

  onIfOperChange(_p: Port): void {
    this.recomputeConnected();
  }

  recomputeConnected(): void {
    this.routes = this.routes.filter((r) => r.type === "S");
    for (const p of this.ports.values()) {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (!ip || !pref || !p.adminUp) continue;
      this.routes.push({ net: networkOf(ip, pref), prefix: pref, iface: p.name, ad: 0, metric: 0, type: "C" });
      this.routes.push({ net: ip, prefix: 32, iface: p.name, ad: 0, metric: 0, type: "L" });
    }
  }

  lookup(dstIp: string): RouteEntry | undefined {
    let best: RouteEntry | undefined;
    for (const r of this.routes) {
      const m = maskFromPrefix(r.prefix);
      if (((ip2n(dstIp) & m) >>> 0) !== ((ip2n(r.net) & m) >>> 0)) continue;
      if (!best) { best = r; continue; }
      if (r.prefix > best.prefix ||
        (r.prefix === best.prefix && (r.ad < best.ad ||
          (r.ad === best.ad && r.metric < best.metric)))) best = r;
    }
    return best;
  }

  ifaceForNextHop(nextHop: string): Port | undefined {
    for (const p of this.ports.values()) {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (!ip || !pref || !p.adminUp) continue;
      if (inSubnet(nextHop, ip, pref)) return p;
    }
    return undefined;
  }

  /* ---------------- ICMP ---------------- */

  private sendIcmp(fromPortName: string, dstIp: string, icmp: IcmpPacket, ttl = 255): void {
    const fromPort = this.ports.get(fromPortName);
    if (!fromPort) return;
    let srcIp = (fromPort as any).ip;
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

  /* ---------------- кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName)!;
    p.counters.rx += 1;
    if (frame.ethType === "arp") { this.handleArp(frame, p); return; }
    if (frame.ethType !== "ipv4" || !frame.ip) return;

    const pkt: Ipv4In = {
      srcIp: frame.ip.srcIp, dstIp: frame.ip.dstIp, ttl: frame.ip.ttl,
      icmp: frame.ip.icmp, inPort: inPortName, size: frame.ip.icmp.size,
    };

    const myIp = (p as any).ip;
    if (pkt.dstIp === myIp) {
      if (pkt.icmp.type === "echo") {
        this.ctx.scheduleLocal(0.6, this.id, () => {
          if (p.operUp) this.sendIcmp(p.name, pkt.srcIp, { type: "echo-reply", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size });
        });
      } else if (pkt.icmp.type === "echo-reply") {
        this.onPingReply(pkt.icmp.seq, pkt.ttl, pkt.srcIp);
      } else if (pkt.icmp.type === "unreachable") {
        this.onPingUnreachable(pkt.icmp.seq);
      }
      return;
    }

    if (pkt.dstIp === "255.255.255.255") return;

    // транзитная маршрутизация
    if (pkt.ttl <= 1) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "TTL exceeded",
        proto: "ICMP", summary: `TTL истёк на ${this.cfg.hostname} (${pkt.srcIp} → ${pkt.dstIp})`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, pkt.srcIp, { type: "time-exceeded", code: "net", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size });
      return;
    }

    const route = this.lookup(pkt.dstIp);
    if (!route) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "no route",
        proto: "ICMP", summary: `${this.cfg.hostname}: нет маршрута к ${pkt.dstIp} — отправлен ICMP unreachable`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, pkt.srcIp, { type: "unreachable", code: "net", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size });
      return;
    }

    let egress: Port | undefined;
    let nextHop: string | undefined;
    if (route.type === "C" || route.type === "L") {
      egress = this.ports.get(route.iface!);
      nextHop = pkt.dstIp;
    } else if (route.nextHop) {
      egress = this.ifaceForNextHop(route.nextHop);
      nextHop = route.nextHop;
    }
    if (!egress || !nextHop || !egress.adminUp || !egress.operUp || !(egress as any).ip) {
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: inPortName,
        outcome: "dropped", dropReason: "egress down",
        proto: "ICMP", summary: `${this.cfg.hostname}: исходящий интерфейс недоступен для ${route.net}/${route.prefix}`,
        length: frame.bytes, frame,
      });
      this.sendIcmp(inPortName, pkt.srcIp, { type: "unreachable", code: "host", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size });
      return;
    }

    const fwd: Frame = {
      srcMac: egress.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: frame.bytes,
      ip: { srcIp: pkt.srcIp, dstIp: pkt.dstIp, ttl: pkt.ttl - 1, proto: "icmp", icmp: pkt.icmp },
    };
    this.arpSend(egress.name, nextHop, fwd, (egress as any).ip);
  }

  /* ---------------- IOS ping ---------------- */

  protected sendEcho(dst: string, seq: number): boolean {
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

  /* ---------------- CLI ---------------- */

  cliPrompt(): string {
    const h = this.cfg.hostname;
    switch (this.cli.mode) {
      case "priv": return `${h}#`;
      case "conf": return `${h}(config)#`;
      case "if": return `${h}(config-if)#`;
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

function prefixOfMask(mask: string): number {
  const n = ip2n(mask);
  if (n === 0) return 0;
  const inv = (~n) >>> 0;
  if (((inv + 1) & inv) !== 0) return 24;
  let c = 0, v = n;
  while (v & 0x80000000) { c++; v = (v << 1) >>> 0; }
  return c;
}
