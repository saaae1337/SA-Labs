/* SA Labs — OSPFv2: hello-протокол, смежность (P2P-модель), LSDB с лавинной
   рассылкой Router-LSA и SPF (Дейкстра). Полностью детерминирован: все таймеры
   через очередь событий движка, порядок обработки фиксирован.
   Упрощения против RFC 2328 (заявлены в документации):
   - каналы трактуются как point-to-point (без DR/BDR-выборов);
   - фазы соседства свёрнуты до init → 2way → full;
   - один Router-LSA на роутер (без summary-LSA/AS-external). */
import {
  Frame, OspfLsa, OspfPacket, OSPF, ip2n, ipOspfAll, macOspf, maskFromPrefix, n2ip, networkOf,
} from "../core";

export interface OspfRoute {
  net: string;
  prefix: number;
  iface: string;
  nextHop: string;      // IP соседа на P2P-линке
  area: number;
  cost: number;
}

export interface OspfNeighborRow {
  routerId: string;
  ip: string;
  iface: string;
  area: number;
  state: "init" | "2way" | "full";
  deadInSec: number;
}

export interface OspfIfaceRow {
  name: string;
  ip: string;
  net: string;
  prefix: number;
  area: number;
  cost: number;
  passive: boolean;
  neighbors: number;
  state: string;
}

export interface OspfHostApi {
  id: string;
  hostname: string;
  now(): number;
  log(sev: "info" | "warning" | "success", text: string): void;
  schedule(delay: number, fn: () => void, key?: string): void;
  remove(key: string): void;
  send(frame: Frame, iface: string): void;
  /** конфигурация активных L3-интерфейсов: имя → { ip, prefix } */
  l3Interfaces(): { name: string; ip: string; prefix: number; adminUp: boolean; operUp: boolean }[];
  /** стоимость интерфейса */
  ifaceCost(name: string): number;
  /** вызывается после пересчёта маршрутов SPF (для синхронизации таблицы устройства) */
  onRoutesChanged?(): void;
}

interface Neighbor {
  routerId: string;
  ip: string;
  iface: string;
  area: number;
  state: "init" | "2way" | "full";
  lastSeen: number;
}

export class OspfProcess {
  pid = 1;
  started = false;            // процесс создан (router ospf <pid>), даже без network-стейтментов
  routerId = "";
  networks: { net: string; wildcardPrefix: number; area: number }[] = [];
  passive = new Set<string>();
  neighbors = new Map<string, Neighbor>();
  lsdb = new Map<string, OspfLsa>();
  routes: OspfRoute[] = [];
  private ownSeq = 0;
  private spfTimer = false;
  private helloRunning = false;
  private lastDbSync = -Infinity;

  constructor(private host: OspfHostApi) {}

  get active(): boolean { return this.networks.length > 0; }

  /* ---------------- конфигурация ---------------- */

  setPid(pid: number): void {
    this.pid = pid;
    this.started = true;
  }

  setRouterId(rid: string): void {
    this.routerId = rid;
    this.refreshOwnLsa();
  }

  addNetwork(net: string, prefix: number, area: number): void {
    const exists = this.networks.find((n) => n.net === net && n.wildcardPrefix === prefix);
    if (exists) exists.area = area;
    else this.networks.push({ net, wildcardPrefix: prefix, area });
    this.networks.sort((a, b) => b.wildcardPrefix - a.wildcardPrefix || ip2n(a.net) - ip2n(b.net));
    this.refreshOwnLsa();
    this.scheduleSpf();
    this.ensureHellos();
  }

  removeNetwork(net: string, prefix: number): boolean {
    const before = this.networks.length;
    this.networks = this.networks.filter((n) => !(n.net === net && n.wildcardPrefix === prefix));
    if (this.networks.length !== before) {
      this.refreshOwnLsa();
      this.scheduleSpf();
      this.ensureHellos();
      return true;
    }
    return false;
  }

  setPassive(iface: string, on: boolean): boolean {
    if (on) {
      if (this.passive.has(iface)) return false;
      this.passive.add(iface);
    } else if (!this.passive.delete(iface)) return false;
    this.refreshOwnLsa();
    this.ensureHellos();
    return true;
  }

  stopAll(): void {
    this.networks = [];
    this.passive.clear();
    this.neighbors.clear();
    this.lsdb.clear();
    this.routes = [];
    this.helloRunning = false;
    this.started = false;
    this.host.remove(`ospf-hello:${this.host.id}`);
    this.host.remove(`ospf-spf:${this.host.id}`);
  }

