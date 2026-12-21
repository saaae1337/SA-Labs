/* SA Labs — OSPFv3 (RFC 5340): hello-протокол и LSDB поверх IPv6.
   Транспорт — IPv6-кадры на ff02::5 (MAC 3333.0000.0005), источник —
   link-local адрес интерфейса (EUI-64). Главное отличие от v2: протокол
   включается НА ИНТЕРФЕЙСЕ (`ipv6 ospf <pid> area <n>`), а не
   network-стейтментами, а Router-ID остаётся 32-битным и обязателен.
   Топология и SPF — та же упрощённая P2P-модель, что и в OSPFv2:
   один Router-LSA на роутер, свёрнутые фазы соседства init → 2way → full. */
import {
  Frame, OSPF3, Ospf3Lsa, Ospf3Packet, macOspf3, networkOf6, eui64LinkLocal,
} from "../core";

export interface OspfRoute6 {
  net6: string;
  prefix6: number;
  iface: string;
  nextHop6: string;     // link-local соседа на P2P-линке
  area: number;
  cost: number;
}

export interface Ospf3NeighborRow {
  routerId: string;
  ip6: string;
  iface: string;
  area: number;
  state: "init" | "2way" | "full";
  deadInSec: number;
}

export interface Ospf3IfaceRow {
  name: string;
  ip6: string;
  linkLocal: string;
  net6: string;
  prefix6: number;
  area: number;
  cost: number;
  neighbors: number;
  state: string;
}

export interface Ospf3HostApi {
  id: string;
  hostname: string;
  now(): number;
  log(sev: "info" | "warning" | "success", text: string): void;
  schedule(delay: number, fn: () => void, key?: string): void;
  remove(key: string): void;
  send(frame: Frame, iface: string): void;
  /** активные IPv6-интерфейсы с включённым OSPFv3: имя, глобальный адрес, link-local, префикс, area */
  l3Interfaces6(): { name: string; ip6: string; prefix6: number; linkLocal: string; area: number; adminUp: boolean; operUp: boolean }[];
  /** стоимость интерфейса */
  ifaceCost(name: string): number;
  /** вызывается после пересчёта маршрутов SPF */
  onRoutesChanged?(): void;
}

interface Neighbor3 {
  routerId: string;
  ip6: string;        // link-local соседа
  iface: string;
  area: number;
  state: "init" | "2way" | "full";
  lastSeen: number;
}

export class Ospf3Process {
  pid = 1;
  started = false;
  routerId = "";
  neighbors = new Map<string, Neighbor3>();
  lsdb = new Map<string, Ospf3Lsa>();
  routes: OspfRoute6[] = [];
  private ownSeq = 0;
  private spfTimer = false;
  private helloRunning = false;
  private lastDbSync = -Infinity;

  constructor(private host: Ospf3HostApi) {}

  /** процесс создан (ipv6 router ospf) и есть хотя бы один интерфейс с ipv6 ospf */
  get active(): boolean {
    return this.started && this.routerId !== "" && this.host.l3Interfaces6().some((i) => i.adminUp);
  }

  setPid(pid: number): void {
    this.pid = pid;
    this.started = true;
  }

  setRouterId(rid: string): void {
    this.routerId = rid;
    this.refreshOwnLsa();
  }

  stopAll(): void {
    this.neighbors.clear();
    this.lsdb.clear();
    this.routes = [];
    this.helloRunning = false;
    this.started = false;
    this.host.remove(`ospf3-hello:${this.host.id}`);
    this.host.remove(`ospf3-spf:${this.host.id}`);
  }

  /* ---------------- hello ---------------- */

  ensureHellos(): void {
    if (!this.active || this.helloRunning) return;
    this.helloRunning = true;
    this.sendHellos();
  }

