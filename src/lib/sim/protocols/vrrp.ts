/* SA Labs — VRRP (RFC 3768, упрощённо): резервирование первого хопа.
   Группа роутеров на общем сегменте делит виртуальный IP (VIP) и виртуальный
   MAC 0000.5E00.01<VRID>: трафик хостов идёт через MASTER, при его отказе
   BACKUP перехватывает адрес, а коммутаторы переучивают виртуальный MAC —
   advertisements ходят с srcMac = vMAC, как в реальном протоколе.
   Отличия от RFC, заявленные в документации:
   - фазы свёрнуты до backup/master;
   - advertisement без аутентификации и контрольных сумм;
   - Master_Down_Interval = 3 × interval + skew, skew = (256 − priority)/256 с. */
import { Frame, VRRP, VrrpGroupCfg, VrrpPacket, vrrpVirtualMac, ip2n } from "../core";

export type VrrpState = "init" | "backup" | "master";

export interface VrrpRow {
  iface: string;
  group: number;
  vip: string;
  state: VrrpState;
  priority: number;
  preempt: boolean;
  intervalSec: number;
  masterIp: string;          // текущий мастер (свой IP или IP пира)
  vMac: string;
}

export interface VrrpHostApi {
  id: string;
  hostname: string;
  now(): number;
  log(sev: "info" | "warning" | "success", text: string): void;
  schedule(delay: number, fn: () => void, key?: string): void;
  remove(key: string): void;
  send(frame: Frame, iface: string): void;
  /** IP интерфейса (пустая строка, если не назначен) */
  ifaceIp(iface: string): string;
  /** adminUp && operUp интерфейса */
  ifaceReady(iface: string): boolean;
}

interface GroupRuntime {
  cfg: VrrpGroupCfg;
  state: VrrpState;
  /** последний advertisement пира */
  peer: { ip: string; priority: number; intervalSec: number; at: number };
  at: number;                // время последней смены состояния
  bootAt: number;            // время запуска группы (startup-таймер preemption)
  _lastAdv?: number;         // время последнего отправленного advertisement
}

export class VrrpManager {
  groups = new Map<string, GroupRuntime>();   // key = `${iface}:${group}`
  private loopsRunning = false;

  constructor(private host: VrrpHostApi) {}

  get active(): boolean { return this.groups.size > 0; }

  /* ---------------- конфигурация ---------------- */

  private key(iface: string, group: number): string { return `${iface}:${group}`; }

  setGroup(cfg: VrrpGroupCfg): void {
    const k = this.key(cfg.iface, cfg.group);
    const norm: VrrpGroupCfg = {
      group: cfg.group, iface: cfg.iface, vip: cfg.vip,
      priority: Math.min(254, Math.max(1, cfg.priority || 100)),
      preempt: cfg.preempt !== false,
      advSec: cfg.advSec && cfg.advSec >= 1 ? cfg.advSec : 1,
    };
    const cur = this.groups.get(k);
    if (cur) {
      const vipChanged = cur.cfg.vip !== norm.vip;
      cur.cfg = norm;
      if (vipChanged) this.resetGroup(k);
      this.evaluate(k);
    } else {
      this.groups.set(k, {
        cfg: norm, state: "init",
        peer: { ip: "", priority: 0, intervalSec: 1, at: -Infinity },
        at: this.host.now(), bootAt: this.host.now(),
      });
      this.evaluate(k);
    }
    this.ensureLoops();
  }

  /** текущая конфигурация группы (для merge в CLI) */
  getCfg(iface: string, group: number): VrrpGroupCfg | null {
    return this.groups.get(this.key(iface, group))?.cfg ?? null;
  }

  removeGroup(iface: string, group: number): boolean {
    const k = this.key(iface, group);
    if (!this.groups.has(k)) return false;
    this.resetGroup(k);
    this.groups.delete(k);
    if (!this.groups.size) this.stopLoops();
    return true;
  }

  stopAll(): void {
    for (const k of [...this.groups.keys()]) this.resetGroup(k);
    this.groups.clear();
    this.stopLoops();
  }

  /** пересмотреть состояния после изменений интерфейсов/питания */
  syncNow(): void {
    for (const k of [...this.groups.keys()]) this.evaluate(k);
    this.ensureLoops();
  }

  /* ---------------- выборы ---------------- */

  private skewMs(cfg: VrrpGroupCfg): number {
    return Math.round(((256 - cfg.priority) / 256) * 1000);
  }

  private masterDownMs(g: GroupRuntime): number {
    return 3 * (g.cfg.advSec ?? 1) * 1000 + this.skewMs(g.cfg);
  }