  /** включён ли OSPF на интерфейсе (longest-match network-стейтмента) */
  ifaceConfig(name: string, ip: string, prefix: number): { area: number; passive: boolean } | null {
    if (!ip || !this.networks.length) return null;
    const ifNet = ip2n(networkOf(ip, prefix));
    for (const n of this.networks) {
      const m = maskFromPrefix(n.wildcardPrefix);
      if ((ifNet & m) >>> 0 === (ip2n(n.net) & m) >>> 0) {
        return { area: n.area, passive: this.passive.has(name) };
      }
    }
    return null;
  }

  /* ---------------- hello ---------------- */

  ensureHellos(): void {
    if (!this.active || this.helloRunning) return;
    this.helloRunning = true;
    this.sendHellos();
  }

  private autoRouterId(): void {
    if (this.routerId) return;
    const ips = this.host.l3Interfaces().map((i) => i.ip).filter(Boolean).sort((a, b) => ip2n(b) - ip2n(a));
    if (ips.length) { this.routerId = ips[0]; return; }
    // детерминированный fallback из id устройства
    let h = 0;
    for (const c of this.host.id) h = ((h * 31) + c.charCodeAt(0)) >>> 0;
    this.routerId = n2ip(h || 1);
  }

  private sendHellos(): void {
    this.autoRouterId();
    this.host.schedule(OSPF.helloInterval, () => {
      if (!this.active) { this.helloRunning = false; return; }
      const seen = [...this.neighbors.keys()].sort();
      for (const it of this.host.l3Interfaces()) {
        const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
        if (!cfg || cfg.passive) continue;
        if (!it.adminUp || !it.operUp) continue;
        const pkt: OspfPacket = {
          kind: "hello", routerId: this.routerId, area: cfg.area,
          hello: {
            kind: "hello", routerId: this.routerId, ip: it.ip, area: cfg.area,
            net: networkOf(it.ip, it.prefix), prefix: it.prefix, seen,
          },
        };
        this.host.send(this.helloFrame(pkt, it.ip), it.name);
      }
      this.expireNeighbors();
      // периодическая синхронизация LSDB (упрощение DBD-обмена): раз в 2×hello
      if (this.host.now() - this.lastDbSync >= OSPF.helloInterval * 2) {
        this.lastDbSync = this.host.now();
        this.syncDatabase();
      }
      this.sendHellos();
    }, `ospf-hello:${this.host.id}`);
  }

  /** выслать всю LSDB соседям (аналог DBD/LSR-обмена при появлении нового соседа) */
  private syncDatabase(): void {
    const all = [...this.lsdb.values()].sort((a, b) => a.adv.localeCompare(b.adv));
    if (!all.length) return;
    for (const it of this.host.l3Interfaces()) {
      const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
      if (!cfg || cfg.passive) continue;
      if (!it.adminUp || !it.operUp) continue;
      this.host.send(this.lsaFrame(all.map((l) => ({ ...l, links: l.links.map((x) => ({ ...x })) })), it.ip), it.name);
    }
  }

  private helloFrame(pkt: OspfPacket, srcIp: string): Frame {
    return {
      srcMac: macOspf, dstMac: macOspf, ethType: "ipv4",
      bytes: 14 + 20 + 24 + (pkt.hello ? 12 + pkt.hello.seen.length * 4 : 12),
      ip: { srcIp, dstIp: ipOspfAll, ttl: 1, proto: "ospf", ospf: pkt },
    };
  }

  private lsaFrame(lsas: OspfLsa[], srcIp: string): Frame {
    return {
      srcMac: macOspf, dstMac: macOspf, ethType: "ipv4",
      bytes: 14 + 20 + 24 + lsas.reduce((s, l) => s + 12 + l.links.length * 12, 0),
      ip: { srcIp, dstIp: ipOspfAll, ttl: 1, proto: "ospf", ospf: { kind: "lsa", routerId: this.routerId, area: this.primaryArea(), lsas } },
    };
  }

  /** обработка входящего OSPF-пакета (вызывается из handleFrame устройства) */
  onPacket(pkt: OspfPacket, inPortName: string, inPortIp: string, inPortPrefix: number): void {
    if (!this.active) return;
    if (pkt.kind === "hello" && pkt.hello) {
      this.onHello(pkt.hello, inPortName, inPortIp, inPortPrefix);
    } else if (pkt.kind === "lsa" && pkt.lsas) {
      this.onLsas(pkt.lsas, inPortIp);
    }
  }