  private sendHellos(): void {
    this.host.schedule(OSPF3.helloInterval, () => {
      if (!this.active) { this.helloRunning = false; return; }
      const seen = [...this.neighbors.keys()].sort();
      for (const it of this.host.l3Interfaces6()) {
        if (!it.adminUp || !it.operUp) continue;
        const pkt: Ospf3Packet = {
          kind: "hello", routerId: this.routerId, area: it.area,
          hello: {
            kind: "hello", routerId: this.routerId, ip6: it.linkLocal,
            area: it.area, net6: networkOf6(it.ip6, it.prefix6), prefix6: it.prefix6, seen,
          },
        };
        this.host.send(this.helloFrame(pkt, it.linkLocal), it.name);
      }
      this.expireNeighbors();
      if (this.host.now() - this.lastDbSync >= OSPF3.helloInterval * 2) {
        this.lastDbSync = this.host.now();
        this.syncDatabase();
      }
      this.sendHellos();
    }, `ospf3-hello:${this.host.id}`);
  }

  private syncDatabase(): void {
    const all = [...this.lsdb.values()].sort((a, b) => a.adv.localeCompare(b.adv));
    if (!all.length) return;
    for (const it of this.host.l3Interfaces6()) {
      if (!it.adminUp || !it.operUp) continue;
      this.host.send(this.lsaFrame(all.map((l) => ({ ...l, links: l.links.map((x) => ({ ...x })) })), it.linkLocal), it.name);
    }
  }

  private helloFrame(pkt: Ospf3Packet, srcLinkLocal: string): Frame {
    return {
      srcMac: macOspf3, dstMac: macOspf3, ethType: "ipv6",
      bytes: 14 + 40 + 24 + (pkt.hello ? 16 + pkt.hello.seen.length * 4 : 16),
      ip6: { srcIp6: srcLinkLocal, dstIp6: "ff02::5", hopLimit: 1, proto6: "ospfv3", ospfv3: pkt },
    };
  }

  private lsaFrame(lsas: Ospf3Lsa[], srcLinkLocal: string): Frame {
    return {
      srcMac: macOspf3, dstMac: macOspf3, ethType: "ipv6",
      bytes: 14 + 40 + 24 + lsas.reduce((s, l) => s + 12 + l.links.length * 16, 0),
      ip6: { srcIp6: srcLinkLocal, dstIp6: "ff02::5", hopLimit: 1, proto6: "ospfv3", ospfv3: { kind: "lsa", routerId: this.routerId, area: this.primaryArea(), lsas } },
    };
  }

  /** обработка входящего OSPFv3-пакета (вызывается из handleFrame устройства) */
  onPacket(pkt: Ospf3Packet, inPortName: string, inPortLinkLocal: string, inPortIp6: string, inPortPrefix6: number): void {
    if (!this.active) return;
    if (pkt.kind === "hello" && pkt.hello) {
      this.onHello(pkt.hello, inPortName, inPortLinkLocal, inPortIp6, inPortPrefix6);
    } else if (pkt.kind === "lsa" && pkt.lsas) {
      this.onLsas(pkt.lsas, inPortLinkLocal);
    }
  }

