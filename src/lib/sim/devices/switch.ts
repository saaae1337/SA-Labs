/* SA Labs — коммутатор L2 (Cisco IOS): MAC-таблица, VLAN 802.1Q, STP */
import {
  Frame, macBroadcast, macStp, isMulticastMac, NodeCfg,
} from "../core";
import { IosPingDevice, Port, mkPort } from "./base";
import { handleIosLine, iosComplete, iosHelp } from "../cli/ios";

export interface MacEntry { port: string; expires: number }

export class SwitchL2 extends IosPingDevice {
  macTable = new Map<string, MacEntry>();  // `${vlan}:${mac}` → порт
  bridgePriority = 32768;

  applyLabConfig(cfg: NodeCfg): void {
    this.macTable.clear();
    this.arp.clear();
    // все аппаратные порты из спецификации (RJ45 + SFP+ + console)
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) {
        const p = mkPort(hw);
        p.mode = "access"; p.vlan = 1;
        p.stpRole = hw.kind === "eth" ? "designated" : "disabled";
        p.stpState = "disabled";
        this.ports.set(hw.name, p);
      }
    }
    if (!cfg.vlans?.some((v) => v.id === 1)) {
      cfg.vlans = [{ id: 1, name: "default" }, ...(cfg.vlans || [])];
    }
    for (const ic of cfg.interfaces) {
      const p = this.ports.get(ic.name);
      if (!p) continue;
      if (ic.mac) p.mac = ic.mac;
      p.mode = ic.mode === "trunk" ? "trunk" : "access";
      p.vlan = p.mode === "access" ? (ic.vlan || 1) : 1;
      p.trunkAllowed = p.mode === "trunk" ? (ic.allowedVlans && ic.allowedVlans.length ? new Set(ic.allowedVlans) : "all") : undefined;
      p.stpPortfast = !!ic.portfast;
      p.adminUp = ic.up !== false;
    }
    for (const p of this.ports.values()) {
      if (!cfg.interfaces.some((i) => i.name === p.name)) {
        p.mode = "access"; p.vlan = 1; p.trunkAllowed = undefined; p.stpPortfast = false;
        p.adminUp = true;
      }
    }
    this.cli.mode = "user";
  }

  linkMsg(p: Port, up: boolean): string | null {
    return `%LINK-3-UPDOWN: Interface ${p.name}, changed state to ${up ? "up" : "down"}`;
  }

  /* ---------- VLAN ---------- */

  carriesVlan(p: Port, vlan: number): boolean {
    if (!p.adminUp) return false;
    if (p.mode === "access") return p.vlan === vlan;
    if (p.mode === "trunk") return p.trunkAllowed === "all" || (p.trunkAllowed as Set<number>).has(vlan);
    return false;
  }

  frameVlan(frame: Frame, p: Port): number | null {
    if (p.mode === "access") {
      if (frame.vlan && frame.vlan !== p.vlan) return null;
      return p.vlan ?? 1;
    }
    if (p.mode === "trunk") {
      const v = frame.vlan || 1; // native VLAN 1
      if (p.trunkAllowed !== "all" && !(p.trunkAllowed as Set<number>).has(v)) return null;
      return v;
    }
    return null;
  }

  egressFrame(p: Port, frame: Frame, vlan: number): Frame | null {
    const f: Frame = { ...frame, vlan: undefined };
    if (p.mode === "trunk") {
      if (p.trunkAllowed !== "all" && !(p.trunkAllowed as Set<number>).has(vlan)) return null;
      if (vlan !== 1) f.vlan = vlan;
    } else if (p.mode === "access") {
      if (p.vlan !== vlan) return null;
    } else return null;
    return f;
  }

  private forward(p: Port, vlan: number, frame: Frame): void {
    const f = this.egressFrame(p, frame, vlan);
    if (!f) return;
    p.counters.tx += 1;
    this.ctx.sendFrame(this.id, p.name, f);
  }

  private flood(vlan: number, frame: Frame, except: string | null): void {
    for (const p of this.ports.values()) {
      if (p.name === except) continue;
      if (!p.operUp || p.stpState !== "forwarding") continue;
      if (!this.carriesVlan(p, vlan)) continue;
      this.forward(p, vlan, frame);
    }
  }

  flushMacPort(portName: string): void {
    for (const [k, e] of [...this.macTable.entries()]) {
      if (e.port === portName) this.macTable.delete(k);
    }
  }

  onPortOperChange(p: Port): void {
    if (!p.operUp) {
      p.stpState = "disabled";
      p.stpRole = "disabled";
      this.flushMacPort(p.name);
    }
  }

  /* ---------- кадры ---------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName)!;
    p.counters.rx += 1;

    // LLDP (802.1AB): кадры с 01:80.C2:00:00:0E мост не ретранслирует —
    // их потребляет каждый получатель (сосед только по прямому линку)
    if (frame.ethType === "lldp" && frame.lldp) { this.lldpRecv(frame.lldp, inPortName); return; }

    if (frame.dstMac === macStp || frame.ethType === "stp") return; // BPDU обрабатывает движок

    if (p.stpState !== "forwarding") {
      p.counters.drops += 1;
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: `STP ${p.stpState}`,
        proto: "Ethernet", summary: `Кадр отброшен: порт ${p.name} в состоянии STP ${p.stpState}`,
        length: frame.bytes, frame,
      });
      return;
    }

    const vlan = this.frameVlan(frame, p);
    if (vlan === null) {
      p.counters.errors += 1;
      this.ctx.capture({
        srcNode: (frame as any)._srcNode || "?", srcPort: "?",
        dstNode: this.id, dstPort: p.name,
        outcome: "dropped", dropReason: "VLAN mismatch",
        proto: "Ethernet", summary: `Кадр отброшен: VLAN-несоответствие на ${p.name}`,
        length: frame.bytes, frame,
      });
      return;
    }

    // изучение MAC-источника
    const key = `${vlan}:${frame.srcMac}`;
    this.macTable.set(key, { port: p.name, expires: this.ctx.now() + 300_000 });
    this.ctx.scheduleLocal(300_000, this.id, () => {
      const e = this.macTable.get(key);
      if (e && e.expires <= this.ctx.now()) this.macTable.delete(key);
    }, `mac-age:${this.id}:${key}`);

    const isBcast = frame.dstMac === macBroadcast || isMulticastMac(frame.dstMac);

    if (!isBcast) {
      const e = this.macTable.get(`${vlan}:${frame.dstMac}`);
      if (e && e.port !== p.name) {
        const ep = this.ports.get(e.port)!;
        if (ep.operUp && ep.stpState === "forwarding") {
          this.forward(ep, vlan, frame);
          return;
        }
      }
      if (e && e.port === p.name) return; // получатель рядом — IOS молча отбрасывает
    }

    // broadcast / multicast / unknown unicast → рассылка в VLAN
    this.flood(vlan, frame, p.name);
  }

  /* ---------- IOS ping: у коммутатора нет IP-адреса ---------- */

  protected sendEcho(_dst: string, _seq: number): boolean {
    return false;
  }

  /* ---------- CLI ---------- */

  cliPrompt(): string {
    const h = this.cfg.hostname;
    switch (this.cli.mode) {
      case "priv": return `${h}#`;
      case "conf": return `${h}(config)#`;
      case "if": return `${h}(config-if)#`;
      case "vlan": return `${h}(config-vlan)#`;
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