  /** кто выигрывает выборы: >0 — я мастер, <0 — пир */
  private beat(peerIp: string, peerPrio: number, cfg: VrrpGroupCfg): number {
    if (peerPrio !== cfg.priority) return cfg.priority - peerPrio;
    const myIp = this.host.ifaceIp(cfg.iface);
    return ip2n(myIp || "0.0.0.0") - ip2n(peerIp || "0.0.0.0");
  }

  private setState(k: string, st: VrrpState): void {
    const g = this.groups.get(k);
    if (!g || g.state === st) return;
    const prev = g.state;
    g.state = st;
    g.at = this.host.now();
    const { iface, group } = g.cfg;
    if (st === "master") {
      this.host.log("success", `%VRRP-5-STATECHANGE: ${iface} Grp ${group} state ${prev === "init" ? "Init" : "Backup"} -> Master`);
      this.sendAdv(g);
      this.sendGratuitousArp(g);
    } else if (st === "backup") {
      this.host.log("info", `%VRRP-5-STATECHANGE: ${iface} Grp ${group} state ${prev === "init" ? "Init" : "Master"} -> Backup`);
    }
  }

  private mdKey(g: GroupRuntime): string {
    return `vrrp-md:${this.host.id}:${g.cfg.iface}:${g.cfg.group}`;
  }

  private armMasterDown(g: GroupRuntime): void {
    this.host.remove(this.mdKey(g));
    this.host.schedule(this.masterDownMs(g), () => this.masterDownCheck(g), this.mdKey(g));
  }

  /** пересчёт состояния группы (init → backup, preemption, отказы) */
  private evaluate(k: string): void {
    const g = this.groups.get(k);
    if (!g) return;
    const ready = this.host.ifaceReady(g.cfg.iface) && !!this.host.ifaceIp(g.cfg.iface);
    if (!ready) {
      if (g.state !== "init") {
        this.setState(k, "init");
        this.host.remove(this.mdKey(g));
      }
      return;
    }
    if (g.state === "init") {
      // старт: молча слушаем master-down интервал (без лога Init -> Backup)
      g.bootAt = this.host.now();
      g.at = this.host.now();
      g.state = "backup";
      this.armMasterDown(g);
      return;
    }
  }

  private peerAlive(g: GroupRuntime): boolean {
    if (!g.peer.ip) return false;
    const hold = 3 * Math.max(g.peer.intervalSec, g.cfg.advSec ?? 1) * 1000 + this.skewMs(g.cfg);
    return this.host.now() - g.peer.at < hold;
  }

  private masterDownCheck(g: GroupRuntime): void {
    if (g.state !== "backup") return;
    if (!this.host.ifaceReady(g.cfg.iface)) return;
    if (this.peerAlive(g)) { this.armMasterDown(g); return; }
    this.setState(this.key(g.cfg.iface, g.cfg.group), "master");
  }

  /* ---------------- пакеты ---------------- */

  private ensureLoops(): void {
    if (this.loopsRunning || !this.groups.size) return;
    this.loopsRunning = true;
    this.loop();
  }

  private stopLoops(): void {
    this.loopsRunning = false;
    this.host.remove(`vrrp-loop:${this.host.id}`);
  }

  /** общий цикл раз в 500 мс: advertisements мастера + перевзвод master-down */
  private loop(): void {
    this.host.schedule(500, () => {
      if (!this.groups.size) { this.loopsRunning = false; return; }
      for (const g of this.groups.values()) {
        const ready = this.host.ifaceReady(g.cfg.iface) && !!this.host.ifaceIp(g.cfg.iface);
        if (!ready) continue;
        // восстановление после boot/возврата питания: init → backup, как только линк поднят
        if (g.state === "init") {
          this.evaluate(this.key(g.cfg.iface, g.cfg.group));
          continue;
        }
        if (g.state === "master") {
          const last = Math.max(g.at, g._lastAdv ?? -Infinity);
          if (this.host.now() - last >= (g.cfg.advSec ?? 1) * 1000) this.sendAdv(g);
        } else if (g.state === "backup" && this.peerAlive(g)) {
          this.armMasterDown(g);
        }
      }
      this.loop();
    }, `vrrp-loop:${this.host.id}`);
  }