  private onHello(h: NonNullable<Ospf3Packet["hello"]>, inPortName: string, inPortLinkLocal: string, inPortIp6: string, inPortPrefix6: number): void {
    if (h.routerId === this.routerId || this.routerId === "") return;
    // OSPFv3 не требует совпадения подсетей (P2P-модель), но area обязана совпадать
    const myArea = this.areaOfIface(inPortName);
    if (myArea === null) return;                       // на интерфейсе не включён ipv6 ospf
    if (h.area !== myArea) return;                     // разные области

    let nb = this.neighbors.get(h.routerId);
    const isNew = !nb;
    if (!nb) {
      nb = { routerId: h.routerId, ip6: h.ip6, iface: inPortName, area: myArea, state: "init", lastSeen: this.host.now() };
      this.neighbors.set(h.routerId, nb);
    }
    nb.lastSeen = this.host.now();
    nb.ip6 = h.ip6;
    if (h.seen.includes(this.routerId)) {
      if (nb.state !== "full") {
        const wasNew = isNew;
        nb.state = "full";
        if (wasNew) {
          this.host.log("success", `%OSPF-5-ADJCHG: Process ${this.pid}, IPv6 Nbr ${h.routerId} (${h.ip6}) on ${inPortName} from LOADING to FULL, adjacency established`);
        }
        const all = [...this.lsdb.values()].sort((a, b) => a.adv.localeCompare(b.adv));
        if (all.length) {
          this.host.send(this.lsaFrame(all.map((l) => ({ ...l, links: l.links.map((x) => ({ ...x })) })), inPortLinkLocal), inPortName);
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
    this.host.schedule(OSPF3.deadInterval, () => {
      const cur = this.neighbors.get(rid);
      if (cur && this.host.now() - cur.lastSeen >= OSPF3.deadInterval) {
        this.neighbors.delete(rid);
        this.host.log("warning", `%OSPF-5-ADJCHG: IPv6 Nbr ${rid} on ${cur.iface} went DOWN — dead interval expired`);
        this.refreshOwnLsa();
        this.floodAll();
        this.scheduleSpf();
      }
    }, `ospf3-dead:${this.host.id}:${rid}`);

    // немедленный ответ своим hello
    if (isNew) {
      const it = this.host.l3Interfaces6().find((i) => i.name === inPortName);
      const pkt: Ospf3Packet = {
        kind: "hello", routerId: this.routerId, area: myArea,
        hello: {
          kind: "hello", routerId: this.routerId, ip6: inPortLinkLocal || eui64LinkLocal(this.hostIdMac(inPortName)),
          area: myArea, net6: networkOf6(inPortIp6, inPortPrefix6), prefix6: inPortPrefix6,
          seen: [...this.neighbors.keys()].sort(),
        },
      };
      void it;
      this.host.send(this.helloFrame(pkt, inPortLinkLocal), inPortName);
    }
  }

  private hostIdMac(_port: string): string {
    return "0200.0000.0001"; // детерминированный fallback, на практике link-local уже есть
  }

  private areaOfIface(name: string): number | null {
    for (const it of this.host.l3Interfaces6()) {
      if (it.name === name) return it.area;
    }
    return null;
  }

  private expireNeighbors(): void {
    const now = this.host.now();
    let changed = false;
    for (const [rid, nb] of [...this.neighbors.entries()]) {
      if (now - nb.lastSeen >= OSPF3.deadInterval) {
        this.neighbors.delete(rid);
        this.host.log("warning", `%OSPF-5-ADJCHG: IPv6 Nbr ${rid} on ${nb.iface} went DOWN — neighbor unreachable`);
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

  private lsaForArea(area: number): Ospf3Lsa | null {
    const links: Ospf3Lsa["links"] = [];
    for (const it of this.host.l3Interfaces6()) {
      if (!it.adminUp) continue;
      if (it.area !== area) continue;
      const cost = this.host.ifaceCost(it.name);
      links.push({ type: "stub", net6: networkOf6(it.ip6, it.prefix6), prefix6: it.prefix6, cost, iface: it.name });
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
    const ifs = this.host.l3Interfaces6();
    return ifs.length ? ifs[0].area : 0;
  }

  private refreshOwnLsa(): void {
    if (!this.started || this.routerId === "") return;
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
    for (const it of this.host.l3Interfaces6()) {
      if (!it.adminUp || !it.operUp) continue;
      this.host.send(this.lsaFrame([own], it.linkLocal), it.name);
    }
  }

  private onLsas(lsas: Ospf3Lsa[], fromLinkLocal: string): void {
    let updated = false;
    const fresh: Ospf3Lsa[] = [];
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
        for (const it of this.host.l3Interfaces6()) {
          if (!it.adminUp || !it.operUp) continue;
          if (it.linkLocal === fromLinkLocal) continue;
          this.host.send(this.lsaFrame(still, it.linkLocal), it.name);
        }
      });
    }
  }

  /* ---------------- SPF ---------------- */

  scheduleSpf(): void {
    if (this.spfTimer) return;
    this.spfTimer = true;
    this.host.schedule(OSPF3.spfDelay, () => {
      this.spfTimer = false;
      this.runSpf();
    }, `ospf3-spf:${this.host.id}`);
  }

  /** пересчёт после событий интерфейсов/конфигурации */
  syncNow(): void {
    if (!this.started) return;
    this.refreshOwnLsa();
    this.ensureHellos();
    this.expireNeighbors();
    this.runSpf();
  }

  private runSpf(): void {
    if (!this.active) { this.routes = []; this.host.onRoutesChanged?.(); return; }
    // Дейкстра по p2p-рёбрам LSDB — той же моделью, что и в OSPFv2
    const dist = new Map<string, number>();
    const firstHops = new Map<string, { iface: string; nbIp6: string }>();
    dist.set(this.routerId, 0);
    const q: string[] = [this.routerId];
    const hopsVia = (u: string, linkTo: string): { iface: string; nbIp6: string }[] => {
      if (u === this.routerId) {
        const nb = this.neighbors.get(linkTo);
        return nb ? [{ iface: nb.iface, nbIp6: nb.ip6 }] : [];
      }
      const h = firstHops.get(u);
      return h ? [h] : [];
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
          firstHops.set(link.toRouter, via[0]);
          q.push(link.toRouter);
        }
      }
    }
    // маршруты к stub-сетям
    const out: OspfRoute6[] = [];
    const connectedNets = new Set<string>();
    for (const it of this.host.l3Interfaces6()) {
      connectedNets.add(networkOf6(it.ip6, it.prefix6));
    }
    for (const [rid, lsa] of [...this.lsdb.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const d = dist.get(rid);
      if (d == null) continue;
      const hop = rid === this.routerId ? null : firstHops.get(rid);
      if (hop == null) continue;
      for (const link of lsa.links) {
        if (link.type !== "stub" || !link.net6) continue;
        if (connectedNets.has(link.net6)) continue;
        if (out.some((r) => r.net6 === link.net6 && r.prefix6 === link.prefix6)) continue;
        out.push({
          net6: link.net6, prefix6: link.prefix6 ?? 64, iface: hop.iface, nextHop6: hop.nbIp6,
          area: lsa.area, cost: d + link.cost,
        });
      }
    }
    out.sort((a, b) => b.prefix6 - a.prefix6 || a.net6.localeCompare(b.net6));
    this.routes = out;
    this.host.onRoutesChanged?.();
  }

  /* ---------------- представления для CLI ---------------- */

  neighborRows(): Ospf3NeighborRow[] {
    const now = this.host.now();
    return [...this.neighbors.values()]
      .sort((a, b) => a.routerId.localeCompare(b.routerId))
      .map((nb) => ({
        routerId: nb.routerId, ip6: nb.ip6, iface: nb.iface, area: nb.area, state: nb.state,
        deadInSec: Math.max(0, Math.round((OSPF3.deadInterval - (now - nb.lastSeen)) / 1000)),
      }));
  }

  ifaceRows(): Ospf3IfaceRow[] {
    const rows: Ospf3IfaceRow[] = [];
    for (const it of this.host.l3Interfaces6()) {
      const nbs = [...this.neighbors.values()].filter((n) => n.iface === it.name);
      rows.push({
        name: it.name, ip6: it.ip6, linkLocal: it.linkLocal,
        net6: networkOf6(it.ip6, it.prefix6), prefix6: it.prefix6,
        area: it.area, cost: this.host.ifaceCost(it.name),
        neighbors: nbs.length,
        state: nbs.some((n) => n.state === "full") ? "up" : it.adminUp && it.operUp ? "waiting" : "down",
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
          l.type === "stub" ? `StubNet ${l.net6}/${l.prefix6} cost ${l.cost}` : `P2P → ${l.toRouter} cost ${l.cost}`,
        ).join("; "),
      });
    }
    return out;
  }

  protocolSummary(): string[] {
    const nFull = [...this.neighbors.values()].filter((n) => n.state === "full").length;
    return [
      `Routing Protocol is "ospfv3 ${this.pid}"`,
      `  Router ID ${this.routerId || "не назначен (обязателен для v3)"}`,
      `  Interfaces enabled: ${this.host.l3Interfaces6().length} (ipv6 ospf on interface)`,
      `  Neighbors: ${this.neighbors.size} (FULL: ${nFull})`,
      `  LSAs in database: ${this.lsdb.size}`,
      `  Hello ${OSPF3.helloInterval / 1000} s / Dead ${OSPF3.deadInterval / 1000} s, transport ff02::5`,
    ];
  }
}
