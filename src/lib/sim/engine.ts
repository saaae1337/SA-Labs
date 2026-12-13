/* SA Labs — дискретно-событийное ядро (DES).
   Виртуальное время, очередь событий (min-heap), Ethernet/ARP/IPv4/ICMP,
   VLAN 802.1Q, STP, детерминированность через seed. */
import {
  AnimPkt, CaptureRecord, EventHeap, Frame, LabDoc, LabLink, LogRecord,
  macBroadcast, macStp, MissionCheck, Rng, TopoLinkView, TopoNodeView, deepClone, inSubnet,
} from "./core";
import { DeviceCtx, Port, SimDevice } from "./devices/base";
import { Host } from "./devices/host";
import { Router } from "./devices/router";
import { SwitchL2 } from "./devices/switch";
import { SwitchL3 } from "./devices/switch3";

interface SimLink extends LabLink {
  a: { node: string; port: string };
  b: { node: string; port: string };
  up: boolean;
  length: number;
}

interface LocalEvent { fn: () => void; key?: string; node: string }

export interface EngineOut {
  out: { nodeId: string; text: string; nl: boolean }[];
  anims: AnimPkt[];
  captures: CaptureRecord[];
  logs: LogRecord[];
  topoDirty: boolean;
  clear?: string;      // nodeId, для которого очистить терминал
  clock: number;
}

let capSeq = 1;

export class Engine {
  clock = 0;
  paused = false;
  speed = 5;
  seed: number;
  rng: Rng;
  nodes = new Map<string, SimDevice>();
  links = new Map<string, SimLink>();
  heap = new EventHeap();
  localQueue: LocalEvent[] = [];   // обработка внутри dispatch
  doc: LabDoc;
  capture: CaptureRecord[] = [];
  logs: LogRecord[] = [];
  anims: AnimPkt[] = [];
  animSeq = 1;
  checkMode = false;
  topoDirty = true;
  maxCapture = 600;
  maxLogs = 300;

  constructor(doc: LabDoc) {
    this.doc = doc;
    this.seed = doc.simulation?.seed ?? 42;
    this.rng = new Rng(this.seed);
    this.build(doc);
  }

  /* ---------------- построение из JSON ---------------- */

  build(doc: LabDoc): void {
    this.heap.clear();
    this.clock = 0;
    this.capture = [];
    this.logs = [];
    this.anims = [];
    this.links.clear();
    capSeq = 1;
    for (const n of doc.nodes) {
      const dev = this.createDevice(n.id, n.type, n.label || n.config.hostname, deepClone(n.config));
      (dev as any)._position = { ...n.position };
      this.nodes.set(n.id, dev);
    }
    for (const l of doc.links || []) this.buildLink(l);
    // MAC и operUp
    for (const dev of this.nodes.values()) {
      for (const p of dev.portList()) {
        if (!p.mac) p.mac = this.genMac();
      }
      dev.recalcOper();
    }
    this.recomputeStp(true);
    this.recomputeStp(true);
    this.topoDirty = true;
  }

  reset(): void {
    const doc = this.doc;
    this.doc = deepClone(doc);
    this.nodes.clear();
    this.rng = new Rng(this.doc.simulation?.seed ?? 42);
    this.build(this.doc);
  }

  createDevice(id: string, type: string, label: string, cfg: any): SimDevice {
    const dev =
      type === "router" ? new Router(id, type as any, label, cfg) :
      type === "switch-l3" ? new SwitchL3(id, type as any, label, cfg) :
      type === "switch-l2" ? new SwitchL2(id, type as any, label, cfg) :
      new Host(id, type as any, label, cfg);
    dev.ctx = this.ctxFor(dev);
    dev.applyLabConfig(dev.cfg);
    return dev;
  }

  genMac(): string {
    // детерминированный генератор MAC вида AA.BB.CC.XX.YY.ZZ
    const r = () => Math.floor(this.rng.next() * 256).toString(16).padStart(2, "0");
    return `${r()}${r()}.${r()}${r()}.${r()}${r()}`.toUpperCase();
  }

  buildLink(l: LabLink): SimLink | null {
    const [fa, fp] = l.from.split(":");
    const [ta, tp] = l.to.split(":");
    const da = this.nodes.get(fa), db = this.nodes.get(ta);
    if (!da || !db) return null;
    const pa = da.port(fp), pb = db.port(tp);
    if (!pa || !pb) return null;
    const link: SimLink = {
      ...l, a: { node: fa, port: fp }, b: { node: ta, port: tp },
      up: true, length: l.length ?? 5,
    };
    this.links.set(l.id, link);
    pa.linkId = l.id; pa.peer = { node: ta, port: tp };
    pb.linkId = l.id; pb.peer = { node: fa, port: fp };
    return link;
  }

  /* ---------------- контекст устройства ---------------- */

  private ctxFor(dev: SimDevice): DeviceCtx {
    return {
      now: () => this.clock,
      rng: () => this.rng.next(),
      sendFrame: (nodeId, port, frame) => this.sendFrame(nodeId, port, frame),
      scheduleLocal: (delay, node, fn, key) => this.schedule(delay, node, fn, key),
      removeLocal: (key) => this.removeLocal(key),
      capture: (r) => this.addCapture(r),
      log: (sev, text, node) => this.log(sev, text, node),
      consoleOut: (nodeId, text, nl = true) => { if (!this.checkMode) this.outBuf.push({ nodeId, text, nl }); },
      onTopologyChange: () => { this.recomputeStp(); this.topoDirty = true; },
      deviceExec: (nodeId, line) => {
        const t = this.nodes.get(nodeId);
        if (!t) return null;
        try { return t.cliExec(line); } catch { return null; }
      },
      devicePrompt: (nodeId) => this.nodes.get(nodeId)?.cliPrompt() ?? null,
      deviceMode: (nodeId) => this.nodes.get(nodeId)?.cli.mode ?? null,
      deviceHostname: (nodeId) => this.nodes.get(nodeId)?.cfg.hostname ?? null,
      deviceIsServer: (nodeId) => this.nodes.get(nodeId)?.type === "server",
      deviceServiceRunning: (nodeId, unit) => {
        const t = this.nodes.get(nodeId);
        if (!t || t.type !== "server") return null;
        return (t as any).svcRunning?.has(unit) ?? false;
      },
      deviceProbe: (fromNode, dstIp) => this.probeL3(fromNode, dstIp),
    };
  }