  private onHello(h: NonNullable<OspfPacket["hello"]>, inPortName: string, inPortIp: string, inPortPrefix: number): void {
    if (h.routerId === this.routerId || this.routerId === "") return;
    const mine = this.ifaceConfig(inPortName, inPortIp, inPortPrefix);
    if (!mine || !inPortIp) return;                  // OSPF не включён на интерфейсе
    if (h.area !== mine.area) return;                // разные области
    if (h.net !== networkOf(inPortIp, inPortPrefix)) return;  // разные подсети

    let nb = this.neighbors.get(h.routerId);
    const isNew = !nb;
    if (!nb) {
      nb = { routerId: h.routerId, ip: h.ip, iface: inPortName, area: mine.area, state: "init", lastSeen: this.host.now() };
      this.neighbors.set(h.routerId, nb);
    }
    nb.lastSeen = this.host.now();
    nb.ip = h.ip;
    if (h.seen.includes(this.routerId)) {
      if (nb.state !== "full") {
        const wasNew = isNew;
        nb.state = "full";
        if (wasNew) {
          this.host.log("success", `%OSPF-5-ADJCHG: Process ${this.pid}, Nbr ${h.routerId} (${h.ip}) on ${inPortName} from LOADING to FULL, adjacency established`);
        }
        // новый сосед мог не знать стабильные LSA — высылаем ему всю LSDB
        const all = [...this.lsdb.values()].sort((a, b) => a.adv.localeCompare(b.adv));
        if (all.length && !mine.passive) {
          this.host.send(this.lsaFrame(all.map((l) => ({ ...l, links: l.links.map((x) => ({ ...x })) })), inPortIp), inPortName);
        }
        this.refreshOwnLsa();
        this.floodAll();
        this.scheduleSpf();
      }
    } else if (nb.state !== "init") {
      nb.state = "init";
    }

    // dead-таймер соседства
    const rid = h.routerId;
    this.host.schedule(OSPF.deadInterval, () => {
      const cur = this.neighbors.get(rid);
      if (cur && this.host.now() - cur.lastSeen >= OSPF.deadInterval) {
        this.neighbors.delete(rid);
        this.host.log("warning", `%OSPF-5-ADJCHG: Nbr ${rid} on ${cur.iface} went DOWN — dead interval expired`);
        this.refreshOwnLsa();
        this.floodAll();
        this.scheduleSpf();
      }
    }, `ospf-dead:${this.host.id}:${rid}`);

    // немедленный ответ своим hello (ускоряет сходимость)
    if (isNew && !mine.passive) {
      const pkt: OspfPacket = {
        kind: "hello", routerId: this.routerId, area: mine.area,
        hello: {
          kind: "hello", routerId: this.routerId, ip: inPortIp, area: mine.area,
          net: networkOf(inPortIp, inPortPrefix), prefix: inPortPrefix,
          seen: [...this.neighbors.keys()].sort(),
        },
      };
      this.host.send(this.helloFrame(pkt, inPortIp), inPortName);
    }
  }

  private expireNeighbors(): void {
    const now = this.host.now();
    let changed = false;
    for (const [rid, nb] of [...this.neighbors.entries()]) {
      if (now - nb.lastSeen >= OSPF.deadInterval) {
        this.neighbors.delete(rid);
        this.host.log("warning", `%OSPF-5-ADJCHG: Nbr ${rid} on ${nb.iface} went DOWN — neighbor unreachable`);
        changed = true;
      }
    }
    if (changed) {
      this.refreshOwnLsa();
      this.floodAll();
      this.scheduleSpf();
    }
  }

  /* ---------------- LSA ---------------- */

  private lsaForArea(area: number): OspfLsa | null {
    const links: OspfLsa["links"] = [];
    for (const it of this.host.l3Interfaces()) {
      const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
      if (!cfg || cfg.area !== area) continue;
      if (!it.adminUp) continue;
      const cost = this.host.ifaceCost(it.name);
      links.push({ type: "stub", net: networkOf(it.ip, it.prefix), prefix: it.prefix, cost, iface: it.name });
      for (const nb of this.neighbors.values()) {
        if (nb.iface === it.name && nb.state === "full") {
          links.push({ type: "p2p", toRouter: nb.routerId, cost, iface: it.name });
        }
      }
    }
    if (!links.length) return null;
    return { adv: this.routerId, seq: this.ownSeq, area, links };
  }

