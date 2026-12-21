/* SA Labs — дискретно-событийное ядро (DES).
   Виртуальное время, очередь событий (min-heap), Ethernet/ARP/IPv4/ICMP,
   VLAN 802.1Q, STP, детерминированность через seed. */
import {
  AnimPkt, CaptureRecord, EventHeap, Frame, LabDoc, LabLink, LogRecord, NodeFx,
  macBroadcast, macStp, macLldp, MissionCheck, NodeCfg, Rng, TopoLinkView, TopoNodeView, deepClone, inSubnet,
  GuestCfg, guestNodeId, tapPortName, defaultOsOf,
} from "./core";
import { DeviceCtx, Port, SimDevice, mkPort } from "./devices/base";
import { Host } from "./devices/host";
import { Router } from "./devices/router";
import { Mikrotik } from "./devices/mikrotik";
import { SwitchL2 } from "./devices/switch";
import { SwitchL3 } from "./devices/switch3";
import { Firewall } from "./devices/firewall";
import { Proxmox } from "./devices/proxmox";
import { Pdu } from "./devices/pdu";
import { Ups } from "./devices/ups";
import { Printer } from "./devices/printer";
import { Camera } from "./devices/camera";
import { AccessPoint } from "./devices/ap";
import { Cloud } from "./devices/cloud";
import { cableById, checkCableConnect, lengthFromCanvas, specOf, ethPortsOf, cpuById, gpuById, ramById, diskById } from "./hardware";

interface SimLink extends LabLink {
  a: { node: string; port: string };
  b: { node: string; port: string };
  up: boolean;
  length: number;
  cable: string;          // CableId
  speedMbps: number;      // согласованная скорость
  hidden?: boolean;
}

interface LocalEvent { fn: () => void; key?: string; node: string }

export interface EngineOut {
  out: { nodeId: string; text: string; nl: boolean }[];
  anims: AnimPkt[];
  nodeFx: NodeFx[];
  captures: CaptureRecord[];
  logs: LogRecord[];
  topoDirty: boolean;
  clear?: string;      // nodeId, для которого очистить терминал
  clock: number;
}

let capSeq = 1;