  /** статическая проверка достижимости L3 (для ssh/telnet): устройство существует,
      маршрут у источника есть, у цели есть активный линк */
  private probeL3(fromNode: string, dstIp: string): { ok: boolean; reason?: "no-route" | "no-device" | "down"; deviceId?: string } {
    // найти цель по IP
    let target: SimDevice | undefined;
    let targetUp = false;
    for (const dev of this.nodes.values()) {
      const hasIp = dev.portList().some((p) => (p as any).ip === dstIp);
      if (!hasIp) continue;
      target = dev;
      targetUp = dev.portList().some((p) => p.adminUp && p.operUp);
      break;
    }
    if (!target) return { ok: false, reason: "no-device" };
    if (!targetUp) return { ok: false, reason: "down" };
    // маршрут у источника
    const from = this.nodes.get(fromNode);
    if (!from) return { ok: false, reason: "no-route" };
    if (from instanceof Host) {
      const p = from.mainPort;
      const ip = p ? (p as any).ip : undefined;
      const pref = p ? (p as any).prefix : undefined;
      if (!ip || !pref) return { ok: false, reason: "no-route" };
      const gw = inSubnet(dstIp, ip, pref) ? dstIp : (p as any).gateway;
      if (!gw) return { ok: false, reason: "no-route" };
    } else if (from instanceof Router) {
      const r = from.lookup(dstIp);
      if (!r) return { ok: false, reason: "no-route" };
    } else if (from instanceof SwitchL3) {
      const r = from.cfg.ipRouting ? from.lookup(dstIp) : undefined;
      if (!r) return { ok: false, reason: "no-route" };
    } else {
      return { ok: false, reason: "no-route" };
    }
    return { ok: true, deviceId: target.id };
  }

  outBuf: EngineOut["out"] = [];

  schedule(delay: number, node: string, fn: () => void, key?: string): void {
    if (key) this.heap.removeKey(key);
    this.heap.push({ t: this.clock + Math.max(0, delay), type: "local", key, data: null, fn, node } as any);
  }

  removeLocal(key: string): void { this.heap.removeKey(key); }

  /* ---------------- продвижение времени ---------------- */

  advance(dtMs: number): void {
    const target = this.clock + dtMs;
    let guard = 200000;
    while (this.heap.size && guard-- > 0) {
      const ev = this.heap.peek()!;
      if (ev.t > target) break;
      this.heap.pop();
      this.clock = ev.t;
      try { (ev as any).fn(); } catch (e) { this.log("error", `Ошибка симуляции: ${(e as Error).message}`); }
    }
    this.clock = Math.max(this.clock, target);
    // периодические задачи STP
    this.stpHelloTick();
  }

  fastForward(maxMs: number, stop?: () => boolean): boolean {
    const deadline = this.clock + maxMs;
    let guard = 500000;
    while (guard-- > 0) {
      if (stop && stop()) return true;
      const ev = this.heap.peek();
      if (!ev || ev.t > deadline) { this.clock = Math.min(deadline, ev ? ev.t : deadline); return !!(stop && stop()); }
      this.heap.pop();
      this.clock = ev.t;
      try { (ev as any).fn(); } catch (e) { this.log("error", `Ошибка симуляции: ${(e as Error).message}`); }
      this.stpHelloTick();
    }
    return false;
  }

  /* ---------------- кадры ---------------- */

  sendFrame(nodeId: string, portName: string, frame: Frame): void {
    const dev = this.nodes.get(nodeId);
    if (!dev) return;
    const p = dev.port(portName);
    if (!p) return;
    const link = p.linkId ? this.links.get(p.linkId) : undefined;
    (frame as any)._srcNode = nodeId;
    if (!link || !link.up) {
      if (!this.checkMode) this.addCapture({
        srcNode: nodeId, srcPort: portName, dstNode: p.peer?.node || "?", dstPort: p.peer?.port || "?",
        outcome: "dropped", dropReason: "link down", proto: protoOf(frame),
        summary: `Кадр отброшен: канал отключён (${portName})`, length: frame.bytes, frame,
      });
      return;
    }
    if (!p.adminUp || !p.operUp) {
      if (!this.checkMode) this.addCapture({
        srcNode: nodeId, srcPort: portName, dstNode: p.peer?.node || "?", dstPort: p.peer?.port || "?",
        outcome: "dropped", dropReason: "interface down", proto: protoOf(frame),
        summary: `Кадр отброшен: интерфейс ${portName} в состоянии down`, length: frame.bytes, frame,
      });
      return;
    }
    const peer = p.peer!;
    const peerDev = this.nodes.get(peer.node)!;
    const peerPort = peerDev.port(peer.port);
    if (!peerPort || !peerPort.adminUp || !peerPort.operUp) {
      if (!this.checkMode) this.addCapture({
        srcNode: nodeId, srcPort: portName, dstNode: peer.node, dstPort: peer.port,
        outcome: "dropped", dropReason: "remote interface down", proto: protoOf(frame),
        summary: `Кадр отброшен: интерфейс ${peer.port} на ${peerDev.hostname} в состоянии down`,
        length: frame.bytes, frame,
      });
      return;
    }

    // захват + анимация
    const proto = protoOf(frame);
    if (!this.checkMode) {
      this.addCapture({
        srcNode: nodeId, srcPort: portName, dstNode: peer.node, dstPort: peer.port,
        outcome: "sent", proto,
        summary: summaryOf(frame),
        length: frame.bytes, frame,
      });
      const kind = animKind(frame);
      if (kind) {
        this.anims.push({
          id: this.animSeq++, linkId: link.id,
          dir: link.a.node === nodeId && link.a.port === portName ? 1 : -1,
          proto: proto, t0: this.clock, dur: Math.max(160, 60 + frame.bytes / 6), kind,
        });
      }
    }

    p.counters.tx += 1;
    // задержка: распространение + обработка получателя
    const prop = link.length * 0.000005;
    const proc = 0.4 + this.rng.next() * 1.2;
    const serial = (frame.bytes * 8) / 1e9 * 1000; // гигабит, мс
    const delay = Math.max(0.05, prop + proc + serial);
    this.schedule(delay, peer.node, () => {
      if (!peerPort.adminUp || !peerPort.operUp) return;
      if (!link.up) return;
      peerDev.handleFrame(frame, peer.port);
    });
  }

  /* ---------------- STP (центральный пересчёт) ---------------- */

  private stpHelloAt = 0;

  private isSwitchDev(d: SimDevice | undefined): boolean {
    return d?.type === "switch-l2" || d?.type === "switch-l3";
  }

  private stpHelloTick(): void {
    if (this.clock < this.stpHelloAt) return;
    this.stpHelloAt = this.clock + 2000;
    for (const dev of this.nodes.values()) {
      if (dev.type !== "switch-l2" && dev.type !== "switch-l3") continue;
      for (const p of dev.portList()) {
        if (p.stpRole !== "designated" || p.stpState !== "forwarding" || !p.operUp || !p.linkId) continue;
        const peer = p.peer!;
        if (!this.isSwitchDev(this.nodes.get(peer.node))) continue;
        const frame: Frame = {
          srcMac: p.mac, dstMac: macStp, ethType: "stp", bytes: 35,
        } as any;
        (frame as any).bpdu = {
          rootId: stpRootId(this, dev), rootCost: 0,
          bridgeId: `${dev.cfg.hostname}:${p.name}`,
        };
        this.sendFrame(dev.id, p.name, frame);
      }
    }
  }