  private sendAdv(g: GroupRuntime): void {
    const iface = g.cfg.iface;
    const ip = this.host.ifaceIp(iface);
    if (!ip) return;
    g._lastAdv = this.host.now();
    const pkt: VrrpPacket = {
      kind: "adv", group: g.cfg.group, vip: g.cfg.vip,
      priority: g.cfg.priority, intervalSec: g.cfg.advSec ?? 1,
    };
    this.host.send({
      srcMac: vrrpVirtualMac(g.cfg.group), dstMac: VRRP.advMac, ethType: "ipv4",
      bytes: 14 + 20 + 20,
      ip: { srcIp: ip, dstIp: VRRP.advIp, ttl: VRRP.ttl, proto: "vrrp", vrrp: pkt },
    }, iface);
  }

  /** gratuitous ARP: vip → виртуальный MAC (обновляет кэши хостов при смене мастера) */
  private sendGratuitousArp(g: GroupRuntime): void {
    const vMac = vrrpVirtualMac(g.cfg.group);
    const rep: Frame = {
      srcMac: vMac, dstMac: "FFFF.FFFF.FFFF", ethType: "arp", bytes: 42,
      arp: { op: "reply", senderIp: g.cfg.vip, senderMac: vMac, targetIp: g.cfg.vip, targetMac: vMac },
    };
    this.host.send(rep, g.cfg.iface);
  }

  /** входящий VRRP-пакет (вызывается из handleFrame устройства) */
  onPacket(pkt: VrrpPacket, inIface: string, inIfaceIp: string): void {
    const k = this.key(inIface, pkt.group);
    const g = this.groups.get(k);
    if (!g) return;                                   // такой группы на интерфейсе нет
    if (pkt.vip !== g.cfg.vip) {
      this.host.log("warning", `%VRRP-4-CONFIG: ${inIface} Grp ${pkt.group}: advertisement с чужим VIP ${pkt.vip} (локальный ${g.cfg.vip})`);
      return;
    }
    const now = this.host.now();
    if (g.state === "master") {
      // пир с бо́льшим приоритетом (или равным и бо́льшим IP) вытесняет нас
      if (this.beat(inIfaceIp, pkt.priority, g.cfg) < 0) {
        g.peer = { ip: inIfaceIp, priority: pkt.priority, intervalSec: pkt.intervalSec, at: now };
        this.setState(k, "backup");
        this.armMasterDown(g);
      }
      return;
    }
    if (g.state === "backup") {
      g.peer = { ip: inIfaceIp, priority: pkt.priority, intervalSec: pkt.intervalSec, at: now };
      // preemption: наш приоритет выше (или равен и IP больше), startup-таймер истёк
      if (g.cfg.preempt && this.beat(inIfaceIp, pkt.priority, g.cfg) > 0 && now - g.bootAt >= this.skewMs(g.cfg)) {
        this.setState(k, "master");
        return;
      }
      this.armMasterDown(g);
    }
  }

  /* ---------------- data-plane: ARP и VIP ---------------- */

  /** группа, чей VIP равен ip на данном интерфейсе (для ARP-ответов мастера) */
  groupForVip(iface: string, ip: string): GroupRuntime | null {
    for (const g of this.groups.values()) {
      if (g.cfg.iface === iface && g.cfg.vip === ip) return g;
    }
    return null;
  }

  isMaster(g: GroupRuntime): boolean { return g.state === "master"; }

  vMacOf(g: GroupRuntime): string { return vrrpVirtualMac(g.cfg.group); }

  /* ---------------- представления ---------------- */

  rows(): VrrpRow[] {
    return [...this.groups.values()]
      .sort((a, b) => a.cfg.iface.localeCompare(b.cfg.iface, undefined, { numeric: true }) || a.cfg.group - b.cfg.group)
      .map((g) => ({
        iface: g.cfg.iface, group: g.cfg.group, vip: g.cfg.vip, state: g.state,
        priority: g.cfg.priority, preempt: g.cfg.preempt, intervalSec: g.cfg.advSec ?? 1,
        masterIp: g.state === "master" ? this.host.ifaceIp(g.cfg.iface) : g.peer.ip,
        vMac: vrrpVirtualMac(g.cfg.group),
      }));
  }

  /** сохранение в cfg (для running-config и снимков) */
  cfgOut(): VrrpGroupCfg[] {
    return [...this.groups.values()]
      .sort((a, b) => a.cfg.iface.localeCompare(b.cfg.iface, undefined, { numeric: true }) || a.cfg.group - b.cfg.group)
      .map((g) => ({ ...g.cfg }));
  }

  private resetGroup(k: string): void {
    const g = this.groups.get(k);
    if (!g) return;
    this.host.remove(this.mdKey(g));
    g.state = "init";
    g.peer = { ip: "", priority: 0, intervalSec: 1, at: -Infinity };
  }
}
