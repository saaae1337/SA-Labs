/* SA Labs — ПК / Сервер (Linux, iproute2-стиль CLI) */
import {
  Frame, IcmpPacket, NodeCfg, inSubnet, networkOf,
} from "../core";
import { Port, SimDevice } from "./base";

interface ActivePing {
  dst: string;
  count: number;          // 0 = бесконечно
  interval: number;
  seq: number;
  sentAt: Map<number, number>;
  received: number;
  times: number[];
  unreachable: number;
  startedAt: number;
  out: (s: string) => void;
  onDone?: () => void;
  finished: boolean;
}

export class Host extends SimDevice {
  user = "user";
  activePing: ActivePing | null = null;
  staticRoutes: { net: string; pref: number; via: string }[] = [];

  applyLabConfig(cfg: NodeCfg): void {
    this.activePing = null;
    this.staticRoutes = [];
    this.arp.clear();
    for (const i of cfg.interfaces) {
      if (!this.ports.has(i.name)) {
        this.ports.set(i.name, {
          name: i.name, mac: "", adminUp: true, operUp: false,
          counters: { rx: 0, tx: 0, errors: 0, drops: 0 },
        });
      }
    }
    for (const i of cfg.interfaces) {
      const p = this.ports.get(i.name)!;
      if (i.mac) p.mac = i.mac;
      (p as any).ip = i.ip || undefined;
      (p as any).prefix = i.prefix || (i.ip ? 24 : undefined);
      (p as any).gateway = i.gateway || undefined;
      p.adminUp = i.up !== false;
    }
    this.cli.mode = "sh";
  }

  linkMsg(p: Port, up: boolean): string | null {
    return up ? `eth0: link becomes ready` : null;
  }

  get mainPort(): Port | undefined { return this.portList()[0]; }

  ipOfPort(p: Port): string | undefined { return (p as any).ip; }
  prefixOfPort(p: Port): number | undefined { return (p as any).prefix; }
  myIpOnPort(p: Port): string[] { return (p as any).ip ? [(p as any).ip] : []; }

  /* ---------------- отправка IP ---------------- */

  routeSend(dstIp: string, icmp: IcmpPacket, size: number): { ok: boolean; err?: "no-address" | "no-route" | "down" } {
    const p = this.mainPort;
    if (!p || !p.adminUp || !p.operUp) return { ok: false, err: "down" };
    const ip = (p as any).ip, pref = (p as any).prefix;
    if (!ip || !pref) return { ok: false, err: "no-address" };
    const nextHop = inSubnet(dstIp, ip, pref) ? dstIp : (p as any).gateway;
    if (!nextHop) return { ok: false, err: "no-route" };
    const frame: Frame = {
      srcMac: p.mac, dstMac: "FFFF.FFFF.FFFF", ethType: "ipv4",
      bytes: 14 + 20 + size,
      ip: { srcIp: ip, dstIp, ttl: 64, proto: "icmp", icmp },
    };
    this.arpSend(p.name, nextHop, frame, ip);
    return { ok: true };
  }

  /* ---------------- ping ---------------- */

  pingStart(dst: string, count: number, out: (s: string) => void, interval = 1000, onDone?: () => void): boolean {
    if (this.activePing && !this.activePing.finished) return false;
    const p = this.mainPort;
    const ip = p ? (p as any).ip : undefined;
    if (!ip) {
      out(`ping: connect: Network is unreachable`);
      if (onDone) onDone();
      return true;
    }
    this.activePing = {
      dst, count, interval, seq: 0, sentAt: new Map(),
      received: 0, times: [], unreachable: 0,
      startedAt: this.ctx.now(), out, onDone, finished: false,
    };
    out(`PING ${dst} (${dst}) 56(84) bytes of data.`);
    this.scheduleSend();
    return true;
  }

  private scheduleSend(): void {
    const ap = this.activePing!;
    if (ap.finished) return;
    if (ap.count > 0 && ap.seq >= ap.count) { this.pingFinish(); return; }
    this.ctx.scheduleLocal(ap.seq === 0 ? 0 : ap.interval, this.id, () => this.pingSendSeq());
  }