  recomputeStp(initial = false): void {
    const switches = [...this.nodes.values()].filter((d) => d.type === "switch-l2" || d.type === "switch-l3") as SwitchL2[];
    if (!switches.length) return;

    // рёбра: switch-switch линки с operUp с обеих сторон
    const edges: { a: string; b: string; pa: Port; pb: Port; da: SwitchL2; db: SwitchL2; linkId: string }[] = [];
    for (const link of this.links.values()) {
      const da = this.nodes.get(link.a.node) as SwitchL2 | undefined;
      const db = this.nodes.get(link.b.node) as SwitchL2 | undefined;
      if (!this.isSwitchDev(da) || !this.isSwitchDev(db)) continue;
      const pa = da!.port(link.a.port)!, pb = db!.port(link.b.port)!;
      if (!pa.adminUp || !pb.adminUp || !link.up || !pa.operUp || !pb.operUp) continue;
      edges.push({ a: da!.id, b: db!.id, pa, pb, da: da!, db: db!, linkId: link.id });
    }

    // корень: минимальный (priority, mac)
    const sorted = [...switches].sort((x, y) => {
      const px = x.bridgePriority, py = y.bridgePriority;
      if (px !== py) return px - py;
      return (x.portList()[0]?.mac || x.id).localeCompare(y.portList()[0]?.mac || y.id);
    });
    const root = sorted[0];

    // Дейкстра по стоимости 4 на линк
    const cost = new Map<string, number>();
    cost.set(root.id, 0);
    const queue: [string, number][] = [[root.id, 0]];
    while (queue.length) {
      queue.sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0]));
      const [u, d] = queue.shift()!;
      if (cost.get(u)! < d) continue;
      for (const e of edges) {
        const v = e.a === u ? e.b : e.b === u ? e.a : null;
        if (!v) continue;
        const nd = d + 4;
        if (!cost.has(v) || nd < cost.get(v)!) { cost.set(v, nd); queue.push([v, nd]); }
      }
    }

    const rootCostOf = (id: string) => cost.get(id) ?? Infinity;
    const bridgeKey = (d: SwitchL2) => `${d.bridgePriority}:${d.portList()[0]?.mac || d.id}`;

    // роль каждого порта
    const assigned = new Map<string, { role: "root" | "designated" | "alternate"; peerIsSwitch: boolean }>();
    const rootPortOf = new Map<string, { port: string }>();

    for (const e of edges) {
      const aKey = [rootCostOf(e.a), bridgeKey(e.da)] as const;
      const bKey = [rootCostOf(e.b), bridgeKey(e.db)] as const;
      const designatedIsA =
        aKey[0] !== bKey[0] ? aKey[0] < bKey[0] :
        aKey[1] !== bKey[1] ? aKey[1] < bKey[1] : e.a.localeCompare(e.b) < 0;
      // root port у не-корневого узла
      const candA = { cost: rootCostOf(e.b) + 4, peerBridge: bridgeKey(e.db), peerPort: e.pb.name, port: e.pa.name };
      const candB = { cost: rootCostOf(e.a) + 4, peerBridge: bridgeKey(e.da), peerPort: e.pa.name, port: e.pb.name };
      for (const [id, cand, dev] of [[e.a, candA, e.da], [e.b, candB, e.db]] as [string, typeof candA, SwitchL2][]) {
        if (id === root.id) continue;
        const cur = rootPortOf.get(id);
        const better = !cur ||
          cand.cost < (cur as any).cost ||
          (cand.cost === (cur as any).cost && cand.peerBridge < (cur as any).peerBridge) ||
          (cand.cost === (cur as any).cost && cand.peerBridge === (cur as any).peerBridge && cand.peerPort < (cur as any).peerPort);
        if (better) rootPortOf.set(id, { ...cand } as any);
      }
      // роли для этой связи
      assigned.set(`${e.a}:${e.pa.name}`, { role: designatedIsA ? "designated" : "alternate", peerIsSwitch: true });
      assigned.set(`${e.b}:${e.pb.name}`, { role: designatedIsA ? "alternate" : "designated", peerIsSwitch: true });
    }
    for (const [id, rp] of rootPortOf.entries()) {
      if (id === root.id) continue;
      const cur = assigned.get(`${id}:${rp.port}`);
      if (cur) assigned.set(`${id}:${rp.port}`, { ...cur, role: "root" });
    }

    // применить роли ко всем портам коммутаторов
    for (const dev of switches) {
      for (const p of dev.portList()) {
        const key = `${dev.id}:${p.name}`;
        const peerDev = p.peer ? this.nodes.get(p.peer.node) : undefined;
        const peerIsSwitch = this.isSwitchDev(peerDev);
        const asg = assigned.get(key);
        let newRole: Port["stpRole"] = "disabled";
        let newState: Port["stpState"] = "disabled";
        if (!p.linkId || !p.adminUp || !p.operUp) {
          newRole = "disabled"; newState = "disabled";
        } else if (!peerIsSwitch) {
          // порт к хосту — edge, сразу forwarding
          newRole = "designated"; newState = "forwarding";
        } else {
          newRole = asg?.role || "designated";
          if (newRole === "alternate") newState = "blocking";
          else if (p.stpPortfast) newState = "forwarding";
          else if (initial || p.stpState === "disabled" || p.stpState === "blocking") newState = "listening";
          else newState = p.stpState; // сохранить текущее (listening/learning/forwarding)
        }
        const roleChanged = p.stpRole !== newRole;
        p.stpRole = newRole;
        if (p.stpState !== newState) {
          p.stpState = newState;
          this.scheduleStpTransitions(dev.id, p);
        }
        if (roleChanged && (newRole === "alternate" || newState === "blocking")) {
          dev.flushMacPort(p.name);
        }
        if (initial) {
          if (newRole === "disabled") p.stpState = "disabled";
          else if (!peerIsSwitch) p.stpState = "forwarding";
        }
      }
    }
  }

  private scheduleStpTransitions(nodeId: string, p: Port): void {
    if (p.stpState === "listening") {
      this.schedule(1500, nodeId, () => {
        if (p.stpState === "listening") { p.stpState = "learning"; this.scheduleStpTransitions(nodeId, p); this.topoDirty = true; }
      }, `stp:${nodeId}:${p.name}`);
    } else if (p.stpState === "learning") {
      this.schedule(1500, nodeId, () => {
        if (p.stpState === "learning") { p.stpState = "forwarding"; this.topoDirty = true; }
      }, `stp:${nodeId}:${p.name}`);
    } else {
      this.heap.removeKey(`stp:${nodeId}:${p.name}`);
    }
  }

  /* ---------------- топология: правки от UI ---------------- */

  addNode(id: string, type: string, label: string, position: { x: number; y: number }, os?: string): boolean {
    if (this.nodes.has(id)) return false;
    const cfg = defaultCfg(type, label);
    const dev = this.createDevice(id, type, label, cfg);
    (dev as any)._position = position;
    if (os) (dev as any)._os = os;
    this.nodes.set(id, dev);
    this.recomputeStp();
    this.topoDirty = true;
    return true;
  }

  removeNode(id: string): boolean {
    const dev = this.nodes.get(id);
    if (!dev) return false;
    // удалить линки
    for (const p of dev.portList()) if (p.linkId) this.removeLink(p.linkId);
    this.nodes.delete(id);
    this.recomputeStp();
    this.topoDirty = true;
    return true;
  }

  addLink(fromNode: string, fromPort: string, toNode: string, toPort: string): { ok: boolean; reason?: string; linkId?: string } {
    const da = this.nodes.get(fromNode), db = this.nodes.get(toNode);
    if (!da || !db) return { ok: false, reason: "Устройство не найдено" };
    if (fromNode === toNode) return { ok: false, reason: "Нельзя соединить устройство с самим собой" };
    const pa = da.port(fromPort), pb = db.port(toPort);
    if (!pa || !pb) return { ok: false, reason: "Порт не найден" };
    if (pa.linkId || pb.linkId) return { ok: false, reason: "Порт уже занят" };
    // дубликат линка между той же парой портов
    for (const l of this.links.values()) {
      const same = (l.a.node === fromNode && l.a.port === fromPort && l.b.node === toNode && l.b.port === toPort) ||
        (l.a.node === toNode && l.a.port === toPort && l.b.node === fromNode && l.b.port === fromPort);
      if (same) return { ok: false, reason: "Соединение уже существует" };
    }
    const id = `l-${this.animSeq++}-${Math.floor(this.rng.next() * 1e6)}`;
    const link = this.buildLink({ id, from: `${fromNode}:${fromPort}`, to: `${toNode}:${toPort}`, type: "copper", length: 5 });
    if (!link) return { ok: false, reason: "Ошибка создания соединения" };
    // обнаружение петли L2
    const loop = this.hasL2Loop();
    if (loop) this.log("warning", "Обнаружена петля канального уровня — избыточный порт будет заблокирован протоколом STP");
    da.recalcOper(); db.recalcOper();
    this.recomputeStp();
    this.topoDirty = true;
    return { ok: true, linkId: id };
  }

  removeLink(linkId: string): boolean {
    const link = this.links.get(linkId);
    if (!link) return false;
    const da = this.nodes.get(link.a.node), db = this.nodes.get(link.b.node);
    const pa = da?.port(link.a.port), pb = db?.port(link.b.port);
    if (pa) { pa.linkId = undefined; pa.peer = undefined; da!.recalcOper(); }
    if (pb) { pb.linkId = undefined; pb.peer = undefined; db!.recalcOper(); }
    this.links.delete(linkId);
    this.recomputeStp();
    this.topoDirty = true;
    return true;
  }

  private hasL2Loop(): boolean {
    const adj = new Map<string, string[]>();
    for (const l of this.links.values()) {
      if (!l.up) continue;
      if (!adj.has(l.a.node)) adj.set(l.a.node, []);
      if (!adj.has(l.b.node)) adj.set(l.b.node, []);
      adj.get(l.a.node)!.push(l.b.node);
      adj.get(l.b.node)!.push(l.a.node);
    }
    const seen = new Set<string>();
    const stack: [string, string | null][] = [];
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      stack.push([start, null]);
      while (stack.length) {
        const [u, parent] = stack.pop()!;
        if (seen.has(u)) return true;
        seen.add(u);
        for (const v of adj.get(u) || []) if (v !== parent) stack.push([v, u]);
      }
    }
    return false;
  }

  /* ---------------- представления для UI ---------------- */

  topoView(): { nodes: TopoNodeView[]; links: TopoLinkView[] } {
    const nodes: TopoNodeView[] = [];
    for (const [id, dev] of this.nodes.entries()) {
      const isHost = dev instanceof Host;
      const svc = dev.type === "server" ? (dev as Host).svcRunning : undefined;
      const ospfP = (dev as any).ospf as { active: boolean; pid: number; routerId: string; neighbors: Map<string, unknown>; passive: Set<string> } | undefined;
      nodes.push({
        id, type: dev.type, label: dev.label, hostname: dev.cfg.hostname,
        os: dev.type === "router" ? "cisco-ios-15" : dev.type === "switch-l2" ? "cisco-ios-15" : dev.type === "switch-l3" ? "cisco-ios-15" : "linux",
        position: (dev as any)._position || { x: 100, y: 100 },
        ports: dev.portList().map((p) => dev.portView(p.name)),
        configDirty: JSON.stringify(dev.cfg) !== JSON.stringify(dev.startupCfg),
        services: svc ? ["sshd", "nginx", "named", "dhcpd"].filter((u) => svc.has(u)) : undefined,
        hasLease: isHost ? (dev as Host).hasDhcpLease : undefined,
        ipRouting: dev.type === "switch-l3" ? !!dev.cfg.ipRouting : undefined,
        ospf: ospfP?.active ? { pid: ospfP.pid, routerId: ospfP.routerId, neighbors: ospfP.neighbors.size, passive: ospfP.passive.size } : undefined,
      });
    }
    const links: TopoLinkView[] = [];
    for (const l of this.links.values()) {
      const da = this.nodes.get(l.a.node)!, db = this.nodes.get(l.b.node)!;
      const pa = da.port(l.a.port)!, pb = db.port(l.b.port)!;
      links.push({
        id: l.id, fromNode: l.a.node, fromPort: l.a.port, toNode: l.b.node, toPort: l.b.port,
        up: l.up && pa.adminUp && pb.adminUp && pa.operUp && pb.operUp,
        aOper: pa.operUp, bOper: pb.operUp,
        type: l.type || "copper", length: l.length ?? 5,
      });
    }
    return { nodes, links };
  }

  /** поиск устройства, владеющего IP на каком-либо интерфейсе */
  private nodeByIp(ip: string): SimDevice | undefined {
    for (const dev of this.nodes.values()) {
      for (const p of dev.portList()) if ((p as any).ip === ip) return dev;
    }
    return undefined;
  }

  /** L3-путь от узла к IP: hops по таблицам маршрутизации (детерминированный обход) */
  findPath(fromId: string, dstIp: string): {
    hops: { node: string; hostname: string; type: string; iface?: string; via?: string }[];
    complete: boolean;
    reason?: string;
  } {
    const hops: { node: string; hostname: string; type: string; iface?: string; via?: string }[] = [];
    const target = this.nodeByIp(dstIp);
    if (!target) return { hops, complete: false, reason: `Устройство с адресом ${dstIp} не найдено` };
    const visited = new Set<string>([fromId]);
    let cur = fromId;
    for (let step = 0; step < 14; step++) {
      const dev = this.nodes.get(cur);
      if (!dev) return { hops, complete: false, reason: "Устройство не найдено" };
      hops.push({ node: dev.id, hostname: dev.hostname, type: dev.type });
      if (cur === target.id) return { hops, complete: true };

      let next: string | undefined;
      let iface: string | undefined;
      let via: string | undefined;

      if (dev instanceof Host) {
        const p = dev.mainPort;
        const gw = p ? (p as any).gateway : undefined;
        const ip = p ? (p as any).ip : undefined;
        const pref = p ? (p as any).prefix : undefined;
        if (!ip || !pref) return { hops, complete: false, reason: `${dev.hostname}: нет IP-адреса` };
        const hop = inSubnet(dstIp, ip, pref) ? dstIp : gw;
        if (!hop) return { hops, complete: false, reason: `${dev.hostname}: нет маршрута (нет шлюза)` };
        const target2 = this.nodeByIp(hop);
        if (!target2) return { hops, complete: false, reason: `шлюз ${hop} недостижим` };
        next = target2.id; via = hop;
      } else if (dev instanceof Router || (dev instanceof SwitchL3 && dev.cfg.ipRouting)) {
        const r = (dev as Router).lookup(dstIp);
        if (!r) return { hops, complete: false, reason: `${dev.hostname}: нет маршрута к ${dstIp}` };
        iface = r.iface;
        if (r.type === "C" || r.type === "L") {
          // цель в этой сети: ищем порт-пир
          const p = dev.port(r.iface!);
          const peerDev = p?.peer ? this.nodes.get(p.peer.node) : undefined;
          const peerDevByIp = this.nodeByIp(dstIp);
          if (peerDev && peerDev === peerDevByIp) next = peerDev.id;
          else if (peerDevByIp) { next = peerDevByIp.id; via = dstIp; }
          else return { hops, complete: false, reason: `${dev.hostname}: сеть ${r.net}/${r.prefix} подключена, но цель не отвечает` };
        } else {
          const targetDev = this.nodeByIp(r.nextHop!);
          if (!targetDev) return { hops, complete: false, reason: `${dev.hostname}: next-hop ${r.nextHop} недостижим` };
          next = targetDev.id; via = r.nextHop;
        }
      } else if (dev instanceof SwitchL2) {
        // L2-коммутатор: следуем по своим портам в сторону цели (первый переход по линку)
        const peers = dev.portList().filter((p) => p.peer && p.operUp && p.stpState === "forwarding");
        let found = false;
        for (const p of peers) {
          const peerDev = this.nodes.get(p.peer!.node)!;
          if (visited.has(peerDev.id)) continue;
          if (peerDev instanceof Host) {
            const pIp = peerDev.portList().some((pp) => (pp as any).ip === dstIp);
            if (pIp) { next = peerDev.id; iface = p.name; found = true; break; }
          }
        }
        if (!found) {
          // просто передаём обход дальше по первому непосещённому peers
          for (const p of peers) {
            const peerDev = this.nodes.get(p.peer!.node)!;
            if (!visited.has(peerDev.id)) { next = peerDev.id; iface = p.name; break; }
          }
        }
        if (!next) return { hops, complete: false, reason: `${dev.hostname}: L2-сегмент без пути к цели` };
      }

      if (!next) return { hops, complete: false, reason: "Путь не найден" };
      const last = hops[hops.length - 1];
      last.iface = iface;
      last.via = via;
      visited.add(next);
      cur = next;
    }
    return { hops, complete: false, reason: "Превышен лимит переходов (петля?)" };
  }

  /** сводный текст running-config всех устройств (для экспорта) */
  exportConfigs(): string {
    const parts: string[] = [];
    for (const dev of this.nodes.values()) {
      const isCisco = dev.type === "router" || dev.type === "switch-l2" || dev.type === "switch-l3";
      if (isCisco) {
        const lines = dev.cliExec("show running-config");
        parts.push(`! ===== ${dev.cfg.hostname} (${dev.type}, cisco-ios-15) =====\n${lines.join("\n")}`);
      } else {
        const ipCfg = dev.portList().map((p) => {
          const ip = (p as any).ip, pref = (p as any).prefix, gw = (p as any).gateway;
          return ip ? `${p.name}: ${ip}/${pref ?? 24}${gw ? ` gw ${gw}` : ""}` : null;
        }).filter(Boolean).join("\n  ");
        const dns = (dev.cfg.dnsServers || []).join(", ");
        const svc = dev.type === "server" ? [...((dev as Host).svcRunning || [])].join(", ") : "";
        parts.push(`# ===== ${dev.cfg.hostname} (${dev.type}, linux) =====\nhostname ${dev.cfg.hostname}\n  ${ipCfg || "(нет адресов)"}\n  dns: ${dns || "—"}${svc ? `\n  services: ${svc}` : ""}`);
      }
    }
    return parts.join("\n\n");
  }

  log(severity: LogRecord["severity"], text: string, node?: string): void {
    const r = { t: this.clock, node, severity, text };
    if (!this.checkMode) {
      this.logs.push(r);
      if (this.logs.length > this.maxLogs) this.logs.shift();
    }
  }

  private addCapture(r: Omit<CaptureRecord, "n" | "t">): void {
    this.capture.push({ ...r, n: capSeq++, t: this.clock });
    if (this.capture.length > this.maxCapture) this.capture.splice(0, this.capture.length - this.maxCapture);
  }

  /* ---------------- проверка миссий ---------------- */

  runCheck(c: MissionCheck): { pass: boolean; detail: string } {
    switch (c.type) {
      case "ping": {
        if (!c.from || !c.to) return { pass: false, detail: "Некорректная проверка" };
        const dev = this.nodes.get(c.from);
        if (!dev) return { pass: false, detail: `Устройство ${c.from} не найдено` };
        const res = this.simPing(c.from, c.to, 2);
        const received = res.received;
        const pass = c.expect === "fail" ? received === 0 : res.sent > 0 && received === res.sent;
        const base = `ping ${c.to} с ${dev.hostname}: ${received}/${res.sent} ответов`;
        return { pass, detail: c.expect === "fail" ? `${base} (ожидалась недоступность)` : base };
      }
      case "dhcp-lease": {
        const dev = this.nodes.get(c.node!);
        if (!dev || !(dev instanceof Host)) return { pass: false, detail: "Устройство не найдено или не хост" };
        const p = dev.mainPort;
        const ip = p ? (p as any).ip : undefined;
        const pass = !!ip && dev.hasDhcpLease;
        const sub = pass && c.subnet ? (inSubnet(ip!, c.subnet, c.prefix ?? 24) ? "" : ` (вне сети ${c.subnet}/${c.prefix ?? 24})`) : "";
        return { pass: pass && !sub, detail: `${dev.hostname}: ${ip ? `адрес ${ip}/${(p as any).prefix}${dev.hasDhcpLease ? " по DHCP" : " (статический)"}` : "адреса нет"}${sub}` };
      }
      case "dns-resolves": {
        const dev = this.nodes.get(c.node!);
        if (!dev || !(dev instanceof Host)) return { pass: false, detail: "Устройство не найдено или не хост" };
        const res = this.simDns(dev, c.name);
        if (!res.answer) return { pass: false, detail: `${dev.hostname}: ${c.name} не resolves (${res.err || "нет ответа"})` };
        const pass = !c.expect || res.answer === c.expect;
        return { pass, detail: `${dev.hostname}: ${c.name} → ${res.answer}${c.expect && res.answer !== c.expect ? ` (ожидался ${c.expect})` : ""}` };
      }
      case "http-ok": {
        const dev = this.nodes.get(c.from!);
        if (!dev || !(dev instanceof Host)) return { pass: false, detail: "Устройство не найдено или не хост" };
        const res = this.simHttp(dev, c.host, c.path || "/");
        return { pass: res.status === 200, detail: `${dev.hostname}: curl ${c.host}${c.path || "/"} → ${res.status ? `HTTP ${res.status}` : res.err || "нет ответа"}` };
      }
      case "service-state": {
        const dev = this.nodes.get(c.node!);
        if (!dev || dev.type !== "server") return { pass: false, detail: "Сервер не найден" };
        const running = (dev as any).svcRunning?.has(c.service) ?? false;
        const pass = c.state === "running" ? running : !running;
        return { pass, detail: `${dev.hostname}: ${c.service} ${running ? "running" : "stopped"} (ожидалось ${c.state})` };
      }
      case "acl-present": {
        const dev = this.nodes.get(c.node!);
        if (!dev || dev.type !== "router") return { pass: false, detail: "Роутер не найден" };
        const r = dev as Router;
        const rules = r.acls.get(c.num);
        if (!rules?.length) return { pass: false, detail: `${dev.hostname}: ACL ${c.num} не существует` };
        let pass = true;
        let why = `ACL ${c.num} существует (${rules.length} правил)`;
        if (c.iface) {
          const ic = dev.cfg.interfaces.find((x: any) => x.name === c.iface);
          const applied = c.dir === "out" ? ic?.aclOut : ic?.aclIn;
          if (applied !== c.num) { pass = false; why = `ACL ${c.num} не применён к ${c.iface} ${c.dir || "in"} (сейчас: ${applied ?? "—"})`; }
        }
        if (pass && c.action) {
          pass = rules.some((x) => x.action === c.action);
          if (!pass) why = `в ACL ${c.num} нет правила ${c.action}`;
        }
        return { pass, detail: `${dev.hostname}: ${why}` };
      }
      case "nat-translation": {
        const dev = this.nodes.get(c.node!);
        if (!dev || dev.type !== "router") return { pass: false, detail: "Роутер не найден" };
        const r = dev as Router;
        if (c.insideIp) {
          const hit = [...r.natTable.values()].find((e) => e.insideIp === c.insideIp) || r.natStatic.find((s) => s.local === c.insideIp);
          return { pass: !!hit, detail: hit ? `${dev.hostname}: трансляция для ${c.insideIp} есть` : `${dev.hostname}: трансляций NAT для ${c.insideIp} нет` };
        }
        return { pass: r.natTable.size > 0 || r.natStatic.length > 0, detail: `${dev.hostname}: активных трансляций ${r.natTable.size}, статических ${r.natStatic.length}` };
      }
      default: break;
      case "iface-up": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        if (c.iface) {
          const p = dev.port(c.iface);
          const pass = !!p && p.adminUp && p.operUp;
          return { pass, detail: `${dev.hostname}:${c.iface} — ${pass ? "up" : "down"}` };
        }
        const any = dev.portList().some((p) => p.adminUp && p.operUp);
        return { pass: any, detail: `${dev.hostname}: есть активный интерфейс: ${any}` };
      }
      case "ip-in-subnet": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const found = dev.portList().some((p) => {
          const ip = (p as any).ip;
          if (!ip || c.subnet == null || c.prefix == null) return false;
          const m = (0xffffffff << (32 - c.prefix)) >>> 0;
          const toN = (s: string) => s.split(".").reduce((a, o) => (a << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
          return ((toN(ip) & m) >>> 0) === ((toN(c.subnet) & m) >>> 0);
        });
        return { pass: found, detail: found ? `Адрес ${dev.hostname} в сети ${c.subnet}/${c.prefix}` : `На ${dev.hostname} нет адреса в сети ${c.subnet}/${c.prefix}` };
      }
      case "route-exists": {
        const dev = this.nodes.get(c.node!);
        if (!dev || dev.type !== "router") return { pass: false, detail: "Роутер не найден" };
        const r = (dev as Router).lookup(c.dest!);
        const pass = !!r && (!c.nextHop || r.nextHop === c.nextHop);
        return { pass, detail: pass ? `Маршрут к ${c.dest} найден на ${dev.hostname}` : `Маршрут к ${c.dest} не найден на ${dev.hostname}` };
      }
      case "vlan-access": {
        const dev = this.nodes.get(c.node!) as SwitchL2;
        if (!dev || (dev.type !== "switch-l2" && dev.type !== "switch-l3")) return { pass: false, detail: "Коммутатор не найден" };
        const p = dev.port(c.iface!);
        const pass = !!p && p.mode === "access" && p.vlan === c.vlan;
        return { pass, detail: `${dev.hostname}:${c.iface} — ${p?.mode || "-"} VLAN ${p?.vlan ?? "-"}` };
      }
      case "vlan-trunk-allows": {
        const dev = this.nodes.get(c.node!) as SwitchL2;
        if (!dev || (dev.type !== "switch-l2" && dev.type !== "switch-l3")) return { pass: false, detail: "Коммутатор не найден" };
        const p = dev.port(c.iface!);
        const allowed = p?.trunkAllowed;
        const pass = !!p && p.mode === "trunk" && (allowed === "all" || (c.vlans || []).every((v) => (allowed as Set<number>).has(v)));
        return { pass, detail: `${dev.hostname}:${c.iface} — trunk${pass ? ", VLANs разрешены" : ", VLANs не настроены"}` };
      }
      case "ospf-neighbor-count": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const o = (dev as any).ospf as { active: boolean; neighbors: Map<string, { state: string }> } | undefined;
        if (!o?.active) return { pass: false, detail: `${dev.hostname}: OSPF-процесс не запущен` };
        const full = [...o.neighbors.values()].filter((n) => n.state === "full").length;
        return { pass: full >= c.min, detail: `${dev.hostname}: соседей FULL ${full} из требуемых ${c.min}` };
      }
      case "ip-routing-enabled": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const pass = dev.type === "switch-l3" && !!dev.cfg.ipRouting;
        return { pass, detail: `${dev.hostname}: ip routing ${pass ? "включена" : "выключена"}` };
      }
    }
    return { pass: false, detail: "Неизвестный тип проверки" };
  }

  /** синхронный DNS-запрос через fast-forward (для автопроверки) */
  simDns(dev: Host, name: string): { answer?: string; err?: string } {
    this.checkMode = true;
    let done = false;
    let result: { answer?: string; err?: string } = {};
    try {
      dev.resolveDns(name, (ip, err) => {
        result = ip ? { answer: ip } : { err };
        done = true;
      });
      this.fastForward(8000, () => done);
    } finally {
      this.checkMode = false;
    }
    return result;
  }

  /** синхронный HTTP-запрос через fast-forward (для автопроверки) */
  simHttp(dev: Host, host: string, path: string): { status?: number; err?: string } {
    this.checkMode = true;
    let done = false;
    let result: { status?: number; err?: string } = {};
    try {
      dev.resolveDns(host, (ip, err) => {
        if (!ip) { result = { err: err || "dns" }; done = true; return; }
        const nh = (dev as any).nextHopFor?.(ip);
        if (!nh?.ok) { result = { err: "no route" }; done = true; return; }
        // тонкий HTTP-клиент: используем tcp-поля устройства
        const tcp = {
          dstIp: ip, dstPort: 80, host, path,
          srcPort: 49000 + (Math.floor(this.clock) % 1000),
          state: "syn-sent" as const,
          startedAt: this.clock,
          printed: false,
          out: () => {},
          onDone: undefined,
        } as any;
        const saveTcp = (dev as any).tcp;
        (dev as any).tcp = tcp;
        const saveBuf = this.outBuf;
        this.outBuf = [];
        (dev as any).sendTcp({ srcPort: tcp.srcPort, dstPort: 80, flags: ["syn"], seq: 1000, ackNum: 0 }, ip);
        // перехват ответа: полагаемся на tcp.printed + сохранённый http
        this.fastForward(10000, () => tcp.printed || !!(dev as any).tcp === false);
        const wasPrinted = tcp.printed;
        const gotRst = (dev as any).tcp === null;
        this.outBuf = saveBuf;
        (dev as any).tcp = saveTcp;
        result = wasPrinted ? { status: 200 } : gotRst ? { err: "connection refused" } : { err: "timeout" };
        done = true;
      });
      this.fastForward(12000, () => done);
    } finally {
      this.checkMode = false;
    }
    return result;
  }

  /** синхронный ping через fast-forward (для автопроверки) */
  simPing(fromId: string, dst: string, count: number): { sent: number; received: number } {
    const dev = this.nodes.get(fromId);
    if (!dev) return { sent: 0, received: 0 };
    this.checkMode = true;
    let done = false;
    const noop = () => {};
    try {
      if (dev instanceof Host) {
        dev.pingStart(dst, count, noop, 200, () => { done = true; });
      } else if (dev instanceof Router || dev instanceof SwitchL3) {
        dev.pingStart(dst, count, noop, 200, () => { done = true; });
      } else {
        this.checkMode = false;
        return { sent: 0, received: 0 };
      }
      this.fastForward(30000, () => done);
    } finally {
      this.checkMode = false;
    }
    const ls = (dev as any).lastPingStats as { sent: number; received: number } | undefined;
    if (ls) return ls;
    return { sent: count, received: 0 };
  }

  runMissions(): { id: string; title: string; allPass: boolean; checks: { desc: string; pass: boolean; detail: string }[] }[] {
    const out: { id: string; title: string; allPass: boolean; checks: { desc: string; pass: boolean; detail: string }[] }[] = [];
    for (const m of this.doc.missions || []) {
      const checks = m.checks.map((c) => {
        const r = this.runCheck(c);
        return { desc: c.desc, pass: r.pass, detail: r.detail };
      });
      out.push({ id: m.id, title: m.title, allPass: checks.every((x) => x.pass), checks });
    }
    return out;
  }

  /* ---------------- генератор неисправностей ---------------- */

  /** каталог поломок: применяется к текущей топологии, детерминированно по seed */
  injectFaults(count = 1): { applied: string[] } {
    const applied: string[] = [];
    const catalog: (() => boolean)[] = [
      // неверный шлюз у хоста
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof Host)) continue;
          const p = dev.mainPort;
          const gw = p ? (p as any).gateway : undefined;
          const ip = p ? (p as any).ip : undefined;
          if (p && gw && ip) {
            const wrong = ip.split(".").slice(0, 3).join(".") + ".254";
            if (wrong !== gw) {
              (p as any).gateway = wrong;
              upsertIfaceCfgOf(dev, p.name, { gateway: wrong });
              applied.push(`шлюз ${dev.hostname} → ${wrong} (несуществующий адрес)`);
              return true;
            }
          }
        }
        return false;
      },
      // административное выключение интерфейса роутера
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof Router)) continue;
          for (const p of dev.portList()) {
            if (p.adminUp && p.operUp && (p as any).ip) {
              dev.setAdminUp(p.name, false);
              upsertIfaceCfgOf(dev, p.name, { up: false });
              applied.push(`интерфейс ${dev.hostname}:${p.name} выключен (shutdown)`);
              return true;
            }
          }
        }
        return false;
      },
      // удалён статический маршрут
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof Router)) continue;
          const st = (dev.routes || []).find((r) => r.type === "S");
          if (st) {
            dev.routes = dev.routes.filter((r) => r !== st);
            dev.cfg.routes = (dev.cfg.routes || []).filter((r: any) => !(r.dest === st.net));
            applied.push(`на ${dev.hostname} удалён маршрут к ${st.net}/${st.prefix}`);
            return true;
          }
        }
        return false;
      },
      // остановлена служба на сервере
      () => {
        for (const dev of this.nodes.values()) {
          if (dev.type !== "server") continue;
          const svc = (dev as Host).svcRunning;
          const units = [...svc];
          if (units.length) {
            const u = units[Math.floor(this.rng.next() * units.length)];
            svc.delete(u);
            const s = (dev.cfg.services || {}) as any;
            if (s[u]) s[u].running = false;
            applied.push(`на ${dev.hostname} остановлена служба ${u}`);
            return true;
          }
        }
        return false;
      },
      // неверный access VLAN на порту коммутатора
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof SwitchL2)) continue;
          for (const p of dev.portList()) {
            if (p.mode === "access" && p.vlan === 1 && p.operUp) {
              const vlans = dev.cfg.vlans || [];
              const other = vlans.find((v) => v.id !== 1);
              if (other) {
                p.vlan = other.id;
                upsertIfaceCfgOf(dev, p.name, { vlan: other.id });
                applied.push(`порт ${dev.hostname}:${p.name} перенесён в VLAN ${other.id} (${other.name})`);
                return true;
              }
            }
          }
        }
        return false;
      },
      // ACL запрещает весь трафик на интерфейсе роутера
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof Router)) continue;
          for (const p of dev.portList()) {
            if (p.adminUp && p.operUp && (p as any).ip && !dev.aclForIface(p, "in")) {
              dev.cfg.acls = dev.cfg.acls || {};
              dev.cfg.acls["199"] = [{ action: "deny", proto: "ip", src: "0.0.0.0", srcWc: "255.255.255.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }];
              const ic = dev.cfg.interfaces.find((x: any) => x.name === p.name);
              if (!ic) continue;
              ic.aclIn = 199;
              dev.syncNatAcl();
              applied.push(`на ${dev.hostname}:${p.name} применён запрещающий ACL 199`);
              return true;
            }
          }
        }
        return false;
      },
      // DHCP-пул роутера очищен от default-router
      () => {
        for (const dev of this.nodes.values()) {
          if (!(dev instanceof Router)) continue;
          const pool = (dev.cfg.dhcpPools || [])[0];
          if (pool?.defaultRouter) {
            pool.defaultRouter = undefined;
            applied.push(`в пуле DHCP ${dev.hostname}:${pool.id} удалён default-router`);
            return true;
          }
        }
        return false;
      },
      // удалён network-стейтмент OSPF
      () => {
        for (const dev of this.nodes.values()) {
          const o = (dev as any).ospf as { active: boolean; networks: { net: string; wildcardPrefix: number; area: number }[]; removeNetwork(n: string, p: number): boolean } | undefined;
          if (!o?.active) continue;
          const net = o.networks[0];
          if (net && o.removeNetwork(net.net, net.wildcardPrefix)) {
            (dev as Router).syncOspfCfg();
            (dev as any).recomputeConnected?.();
            applied.push(`на ${dev.hostname} из OSPF удалён network ${net.net}/${net.wildcardPrefix}`);
            return true;
          }
        }
        return false;
      },
    ];
    for (let i = 0; i < count; i++) {
      const tries = catalog.length;
      let done = false;
      for (let t = 0; t < tries && !done; t++) {
        const fn = catalog[Math.floor(this.rng.next() * catalog.length)];
        done = fn();
      }
      if (!done) break;
    }
    if (applied.length) {
      this.log("warning", `В сеть внесено неисправностей: ${applied.length}. Диагностируйте и устраните их.`);
      for (const a of applied) this.log("info", `Неисправность: ${a}`);
      this.topoDirty = true;
    } else {
      this.log("info", "Подходящих узлов для внесения неисправностей не найдено");
    }
    return { applied };
  }

  /* ---------------- экспорт текущего состояния ---------------- */

  exportDoc(): LabDoc {
    const nodes = [];
    for (const [id, dev] of this.nodes.entries()) {
      nodes.push({
        id, type: dev.type, label: dev.label,
        position: (dev as any)._position || { x: 100, y: 100 },
        config: deepClone(dev.cfg),
      });
    }
    const links = [...this.links.values()].map((l) => ({
      id: l.id, from: `${l.a.node}:${l.a.port}`, to: `${l.b.node}:${l.b.port}`,
      type: l.type || "copper", length: l.length,
    }));
    return {
      ...this.doc,
      nodes: nodes as any,
      links,
    };
  }
}