  private primaryArea(): number {
    return this.networks.length ? this.networks[0].area : 0;
  }

  private refreshOwnLsa(): void {
    if (!this.active) return;
    this.autoRouterId();
    const own = this.lsaForArea(this.primaryArea());
    if (!own) return;
    const prev = this.lsdb.get(this.routerId);
    if (prev) {
      if (prev.seq === this.ownSeq && JSON.stringify(prev.links) === JSON.stringify(own.links)) return;
      this.ownSeq += 1;
    }
    own.seq = this.ownSeq;
    this.lsdb.set(this.routerId, own);
    this.scheduleSpf();
  }

  private floodAll(): void {
    if (!this.active) return;
    const own = this.lsdb.get(this.routerId);
    if (!own) return;
    for (const it of this.host.l3Interfaces()) {
      const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
      if (!cfg || cfg.passive) continue;
      if (!it.adminUp || !it.operUp) continue;
      this.host.send(this.lsaFrame([own], it.ip), it.name);
    }
  }

  private onLsas(lsas: OspfLsa[], fromIp: string): void {
    let updated = false;
    const fresh: OspfLsa[] = [];
    for (const lsa of lsas) {
      if (lsa.adv === this.routerId) continue;
      const cur = this.lsdb.get(lsa.adv);
      if (cur && cur.seq >= lsa.seq) continue;
      this.lsdb.set(lsa.adv, { ...lsa, links: lsa.links.map((x) => ({ ...x })) });
      fresh.push(lsa);
      updated = true;
    }
    if (updated) {
      this.scheduleSpf();
      // ретрансляция обновления в другие интерфейсы (лавина) с подавлением циклов
      this.host.schedule(5, () => {
        const still = fresh.filter((l) => {
          const cur = this.lsdb.get(l.adv);
          return cur && cur.seq === l.seq;
        });
        if (!still.length) return;
        for (const it of this.host.l3Interfaces()) {
          const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
          if (!cfg || cfg.passive) continue;
          if (!it.adminUp || !it.operUp) continue;
          if (it.ip === fromIp) continue;
          this.host.send(this.lsaFrame(still, it.ip), it.name);
        }
      });
    }
  }

  /* ---------------- SPF ---------------- */

  private scheduleSpf(): void {
    if (this.spfTimer) return;
    this.spfTimer = true;
    this.host.schedule(OSPF.spfDelay, () => {
      this.spfTimer = false;
      this.runSpf();
    }, `ospf-spf:${this.host.id}`);
  }

  /** пересчёт после событий интерфейсов/конфигурации */
  syncNow(): void {
    if (!this.active) return;
    this.autoRouterId();
    this.refreshOwnLsa();
    this.ensureHellos();
    this.expireNeighbors();
    this.runSpf();
  }