  private pingSendSeq(): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    ap.seq += 1;
    const seq = ap.seq;
    ap.sentAt.set(seq, this.ctx.now());
    const res = this.routeSend(ap.dst, { type: "echo", id: 1, seq, size: 56 }, 56);
    if (!res.ok) {
      ap.sentAt.delete(seq);
      ap.unreachable += 1;
      ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination ${res.err === "no-route" ? "Net Unreachable" : "Host Unreachable"}`);
      this.afterSeq(seq, false);
      return;
    }
    this.ctx.scheduleLocal(2000, this.id, () => {
      if (ap.sentAt.has(seq)) {
        ap.sentAt.delete(seq);
        this.afterSeq(seq, false);
      }
    }, `ping-wait:${this.id}:${seq}`);
  }

  private afterSeq(_seq: number, _gotReply = true): void {
    const ap = this.activePing;
    if (!ap || ap.finished) return;
    if (ap.count > 0 && ap.seq >= ap.count) {
      if (ap.sentAt.size === 0) this.pingFinish();
      return;
    }
    this.scheduleSend();
  }

  onEchoReply(seq: number, ttl: number, from: string): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    const sentAt = ap.sentAt.get(seq)!;
    ap.sentAt.delete(seq);
    ap.received += 1;
    const rtt = Math.max(0.1, this.ctx.now() - sentAt);
    ap.times.push(rtt);
    ap.out(`64 bytes from ${from}: icmp_seq=${seq} ttl=${ttl} time=${rtt.toFixed(1)} ms`);
    this.afterSeq(seq, true);
  }

  onUnreachableNotify(seq: number): void {
    const ap = this.activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq)) return;
    ap.sentAt.delete(seq);
    ap.unreachable += 1;
    ap.out(`From ${this.ipOfPort(this.mainPort!) || "0.0.0.0"} icmp_seq=${seq} Destination Host Unreachable`);
    this.afterSeq(seq, false);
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
    for (let i = 1; i <= ap.seq; i++) {
      // снять все таймауты
      this.ctx.removeLocal(`ping-wait:${this.id}:${i}`);
    }
    const total = ap.count || ap.seq || 1;
    const lost = total - ap.received;
    const loss = Math.round((lost / total) * 100);
    const dur = Math.round((this.ctx.now() - ap.startedAt) / 1000) * 1000;
    ap.out("");
    ap.out(`--- ${ap.dst} ping statistics ---`);
    ap.out(`${total} packets transmitted, ${ap.received} received, ${loss}% packet loss, time ${dur}ms`);
    if (ap.times.length) {
      const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
      const avg = ap.times.reduce((a, b) => a + b, 0) / ap.times.length;
      ap.out(`rtt min/avg/max = ${mn.toFixed(1)}/${avg.toFixed(1)}/${mx.toFixed(1)} ms`);
    }
    this.lastPingStats = { sent: total, received: ap.received };
    this.activePing = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
    if (ap.onDone) ap.onDone();
  }

  /* ---------------- входящие кадры ---------------- */

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName)!;
    p.counters.rx += 1;
    if (frame.ethType === "arp") { this.handleArp(frame, p); return; }
    if (frame.ethType !== "ipv4" || !frame.ip) return;
    const pkt = frame.ip;
    if (pkt.dstIp !== (p as any).ip) return;
    if (pkt.icmp.type === "echo") {
      const rep: IcmpPacket = { type: "echo-reply", id: pkt.icmp.id, seq: pkt.icmp.seq, size: pkt.icmp.size };
      const r = this.routeSend(pkt.srcIp, rep, pkt.icmp.size);
      if (!r.ok) {
        this.ctx.capture({
          srcNode: this.id, srcPort: inPortName, dstNode: (frame as any)._srcNode || "?", dstPort: "?",
          outcome: "dropped", dropReason: "no route", proto: "ICMP",
          summary: `${this.cfg.hostname}: не могу ответить на echo от ${pkt.srcIp} — нет маршрута/шлюза`,
          length: frame.bytes, frame,
        });
      }
    } else if (pkt.icmp.type === "echo-reply") {
      this.onEchoReply(pkt.icmp.seq, pkt.ttl, pkt.srcIp);
    } else if (pkt.icmp.type === "unreachable") {
      this.onUnreachableNotify(pkt.icmp.seq);
    }
  }

  /* ---------------- CLI (Linux) ---------------- */

  cliPrompt(): string {
    return `${this.user}@${this.cfg.hostname}:~$ `;
  }

  cliExec(line: string): string[] {
    const argv = line.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    if (!argv.length) return out;
    const c = argv[0];

    if (c === "clear") { out.push("%%CLEAR%%"); return out; }

    if (c === "help") {
      out.push(
        "Доступные команды (Linux-подобный CLI):",
        "  ip addr [show|add|del]       — адреса интерфейсов",
        "  ip link [set eth0 up|down]   — состояние интерфейсов",
        "  ip route [show|add|del]      — таблица маршрутизации",
        "  ip neigh [show|flush]        — ARP-таблица (соседи)",
        "  ping <ip> [-c N]             — проверить связность (Ctrl+C — стоп)",
        "  arp [-a]                     — ARP-таблица (старый синтаксис)",
        "  hostname [имя]               — показать/сменить имя узла",
        "  clear                        — очистить экран",
        "  exit                         — закрыть сессию",
      );
      return out;
    }

    if (c === "hostname") {
      if (argv[1]) { this.cfg.hostname = argv[1]; out.push(""); }
      else out.push(this.cfg.hostname);
      return out;
    }

    if (c === "exit") { out.push("logout"); return out; }
    if (c === "ping") return this.cmdPing(argv);
    if (c === "arp") return this.cmdNeigh(argv);

    if (c === "ip") {
      const sub = argv[1];
      if (sub === "addr" || sub === "a" || sub === "address") return this.cmdAddr(argv.slice(2));
      if (sub === "link" || sub === "l") return this.cmdLink(argv.slice(2));
      if (sub === "route" || sub === "r") return this.cmdRoute(argv.slice(2));
      if (sub === "neigh" || sub === "neighbor") return this.cmdNeigh(argv.slice(2));
      out.push(`Object "${sub || ""}" is unknown, try "ip help".`);
      return out;
    }

    out.push(`bash: ${c}: command not found (введите help)`);
    return out;
  }

  private cmdPing(argv: string[]): string[] {
    const out: string[] = [];
    let dst: string | null = null;
    let count = 0;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === "-c") {
        count = parseInt(argv[++i], 10);
        if (!(count > 0)) { out.push("ping: bad timing option '-c'"); return out; }
      } else if (!dst) dst = argv[i];
    }
    if (!dst) { out.push("ping: usage error: Destination address required"); return out; }
    const ok = this.pingStart(dst, count, (s) => this.ctx.consoleOut(this.id, s, true), 1000);
    if (!ok) out.push("(предыдущий ping ещё выполняется — Ctrl+C)");
    return out;
  }

  private portStateStr(p: Port): string {
    if (!p.adminUp) return "DOWN";
    if (!p.operUp) return "NO-CARRIER";
    return "UP";
  }

  private cmdAddr(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix;
    const sub = !argv[0] || argv[0] === "show" ? "show" : argv[0];

    if (sub === "show") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000");
      out.push("    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00");
      out.push("    inet 127.0.0.1/8 scope host lo");
      out.push("       valid_lft forever preferred_lft forever");
      const flags = `BROADCAST,MULTICAST,${p.adminUp ? (p.operUp ? "UP,LOWER_UP" : "UP") : "DOWN"}`;
      out.push(`2: ${p.name}: <${flags}> mtu 1500 qdisc fq state ${this.portStateStr(p)} group default qlen 1000`);
      out.push(`    link/ether ${p.mac} brd ff:ff:ff:ff:ff:ff`);
      if (ip) {
        out.push(`    inet ${ip}/${pref} brd ${broadcastOf(ip, pref)} scope global ${p.name}`);
        out.push("       valid_lft forever preferred_lft forever");
      }
      return out;
    }

    if (sub === "add" || sub === "del") {
      const cidr = argv[1], dev = argv[3];
      if (!cidr || dev !== p.name || !/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(cidr)) {
        out.push('Usage: ip addr { add | del } <ip>/<prefix> dev eth0');
        return out;
      }
      const [a, pl] = cidr.split("/");
      const prefix = parseInt(pl, 10);
      if (prefix < 1 || prefix > 32) { out.push("Error: inet prefix is invalid"); return out; }
      if (sub === "add") {
        if (ip) { out.push("RTNETLINK answers: File exists"); return out; }
        (p as any).ip = a; (p as any).prefix = prefix;
        upsertIface(this.cfg, p.name, { ip: a, prefix });
      } else {
        if (!ip || ip !== a || prefix !== (p as any).prefix) {
          out.push("Cannot assign specified address: Requested address not available");
          return out;
        }
        (p as any).ip = undefined; (p as any).prefix = undefined;
        (p as any).gateway = undefined;
        upsertIface(this.cfg, p.name, { ip: undefined, prefix: undefined, gateway: undefined });
      }
      out.push("");
      return out;
    }

    out.push('Usage: ip addr [ show | add | del <ip>/<prefix> dev eth0 ]');
    return out;
  }

  private cmdLink(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    if (!argv.length || argv[0] === "show") {
      out.push("1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN mode DEFAULT group default qlen 1000");
      out.push(`2: ${p.name}: <BROADCAST,MULTICAST,${p.adminUp && p.operUp ? "UP,LOWER_UP" : p.adminUp ? "UP" : "DOWN"}> mtu 1500 qdisc fq state ${this.portStateStr(p)} mode DEFAULT group default qlen 1000`);
      out.push(`    link/ether ${p.mac} brd ff:ff:ff:ff:ff:ff`);
      return out;
    }
    if (argv[0] === "set") {
      const dev = argv[1];
      if (dev !== p.name) { out.push(`Cannot find device "${dev}"`); return out; }
      if (argv[2] === "up") { p.adminUp = true; upsertIface(this.cfg, p.name, { up: true }); this.recalcOper(); out.push(""); return out; }
      if (argv[2] === "down") { p.adminUp = false; upsertIface(this.cfg, p.name, { up: false }); this.recalcOper(); out.push(""); return out; }
      out.push('Usage: ip link set eth0 { up | down }');
      return out;
    }
    out.push('Usage: ip link [ show | set eth0 { up | down } ]');
    return out;
  }

  private cmdRoute(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    const ip = (p as any).ip, pref = (p as any).prefix, gw = (p as any).gateway;
    const sub = !argv[0] || argv[0] === "show" ? "show" : argv[0];

    if (sub === "show") {
      if (gw) out.push(`default via ${gw} dev ${p.name}`);
      for (const r of this.staticRoutes) out.push(`${r.net}/${r.pref} via ${r.via} dev ${p.name}`);
      if (ip) out.push(`${networkOf(ip, pref)}/${pref} dev ${p.name} proto kernel scope link src ${ip}`);
      if (!out.length) out.push("(таблица маршрутизации пуста — назначьте адрес интерфейсу)");
      return out;
    }

    if (sub === "add") {
      if (!ip) { out.push("RTNETLINK answers: Network is unreachable"); return out; }
      const rest = argv.slice(1);
      let net: string | null = null, pl: number | null = null, via: string | null = null, isDefault = false;
      if (rest[0] === "default") isDefault = true;
      else if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(rest[0] || "")) { const [a, b] = rest[0].split("/"); net = a; pl = parseInt(b, 10); }
      else { out.push('Usage: ip route add [ default | <net>/<prefix> ] via <ip>'); return out; }
      const vi = rest.indexOf("via");
      if (vi >= 0 && rest[vi + 1]) via = rest[vi + 1];
      if (!via || !/^\d+\.\d+\.\d+\.\d+$/.test(via)) { out.push('Usage: ip route add [ default | <net>/<prefix> ] via <ip>'); return out; }
      if (isDefault) {
        (p as any).gateway = via;
        upsertIface(this.cfg, p.name, { gateway: via });
        out.push("");
        return out;
      }
      if (this.staticRoutes.some((r) => r.net === net && r.pref === pl)) { out.push("RTNETLINK answers: File exists"); return out; }
      this.staticRoutes.push({ net: net!, pref: pl!, via });
      out.push("");
      return out;
    }

    if (sub === "del" || sub === "delete") {
      const rest = argv.slice(1);
      if (rest[0] === "default") {
        if (!gw) { out.push("RTNETLINK answers: No such process"); return out; }
        (p as any).gateway = undefined;
        upsertIface(this.cfg, p.name, { gateway: undefined });
        out.push("");
        return out;
      }
      if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(rest[0] || "")) {
        const [a, b] = rest[0].split("/");
        const idx = this.staticRoutes.findIndex((r) => r.net === a && r.pref === parseInt(b, 10));
        if (idx < 0) { out.push("RTNETLINK answers: No such process"); return out; }
        this.staticRoutes.splice(idx, 1);
        out.push("");
        return out;
      }
      out.push('Usage: ip route del [ default | <net>/<prefix> ]');
      return out;
    }

    out.push('Usage: ip route [ show | add | del ]');
    return out;
  }

  private cmdNeigh(argv: string[]): string[] {
    const out: string[] = [];
    const p = this.mainPort!;
    if (argv.includes("flush")) {
      this.arp.clear();
      out.push("");
      return out;
    }
    const now = this.ctx.now();
    for (const [ip, e] of [...this.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }))) {
      const state = e.expires > now ? "REACHABLE" : "STALE";
      out.push(`${ip} dev ${p.name} lladdr ${e.mac} ${state}`);
    }
    return out;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    const CMDS = ["ip", "ping", "help", "clear", "hostname", "arp", "exit"];
    const tokens = line.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
    if (tokens.length <= 1) {
      const cands = CMDS.filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
      if (cands.length > 1) return { lines: cands };
      return {};
    }
    const t0 = tokens[0];
    if (t0 === "ip") {
      const objs = ["addr", "link", "route", "neigh"];
      if (tokens.length === 2) {
        const cands = objs.filter((o) => o.startsWith(last));
        if (cands.length === 1) return { completed: tokens[0] + " " + cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
        return {};
      }
      const sub = tokens[1];
      if (tokens.length === 3 && objs.includes(sub)) {
        const acts = sub === "link" ? ["set"] : sub === "neigh" ? ["show", "flush"] : ["show", "add", "del"];
        const cands = acts.filter((a) => a.startsWith(last));
        if (cands.length === 1) return { completed: tokens.slice(0, 2).join(" ") + " " + cands[0] + " ", lines: [] };
        if (cands.length > 1) return { lines: cands };
      }
      return {};
    }
    if (t0 === "ping") {
      if (tokens.length === 2 && "-c".startsWith(last) && last) return { completed: "-c ", lines: [] };
      return {};
    }
    const cands = CMDS.filter((x) => x.startsWith(line.trim().toLowerCase()));
    if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
    if (cands.length > 1) return { lines: cands };
    return {};
  }

  cliHelp(line: string): string[] {
    const tokens = line.replace(/\?$/, "").trim().split(/\s+/).filter(Boolean);
    if (tokens.length <= 1) {
      return [
        "ip        — адреса, линки, маршруты, ARP",
        "ping      — ICMP-проверка связности (Ctrl+C — остановить)",
        "arp       — ARP-таблица",
        "hostname  — имя узла",
        "clear     — очистить экран",
        "help      — список команд",
      ];
    }
    if (tokens[0] === "ip") return [
      "ip addr   [show|add <ip>/<prefix> dev eth0|del <ip>/<prefix> dev eth0]",
      "ip link   [show|set eth0 up|down]",
      "ip route  [show|add default via <ip>|add <net>/<prefix> via <ip>|del ...]",
      "ip neigh  [show|flush]",
    ];
    if (tokens[0] === "ping") return ["ping <ip> [-c N] — отправить ICMP-запросы"];
    return [];
  }
}

function upsertIface(cfg: NodeCfg, name: string, patch: any): void {
  let ic = cfg.interfaces.find((x) => x.name === name);
  if (!ic) { ic = { name }; cfg.interfaces.push(ic); }
  Object.assign(ic, patch);
  for (const k of Object.keys(ic)) if ((ic as any)[k] === undefined) delete (ic as any)[k];
}

function broadcastOf(ip: string, pref: number): string {
  const n = ip.split(".").reduce((acc, o) => (acc << 8) + (parseInt(o, 10) & 255), 0) >>> 0;
  const mask = pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0;
  const b = (n | (~mask >>> 0)) >>> 0;
  return [(b >>> 24) & 255, (b >>> 16) & 255, (b >>> 8) & 255, b & 255].join(".");
}