/* ---------------- helpers ---------------- */

function upsertIfaceCfgOf(dev: SimDevice, name: string, patch: any): void {
  dev.cfg.interfaces = dev.cfg.interfaces || [];
  let ic = dev.cfg.interfaces.find((x: any) => x.name === name);
  if (!ic) { ic = { name }; dev.cfg.interfaces.push(ic); }
  Object.assign(ic, patch);
  for (const k of Object.keys(ic)) if ((ic as any)[k] === undefined) delete (ic as any)[k];
}

function protoOf(f: Frame): string {
  if (f.ethType === "arp") return "ARP";
  if (f.ethType === "stp") return "STP";
  const ip = f.ip!;
  if (ip.proto === "udp") {
    if (ip.udp?.dhcp) {
      const op = ip.udp.dhcp.op;
      return `DHCP ${op.charAt(0).toUpperCase()}${op.slice(1)}`;
    }
    if (ip.udp?.dns) return ip.udp.dns.op === "query" ? "DNS Query" : "DNS Response";
    return "UDP";
  }
  if (ip.proto === "tcp") return ip.tcp?.http ? "HTTP" : "TCP";
  const icmp = ip.icmp;
  if (icmp?.type === "echo") return "ICMP Echo";
  if (icmp?.type === "echo-reply") return "ICMP Reply";
  if (icmp?.type === "unreachable") return "ICMP Unreachable";
  if (icmp?.type === "time-exceeded") return "ICMP TimeExceeded";
  return "IPv4";
}