  private runSpf(): void {
    if (!this.active) { this.routes = []; return; }
    this.autoRouterId();
    // Дейкстра по p2p-рёбрам LSDB с ECMP: для каждой вершины храним ВСЕ
    // равнократчайшие первые хопы — при равной суммарной стоимости трафик
    // может идти несколькими путями (RFC 2328 §16.1, equal-cost paths)
    const dist = new Map<string, number>();
    const firstHops = new Map<string, Map<string, { iface: string; nbIp: string }>>();
    dist.set(this.routerId, 0);
    const q: string[] = [this.routerId];
    const hopsVia = (u: string, linkTo: string): { iface: string; nbIp: string }[] => {
      if (u === this.routerId) {
        const nb = this.neighbors.get(linkTo);
        return nb ? [{ iface: nb.iface, nbIp: nb.ip }] : [];
      }
      return [...(firstHops.get(u)?.values() || [])];
    };
    while (q.length) {
      q.sort((a, b) => dist.get(a)! - dist.get(b)! || a.localeCompare(b));
      const u = q.shift()!;
      const lsa = this.lsdb.get(u);
      if (!lsa) continue;
      for (const link of lsa.links) {
        if (link.type !== "p2p" || !link.toRouter) continue;
        const nd = dist.get(u)! + link.cost;
        const cur = dist.get(link.toRouter);
        const via = hopsVia(u, link.toRouter);
        if (!via.length) continue;
        if (cur == null || nd < cur) {
          dist.set(link.toRouter, nd);
          firstHops.set(link.toRouter, new Map(via.map((h) => [h.iface, h])));
          q.push(link.toRouter);
        } else if (nd === cur) {
          // второе равнократчайшее плечо — добавляем (ECMP)
          const cur0 = firstHops.get(link.toRouter) || new Map();
          for (const h of via) cur0.set(h.iface, h);
          firstHops.set(link.toRouter, cur0);
        }
      }
    }
    // маршруты к stub-сетям: по одному на каждый равнозначный первый хоп
    const out: OspfRoute[] = [];
    const connectedNets = new Set<string>();
    for (const it of this.host.l3Interfaces()) {
      connectedNets.add(networkOf(it.ip, it.prefix));
    }
    for (const [rid, lsa] of [...this.lsdb.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const d = dist.get(rid);
      if (d == null) continue;
      const hops = rid === this.routerId ? null : firstHops.get(rid);
      if (hops == null) continue;
      for (const link of lsa.links) {
        if (link.type !== "stub" || !link.net) continue;
        if (connectedNets.has(link.net)) continue;        // свои сети уже C
        for (const fh of hops.values()) {
          if (out.some((r) => r.net === link.net && r.prefix === link.prefix && r.nextHop === fh.nbIp)) continue;
          out.push({
            net: link.net, prefix: link.prefix ?? 24, iface: fh.iface, nextHop: fh.nbIp,
            area: lsa.area, cost: d + link.cost,
          });
        }
      }
    }
    // длинные префиксы вперёд, порядок детерминирован
    out.sort((a, b) => b.prefix - a.prefix || ip2n(a.net) - ip2n(b.net) || a.nextHop.localeCompare(b.nextHop));
    this.routes = out;
    this.host.onRoutesChanged?.();
  }

  /* ---------------- представления для CLI ---------------- */

  neighborRows(): OspfNeighborRow[] {
    const now = this.host.now();
    return [...this.neighbors.values()]
      .sort((a, b) => a.routerId.localeCompare(b.routerId))
      .map((nb) => ({
        routerId: nb.routerId, ip: nb.ip, iface: nb.iface, area: nb.area, state: nb.state,
        deadInSec: Math.max(0, Math.round((OSPF.deadInterval - (now - nb.lastSeen)) / 1000)),
      }));
  }

  ifaceRows(): OspfIfaceRow[] {
    const rows: OspfIfaceRow[] = [];
    for (const it of this.host.l3Interfaces()) {
      const cfg = this.ifaceConfig(it.name, it.ip, it.prefix);
      if (!cfg) continue;
      const nbs = [...this.neighbors.values()].filter((n) => n.iface === it.name);
      rows.push({
        name: it.name, ip: it.ip, net: networkOf(it.ip, it.prefix), prefix: it.prefix,
        area: cfg.area, cost: this.host.ifaceCost(it.name), passive: cfg.passive,
        neighbors: nbs.length,
        state: cfg.passive ? "passive" : nbs.some((n) => n.state === "full") ? "up" : it.adminUp && it.operUp ? "waiting" : "down",
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  databaseRows(): { adv: string; seq: number; links: number; linksText: string }[] {
    const out = [];
    for (const [adv, lsa] of [...this.lsdb.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      out.push({
        adv, seq: lsa.seq, links: lsa.links.length,
        linksText: lsa.links.map((l) =>
          l.type === "stub" ? `StubNet ${l.net}/${l.prefix} cost ${l.cost}` : `P2P → ${l.toRouter} cost ${l.cost}`,
        ).join("; "),
      });
    }
    return out;
  }

  protocolSummary(): string[] {
    const nFull = [...this.neighbors.values()].filter((n) => n.state === "full").length;
    return [
      `Routing Protocol is "ospf ${this.pid}"`,
      `  Router ID ${this.routerId || "не назначен"}`,
      `  Areas: ${new Set(this.networks.map((n) => n.area)).size}, Networks announced: ${this.networks.length}`,
      `  Neighbors: ${this.neighbors.size} (FULL: ${nFull})`,
      `  LSAs in database: ${this.lsdb.size}`,
      `  Hello 5 s / Dead 20 s (сжатый тайминг симуляции), reference bandwidth 1 Gbit`,
      `  Passive interfaces: ${this.passive.size ? [...this.passive].sort().join(", ") : "нет"}`,
    ];
  }
}