/** устройства, говорящие LLDP (сервисные и сетевые; конечные ПК/телефоны — без lldpd) */
const LLDP_CAPABLE = new Set(["switch-l2", "switch-l3", "router", "mikrotik", "firewall", "proxmox", "cloud", "ap", "server", "nas", "pi"]);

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
  nodeFx: NodeFx[] = [];
  nodeFxSeq = 1;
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
    this.nodeFx = [];
    this.linkBuckets.clear();
    this.lastStatsAt = -1;
    this.links.clear();
    capSeq = 1;
    for (const n of doc.nodes) {
      const dev = this.createDevice(n.id, n.type, n.label || n.config.hostname, deepClone(n.config));
      (dev as any)._position = { ...n.position };
      if (n.os) (dev as any)._osPreset = n.os;
      this.nodes.set(n.id, dev);
    }
    for (const l of doc.links || []) this.buildLink(l);
    // гости Proxmox — материализация ВМ/CT как отдельных узлов
    for (const [id, dev] of [...this.nodes.entries()]) {
      if (dev.type === "proxmox") {
        for (const g of (dev.cfg.guests || []) as GuestCfg[]) this.materializeGuest(id, g);
      }
    }
    // Wi-Fi ассоциации точек доступа — восстановление скрытых air-линков
    for (const [id, dev] of [...this.nodes.entries()]) {
      if (dev instanceof AccessPoint) {
        for (const c of [...dev.wlan.clients]) {
          if (!this.nodes.has(c.clientId)) { dev.releaseVi(c.clientId); continue; }
          this.wifiMaterializeLink(id, c.clientId, c.vi);
        }
      }
    }
    // MAC, ОС и operUp
    for (const dev of this.nodes.values()) {
      for (const p of dev.portList()) {
        if (!p.mac) p.mac = this.genMac();
      }
      if (dev instanceof Host) void dev.os;   // инициализировать cfg.os (дистрибутив по умолчанию)
      dev.recalcOper();
    }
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
      type === "mikrotik" ? new Mikrotik(id, type as any, label, cfg) :
      type === "firewall" ? new Firewall(id, type as any, label, cfg) :
      type === "proxmox" ? new Proxmox(id, type as any, label, cfg) :
      type === "switch-l3" ? new SwitchL3(id, type as any, label, cfg) :
      type === "switch-l2" ? new SwitchL2(id, type as any, label, cfg) :
      type === "pdu" ? new Pdu(id, type as any, label, cfg) :
      type === "printer" ? new Printer(id, type as any, label, cfg) :
      type === "camera" ? new Camera(id, type as any, label, cfg) :
      type === "ups" ? new Ups(id, type as any, label, cfg) :
      type === "ap" ? new AccessPoint(id, type as any, label, cfg) :
      type === "cloud" ? new Cloud(id, type as any, label, cfg) :
      new Host(id, type as any, label, cfg);
    dev.ctx = this.ctxFor(dev);
    dev.applyLabConfig(dev.cfg);
    if (cfg.powered === false) dev.setPower(false);
    return dev;
  }

  genMac(): string {
    // детерминированный генератор MAC вида AA.BB.CC.XX.YY.ZZ.
    // младший бит первого октета — I/G: обязан быть 0 (unicast), иначе коммутаторы
    // считают такие кадры multicast и флудят их, а роутеры принимают чужие кадры.
    const byte = (i: number) => {
      let b = Math.floor(this.rng.next() * 256);
      if (i === 0) b &= 0xfe;         // unicast
      return b.toString(16).padStart(2, "0");
    };
    return `${byte(0)}${byte(1)}.${byte(2)}${byte(3)}.${byte(4)}${byte(5)}`.toUpperCase();
  }

  buildLink(l: LabLink): SimLink | null {
    const [fa, fp] = l.from.split(":");
    const [ta, tp] = l.to.split(":");
    const da = this.nodes.get(fa), db = this.nodes.get(ta);
    if (!da || !db) return null;
    const pa = da.port(fp), pb = db.port(tp);
    if (!pa || !pb) return null;
    const cable = cableById(l.cable || "utp-cat5e") ? l.cable || "utp-cat5e" : "utp-cat5e";
    const spec = cableById(cable)!;
    const speed = spec.maxMbps === 0 ? 0 : Math.min(pa.maxMbps, pb.maxMbps, spec.maxMbps);
    const link: SimLink = {
      ...l, a: { node: fa, port: fp }, b: { node: ta, port: tp },
      up: true, length: l.length ?? 5, cable, speedMbps: speed, hidden: l.hidden,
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
      deviceType: (nodeId) => this.nodes.get(nodeId)?.type ?? null,
      deviceServiceRunning: (nodeId, unit) => {
        const t = this.nodes.get(nodeId);
        if (!t || t.type !== "server") return null;
        return (t as any).svcRunning?.has(unit) ?? false;
      },
      deviceProbe: (fromNode, dstIp) => this.probeL3(fromNode, dstIp),
      setPower: (nodeId, on) => {
        const t = this.nodes.get(nodeId);
        if (t) t.setPower(on);
      },
      deviceConsolePeer: (nodeId) => this.consolePeerOf(nodeId),
      deviceIperfServer: (nodeId) => {
        const d = this.nodes.get(nodeId);
        return d instanceof Host ? (d as Host).iperfServer : false;
      },
      pathBandwidth: (fromNode, toNode) => this.pathBandwidth(fromNode, toNode),
      linkInfoOf: (nodeId, port) => this.linkInfoOf(nodeId, port),
      /** остаток очереди линка (мс виртуального времени) — для ECMP-выбора наименее занятого пути */
      linkLoad: (nodeId, port) => {
        const dev = this.nodes.get(nodeId);
        const p = dev?.port(port);
        if (!dev?.powered || !p?.linkId) return Infinity;
        const link = this.links.get(p.linkId);
        if (!link || !link.up) return Infinity;
        const busy = this.linkBusy.get(link.id) ?? 0;
        return Math.max(0, busy - this.clock);
      },
      guestCreate: (parentId, g) => this.addGuest(parentId, g),
      guestRemove: (parentId, vmid) => this.removeGuest(parentId, vmid),
      guestState: (parentId, vmid, state) => this.setGuestState(parentId, vmid, state),
      guestSnapshot: (parentId, vmid, name) => this.guestSnapshot(parentId, vmid, name),
      guestRollback: (parentId, vmid, name) => this.guestRollback(parentId, vmid, name),
      wifiNetworks: (fromId) => this.wifiNetworks(fromId),
      wifiConnect: (fromId, apId) => this.wifiAssociate(fromId, apId),
      wifiDisconnect: (fromId) => this.wifiDisassociate(fromId),
    };
  }

  /** peer console-порта: консольный кабель USB-A или USB-C ↔ Console RJ45 */
  consolePeerOf(nodeId: string): string | null {
    for (const l of this.links.values()) {
      if (l.cable !== "console" && l.cable !== "console-c") continue;
      const ends = [l.a, l.b];
      const mine = ends.find((e) => e.node === nodeId);
      if (!mine) continue;
      const other = ends.find((e) => e !== mine)!;
      const myPort = this.nodes.get(mine.node)?.port(mine.port);
      const otherPort = this.nodes.get(other.node)?.port(other.port);
      if (!myPort || !otherPort) continue;
      // ответ — устройство с console-портом (проверка что мой конец — USB)
      if ((myPort.connector === "usba" || myPort.connector === "usbc") && otherPort.connector === "console") return other.node;
      if (myPort.connector === "console" && (otherPort.connector === "usba" || otherPort.connector === "usbc")) return other.node;
    }
    return null;
  }

  /** пропускная способность узкого места реального пути между узлами (L2-обход по живым линкам) */
  pathBandwidth(fromNode: string, toNode: string): number {
    if (!this.nodes.has(fromNode) || !this.nodes.has(toNode)) return 0;
    // смежность по живым линкам (физический up + порты operUp у обеих сторон)
    const adj = new Map<string, { to: string; speed: number }[]>();
    const addEdge = (a: string, b: string, speed: number) => {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a)!.push({ to: b, speed });
    };
    for (const l of this.links.values()) {
      if (l.hidden) continue;
      if (!l.up) continue;
      const da = this.nodes.get(l.a.node), db = this.nodes.get(l.b.node);
      const pa = da?.port(l.a.port), pb = db?.port(l.b.port);
      if (!da?.powered || !db?.powered || !pa || !pb) continue;
      if (!pa.operUp || !pb.operUp) continue;
      const speed = l.speedMbps > 0 ? l.speedMbps : (l.air ? 300 : 0);
      if (speed <= 0) continue;
      addEdge(l.a.node, l.b.node, speed);
      addEdge(l.b.node, l.a.node, speed);
    }
    // BFS по максимальному узкому месту (Dijkstra «максимизация минимума»)
    const best = new Map<string, number>([[fromNode, Infinity]]);
    const visited = new Set<string>();
    for (;;) {
      // выбрать непосещённый узел с максимальной оценкой
      let cur: string | null = null, curBw = -1;
      for (const [n, bw] of best) if (!visited.has(n) && bw > curBw) { cur = n; curBw = bw; }
      if (cur === null) break;
      visited.add(cur);
      if (cur === toNode) return curBw === Infinity ? 0 : curBw;
      for (const e of adj.get(cur) || []) {
        const bw = Math.min(curBw, e.speed);
        if (bw > (best.get(e.to) ?? -1)) best.set(e.to, bw);
      }
    }
    return 0;
  }

  /** физические параметры линка для ethtool / show interfaces status */
  linkInfoOf(nodeId: string, port: string): { cableName: string; cableId?: string; speedMbps: number; length: number; peer?: string; peerPort?: string } | null {
    const dev = this.nodes.get(nodeId);
    const p = dev?.port(port);
    if (!p?.linkId) return null;
    const link = this.links.get(p.linkId);
    if (!link) return null;
    const c = cableById(link.cable);
    const other = link.a.node === nodeId ? link.b : link.a;
    const otherPort = link.a.node === nodeId ? link.b.port : link.a.port;
    return {
      cableName: c?.name || "кабель",
      cableId: link.cable,
      speedMbps: link.speedMbps,
      length: link.length,
      peer: this.nodes.get(other.node)?.hostname,
      peerPort: otherPort,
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

  /** вывод строки в терминал узла (для асинхронных сообщений движка — qm/pct и т.п.) */
  pushOut(nodeId: string, text: string): void {
    if (this.checkMode) return;
    this.outBuf.push({ nodeId, text, nl: true });
  }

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
    // периодические задачи STP + LLDP + питание (гейтинг PDU)
    this.stpHelloTick();
    this.lldpTick();
    this.applyPowerGating();
  }

  fastForward(maxMs: number, stop?: () => boolean): boolean {
    const deadline = this.clock + maxMs;
    let guard = 500000;
    while (guard-- > 0) {
      if (stop && stop()) return true;
      const ev = this.heap.peek();
      if (!ev || ev.t > deadline) { this.clock = Math.min(deadline, ev ? ev.t : deadline); this.applyPowerGating(); return !!(stop && stop()); }
      this.heap.pop();
      this.clock = ev.t;
      try { (ev as any).fn(); } catch (e) { this.log("error", `Ошибка симуляции: ${(e as Error).message}`); }
      this.stpHelloTick();
      this.lldpTick();
    }
    this.applyPowerGating();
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
      this.dropAnim(link.id, link.a.node === nodeId && link.a.port === portName ? 1 : -1);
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
      this.dropAnim(link.id, link.a.node === nodeId && link.a.port === portName ? 1 : -1);
      return;
    }

    // захват + анимация (LLDP — тихий служебный протокол: без captures/анимаций, только счётчики)
    const controlPlane = frame.ethType === "lldp";
    const proto = protoOf(frame);
    if (!this.checkMode && !controlPlane) {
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
          bytes: frame.bytes,
        });
      }
    }

    p.counters.tx += 1;
    // статистика загрузки среды для режима «Трафик»: считаются ВСЕ кадры,
    // вошедшие в провод (включая служебные STP/LLDP/ARP), как реальные счётчики интерфейсов
    this.sampleLink(link.id, frame.bytes);
    // задержка: распространение + сериализация ПО СКОРОСТИ ЛИНКА + обработка получателя.
    // Занятость линка: если предыдущий кадр ещё «в проводе», новый ждёт освобождения —
    // так проявляется и полоса (Fast Ethernet ощутимо медленнее гигабита), и очередь порта.
    const prop = link.length * 0.000005; // 5 мкс/км
    const speed = Math.max(1, link.speedMbps || 1000);
    const serial = (frame.bytes * 8) / (speed * 1e6) * 1000; // мс
    const busyUntil = this.linkBusy.get(link.id) ?? 0;
    const startAt = Math.max(this.clock, busyUntil);
    this.linkBusy.set(link.id, startAt + serial);
    const queueWait = startAt - this.clock;
    const proc = this.nodeProcDelay(peerDev.type);
    const delay = Math.max(0.05, prop + serial + queueWait + proc);
    // FX обработки на получателе: пульс + подпись ровно в момент начала обработки кадра
    if (!this.checkMode) {
      const kind = animKind(frame) || (frame.ethType === "stp" ? "stp" : frame.ethType === "lldp" ? "lldp" : "tcp");
      this.nodeFx.push({
        id: this.nodeFxSeq++, node: peer.node,
        t0: this.clock + delay, dur: 520, kind,
        label: nodeFxLabel(frame, peerDev),
      });
    }
    this.schedule(delay, peer.node, () => {
      if (!peerPort.adminUp || !peerPort.operUp) return;
      if (!link.up) return;
      peerDev.handleFrame(frame, peer.port);
    });
  }

  /* LLDP (802.1AB): периодическая рассылка соседям — таблица соседей для show lldp neighbors */
  private lldpHelloAt = 0;

  private lldpTick(): void {
    if (this.clock < this.lldpHelloAt) return;
    this.lldpHelloAt = this.clock + 30_000;   // TX-интервал 30 c, как в реальных lldpd/IOS
    for (const dev of this.nodes.values()) {
      if (!LLDP_CAPABLE.has(dev.type) || !dev.powered) continue;
      for (const p of dev.portList()) {
        if (!p.operUp || !p.linkId || p.portKind !== "eth") continue;
        dev.lldpSend(p.name);
      }
    }
  }

  /* занятость линков (модель FIFO-очереди на среде) */
  private linkBusy = new Map<string, number>();

  /* ---------- статистика загрузки линков (режим «Трафик») ----------
     Бакеты по виртуальным секундам: сколько кадров/байт вошло в среду.
     Окно агрегации 5 с — как реальный «load» у Cisco (5-минутный, здесь сжат). */
  private linkBuckets = new Map<string, Map<number, { frames: number; bytes: number }>>();
  private lastStatsAt = -1;

  private sampleLink(linkId: string, bytes: number): void {
    const sec = Math.floor(this.clock / 1000);
    let m = this.linkBuckets.get(linkId);
    if (!m) { m = new Map(); this.linkBuckets.set(linkId, m); }
    const b = m.get(sec);
    if (b) { b.frames += 1; b.bytes += bytes; }
    else m.set(sec, { frames: 1, bytes });
    // prune: держим окно с запасом (12 с), чтобы память не текла
    const minSec = sec - 12;
    for (const s of m.keys()) if (s < minSec) m.delete(s);
  }

  /** статистика по всем линкам за последние 5 виртуальных секунд */
  linkStatsView(): Record<string, { fps: number; mbps: number; util: number }> {
    const winSec = 5;
    const curSec = Math.floor(this.clock / 1000);
    const out: Record<string, { fps: number; mbps: number; util: number }> = {};
    for (const [id, m] of this.linkBuckets) {
      const link = this.links.get(id);
      const cap = link ? (link.speedMbps > 0 ? link.speedMbps : link.air ? 300 : 0) : 0;
      if (!link || cap <= 0) continue;
      let frames = 0, bytes = 0;
      for (const [s, b] of m) if (s > curSec - winSec) { frames += b.frames; bytes += b.bytes; }
      const mbps = (bytes * 8) / (winSec * 1e6);
      out[id] = { fps: frames / winSec, mbps, util: Math.min(1, mbps / cap) };
    }
    return out;
  }

  /** та же статистика, но не чаще 400 мс виртуального времени (чтобы не флудить UI) */
  statsIfDue(): Record<string, { fps: number; mbps: number; util: number }> | null {
    if (this.clock - this.lastStatsAt < 400) return null;
    this.lastStatsAt = this.clock;
    return this.linkStatsView();
  }

  /** обработка кадра получателем: задержка зависит от класса устройства */
  private nodeProcDelay(type: string): number {
    switch (type) {
      case "switch-l2":
      case "ap":
        return 0.12 + this.rng.next() * 0.45; // коммутация L2 — быстро
      case "switch-l3":
      case "proxmox":
        return 0.3 + this.rng.next() * 0.9;
      case "router":
      case "firewall":
      case "mikrotik":
      case "cloud":
        return 0.8 + this.rng.next() * 1.6; // маршрутизация — дороже
      default:
        return 0.4 + this.rng.next() * 1.2; // хосты
    }
  }

  /** короткая анимация «кадр умер в проводе» — красный крест на линке */
  private dropAnim(linkId: string | undefined, dir: 1 | -1): void {
    if (this.checkMode || !linkId) return;
    this.anims.push({ id: this.animSeq++, linkId, dir, proto: "icmp", t0: this.clock, dur: 340, kind: "drop", bytes: 64 });
  }

  /* ---------------- ping-инструмент UI (ПКМ → «Ping отсюда» → ЛКМ по цели) ----------------
     Реальный асинхронный ping на устройстве: кадры ходят по сети с анимациями,
     вывод печатается в терминал устройства, прогресс уходит в UI (pingProgress). */

  pingTool: { reqId: number; nodeId: string; dst: string; count: number } | null = null;
  pingToolLast: { reqId: number; from: string; dst: string; sent: number; received: number; done: boolean; lastRttMs?: number } | null = null;

  startPingTool(reqId: number, fromId: string, dst: string, count = 4): boolean {
    const dev = this.nodes.get(fromId);
    if (!dev) return false;
    const out = (s: string) => {
      if (this.checkMode) return;
      const raw = /^[.!U]$/.test(s);
      this.outBuf.push({ nodeId: fromId, text: s, nl: !raw });
    };
    let ok = false;
    if (dev instanceof Host) ok = dev.pingStart(dst, count, out, 1000);
    else if (dev instanceof Router || dev instanceof SwitchL3) ok = dev.pingStart(dst, count, out, 1000);
    if (ok && !(dev instanceof Host && (dev as Host).activePing === null)) {
      this.pingTool = { reqId, nodeId: fromId, dst, count };
      this.pingToolLast = null;
    }
    return ok;
  }

  /** текущий прогресс ping-инструмента; done=true — когда пинг завершился */
  pingToolProgress(): { reqId: number; from: string; dst: string; sent: number; received: number; done: boolean; lastRttMs?: number } | null {
    if (!this.pingTool) return null;
    const { reqId, nodeId, dst, count } = this.pingTool;
    const dev = this.nodes.get(nodeId) as unknown as {
      activePing?: {
        seq: number; count?: number; received?: number; results?: boolean[]; times: number[]; finished: boolean;
      } | null;
      lastPingStats?: { sent: number; received: number };
    } | undefined;
    const ap = dev?.activePing;
    if (ap && !ap.finished) {
      const sent = ap.results ? ap.results.length : ap.seq;
      const received = ap.received ?? (ap.results ? ap.results.filter(Boolean).length : 0);
      const lastRttMs = ap.times.length ? Math.round(ap.times[ap.times.length - 1]) : undefined;
      return { reqId, from: nodeId, dst, sent, received, done: false, lastRttMs };
    }
    // завершён: activePing уже сброшен, итог в lastPingStats
    const ls = dev?.lastPingStats;
    const res = { reqId, from: nodeId, dst, sent: ls?.sent ?? count, received: ls?.received ?? 0, done: true };
    this.pingTool = null;
    return res;
  }

  /* ---------------- STP (центральный пересчёт) ---------------- */

  private stpHelloAt = 0;

  private isSwitchDev(d: SimDevice | undefined): boolean {
    return d?.type === "switch-l2" || d?.type === "switch-l3" || d?.type === "proxmox" || d?.type === "ap";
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
    const switches = [...this.nodes.values()].filter((d) => d.type === "switch-l2" || d.type === "switch-l3" || d.type === "proxmox" || d.type === "ap") as SwitchL2[];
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

    // компоненты связности: острова L2 считаются отдельно —
    // у каждого свой корневой коммутатор (изолированный домен не влияет на соседей)
    const adj = new Map<string, Set<string>>();
    for (const s of switches) adj.set(s.id, new Set());
    for (const e of edges) { adj.get(e.a)!.add(e.b); adj.get(e.b)!.add(e.a); }
    const compOf = new Map<string, number>();
    let compCount = 0;
    for (const s of switches) {
      if (compOf.has(s.id)) continue;
      const stack = [s.id];
      compOf.set(s.id, compCount);
      while (stack.length) {
        const u = stack.pop()!;
        for (const v of adj.get(u) || []) if (!compOf.has(v)) { compOf.set(v, compCount); stack.push(v); }
      }
      compCount++;
    }

    const bridgeKey = (d: SwitchL2) => `${d.bridgePriority}:${d.portList()[0]?.mac || d.id}`;
    const cost = new Map<string, number>();       // id → стоимость до корня компонента
    const compRoot = new Map<number, SwitchL2>();
    for (let c = 0; c < compCount; c++) {
      const members = switches.filter((s) => compOf.get(s.id) === c);
      const sortedMembers = [...members].sort((x, y) => bridgeKey(x).localeCompare(bridgeKey(y)));
      const rootC = sortedMembers[0];
      compRoot.set(c, rootC);
      // Дейкстра по стоимости 4 на линк внутри компонента
      cost.set(rootC.id, 0);
      const queue: [string, number][] = [[rootC.id, 0]];
      while (queue.length) {
        queue.sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0]));
        const [u, d] = queue.shift()!;
        if (cost.get(u)! < d) continue;
        for (const e of edges) {
          const v = e.a === u ? e.b : e.b === u ? e.a : null;
          if (!v || compOf.get(v) !== c) continue;
          const nd = d + 4;
          if (!cost.has(v) || nd < cost.get(v)!) { cost.set(v, nd); queue.push([v, nd]); }
        }
      }
    }

    const rootCostOf = (id: string) => cost.get(id) ?? Infinity;
    const isCompRoot = (id: string) => compRoot.get(compOf.get(id)!)?.id === id;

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
        if (isCompRoot(id)) continue;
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
      if (isCompRoot(id)) continue;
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
        if (p.stpState === "learning") {
          p.stpState = "forwarding";
          this.topoDirty = true;
          // VLAN стал активным — SVI/бридж-порты могут подняться
          const dev = this.nodes.get(nodeId);
          (dev as any)?.recalcOper?.();
          (dev as any)?.recomputeConnected?.();
        }
      }, `stp:${nodeId}:${p.name}`);
    } else {
      this.heap.removeKey(`stp:${nodeId}:${p.name}`);
    }
  }

  /* ---------------- топология: правки от UI ---------------- */

  addNode(id: string, type: string, label: string, position: { x: number; y: number }, os?: string): boolean {
    if (this.nodes.has(id)) return false;
    const cfg = defaultCfg(type, label);
    // сервер с готовым Proxmox VE — создаётся сразу как гипервизор (тип proxmox)
    const effType = os === "proxmox" ? "proxmox" : type;
    if (os === "none") {
      // новое устройство без ОС — установка через панель управления
      (cfg as any).os = { kind: type === "phone" ? "android" : "linux", state: "none", distro: "—" };
    } else if (os === "proxmox") {
      (cfg as any).os = { kind: "proxmox", state: "ready", distro: "Proxmox VE 8.2", user: "root" };
      cfg.hostname = label.replace(/\s+/g, "-");
    }
    const dev = this.createDevice(id, effType, label, cfg);
    for (const p of dev.portList()) if (!p.mac) p.mac = this.genMac();
    if (dev instanceof Host) void dev.os;   // материализовать cfg.os (дистрибутив по умолчанию) — для таблиц и установки ОС
    (dev as any)._position = position;
    this.nodes.set(id, dev);
    this.recomputeStp();
    this.topoDirty = true;
    return true;
  }

  /** переименование из контекстного меню/панели */
  renameNode(id: string, hostname: string): boolean {
    const dev = this.nodes.get(id);
    if (!dev) return false;
    dev.cfg.hostname = hostname;
    dev.label = hostname;
    this.topoDirty = true;
    return true;
  }

  /** привязка устройства к площадке (geo-карта сети) */
  setNodeSite(id: string, site: string | null): boolean {
    const dev = this.nodes.get(id);
    if (!dev) return false;
    if (site) (dev.cfg as NodeCfg).site = site;
    else delete (dev.cfg as NodeCfg).site;
    this.topoDirty = true;
    return true;
  }

  /** обновить список площадок лаборатории (UI-метаданные, не влияет на симуляцию) */
  setLabSites(sites: import("./core").SiteCfg[]): void {
    this.doc.sites = sites;
  }

  /** установка ОС на хост: выбор дистрибутива → прогресс → готово */
  installOs(nodeId: string, distro: string): boolean {
    const dev = this.nodes.get(nodeId);
    if (!dev || !(dev instanceof Host)) return false;
    if (dev.os.state === "installing") return false;
    const kind = distro.toLowerCase().includes("windows") ? "windows"
      : distro.toLowerCase().includes("proxmox") ? "proxmox"
      : distro.toLowerCase().includes("android") ? "android" : "linux";
    const os = dev.os;
    os.kind = kind as any;
    os.state = "installing";
    os.distro = distro;
    os.user = kind === "proxmox" || distro.toLowerCase().includes("openwrt") ? "root"
      : kind === "windows" ? undefined : "user";
    dev.osInstallProgress = 0;
    if (kind === "proxmox") {
      // установка Proxmox превращает сервер в гипервизор PVE
      dev.cfg.mgmt = dev.cfg.mgmt || { };
      this.log("info", `${dev.cfg.hostname}: выбран образ ${distro} — после установки узел станет гипервизором Proxmox VE`, nodeId);
    }
    const h = dev.cfg.hostname;
    const steps = [
      ["[ SA Labs UEFI ] Загрузка установщика…"],
      [`${distro}: разворачивание корневой ФС…`],
      [`${distro}: копирование пакетов (1/3)…`, `${distro}: копирование пакетов (2/3)…`, `${distro}: копирование пакетов (3/3)…`],
      [`${distro}: настройка сети (DHCP отключён), hostname ${h}`],
      [`${distro}: установка загрузчика GRUB/UEFI…`],
      ["Установка завершена. Перезагрузка…"],
    ];
    const total = 5000;
    let step = 0;
    const tick = () => {
      if (!this.nodes.has(nodeId)) return;
      dev.osInstallProgress = Math.min(100, Math.round(((step + 1) / steps.length) * 100));
      if (steps[step]) for (const s of steps[step]) this.outBuf.push({ nodeId, text: s, nl: true });
      step++;
      if (step < steps.length) {
        this.schedule(total / steps.length, nodeId, tick, `osinst:${nodeId}`);
      } else {
        os.state = "ready";
        os.installedAt = this.clock;
        let promptDevice: SimDevice = dev;
        // перенастройка устройства под новую ОС (Proxmox: пересоздать порты/бридж)
        if (kind === "proxmox") {
          const nd = this.createDevice(nodeId, "proxmox", dev.label, deepClone(dev.cfg));
          (nd as any)._position = (dev as any)._position;
          this.nodes.set(nodeId, nd);
          promptDevice = nd;
          // переприсоединить линки
          for (const l of [...this.links.values()]) {
            for (const end of [l.a, l.b] as const) {
              if (end.node !== nodeId) continue;
              const np = nd.port(end.port);
              if (np) { np.linkId = l.id; np.peer = end === l.a ? { node: l.b.node, port: l.b.port } : { node: l.a.node, port: l.a.port }; }
            }
          }
          nd.recalcOper();
        }
        this.outBuf.push({ nodeId, text: "", nl: true });
        this.outBuf.push({ nodeId, text: promptDevice.cliPrompt(), nl: false });
        this.log("success", `${h}: установлена ОС ${distro}`, nodeId);
        this.topoDirty = true;
      }
    };
    tick();
    return true;
  }

  removeNode(id: string): boolean {
    const dev = this.nodes.get(id);
    if (!dev) return false;
    // Wi-Fi: удаляемый клиент отвязывается от точки доступа
    if (this.wifiLinkIdOf(id)) this.wifiDisassociate(id);
    // Wi-Fi: удаляемая точка доступа отвязывает своих клиентов
    if (dev instanceof AccessPoint) {
      for (const c of [...dev.wlan.clients]) this.wifiDisassociate(c.clientId);
    }
    // гости Proxmox удаляются вместе с гипервизором
    if (dev.type === "proxmox") {
      for (const g of [...((dev.cfg.guests || []) as GuestCfg[])]) this.removeGuest(id, g.vmid);
    }
    // если удалили гостя — вычистить tap-порт и запись у родителя
    if (dev.guestOf) {
      const parent = this.nodes.get(dev.guestOf.parentId);
      if (parent) {
        (parent.cfg as any).guests = ((parent.cfg as any).guests || []).filter((g: GuestCfg) => g.vmid !== dev.guestOf!.vmid);
        (parent as any).removeTap?.(dev.guestOf.vmid);
      }
    }
    // удалить линки
    for (const p of dev.portList()) if (p.linkId) this.removeLink(p.linkId);
    this.nodes.delete(id);
    this.recomputeStp();
    this.topoDirty = true;
    return true;
  }

  addLink(
    fromNode: string, fromPort: string, toNode: string, toPort: string,
    cableId = "utp-cat5e", lengthM?: number,
  ): { ok: boolean; reason?: string; linkId?: string } {
    const da = this.nodes.get(fromNode), db = this.nodes.get(toNode);
    if (!da || !db) return { ok: false, reason: "Устройство не найдено" };
    if (fromNode === toNode) return { ok: false, reason: "Нельзя соединить устройство с самим собой" };
    const pa = da.port(fromPort), pb = db.port(toPort);
    if (!pa || !pb) return { ok: false, reason: "Порт не найден" };
    if (pa.linkId || pb.linkId) return { ok: false, reason: "Порт уже занят" };
    // гостевые tap-порты и SVI не подключаются кабелями
    if (pa.portKind === "eth" && /^(tap\d|vmbr)/.test(pa.name)) return { ok: false, reason: "Внутренний порт гостя не подключается кабелем" };
    if (pb.portKind === "eth" && /^(tap\d|vmbr)/.test(pb.name)) return { ok: false, reason: "Внутренний порт гостя не подключается кабелем" };
    if (pa.connector === "virtual" || pb.connector === "virtual") return { ok: false, reason: "К виртуальному порту кабель не подключается" };
    // дубликат линка между той же парой портов
    for (const l of this.links.values()) {
      const same = (l.a.node === fromNode && l.a.port === fromPort && l.b.node === toNode && l.b.port === toPort) ||
        (l.a.node === toNode && l.a.port === toPort && l.b.node === fromNode && l.b.port === fromPort);
      if (same) return { ok: false, reason: "Соединение уже существует" };
    }
    // длина по канвасу (реализм среды передачи)
    const posA = (da as any)._position || { x: 0, y: 0 };
    const posB = (db as any)._position || { x: 0, y: 0 };
    const dist = Math.hypot(posB.x - posA.x, posB.y - posA.y);
    const length = lengthM ?? lengthFromCanvas(dist);
    // проверка разъёмов и длины сегмента
    let chk = checkCableConnect(cableId, { connector: pa.connector, maxMbps: pa.maxMbps }, { connector: pb.connector, maxMbps: pb.maxMbps }, length);
    if (!chk.ok) {
      // шнур можно втыкать любым концом (console, console-c, usb-eth-c, power): пробуем обратную ориентацию
      const flipped = checkCableConnect(cableId, { connector: pb.connector, maxMbps: pb.maxMbps }, { connector: pa.connector, maxMbps: pa.maxMbps }, length);
      if (flipped.ok) chk = flipped;
    }
    if (!chk.ok) return { ok: false, reason: chk.reason };
    const id = `l-${this.animSeq++}-${Math.floor(this.rng.next() * 1e6)}`;
    const link = this.buildLink({ id, from: `${fromNode}:${fromPort}`, to: `${toNode}:${toPort}`, type: /^(utp|console|usb-eth|power)/.test(cableId) ? "copper" : "fiber", length, cable: cableId, speedMbps: chk.speedMbps });
    if (!link) return { ok: false, reason: "Ошибка создания соединения" };
    // гейтинг питания: шнур в обесточенный PDU — устройство сразу выключается
    this.applyPowerGating();
    // обнаружение петли L2
    const loop = this.hasL2Loop();
    if (loop) this.log("warning", "Обнаружена петля канального уровня — избыточный порт будет заблокирован протоколом STP");
    da.recalcOper(); db.recalcOper();
    this.recomputeStp();
    this.topoDirty = true;
    if (link.cable === "console") {
      this.log("info", `Консольный кабель: ${da.cfg.hostname}:ttyUSB0 → console ${db.cfg.hostname} (или наоборот). Терминал ПК: команда console`);
    } else if (link.speedMbps) {
      this.log("success", `Линк ${da.cfg.hostname}:${fromPort} ⇄ ${db.cfg.hostname}:${toPort} — ${link.speedMbps} Мбит/с (${cableById(link.cable)?.name})`);
    }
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

  /** перекладка кабеля по факту: пересчитать длину сегмента по текущему расстоянию устройств */
  reLengthLink(linkId: string): { ok: boolean; reason?: string; length?: number } {
    const link = this.links.get(linkId);
    if (!link) return { ok: false, reason: "Соединение не найдено" };
    const da = this.nodes.get(link.a.node), db = this.nodes.get(link.b.node);
    if (!da || !db) return { ok: false, reason: "Устройство не найдено" };
    const posA = (da as any)._position || { x: 0, y: 0 };
    const posB = (db as any)._position || { x: 0, y: 0 };
    const dist = Math.hypot(posB.x - posA.x, posB.y - posA.y);
    const length = lengthFromCanvas(dist);
    const pa = da.port(link.a.port), pb = db.port(link.b.port);
    const cableId = link.cable || "utp-cat5e";
    let chk = checkCableConnect(cableId,
      { connector: pa?.connector as any, maxMbps: pa?.maxMbps ?? 1000 },
      { connector: pb?.connector as any, maxMbps: pb?.maxMbps ?? 1000 },
      length);
    if (!chk.ok) {
      const flipped = checkCableConnect(cableId,
        { connector: pb?.connector as any, maxMbps: pb?.maxMbps ?? 1000 },
        { connector: pa?.connector as any, maxMbps: pa?.maxMbps ?? 1000 },
        length);
      if (flipped.ok) chk = flipped;
    }
    if (!chk.ok) {
      return { ok: false, reason: `${cableById(cableId)?.name}: не хватает длины на ${length} м — ${chk.reason}` };
    }
    link.length = length;
    if (chk.speedMbps && chk.speedMbps < (link.speedMbps || Infinity)) link.speedMbps = chk.speedMbps;
    this.log("info", `${da.cfg.hostname}:${link.a.port} ⇄ ${db.cfg.hostname}:${link.b.port}: кабель переложен по факту — ${length} м`);
    this.topoDirty = true;
    return { ok: true, length };
  }

  private hasL2Loop(): boolean {
    /* петля ищется только по сетевым линкам: консольные и силовые кабели
       L2-домен не образуют и ложных «петель» создавать не должны */
    const isNetworkLink = (l: { cable?: string; air?: boolean }): boolean => {
      if ((l as unknown as { air?: boolean }).air) return true; // Wi-Fi — часть L2
      const c = l.cable || "utp-cat5e";
      return c.startsWith("utp") || c.startsWith("fiber") || c.startsWith("dac") || c.startsWith("aoc");
    };
    const adj = new Map<string, string[]>();
    for (const l of this.links.values()) {
      if (!l.up || !isNetworkLink(l)) continue;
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

  /* ---------------- гости Proxmox (ВМ и CT) ---------------- */

  /** создание гостя из конфига родителя (при build и из CLI/панели) */
  private materializeGuest(parentId: string, g: GuestCfg): SimDevice | null {
    const gid = guestNodeId(parentId, g.vmid);
    if (this.nodes.has(gid)) return this.nodes.get(gid)!;
    const parent = this.nodes.get(parentId);
    if (!parent) return null;
    // конфиг гостя: полноценный хост с одной сетевой картой (tap через бридж)
    const gcfg: any = {
      hostname: g.name,
      interfaces: [{ name: "eth0", up: g.state === "running", ...(g.ipCfg || {}) }],
      os: { kind: g.osKind, state: "ready", distro: g.distro, user: g.osKind === "windows" ? undefined : "root" },
      powered: g.state === "running",
      ...(g.ipCfg?.dns ? { dnsServers: g.ipCfg.dns } : {}),
      ...(g.services ? { services: buildGuestServices(g) } : {}),
    };
    const gdev = new Host(gid, "server", g.name, gcfg);
    gdev.ctx = this.ctxFor(gdev);
    gdev.guestOf = { parentId, vmid: g.vmid, kind: g.kind };
    gdev.applyLabConfig(gdev.cfg);
    for (const p of gdev.portList()) if (!p.mac) p.mac = this.genMac();
    this.nodes.set(gid, gdev);
    // tap-порт у родителя + скрытый линк
    (parent as Proxmox).ensureTap?.(g);
    const tap = parent.port(tapPortName(g.vmid));
    const gport = gdev.port("eth0");
    if (tap && gport) {
      const linkId = `tap-${parentId}-${g.vmid}`;
      tap.linkId = linkId; tap.peer = { node: gid, port: "eth0" };
      gport.linkId = linkId; gport.peer = { node: parentId, port: tap.name };
      this.links.set(linkId, {
        id: linkId, from: `${parentId}:${tap.name}`, to: `${gid}:eth0`,
        a: { node: parentId, port: tap.name }, b: { node: gid, port: "eth0" },
        up: true, length: 0, cable: "utp-cat6a", speedMbps: 10000, hidden: true,
      });
    }
    return gdev;
  }

  /** создание гостя (qm create / панель) */
  addGuest(parentId: string, g: GuestCfg): boolean {
    const parent = this.nodes.get(parentId);
    if (!parent || parent.type !== "proxmox") return false;
    const guests = (parent.cfg.guests = parent.cfg.guests || []);
    if (guests.some((x: GuestCfg) => x.vmid === g.vmid)) return false;
    // диск хранилища конечен: базовая система 12 GiB + все гости + бэкапы
    const backupsDisk = ((parent.cfg as any).backups || []).reduce((s: number, b: { sizeGiB: number }) => s + b.sizeGiB, 0);
    const disksSum = 12 + guests.reduce((s: number, x: GuestCfg) => s + x.diskGiB, 0) + g.diskGiB + backupsDisk;
    if (disksSum > parent.spec.diskGiB) {
      this.log("error", `${parent.cfg.hostname}: недостаточно места в local-lvm — нужно ${g.diskGiB} GB, свободно ${Math.max(0, Math.floor(parent.spec.diskGiB - 12 - guests.reduce((s: number, x: GuestCfg) => s + x.diskGiB, 0) - backupsDisk))} GB`, parentId);
      return false;
    }
    guests.push(deepClone(g));
    this.materializeGuest(parentId, g);
    this.recomputeStp();
    this.topoDirty = true;
    this.log("info", `${parent.cfg.hostname}: создана ${g.kind === "vm" ? "ВМ" : "CT"} ${g.vmid} (${g.name})`, parentId);
    return true;
  }

  /** удаление гостя */
  removeGuest(parentId: string, vmid: number): boolean {
    const parent = this.nodes.get(parentId);
    if (!parent) return false;
    const gid = guestNodeId(parentId, vmid);
    const gdev = this.nodes.get(gid);
    if (gdev) this.removeNode(gid);
    (parent.cfg as any).guests = ((parent.cfg.guests || []) as GuestCfg[]).filter((g) => g.vmid !== vmid);
    (parent as Proxmox).removeTap?.(vmid);
    this.topoDirty = true;
    return true;
  }

  /** запуск/остановка гостя */
  setGuestState(parentId: string, vmid: number, state: "stopped" | "running"): boolean {
    const parent = this.nodes.get(parentId);
    if (!parent) return false;
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    const g = guests.find((x) => x.vmid === vmid);
    if (!g) return false;
    if (state === "running") {
      // ОЗУ хоста конечна: сумма запущенных гостей не может превысить память узла
      const othersRam = guests.filter((x) => x.vmid !== vmid && x.state === "running").reduce((s, x) => s + x.ramMiB, 0);
      if (othersRam + g.ramMiB > parent.spec.ramMiB) {
        this.log("error", `${parent.cfg.hostname}: запуск отклонён — занято ${othersRam} MB, свободно ${parent.spec.ramMiB - othersRam} MB, гостю нужно ${g.ramMiB} MB`, parentId);
        return false;
      }
      (g as unknown as { startedAt?: number }).startedAt = this.clock;
    }
    g.state = state;
    const gdev = this.nodes.get(guestNodeId(parentId, vmid));
    if (gdev) {
      gdev.setPower(state === "running");
      // поднять/опустить виртуальный NIC гостя (и запомнить в конфиге для следующих загрузок)
      const ic = gdev.cfg.interfaces?.[0];
      if (ic) ic.up = state === "running";
      const gp = ic ? gdev.port(ic.name) : undefined;
      if (gp) gp.adminUp = state === "running";
      gdev.recalcOper();
    }
    (parent as Proxmox).ensureTap?.(g);
    this.recomputeStp();
    this.topoDirty = true;
    this.log(state === "running" ? "success" : "warning", `${parent.cfg.hostname}: ${g.kind === "vm" ? "ВМ" : "CT"} ${vmid} (${g.name}) ${state === "running" ? "запущена" : "остановлена"}`, parentId);
    return true;
  }

  /** гейтинг питания: устройства, подключённые шнуром к обесточенному PDU, теряют питание.
      Ноутбук и телефон — от батареи, PDU им не нужен. */
  applyPowerGating(): void {
    for (const l of this.links.values()) {
      if (l.cable !== "power") continue;
      const a = this.nodes.get(l.a.node), b = this.nodes.get(l.b.node);
      if (!a || !b) continue;
      const source = a.type === "pdu" || a.type === "ups" ? a : b.type === "pdu" || b.type === "ups" ? b : null;
      const devSide = source === a ? b : source === b ? a : null;
      if (!source || !devSide || devSide.type === "pdu" || devSide.type === "ups") continue;
      // розетка ИБП может быть выключена из CLI (ups outlet out2 off) — тоже обесточивает
      const outletOn = source.type === "ups"
        ? ((source.cfg as unknown as { ups?: { outlets?: Record<string, boolean> } }).ups?.outlets?.[source === a ? l.a.port : l.b.port] ?? true)
        : true;
      if ((!source.powered || !outletOn) && devSide.powered) {
        devSide.setPower(false);
        this.log("warning", `${source.type === "ups" ? "ИБП" : "PDU"} ${source.cfg.hostname}: розетка обесточена — ${devSide.cfg.hostname} теряет питание`, devSide.id);
      }
    }
  }

  /** снимок ВМ/CT (qm snapshot) */
  guestSnapshot(parentId: string, vmid: number, name: string): boolean {
    const parent = this.nodes.get(parentId);
    if (!parent) return false;
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    const g = guests.find((x) => x.vmid === vmid);
    if (!g) return false;
    const snaps = g.snapshots = g.snapshots || [];
    if (snaps.some((s) => s.name === name)) return false;
    snaps.push({ name, at: this.clock });
    this.log("success", `${parent.cfg.hostname}: снимок «${name}» создан для ${g.kind === "vm" ? "ВМ" : "CT"} ${vmid}`, parentId);
    return true;
  }

  /** удаление снимка ВМ/CT */
  guestSnapRemove(parentId: string, vmid: number, name: string): boolean {
    const parent = this.nodes.get(parentId);
    if (!parent) return false;
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    const g = guests.find((x) => x.vmid === vmid);
    if (!g || !g.snapshots) return false;
    const before = g.snapshots.length;
    g.snapshots = g.snapshots.filter((s) => s.name !== name);
    if (g.snapshots.length === before) return false;
    this.log("info", `${parent.cfg.hostname}: снимок «${name}» удалён у ${g.kind === "vm" ? "ВМ" : "CT"} ${vmid}`, parentId);
    return true;
  }

  /** правка конфигурации гостя из web-UI (Hardware, Network, Options) */
  updateGuest(parentId: string, vmid: number, patch: {
    name?: string; cores?: number; ramMiB?: number; diskGiB?: number;
    bridge?: string; vlan?: number;
    ipCfg?: { ip?: string; prefix?: number; gateway?: string; dhcp?: boolean };
    netModel?: string;
  }): { ok: boolean; reason?: string } {
    const parent = this.nodes.get(parentId);
    if (!parent || parent.type !== "proxmox") return { ok: false, reason: "узел не найден" };
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    const g = guests.find((x) => x.vmid === vmid);
    if (!g) return { ok: false, reason: "гость не найден" };
    const gdev = this.nodes.get(guestNodeId(parentId, vmid)) as Host | undefined;

    if (patch.name !== undefined && patch.name.trim()) {
      const nn = patch.name.trim().replace(/\s+/g, "-").toLowerCase();
      g.name = nn;
      if (gdev) { gdev.cfg.hostname = nn; gdev.label = nn; }
    }
    if (patch.cores !== undefined && patch.cores >= 1) g.cores = Math.min(parent.spec.cores, patch.cores);
    if (patch.ramMiB !== undefined && patch.ramMiB >= 64) g.ramMiB = Math.min(parent.spec.ramMiB, patch.ramMiB);
    if (patch.diskGiB !== undefined && patch.diskGiB >= 1) {
      const othersDisk = guests.filter((x) => x.vmid !== vmid).reduce((s, x) => s + x.diskGiB, 0);
      const backupsDisk = ((parent.cfg as any).backups || []).reduce((s: number, b: { sizeGiB: number }) => s + b.sizeGiB, 0);
      const maxDisk = Math.max(1, parent.spec.diskGiB - 12 - othersDisk - backupsDisk);
      g.diskGiB = Math.min(4096, maxDisk, patch.diskGiB);
    }
    if (patch.netModel !== undefined) (g as any).netModel = patch.netModel;
    if (patch.bridge !== undefined || patch.vlan !== undefined) {
      if (patch.bridge) g.bridge = patch.bridge;
      if (patch.vlan !== undefined) g.vlan = Math.max(1, patch.vlan);
      (parent as Proxmox).ensureTap?.(g);
      // регистрируем тег VLAN на бридже гипервизора, если его там ещё нет
      if (g.vlan > 1 && !(parent.cfg as any).vlans?.some((v: { id: number }) => v.id === g.vlan)) {
        (parent.cfg as any).vlans = ((parent.cfg as any).vlans || []).concat([{ id: g.vlan, name: `tag${g.vlan}` }]);
      }
    }
    if (patch.ipCfg) {
      const ic = patch.ipCfg;
      const dhcp = !ic.ip;
      g.ipCfg = dhcp ? { gateway: ic.gateway, prefix: ic.prefix } : { ip: ic.ip, prefix: ic.prefix ?? 24, gateway: ic.gateway };
      if (gdev) {
        const ifc = gdev.cfg.interfaces?.[0];
        if (ifc) {
          ifc.ip = dhcp ? undefined : ic.ip;
          ifc.prefix = dhcp ? undefined : (ic.prefix ?? 24);
          ifc.gateway = ic.gateway;
        }
        const p = gdev.port("eth0");
        if (p) {
          (p as any).ip = dhcp ? undefined : ic.ip;
          (p as any).prefix = dhcp ? undefined : (ic.prefix ?? 24);
          (p as any).gateway = ic.gateway;
        }
        gdev.recalcOper?.();
      }
    }
    this.topoDirty = true;
    return { ok: true };
  }

  /** настройка mgmt-адреса vmbr0 из web-UI (Network → Linux Bridge) */
  pveSetMgmt(parentId: string, m: { ip?: string; prefix?: number; gateway?: string; dns?: string[] }): boolean {
    const dev = this.nodes.get(parentId);
    if (!dev || dev.type !== "proxmox") return false;
    const vmbr = dev.port("vmbr0");
    if (vmbr) {
      (vmbr as any).ip = m.ip || undefined;
      (vmbr as any).prefix = m.ip ? (m.prefix ?? 24) : undefined;
      (vmbr as any).gateway = m.gateway || undefined;
    }
    dev.cfg.mgmt = {
      ip: m.ip || undefined,
      prefix: m.ip ? (m.prefix ?? 24) : undefined,
      gateway: m.gateway || undefined,
      dns: m.dns,
    };
    if (m.dns) (dev as Proxmox).cfg.dnsServers = [...m.dns];
    dev.recalcOper();
    this.log("info", `${dev.cfg.hostname}: ifreload — vmbr0 ${m.ip ? `${m.ip}/${m.prefix ?? 24}` : "(без адреса)"}`, parentId);
    return true;
  }

  /** апгрейд железа устройства: замена CPU/ОЗУ/диска/GPU («пересборка ПК»).
      Влияет на всё: лимиты Proxmox, lscpu/free/lsblk, производительность. */
  hwUpgrade(nodeId: string, patch: { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string }): { ok: boolean; reason?: string } {
    const dev = this.nodes.get(nodeId);
    if (!dev) return { ok: false, reason: "узел не найден" };
    if (dev.type === "phone" || dev.type === "pdu" || dev.type === "cloud") {
      return { ok: false, reason: "это устройство неразборное — комплектующие не меняются" };
    }
    // защита гипервизора: нельзя урезать ресурсы ниже занятых запущенными гостями
    if (dev.type === "proxmox") {
      const p = dev as unknown as {
        usage: () => { ramUsedMiB: number; diskUsedGiB: number };
        spec: { ramMiB: number; diskGiB: number };
      };
      const u = p.usage();
      const nextRam = patch.ramKitId ? (ramById(patch.ramKitId)?.mib ?? p.spec.ramMiB) : p.spec.ramMiB;
      const nextDisk = patch.diskKitId ? (diskById(patch.diskKitId)?.gib ?? p.spec.diskGiB) : p.spec.diskGiB;
      if (nextRam < u.ramUsedMiB) {
        return { ok: false, reason: `запущенные гости уже занимают ${u.ramUsedMiB} MB ОЗУ — сначала остановите их или уменьшите память гостей` };
      }
      if (nextDisk < u.diskUsedGiB) {
        return { ok: false, reason: `диски гостей и бэкапы занимают ${Math.ceil(u.diskUsedGiB)} GiB — выберите диск большего объёма` };
      }
    }
    const hw = (dev.cfg as any).hw = ((dev.cfg as any).hw || {}) as { cpuId?: string; gpuId?: string; ramKitId?: string; diskKitId?: string };
    const parts: string[] = [];
    if (patch.cpuId) { hw.cpuId = patch.cpuId; parts.push(`CPU → ${cpuById(patch.cpuId)?.name ?? patch.cpuId}`); }
    if (patch.gpuId) { hw.gpuId = patch.gpuId; parts.push(`GPU → ${gpuById(patch.gpuId)?.name ?? patch.gpuId}`); }
    if (patch.ramKitId) { hw.ramKitId = patch.ramKitId; parts.push(`ОЗУ → ${ramById(patch.ramKitId)?.name ?? patch.ramKitId}`); }
    if (patch.diskKitId) { hw.diskKitId = patch.diskKitId; parts.push(`диск → ${diskById(patch.diskKitId)?.name ?? patch.diskKitId}`); }
    if (!parts.length) return { ok: false, reason: "ничего не выбрано" };
    dev.recalcOper();
    this.topoDirty = true;
    this.log("success", `${dev.cfg.hostname}: модификация железа — ${parts.join(", ")}`, nodeId);
    return { ok: true };
  }

  /** откат ВМ/CT к снимку (qm rollback) — гость должен быть остановлен */
  guestRollback(parentId: string, vmid: number, name: string): { ok: boolean; reason?: string } {
    const parent = this.nodes.get(parentId);
    if (!parent) return { ok: false, reason: "узел не найден" };
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    const g = guests.find((x) => x.vmid === vmid);
    if (!g) return { ok: false, reason: "гость не найден" };
    if (!g.snapshots?.some((s) => s.name === name)) return { ok: false, reason: "снимок не найден" };
    if (g.state === "running") return { ok: false, reason: "остановите гостя перед rollback (qm requires stopped)" };
    this.log("success", `${parent.cfg.hostname}: ${g.kind === "vm" ? "ВМ" : "CT"} ${vmid} откачена к снимку «${name}»`, parentId);
    return { ok: true };
  }

  /** синхронизация runtime-конфигов гостей в cfg родителя (для экспорта) */
  private syncGuests(parentId: string): void {
    const parent = this.nodes.get(parentId);
    if (!parent || parent.type !== "proxmox") return;
    const guests = (parent.cfg.guests || []) as GuestCfg[];
    for (const g of guests) {
      const gdev = this.nodes.get(guestNodeId(parentId, g.vmid)) as Host | undefined;
      if (!gdev) continue;
      g.state = gdev.powered ? "running" : "stopped";
      const p = gdev.mainPort;
      if (p) {
        g.ipCfg = {
          ip: (p as any).ip || undefined,
          prefix: (p as any).prefix || undefined,
          gateway: (p as any).gateway || undefined,
          dns: gdev.dnsServers.length ? [...gdev.dnsServers] : undefined,
        };
      }
    }
  }

  /* ---------------- Wi-Fi: ассоциация клиентов с точками доступа ---------------- */

  /** список сетей, видимых клиенту (все AP топологии) */
  wifiNetworks(_fromId: string): { apId: string; ssid: string; secure: boolean; strength: number }[] {
    const out: { apId: string; ssid: string; secure: boolean; strength: number }[] = [];
    for (const dev of this.nodes.values()) {
      if (!(dev instanceof AccessPoint)) continue;
      if (!dev.powered) continue;
      out.push({ apId: dev.id, ssid: dev.wlan.ssid, secure: !!dev.wlan.wpa2, strength: 62 - out.length * 6 });
    }
    return out;
  }

  /** подключение клиента к точке доступа (nmcli / контекстное меню) */
  wifiAssociate(clientId: string, apId: string, password?: string): { ok: boolean; reason?: string } {
    const client = this.nodes.get(clientId);
    const ap = this.nodes.get(apId);
    if (!client || !ap || !(ap instanceof AccessPoint)) return { ok: false, reason: "точка доступа не найдена" };
    if (!(client instanceof Host)) return { ok: false, reason: "Wi-Fi доступен только ПК, ноутбукам и телефонам" };
    if (client.type === "server") return { ok: false, reason: "сервер без Wi-Fi-адаптера" };
    if (!client.powered) return { ok: false, reason: "клиент выключен" };
    if (!ap.powered) return { ok: false, reason: "точка доступа выключена" };
    if (this.wifiApOf(clientId)) return { ok: false, reason: "клиент уже подключён к Wi-Fi — сначала отключитесь" };
    if (ap.wlan.wpa2 && password === undefined) return { ok: false, reason: `сеть «${ap.wlan.ssid}» защищена WPA2 — укажите пароль` };
    if (ap.wlan.wpa2 && password !== ap.wlan.wpa2) return { ok: false, reason: "неверный пароль WPA2" };
    const vi = ap.takeVi(clientId);
    if (!vi) return { ok: false, reason: "достигнут лимит клиентов точки доступа (6)" };
    this.wifiMaterializeLink(apId, clientId, vi);
    if (client instanceof Host) client.wifiApIdRef = apId;
    // wlan0 становится основным интерфейсом (Wi-Fi приоритетнее проводного) + DHCP
    const icfgs = client.cfg.interfaces;
    if (!icfgs.some((i) => i.name === "wlan0")) icfgs.unshift({ name: "wlan0", up: true, dhcp: true });
    const wlan = client.port("wlan0");
    if (wlan) {
      if (!wlan.mac) {
        /* wlan0 становится interfaces[0] → chaddr DHCP и кадры идут с этого MAC;
           пустой MAC ломал ключ аренды DHCP (все клиенты падали в одну запись) */
        wlan.mac = this.genMac();
      }
      wlan.adminUp = true;
      client.recalcOper();
      this.log("success", `${client.cfg.hostname}: Wi-Fi связан с «${ap.wlan.ssid}» (${ap.cfg.hostname})`, clientId);
      this.schedule(300, clientId, () => {
        const c = this.nodes.get(clientId) as Host | undefined;
        if (c instanceof Host && !c.dhcpClient.bound) c.dhcpClient.start("wlan0");
      }, `wifi-dhcp:${clientId}`);
    }
    this.recomputeStp();
    this.topoDirty = true;
    return { ok: true };
  }

  /** отключение клиента от Wi-Fi */
  wifiDisassociate(clientId: string): { ok: boolean; reason?: string } {
    const client = this.nodes.get(clientId);
    if (!client) return { ok: false, reason: "клиент не найден" };
    const linkId = this.wifiLinkIdOf(clientId);
    if (!linkId) return { ok: false, reason: "клиент не подключён к Wi-Fi" };
    const link = this.links.get(linkId);
    const apId = link ? (link.a.node === clientId ? link.b.node : link.a.node) : undefined;
    this.removeLink(linkId);
    if (apId) {
      const ap = this.nodes.get(apId);
      if (ap instanceof AccessPoint) ap.releaseVi(clientId);
    }
    if (client instanceof Host) {
      client.wifiApIdRef = null;
      client.cfg.interfaces = client.cfg.interfaces.filter((i) => i.name !== "wlan0");
      client.dhcpClient.stop(true);
      client.hasDhcpLease = false;
      const wlan = client.port("wlan0");
      if (wlan) { (wlan as any).ip = undefined; (wlan as any).prefix = undefined; (wlan as any).gateway = undefined; }
      client.ports.delete("wlan0");
      client.recalcOper();
    }
    this.log("info", `${client.cfg.hostname}: Wi-Fi отключён`, clientId);
    this.recomputeStp();
    this.topoDirty = true;
    return { ok: true };
  }

  /** id точки доступа, к которой подключён клиент (или null) */
  wifiApOf(clientId: string): string | null {
    const linkId = this.wifiLinkIdOf(clientId);
    if (!linkId) return null;
    const l = this.links.get(linkId);
    if (!l) return null;
    return l.a.node === clientId ? l.b.node : l.a.node;
  }

  private wifiLinkIdOf(clientId: string): string | null {
    for (const l of this.links.values()) {
      if (!l.air) continue;
      if (l.a.node === clientId || l.b.node === clientId) return l.id;
    }
    return null;
  }

  /** создание скрытого air-линка AP↔клиент (Vi-порт уже создан у AP) */
  private wifiMaterializeLink(apId: string, clientId: string, vi: string): void {
    const ap = this.nodes.get(apId);
    const client = this.nodes.get(clientId);
    if (!ap || !client) return;
    const linkId = `wifi-${apId}-${clientId}`;
    // wlan0 у клиента
    if (client instanceof Host && !client.ports.has("wlan0")) {
      const mk = mkPort({ name: "wlan0", connector: "virtual", maxMbps: 300, kind: "eth" });
      client.ports.set("wlan0", mk);
    }
    const apPort = ap.port(vi);
    const clPort = client.port("wlan0");
    if (!apPort || !clPort) return;
    apPort.linkId = linkId; apPort.peer = { node: clientId, port: "wlan0" };
    clPort.linkId = linkId; clPort.peer = { node: apId, port: vi };
    if (client instanceof Host) client.wifiApIdRef = apId;
    this.links.set(linkId, {
      id: linkId, from: `${apId}:${vi}`, to: `${clientId}:wlan0`,
      a: { node: apId, port: vi }, b: { node: clientId, port: "wlan0" },
      up: true, length: 0, cable: "wifi-air", speedMbps: 300, hidden: false, air: true,
    });
    ap.recalcOper();
    if (client instanceof Host) client.recalcOper();
  }

  /* ---------------- представления для UI ---------------- */

  topoView(): { nodes: TopoNodeView[]; links: TopoLinkView[] } {
    const nodes: TopoNodeView[] = [];
    for (const [id, dev] of this.nodes.entries()) {
      const isHost = dev instanceof Host;
      const svc = dev.type === "server" || dev.type === "nas" || dev.type === "pi" ? (dev as Host).svcRunning : undefined;
      const ospfP = (dev as any).ospf as { active: boolean; pid: number; routerId: string; neighbors: Map<string, unknown>; passive: Set<string> } | undefined;
      const os = (dev.cfg as any).os;
      const vmid = dev.guestOf?.vmid;
      nodes.push({
        id, type: dev.type, label: dev.label, hostname: dev.cfg.hostname,
        os: os?.distro || (dev.type === "router" || dev.type === "firewall" || dev.type === "switch-l2" || dev.type === "switch-l3" || dev.type === "proxmox" ? "cisco-ios-15" : "linux"),
        osKind: os?.kind,
        osState: os?.state,
        powered: dev.powered,
        guestOf: dev.guestOf?.parentId,
        guestMeta: vmid != null ? { vmid, kind: dev.guestOf!.kind, state: dev.powered ? "running" : "stopped" } : undefined,
        position: (dev as any)._position || { x: 100, y: 100 },
        ports: dev.portList().map((p) => dev.portView(p.name)),
        configDirty: JSON.stringify(dev.cfg) !== JSON.stringify(dev.startupCfg),
        services: svc ? ["sshd", "nginx", "named", "dhcpd"].filter((u) => svc.has(u)) : undefined,
        hasLease: isHost ? (dev as Host).hasDhcpLease : undefined,
        ipRouting: (dev.type === "switch-l3") ? !!dev.cfg.ipRouting : undefined,
        ospf: ospfP?.active ? { pid: ospfP.pid, routerId: ospfP.routerId, neighbors: ospfP.neighbors.size, passive: ospfP.passive.size } : undefined,
        guests: dev.type === "proxmox"
          ? ((dev.cfg.guests || []) as GuestCfg[]).map((g) => ({ vmid: g.vmid, kind: g.kind, name: g.name, state: g.state, osKind: g.osKind }))
          : undefined,
        ssid: dev instanceof AccessPoint ? dev.wlan.ssid : undefined,
        wlanClients: dev instanceof AccessPoint ? dev.wlan.clients.length : undefined,
        wifiAp: dev instanceof Host && this.wifiApOf(id)
          ? this.nodes.get(this.wifiApOf(id)!)?.cfg.hostname
          : undefined,
        site: dev.cfg.site,
      });
    }
    const links: TopoLinkView[] = [];
    for (const l of this.links.values()) {
      if (l.hidden && !l.air) continue;
      const da = this.nodes.get(l.a.node)!, db = this.nodes.get(l.b.node)!;
      const pa = da.port(l.a.port)!, pb = db.port(l.b.port)!;
      // питание/консоль: линк жив, пока оба устройства под напряжением (operUp есть только у eth)
      const endsAlive = pa.portKind === "eth" || pb.portKind === "eth"
        ? pa.adminUp && pb.adminUp && pa.operUp && pb.operUp
        : da.powered && db.powered;
      links.push({
        id: l.id, fromNode: l.a.node, fromPort: l.a.port, toNode: l.b.node, toPort: l.b.port,
        up: l.up && endsAlive,
        aOper: pa.operUp, bOper: pb.operUp,
        type: l.type || "copper", length: l.length ?? 5,
        cable: l.cable, speedMbps: l.speedMbps,
        hidden: l.hidden,
        air: l.air,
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

  /** L3-путь от узла к IP: hops по таблицам маршрутизации + аннотации обработки на каждом узле */
  findPath(fromId: string, dstIp: string): {
    hops: { node: string; hostname: string; type: string; iface?: string; via?: string; detail?: string[] }[];
    complete: boolean;
    reason?: string;
  } {
    const hops: { node: string; hostname: string; type: string; iface?: string; via?: string; detail?: string[] }[] = [];
    const target = this.nodeByIp(dstIp);
    if (!target) return { hops, complete: false, reason: `Устройство с адресом ${dstIp} не найдено` };
    const visited = new Set<string>([fromId]);
    let cur = fromId;
    for (let step = 0; step < 14; step++) {
      const dev = this.nodes.get(cur);
      if (!dev) return { hops, complete: false, reason: "Устройство не найдено" };
      const detail: string[] = [];
      hops.push({ node: dev.id, hostname: dev.hostname, type: dev.type, detail });
      if (cur === target.id) {
        detail.push("кадр доставлен: обработка на приёмнике");
        return { hops, complete: true };
      }

      let next: string | undefined;
      let iface: string | undefined;
      let via: string | undefined;

      if (dev instanceof Host) {
        const p = dev.mainPort;
        const gw = p ? (p as any).gateway : undefined;
        const ip = p ? (p as any).ip : undefined;
        const pref = p ? (p as any).prefix : undefined;
        if (!ip || !pref) return { hops, complete: false, reason: `${dev.hostname}: нет IP-адреса` };
        detail.push(`IP ${ip}/${pref} на ${p?.name}`);
        if (dev.dhcpClient.bound) detail.push("адрес получен по DHCP (аренда активна)");
        const inSub = inSubnet(dstIp, ip, pref);
        const hop = inSub ? dstIp : gw;
        if (!hop) return { hops, complete: false, reason: `${dev.hostname}: нет маршрута (нет шлюза)` };
        detail.push(inSub ? "цель в локальной подсети → ARP напрямую"
          : `за пределами подсети → через шлюз ${gw}`);
        const target2 = this.nodeByIp(hop);
        if (!target2) return { hops, complete: false, reason: `шлюз ${hop} недостижим` };
        next = target2.id; via = hop;
        detail.push(`ARP ${hop}: ${dev.arpLookup(hop) ? "есть в кэше" : "будет запрос who-has"}`);
      } else if (dev instanceof Router || (dev instanceof SwitchL3 && dev.cfg.ipRouting)) {
        const r = (dev as Router).lookup(dstIp);
        if (!r) return { hops, complete: false, reason: `${dev.hostname}: нет маршрута к ${dstIp}` };
        iface = r.iface;
        const adLabel = r.type === "C" ? "connected" : r.type === "L" ? "local" : r.type === "S" ? "static" : `OSPF (AD ${r.ad ?? 110})`;
        detail.push(`маршрут: ${r.type} ${r.net}/${r.prefix} via ${r.nextHop || "—"} (${adLabel})`);
        if (r.iface) {
          const outPort = dev.port(r.iface);
          if (outPort) {
            const aclOut = (dev as Router).aclForIface(outPort, "out");
            if (aclOut) detail.push(`ACL ${aclOut.num} (out) применяется к ${r.iface}`);
            const nat = (dev.cfg as any).natOverload as { acl: number; outsideIf: string } | undefined;
            if (nat && nat.outsideIf === r.iface) detail.push(`NAT overload: src-адрес транслируется в адрес ${r.iface}`);
            for (const st of (dev.cfg as any).natStatic || []) detail.push(`NAT static: ${st.local} ↔ ${st.global}`);
          }
        } else {
          detail.push("интерфейс вывода определяется по next-hop (рекурсивный маршрут)");
        }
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
        if (dev instanceof Firewall) detail.push("зоны WAN/LAN/DMZ: трафик проверен политиками зон");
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
        detail.push(`VLAN ${iface ? (dev.port(iface)?.vlan || 1) : 1}, STP: forwarding`);
        detail.push("MAC-таблица: если адрес неизвестен — flooding на все порты VLAN");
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
        if (!dev || (dev.type !== "server" && dev.type !== "pi" && dev.type !== "nas")) return { pass: false, detail: "Сервер не найден" };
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
      case "vrrp-state": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const v = (dev as any).vrrp as { active: boolean; rows(): { iface: string; group: number; vip: string; state: string }[] } | undefined;
        if (!v?.active) return { pass: false, detail: `${dev.hostname}: VRRP не настроен` };
        const rows = v.rows().filter((r) => (!c.vip || r.vip === c.vip) && (!c.group || r.group === c.group));
        if (!rows.length) return { pass: false, detail: `${dev.hostname}: VRRP-группа с VIP ${c.vip ?? "(любой)"} не найдена` };
        const pass = rows.some((r) => r.state === c.state);
        return {
          pass,
          detail: `${dev.hostname}: ${rows.map((r) => `Grp ${r.group} (${r.vip}) → ${r.state}`).join(", ")}, ожидалось «${c.state}»`,
        };
      }
      case "ip-routing-enabled": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const pass = dev.type === "switch-l3" && !!dev.cfg.ipRouting;
        return { pass, detail: `${dev.hostname}: ip routing ${pass ? "включена" : "выключена"}` };
      }
      case "os-installed": {
        const dev = this.nodes.get(c.node!);
        if (!dev) return { pass: false, detail: "Устройство не найдено" };
        const os = (dev.cfg as any).os;
        if (!os || !(dev instanceof Host)) return { pass: false, detail: "ОС на этом устройстве не устанавливается (IOS-устройство)" };
        if (os.state !== "ready") return { pass: false, detail: `${dev.hostname}: ОС ${os.state === "installing" ? "устанавливается…" : "не установлена"}` };
        const pass = !c.os || os.kind === c.os || os.distro.toLowerCase().includes(c.os.toLowerCase());
        return { pass, detail: `${dev.hostname}: установлена ${os.distro}${c.os && !pass ? ` (ожидалось: ${c.os})` : ""}` };
      }
      case "vm-running": {
        const parent = this.nodes.get(c.node!);
        if (!parent) return { pass: false, detail: "Гипервизор не найден" };
        const g = ((parent.cfg.guests || []) as any[]).find((x) => x.vmid === c.vmid);
        if (!g) return { pass: false, detail: `${parent.hostname}: гость ${c.vmid} не существует` };
        const pass = g.state === "running";
        return { pass, detail: `${parent.hostname}: ${g.kind === "vm" ? "ВМ" : "CT"} ${c.vmid} (${g.name}) ${pass ? "запущена" : "остановлена"}` };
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
      if (dev.guestOf) continue;   // гости сериализуются внутри родителя
      if (dev.type === "proxmox") {
        this.syncGuests(id);
        // runtime mgmt-адрес vmbr0
        const vmbr = dev.port("vmbr0");
        if (vmbr) {
          dev.cfg.mgmt = {
            ip: (vmbr as any).ip || undefined,
            prefix: (vmbr as any).prefix || undefined,
            gateway: (vmbr as any).gateway || undefined,
            dns: ((dev as Proxmox).cfg.dnsServers?.length ? [...(dev as Proxmox).cfg.dnsServers!] : undefined),
          };
        }
      }
      nodes.push({
        id, type: dev.type, label: dev.label,
        position: (dev as any)._position || { x: 100, y: 100 },
        config: deepClone(dev.cfg),
      });
    }
    const links = [...this.links.values()].filter((l) => !l.hidden).map((l) => ({
      id: l.id, from: `${l.a.node}:${l.a.port}`, to: `${l.b.node}:${l.b.port}`,
      type: l.type || "copper", length: l.length, cable: l.cable, speedMbps: l.speedMbps,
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
  if (f.ethType === "lldp") return "LLDP";
  if (f.ethType === "ipv6" && f.ip6) {
    const c = f.ip6.icmpv6;
    if (f.ip6.proto6 === "ospfv3") return f.ip6.ospfv3?.kind === "hello" ? "OSPFv3 Hello" : "OSPFv3 LSA";
    if (c?.type === "echo") return "ICMPv6 Echo";
    if (c?.type === "echo-reply") return "ICMPv6 Reply";
    if (c?.type === "ns") return "NDP Solicitation";
    if (c?.type === "na") return "NDP Advertisement";
    if (c?.type === "unreachable") return "ICMPv6 Unreachable";
    if (c?.type === "time-exceeded") return "ICMPv6 TimeExceeded";
    return "IPv6";
  }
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
  if (f.ethType === "lldp") return "lldp";
  if (f.ethType === "ipv6" && f.ip6) {
    const c = f.ip6.icmpv6;
    if (f.ip6.proto6 === "ospfv3") return "ospf3";
    if (c?.type === "echo") return "icmp6-echo";
    if (c?.type === "echo-reply") return "icmp6-reply";
    if (c?.type === "ns" || c?.type === "na") return "ndp";
    if (c?.type === "unreachable" || c?.type === "time-exceeded") return "icmp-err";
    return null;
  }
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

/** подпись FX-пульса: что устройство делает с кадром (кратко, по-сетевому) */
function nodeFxLabel(f: Frame, peer: SimDevice): string {
  if (f.ethType === "arp") {
    const a = f.arp!;
    return a.op === "request"
      ? `ARP: who-has ${a.targetIp}?`
      : `ARP: ${a.senderIp} at ${a.senderMac}`;
  }
  if (f.ethType === "stp") return "STP: обработка BPDU";
  if (f.ethType === "lldp") return "LLDP: обновление соседа";
  if (f.ethType === "ipv6" && f.ip6) {
    const c = f.ip6.icmpv6;
    const t6 = c?.type;
    if (peer.type === "switch-l2" || peer.type === "ap") return "коммутация L2: flooding multicast IPv6";
    if (t6 === "ns") return "NDP: solicitation — владелец адреса отвечает NA";
    if (t6 === "na") return "NDP: advertisement — запись в кэш NDP";
    if (f.ip6.proto6 === "ospfv3") return "OSPFv3: обновление LSDB (IPv6)";
    if (t6 === "echo") return `ICMPv6 echo → генерация reply (hop ${f.ip6.hopLimit})`;
    if (t6 === "echo-reply") return "доставка ICMPv6 echo-reply приложению";
    if (t6 === "unreachable") return "ICMPv6 unreachable: маршрут/хост недоступен";
    if (t6 === "time-exceeded") return "ICMPv6 time-exceeded: hop limit исчерпан";
    return `пересылка IPv6: hop ${f.ip6.hopLimit} → ${f.ip6.hopLimit - 1}, поиск маршрута`;
  }
  const ip = f.ip!;
  const isL2 = peer.type === "switch-l2" || peer.type === "ap";
  const isL3sw = peer.type === "switch-l3" || peer.type === "proxmox";
  const isRouter = peer.type === "router" || peer.type === "firewall" || peer.type === "mikrotik" || peer.type === "cloud";
  const t = ip.icmp?.type;
  if (isL2) {
    const vlan = f.vlan ?? 1;
    return ip.proto === "udp" && ip.udp?.dhcp
      ? `DHCP ${ip.udp.dhcp.op}: flooding в VLAN ${vlan}`
      : `коммутация L2: изучение MAC, VLAN ${vlan}`;
  }
  if (isRouter) {
    const ttl = ip.ttl;
    return t === "echo" ? `ICMP echo → генерация reply (TTL ${ttl})`
      : t === "echo-reply" ? `доставка echo-reply приложению`
      : t === "unreachable" ? `ICMP unreachable: маршрут/хост недоступен`
      : t === "time-exceeded" ? `ICMP time-exceeded: TTL исчерпан`
      : `маршрутизация: TTL ${ttl} → ${ttl - 1}, поиск маршрута`;
  }
  if (isL3sw) {
    return ip.proto === "ospf" ? `OSPF: обновление LSDB`
      : t === "echo" ? `ICMP echo → reply (SVI)`
      : `коммутация L2/L3: VLAN ${f.vlan ?? 1}`;
  }
  // хосты
  if (ip.proto === "udp" && ip.udp?.dhcp) return `DHCP-клиент: ${ip.udp.dhcp.op}`;
  if (ip.proto === "udp" && ip.udp?.dns) return ip.udp.dns.op === "query" ? `DNS-запрос серверу` : `DNS-клиент: ответ получен`;
  if (ip.proto === "tcp") {
    const fl = ip.tcp?.flags || [];
    if (fl.includes("syn")) return `TCP: SYN → handshake`;
    if (fl.includes("rst")) return `TCP: RST — соединение отклонено`;
    if (ip.tcp?.http) return ip.tcp.http.kind === "request" ? `HTTP: обработка GET` : `HTTP: ответ клиенту`;
    return `TCP: доставка порту ${ip.tcp?.dstPort}`;
  }
  if (t === "echo") return `ICMP echo → генерация echo-reply`;
  if (t === "echo-reply") return `ping: RTT закрыт`;
  if (t === "unreachable") return `ping: назначение недостижимо`;
  if (t === "time-exceeded") return `traceroute: отклик промежуточного узла`;
  return "стек TCP/IP: обработка кадра";
}

function summaryOf(f: Frame): string {
  if (f.ethType === "arp") {
    const a = f.arp!;
    return a.op === "request"
      ? `Who has ${a.targetIp}? Tell ${a.senderIp}`
      : `${a.senderIp} is at ${a.senderMac}`;
  }
  if (f.ethType === "stp") return `STP BPDU`;
  if (f.ethType === "lldp") return `LLDP advertisement: ${f.lldp?.sysName || "?"} (${f.lldp?.portId || "?"})`;
  if (f.ethType === "ipv6" && f.ip6) {
    const g = f.ip6;
    const c = g.icmpv6;
    if (g.proto6 === "ospfv3") return g.ospfv3?.kind === "hello" ? `OSPFv3 hello RID ${g.ospfv3.routerId} → ff02::5` : `OSPFv3 LSA от RID ${g.ospfv3?.routerId || "?"}`;
    if (c?.type === "ns") return `Кто имеет ${c.target}? (NS)`;
    if (c?.type === "na") return `${c.target} is at ${c.targetMac} (NA)`;
    if (c?.type === "echo") return `${g.srcIp6} → ${g.dstIp6} echo request, hopLimit ${g.hopLimit}`;
    if (c?.type === "echo-reply") return `${g.srcIp6} → ${g.dstIp6} echo reply, hopLimit ${g.hopLimit}`;
    if (c?.type === "unreachable") return `ICMPv6 unreachable ${g.srcIp6} → ${g.dstIp6}`;
    if (c?.type === "time-exceeded") return `ICMPv6 time-exceeded (hop limit истёк)`;
    return `${g.srcIp6} → ${g.dstIp6} IPv6`;
  }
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
  const host = hostname.replace(/\s+/g, "-");
  if (type === "mikrotik") {
    // заводская конфигурация RouterOS: ether1 — WAN с DHCP-клиентом, LAN 192.168.88.1/24
    return {
      hostname: host,
      interfaces: [
        { name: "ether1", up: true, dhcp: true },
        { name: "ether2", up: true, ip: "192.168.88.1", prefix: 24 },
        { name: "ether3", up: true },
        { name: "ether4", up: true },
        { name: "ether5", up: true },
      ],
      routes: [],
      dnsServers: [],
      dhcpClientIfs: ["ether1"],
    };
  }
  if (type === "router" || type === "firewall") {
    return {
      hostname: host,
      interfaces: ethPortsOf(specOf(type)).map((p) => ({ name: p.name, up: false })),
      routes: [],
    };
  }
  if (type === "switch-l2" || type === "switch-l3") {
    return {
      hostname: host,
      vlans: [{ id: 1, name: "default" }],
      interfaces: [],
      ...(type === "switch-l3" ? { ipRouting: false } : {}),
    };
  }
  if (type === "proxmox") {
    return {
      hostname: host,
      interfaces: [{ name: "eno1", up: true }],
      mgmt: {},
      guests: [],
    };
  }
  if (type === "pdu") {
    return {
      hostname: host,
      interfaces: [],
    };
  }
  if (type === "printer") {
    return {
      hostname: host,
      interfaces: [{ name: "eth0", up: true }],
    };
  }
  if (type === "ap") {
    return {
      hostname: host,
      vlans: [{ id: 1, name: "default" }],
      interfaces: [],
      wlan: { ssid: "SA-Labs-WiFi", wpa2: "salabs2024", channel: 6, clients: [] },
    };
  }
  if (type === "cloud") {
    return {
      hostname: host,
      interfaces: [
        { name: "Gi0/0", up: true, ip: "100.64.0.1", prefix: 10 },
        { name: "Gi0/1", up: false },
        { name: "Gi0/2", up: false },
        { name: "Gi0/3", up: false },
      ],
      routes: [],
      dhcpPools: [{
        id: "subscriber",
        network: "100.64.0.0",
        mask: "255.192.0.0",
        defaultRouter: "100.64.0.1",
        dnsServer: "8.8.8.8",
        start: "100.64.10.10",
        end: "100.64.10.200",
        leaseMin: 60,
      }],
    };
  }
  // хосты: порты из спецификации аппаратуры
  return {
    hostname: host,
    interfaces: ethPortsOf(specOf(type)).map((p) => ({ name: p.name, up: true })),
  };
}

/** службы гостя Proxmox из списка GuestCfg.services */
function buildGuestServices(g: GuestCfg): any {
  const s: any = {};
  for (const u of ["sshd", "nginx", "named", "dhcpd"] as const) {
    s[u] = {
      running: g.services?.includes(u) ?? (u === "sshd"),
      ...(u === "nginx" ? { index: `<!doctype html>\n<html>\n  <head><title>${g.name}</title></head>\n  <body><h1>${g.name}</h1><p>Гость ${g.kind.toUpperCase()} ${g.vmid} на Proxmox VE (SA Labs)</p></body>\n</html>` } : {}),
      ...(u === "named" ? { records: g.records ? { ...g.records } : {} } : {}),
      ...(u === "dhcpd" ? { interface: "eth0", start: "", end: "", prefix: 24, gateway: "" } : {}),
    };
  }
  return s;
}