function animKind(f: Frame): string | null {
  if (f.ethType === "arp") return "arp";
  if (f.ethType === "stp") return null;
  const ip = f.ip!;
  if (ip.proto === "udp") {
    if (ip.udp?.dhcp) return "dhcp";
    if (ip.udp?.dns) return "dns";
    return null;
  }
  if (ip.proto === "tcp") return ip.tcp?.http ? "http" : "tcp";
  const t = ip.icmp?.type;
  if (t === "echo") return "icmp-echo";
  if (t === "echo-reply") return "icmp-reply";
  if (t === "unreachable" || t === "time-exceeded") return "icmp-err";
  return null;
}

function summaryOf(f: Frame): string {
  if (f.ethType === "arp") {
    const a = f.arp!;
    return a.op === "request"
      ? `Who has ${a.targetIp}? Tell ${a.senderIp}`
      : `${a.senderIp} is at ${a.senderMac}`;
  }
  if (f.ethType === "stp") return `STP BPDU`;
  const ip = f.ip!;
  const vlan = f.vlan ? `, VLAN ${f.vlan}` : "";
  if (ip.proto === "udp") {
    if (ip.udp?.dhcp) {
      const d = ip.udp.dhcp;
      const op = d.op.toUpperCase();
      if (d.op === "discover" || d.op === "request") return `${op} от ${d.clientMac || ip.srcIp}${d.requestedIp ? `, хочет ${d.requestedIp}` : ""}${vlan}`;
      return `${op} ${d.yiaddr || ""} от сервера ${d.serverId || ""}${vlan}`;
    }
    if (ip.udp?.dns) {
      const d = ip.udp.dns;
      return d.op === "query" ? `DNS: ${d.name}? A → ${ip.dstIp}${vlan}` : `DNS: ${d.name} = ${d.answer || "NXDOMAIN"}${vlan}`;
    }
    return `UDP ${ip.srcIp}:${ip.udp?.srcPort} → ${ip.dstIp}:${ip.udp?.dstPort}${vlan}`;
  }
  if (ip.proto === "tcp") {
    const t = ip.tcp!;
    const fl = t.flags.join("+").toUpperCase();
    if (t.http?.kind === "request") return `HTTP GET ${t.http.host}${t.http.path} (${ip.srcIp} → ${ip.dstIp})${vlan}`;
    if (t.http?.kind === "response") return `HTTP ${t.http.status} ${t.http.reason || ""} (${ip.srcIp} → ${ip.dstIp})${vlan}`;
    return `TCP ${fl} ${ip.srcIp}:${t.srcPort} → ${ip.dstIp}:${t.dstPort}${vlan}`;
  }
  const t = ip.icmp?.type;
  if (t === "echo") return `Echo request ${ip.srcIp} → ${ip.dstIp}${vlan}`;
  if (t === "echo-reply") return `Echo reply ${ip.srcIp} → ${ip.dstIp}${vlan}`;
  if (t === "unreachable") return `Destination ${ip.icmp!.code === "host" ? "host" : "net"} unreachable (${ip.srcIp} → ${ip.dstIp})${vlan}`;
  if (t === "time-exceeded") return `Time to live exceeded (${ip.srcIp} → ${ip.dstIp})${vlan}`;
  return `IPv4 ${ip.srcIp} → ${ip.dstIp}${vlan}`;
}

function stpRootId(_e: Engine, dev: SimDevice): string {
  return `${dev.cfg.hostname}`;
}

export function defaultCfg(type: string, hostname: string): any {
  if (type === "router") {
    return {
      hostname: hostname.replace(/\s+/g, "-"),
      interfaces: [
        { name: "Gi0/0" }, { name: "Gi0/1" }, { name: "Gi0/2" }, { name: "Gi0/3" },
      ],
      routes: [],
    };
  }
  if (type === "switch-l2" || type === "switch-l3") {
    return {
      hostname: hostname.replace(/\s+/g, "-"),
      vlans: [{ id: 1, name: "default" }],
      interfaces: [],
      ...(type === "switch-l3" ? { ipRouting: false } : {}),
    };
  }
  return {
    hostname: hostname.replace(/\s+/g, "-"),
    interfaces: [{ name: "eth0", up: true }],
  };
}
