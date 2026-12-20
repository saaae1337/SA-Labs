/* SA Labs — MikroTik hEX (RouterOS 7): аутентичный CLI с деревом меню
   (/ip address, /interface print, .. и /), ping в формате RouterOS,
   masquerade NAT, DHCP-клиент, /export, WebFig (:80).
   Плоскость данных (ARP, IPv4, ICMP, форвардинг, NAT, DHCP) унаследована
   от Router — команды по-настоящему влияют на сеть. */
import { Frame, NodeCfg, networkOf } from "../core";
import { Router } from "./router";
import { Port } from "./base";
import { DhcpLease } from "./dhcp";

type RosNode = {
  name: string;
  help: string;
  children?: RosNode[];
  exec?: (d: Mikrotik, args: string[], path: string[]) => string[];
};

const VERSION = "7.14.3 (stable)";
const BOARD = "RB750Gr3";

function nowUptime(d: Mikrotik): string {
  const secs = Math.max(0, Math.floor(d.ctx.now() / 1000));
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return `${h}h${String(m).padStart(2, "0")}m${String(s).padStart(2, "0")}s`;
}

function ipIfOf(d: Router, name: string): { ip?: string; prefix?: number; port?: Port } {
  const port = d.portList().find((p) => p.name === name);
  if (!port) return {};
  return { ip: (port as any).ip, prefix: (port as any).prefix, port };
}

/** адреса интерфейсов как записи RouterOS */
function addrEntries(d: Router): { n: number; addr: string; iface: string; net: string }[] {
  const out: { n: number; addr: string; iface: string; net: string }[] = [];
  let i = 0;
  for (const p of d.portList()) {
    const ip = (p as any).ip as string | undefined;
    const pref = (p as any).prefix ?? 24;
    if (ip) out.push({ n: i++, addr: `${ip}/${pref}`, iface: p.name, net: networkOf(ip, pref) });
  }
  return out;
}

export class Mikrotik extends Router {
  /* ---------------- аппаратный бридж LAN-портов (как у настоящего hEX) ----------------
     ether2–ether5 объединены свитч-чипом: кадры между ними ходят на L2 без
     маршрутизации. ether1 — изолированный WAN. */
  private lanMac = new Map<string, string>();   // mac → порт моста

  private isLanPort(name: string): boolean {
    return /^ether[2-5]$/.test(name);
  }

  handleFrame(frame: Frame, inPortName: string): void {
    if (!this.isLanPort(inPortName)) { super.handleFrame(frame, inPortName); return; }
    // LLDP: потребляем, не ретранслируем (802.1D не пересылает 01:80.C2:00:00:0E)
    if (frame.ethType === "lldp" && frame.lldp) { this.lldpRecv(frame.lldp, inPortName); return; }
    if (frame.srcMac) this.lanMac.set(frame.srcMac, inPortName);
    const inMac = this.ports.get(inPortName)?.mac;
    const toMe = !!inMac && frame.dstMac === inMac;
    const bcast = frame.dstMac === "FFFF.FFFF.FFFF";
    if (frame.ethType === "arp" || bcast || (!toMe && !this.lanMac.has(frame.dstMac))) {
      /* ARP/broadcast/неизвестный unicast — рассылка по портам моста */
      for (const p of this.portList()) {
        if (!this.isLanPort(p.name) || p.name === inPortName || !p.operUp) continue;
        this.ctx.sendFrame(this.id, p.name, frame);
      }
    } else if (!toMe) {
      /* известный unicast не для роутера — чистый L2-транзит через мост */
      const out = this.lanMac.get(frame.dstMac)!;
      if (out !== inPortName && this.ports.get(out)?.operUp) this.ctx.sendFrame(this.id, out, frame);
      return;
    }
    super.handleFrame(frame, inPortName);
  }

  /* ---------------- конфигурация ---------------- */

  applyLabConfig(cfg: NodeCfg): void {
    /* заводская конфигурация RouterOS hEX: если в лабе не задан НИ ОДНОГО адреса —
       ether1 получает DHCP-клиента провайдера, LAN-мост — 192.168.88.1/24 (как из коробки) */
    const hasIp = cfg.interfaces.some((x) => (x as any).ip);
    if (!hasIp) {
      if (!cfg.interfaces.some((x) => x.name === "ether1")) cfg.interfaces.push({ name: "ether1", up: true, dhcp: true });
      if (!cfg.interfaces.some((x) => x.name === "ether2")) cfg.interfaces.push({ name: "ether2", ip: "192.168.88.1", prefix: 24, up: true });
    }
    super.applyLabConfig(cfg);
    this.cli.mode = "ros";
    /* у настоящего hEX LAN-порты свитч-чипа включены из коробки — включаем все,
       не упомянутые явно в конфиге лабы (ether1 остаётся как задано) */
    for (const name of ["ether2", "ether3", "ether4", "ether5"]) {
      if (cfg.interfaces.some((x) => x.name === name)) continue;
      const p = this.ports.get(name);
      if (p && !p.adminUp) {
        p.adminUp = true;
        cfg.interfaces = cfg.interfaces || [];
        cfg.interfaces.push({ name, up: true });
      }
    }
    // masquerade из сохранённой лаборатории
    const ros = (cfg as any).rosMasq;
    if (ros?.outInterface) this.applyMasquerade(ros.outInterface);
    /* RouterOS hEX из коробки: masquerade на WAN (ether1), если в лабе не задан свой NAT */
    if (!ros?.outInterface && !(cfg as any).natOverload) this.applyMasquerade("ether1");
    this.recomputeConnected();
  }

  /** RouterOS dhcp-client add-default-route=yes: шлюз из аренды → маршрут по умолчанию */
  protected onDhcpLease(iface: string, lease: DhcpLease): void {
    if (!lease.gateway) return;
    this.routes = this.routes.filter((r) => !(r.type === "S" && r.net === "0.0.0.0" && r.prefix === 0));
    this.routes.unshift({ net: "0.0.0.0", prefix: 0, nextHop: lease.gateway, ad: 1, metric: 0, type: "S" });
    (this.cfg as any).routes = this.routes.filter((x) => x.type === "S")
      .map((x) => ({ dest: x.net, mask: maskOf(x.prefix), nextHop: x.nextHop, distance: 1 }));
    this.ctx.log("info", `${this.cfg.hostname}: default route via ${lease.gateway} (${iface}, dhcp-client)`, this.id);
    void iface;
  }

  /** masquerade → родной NAT-движок Router (acl 99 «разрешить всё» + overload) */
  applyMasquerade(outIf: string): boolean {
    if (!this.ports.has(outIf)) return false;
    // роль интерфейсов для NAT: out-interface — «outside», остальные eth — «inside»
    for (const ic of (this.cfg as any).interfaces) {
      const p = this.ports.get(ic.name);
      if (p && p.portKind === "eth") ic.nat = ic.name === outIf ? "outside" : "inside";
    }
    this.acls.set(99, [{ action: "permit", proto: "ip", src: "0.0.0.0", srcWc: "255.255.255.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }]);
    (this.cfg as any).acls = { ...(this.cfg as any).acls, 99: this.acls.get(99) };
    this.natOverload = { acl: 99, outsideIf: outIf };
    (this.cfg as any).natOverload = { acl: 99, outsideIf: outIf };
    (this.cfg as any).rosMasq = { outInterface: outIf };
    this.syncNatAcl();
    return true;
  }

  clearMasquerade(): void {
    this.natOverload = null;
    for (const ic of (this.cfg as any).interfaces) delete ic.nat;
    delete (this.cfg as any).natOverload;
    delete (this.cfg as any).rosMasq;
    this.syncNatAcl();
  }

  /* ---------------- ping в стиле RouterOS ---------------- */

  rosPingStart(dst: string, count: number, out: (s: string) => void): boolean {
    if ((this as any).activePing && !(this as any).activePing.finished) return false;
    (this as any).activePing = {
      dst, seq: 0, count, interval: 1000, sentAt: new Map(), results: [], times: [],
      out, startedAt: this.ctx.now(), finished: false,
    };
    out("                          SEQ HOST                                     SIZE TTL TIME       STATUS");
    this.rosPingNext();
    return true;
  }

  private rosPingNext(): void {
    const ap = (this as any).activePing;
    if (!ap || ap.finished) return;
    if (ap.seq >= ap.count) { this.rosPingFinish(); return; }
    const delay = ap.seq === 0 ? 0 : ap.interval;
    this.ctx.scheduleLocal(delay, this.id, () => {
      const ap2 = (this as any).activePing;
      if (!ap2 || ap2.finished) return;
      ap2.seq += 1;
      const seq = ap2.seq - 1;
      const sentAt = this.ctx.now();
      ap2.sentAt.set(seq, sentAt);
      const ok = this.sendEcho(ap2.dst, seq + 1);
      if (!ok) {
        ap2.sentAt.delete(seq);
        ap2.results.push(false);
        ap2.out(`    ${String(seq).padStart(2, " ")} ${ap2.dst.padEnd(36)}                                   no route to host`);
        this.rosPingMaybeNext();
        return;
      }
      this.ctx.scheduleLocal(2000, this.id, () => {
        if (ap2.sentAt.has(seq)) {
          ap2.sentAt.delete(seq);
          ap2.results.push(false);
          ap2.out(`    ${String(seq).padStart(2, " ")} ${ap2.dst.padEnd(36)}                                   timeout`);
          this.rosPingMaybeNext();
        }
      }, `ros-ping-wait:${this.id}:${seq}`);
    });
  }

  private rosPingMaybeNext(): void {
    const ap = (this as any).activePing;
    if (!ap || ap.finished) return;
    if (ap.seq >= ap.count && ap.sentAt.size === 0) { this.rosPingFinish(); return; }
    if (ap.seq < ap.count) this.rosPingNext();
  }

  onPingReply(seq: number, ttl: number, from: string): void {
    const ap = (this as any).activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq - 1)) return;
    const sentAt = ap.sentAt.get(seq - 1)!;
    ap.sentAt.delete(seq - 1);
    ap.results.push(true);
    ap.times.push(Math.round(Math.max(1, this.ctx.now() - sentAt)));
    ap.out(`    ${String(seq - 1).padStart(2, " ")} ${from.padEnd(36)} ${String(56).padStart(4)} ${String(ttl).padStart(3)} ${String(Math.max(1, Math.round(this.ctx.now() - sentAt))).padStart(3)}ms`);
    this.rosPingMaybeNext();
  }

  onPingUnreachable(seq: number): void {
    const ap = (this as any).activePing;
    if (!ap || ap.finished || !ap.sentAt.has(seq - 1)) return;
    ap.sentAt.delete(seq - 1);
    ap.results.push(false);
    ap.out(`    ${String(seq - 1).padStart(2, " ")} ${ap.dst.padEnd(36)}                                   host unreachable`);
    this.rosPingMaybeNext();
  }

  private rosPingFinish(): void {
    const ap = (this as any).activePing;
    if (!ap || ap.finished) return;
    ap.finished = true;
    const ok = ap.results.filter(Boolean).length;
    const loss = Math.round(((ap.count - ok) / ap.count) * 100);
    let tail = "";
    if (ap.times.length) {
      const mn = Math.min(...ap.times), mx = Math.max(...ap.times);
      const avg = Math.round(ap.times.reduce((a: number, b: number) => a + b, 0) / ap.times.length);
      tail = ` min-rtt=${mn}ms avg-rtt=${avg}ms max-rtt=${mx}ms`;
    }
    ap.out(`    sent=${ap.count} received=${ok} packet-loss=${loss}%${tail}`);
    this.lastPingStats = { sent: ap.count, received: ok };
    (this as any).activePing = null;
    this.ctx.consoleOut(this.id, this.cliPrompt(), false);
  }

  /* ---------------- CLI: дерево команд RouterOS ---------------- */

  /** текущий путь как массив частей (хранится со пробелами, как в RouterOS: «ip address») */
  private pathParts(): string[] {
    const p = ((this.cli as any).rosPath as string) || "";
    return p ? p.trim().split(/\s+/) : [];
  }

  cliPrompt(): string {
    const parts = this.pathParts();
    const p = parts.length ? "/" + parts.join(" ") : "";
    return `[admin@${this.cfg.hostname}] ${p}> `;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    // токены префикса: всё, кроме последнего (если строка не заканчивается пробелом)
    const endsSpace = /\s$/.test(line);
    const toks = line.replace(/^\/+/, "").split(/\s+/).filter(Boolean);
    const prefix = endsSpace ? toks : toks.slice(0, -1);
    const last = endsSpace ? "" : (toks[toks.length - 1] || "");
    const node = this.walkTree(this.pathParts(), prefix);
    if (!node || !node.children) return {};
    const hits = node.children.filter((c) => c.name.startsWith(last));
    if (hits.length === 1) {
      const head = line.slice(0, line.length - last.length);
      const isLeaf = !!hits[0].exec && !hits[0].children;
      return { completed: head + hits[0].name + (isLeaf ? " " : "") };
    }
    if (hits.length > 1) {
      return { completed: line, lines: hits.map((h) => `  ${h.name.padEnd(16)} ${h.help}`) };
    }
    return {};
  }

  cliHelp(line: string): string[] {
    const toks = line.replace(/\?$/, "").replace(/^\/+/, "").split(/\s+/).filter(Boolean);
    const node = this.walkTree(this.pathParts(), toks);
    if (!node) return ["bad command name"];
    const out: string[] = [];
    for (const c of node.children || []) out.push(`  ${c.name.padEnd(16)} ${c.help}`);
    if (node.exec) out.push(`  (команда уровня «${node.name}» — введите её с аргументами)`);
    return out;
  }

  /** пройти по дереву: старт из текущего пути, затем по префиксу-токенам */
  private walkTree(base: string[], prefix: string[]): RosNode | null {
    let node: RosNode = ROS_TREE;
    for (const p of base) {
      const ch = node.children?.find((c) => c.name === p);
      if (!ch) return null;
      node = ch;
    }
    for (const t of prefix) {
      if (t === "..") { base.pop(); const up = this.walkTree([], base); if (!up) return null; node = up; continue; }
      const ch = node.children?.find((c) => c.name === t);
      if (!ch) return null;
      node = ch;
    }
    return node;
  }

  cliExec(line: string): string[] {
    const raw = line.trim();
    if (!raw) return [""];
    let toks = raw.split(/\s+/);
    // «/…» — абсолютный путь: слэш в начале первого токена (/ip address print)
    if (toks[0] && toks[0].startsWith("/")) {
      (this.cli as any).rosPath = "";
      toks[0] = toks[0].slice(1);
      if (toks[0] === "") toks.shift();
    }
    if (!toks.length) return [""];
    if (toks[0] === "quit") return ["good bye"];

    let pathParts = this.pathParts();
    let node: RosNode | null = this.walkTree(pathParts, []);
    let i = 0;
    let badToken: string | null = null;
    for (; i < toks.length;) {
      const t = toks[i];
      if (t === "..") {
        if (pathParts.length) pathParts.pop();
        node = this.walkTree(pathParts, []);
        i++;
        continue;
      }
      const ch = node?.children?.find((c) => c.name === t);
      if (!ch) {
        if (node?.exec) break;            // аргументы лист-команды
        badToken = t;                     // неизвестная команда на ветке
        break;
      }
      if (ch.exec && !ch.children) { node = ch; i++; break; }   // лист-команда
      node = ch; pathParts.push(t); i++;                        // ветка — cd внутрь
    }
    if (badToken) return [`bad command name ${badToken} (line 1 column ${raw.indexOf(badToken) + 1})`];
    if (!node) return [`bad command name ${toks[0] || ""} (line 1 column 1)`];
    if (node.exec) {
      // как в RouterOS: выполнение команды НЕ меняет текущий путь меню
      return node.exec(this, toks.slice(i), pathParts);
    }
    // cd в ветку
    (this.cli as any).rosPath = pathParts.join(" ");
    return [""];
  }

  /* ---------------- /export ---------------- */

  exportConfig(): string[] {
    const out: string[] = [`# ${this.cfg.hostname} ${new Date(0).toISOString().slice(0, 10)} ${VERSION}`];
    out.push(`/system identity set name=${this.cfg.hostname}`);
    for (const a of addrEntries(this)) out.push(`/ip address add address=${a.addr} interface=${a.iface}`);
    for (const r of this.routes) {
      if (r.type === "S") out.push(`/ip route add dst-address=${r.net}/${r.prefix} gateway=${r.nextHop || ""}`);
    }
    if ((this.cfg as any).dnsServers?.length) out.push(`/ip dns set servers=${(this.cfg as any).dnsServers.join(",")}`);
    for (const ic of (this.cfg as any).dhcpClientIfs || []) out.push(`/ip dhcp-client add interface=${ic} disabled=no`);
    if ((this.cfg as any).rosMasq?.outInterface) out.push(`/ip firewall nat add chain=srcnat action=masquerade out-interface=${(this.cfg as any).rosMasq.outInterface}`);
    return out;
  }
}

/* ---------------- дерево команд ---------------- */

const ROS_TREE: RosNode = {
  name: "/", help: "корень",
  children: [
    {
      name: "system", help: "управление системой",
      children: [
        {
          name: "identity", help: "имя роутера",
          children: [
            { name: "print", help: "имя роутера", exec: (d) => [`  name: ${d.cfg.hostname}`] },
            { name: "set", help: "set name=<имя>", exec: (d, a) => {
              const kv = kvArgs(a);
              const name = kv.name || kv[Object.keys(kv)[0]];
              if (!name) return ["syntax error (line 1 column 8)"];
              d.cfg.hostname = name;
              d.label = name;
              d.ctx.onTopologyChange();
              return [];
            } },
          ],
        },
        {
          name: "resource", help: "ресурсы платы",
          children: [
            { name: "print", help: "процессор, память, аптайм", exec: (d) => [
              `                   uptime: ${nowUptime(d)}`,
              `                  version: ${VERSION}`,
              `               board-name: ${BOARD}`,
              `               platform: MikroTik`,
              `                cpu-load: ${Math.max(2, Math.round(d.ctx.rng() * 6))}%`,
              `             free-memory: ${(d.spec.ramMiB - 96).toFixed(0)}MiB`,
              `               total-hdd: ${d.spec.diskGiB}MiB`,
              `             cpu-count: ${d.spec.cores}`,
            ] },
          ],
        },
        { name: "reboot", help: "перезагрузка", exec: (d) => {
          d.ctx.scheduleLocal(1200, d.id, () => d.setPower(false), `ros-reboot-off:${d.id}`);
          d.ctx.scheduleLocal(2600, d.id, () => { if (!d.powered) d.setPower(true); }, `ros-reboot-on:${d.id}`);
          return ["Rebooting..."];
        } },
        { name: "shutdown", help: "выключение", exec: (d) => {
          d.ctx.scheduleLocal(1200, d.id, () => d.setPower(false), `ros-halt:${d.id}`);
          return ["Shutting down..."];
        } },
      ],
    },
    {
      name: "interface", help: "сеть: интерфейсы",
      children: [
        { name: "print", help: "таблица интерфейсов", exec: (d) => {
          const out = ["Flags: X - disabled, R - running", "", " #    NAME     TYPE       ACTUAL-MTU  MAC-ADDRESS              RUNNING  DISABLED"];
          let i = 0;
          for (const p of d.portList()) {
            if (p.portKind !== "eth") continue;
            const run = p.operUp ? "yes" : "no";
            const dis = p.adminUp ? "no" : "yes";
            out.push(` ${String(i++).padStart(2)} ${p.name.padEnd(8)} ether      ${String(1500).padStart(10)}  ${p.mac.padEnd(24)} ${run.padEnd(8)} ${dis}`);
          }
          return out;
        } },
        { name: "enable", help: "enable <iface>", exec: (d, a) => {
          const name = positional(a, 0);
          const p = name && d.portList().find((x) => x.name === name);
          if (!p) return [`input does not match any value of interface: ${name}`];
          d.setAdminUp(p.name, true);
          return [];
        } },
        { name: "disable", help: "disable <iface>", exec: (d, a) => {
          const name = positional(a, 0);
          const p = name && d.portList().find((x) => x.name === name);
          if (!p) return [`input does not match any value of interface: ${name}`];
          d.setAdminUp(p.name, false);
          return [];
        } },
      ],
    },
    {
      name: "ip", help: "адресация и маршрутизация",
      children: [
        {
          name: "address", help: "IP-адреса интерфейсов",
          children: [
            { name: "print", help: "таблица адресов", exec: (d) => {
              const es = addrEntries(d);
              const out = ["Flags: D - dynamic", "", " #    ADDRESS            INTERFACE  NETWORK"];
              for (const e of es) out.push(` ${String(e.n).padStart(2)} ${e.addr.padEnd(18)} ${e.iface.padEnd(10)} ${e.net}`);
              return out;
            } },
            { name: "add", help: "add address=x.x.x.x/p interface=<iface>", exec: (d, a) => {
              const kv = kvArgs(a);
              const addr = kv.address;
              const iface = kv.interface;
              if (!addr || !iface) return ["syntax error (line 1 column 8): address and interface are required"];
              const m = addr.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
              if (!m) return [`invalid value for argument address: ${addr}`];
              const p = d.portList().find((x) => x.name === iface && x.portKind === "eth");
              if (!p) return [`input does not match any value of interface: ${iface}`];
              (p as any).ip = m[1];
              (p as any).prefix = parseInt(m[2], 10);
              const ic = (d.cfg as any).interfaces.find((x: any) => x.name === iface);
              if (ic) { ic.ip = m[1]; ic.prefix = parseInt(m[2], 10); ic.up = ic.up !== false; }
              p.adminUp = ic?.up !== false;
              (d as any).recomputeConnected();
              d.ctx.onTopologyChange();
              return [];
            } },
            { name: "remove", help: "remove <номер>", exec: (d, a) => {
              const num = parseInt(positional(a, 0) || "", 10);
              const es = addrEntries(d);
              const e = es.find((x) => x.n === num);
              if (!e) return [`numbers out of range: ${a[0] || ""}`];
              const p = d.portList().find((x) => x.name === e.iface)!;
              (p as any).ip = undefined;
              (p as any).prefix = undefined;
              const ic = (d.cfg as any).interfaces.find((x: any) => x.name === e.iface);
              if (ic) { ic.ip = undefined; ic.prefix = undefined; }
              (d as any).recomputeConnected();
              d.ctx.onTopologyChange();
              return [];
            } },
          ],
        },
        {
          name: "route", help: "таблица маршрутизации",
          children: [
            { name: "print", help: "маршруты", exec: (d) => {
              const out = ["Flags: A - active, C - connected, S - static, D - dynamic", "", " #      DST-ADDRESS        GATEWAY          DISTANCE"];
              let i = 0;
              for (const r of d.routes) {
                const dst = `${r.net}/${r.prefix}`;
                const gw = r.type === "C" ? `ether ${r.iface}` : r.nextHop || "";
                const tag = r.type === "C" ? "AC" : "AS";
                out.push(` ${String(i++).padStart(2)} ${tag.padEnd(3)} ${dst.padEnd(18)} ${gw.padEnd(16)} ${r.ad === 0 ? 0 : r.ad}`);
              }
              return out;
            } },
            { name: "add", help: "add dst-address=0.0.0.0/0 gateway=<ip>", exec: (d, a) => {
              const kv = kvArgs(a);
              const dst = kv["dst-address"], gw = kv.gateway;
              if (!dst || !gw) return ["syntax error: dst-address and gateway are required"];
              const m = dst.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
              if (!m) return [`invalid value for argument dst-address: ${dst}`];
              (d.cfg as any).routes = (d.cfg as any).routes || [];
              (d.cfg as any).routes.push({ dest: m[1], mask: maskOf(parseInt(m[2], 10)), nextHop: gw, distance: 1 });
              d.routes.push({ net: m[1], prefix: parseInt(m[2], 10), nextHop: gw, ad: 1, metric: 0, type: "S" });
              d.ctx.onTopologyChange();
              return [];
            } },
            { name: "remove", help: "remove <номер>", exec: (d, a) => {
              const num = parseInt(positional(a, 0) || "", 10);
              const r = d.routes[num];
              if (!r) return [`numbers out of range: ${a[0] || ""}`];
              if (r.type !== "S") return [`failure: connected route ${r.net}/${r.prefix} нельзя удалить — уберите адрес интерфейса`];
              d.routes = d.routes.filter((x) => x !== r);
              // синхронизировать cfg.routes из оставшихся статических маршрутов
              (d.cfg as any).routes = d.routes.filter((x) => x.type === "S")
                .map((x) => ({ dest: x.net, mask: maskOf(x.prefix), nextHop: x.nextHop, distance: 1 }));
              d.ctx.onTopologyChange();
              return [];
            } },
          ],
        },
        {
          name: "dns", help: "DNS-клиент роутера",
          children: [
            { name: "print", help: "серверы DNS", exec: (d) => {
              const s = (d.cfg as any).dnsServers as string[] | undefined;
              return [`                     servers: ${s?.length ? s.join(",") : "пусто"}`,
                      `          dynamic-servers: 8.8.8.8 (от провайдера)`];
            } },
            { name: "set", help: "set servers=8.8.8.8,1.1.1.1", exec: (d, a) => {
              const kv = kvArgs(a);
              if (!kv.servers) return ["syntax error: servers= required"];
              (d.cfg as any).dnsServers = kv.servers.split(",").map((x: string) => x.trim()).filter(Boolean);
              return [];
            } },
          ],
        },
        {
          name: "dhcp-client", help: "DHCP-клиент на интерфейсе",
          children: [
            { name: "print", help: "клиенты DHCP", exec: (d) => {
              const ifs = (d.cfg as any).dhcpClientIfs as string[] | undefined;
              const out = [" #    INTERFACE  STATUS"];
              if (!ifs?.length) return out;
              let i = 0;
              for (const n of ifs) {
                const p = d.portList().find((x) => x.name === n);
                const ip = (p as any).ip;
                out.push(` ${String(i++).padStart(2)} ${n.padEnd(10)} ${ip ? "bound " + ip : "searching"}`);
              }
              return out;
            } },
            { name: "add", help: "add interface=<iface> disabled=no", exec: (d, a) => {
              const kv = kvArgs(a);
              const iface = kv.interface;
              const p = iface && d.portList().find((x) => x.name === iface && x.portKind === "eth");
              if (!p) return [`input does not match any value of interface: ${iface || ""}`];
              (d.cfg as any).dhcpClientIfs = (d.cfg as any).dhcpClientIfs || [];
              if ((d.cfg as any).dhcpClientIfs.includes(iface)) return [`failure: already have such client on ${iface}`];
              (d.cfg as any).dhcpClientIfs.push(iface);
              const ic = (d.cfg as any).interfaces.find((x: any) => x.name === iface);
              if (ic) ic.dhcp = true;
              (d as any).startDhcpClient(iface);
              d.ctx.onTopologyChange();
              return [];
            } },
            { name: "remove", help: "remove <номер>", exec: (d, a) => {
              const num = parseInt(positional(a, 0) || "", 10);
              const ifs = (d.cfg as any).dhcpClientIfs as string[] | undefined;
              if (!ifs || !ifs[num]) return [`numbers out of range: ${a[0] || ""}`];
              const iface = ifs[num];
              (d as any).stopDhcpClient(iface);
              ifs.splice(num, 1);
              const ic = (d.cfg as any).interfaces.find((x: any) => x.name === iface);
              if (ic) ic.dhcp = false;
              return [];
            } },
          ],
        },
        {
          name: "firewall", help: "межсетевой экран",
          children: [
            {
              name: "nat", help: "NAT",
              children: [
                { name: "print", help: "правила NAT", exec: (d) => {
                  const out = ["Flags: X - disabled", "", " #    CHAIN    ACTION      OUT-INTERFACE"];
                  let i = 0;
                  if ((d as any).natOverload) {
                    out.push(` ${String(i++).padStart(2)} srcnat   masquerade  ${(d as any).natOverload.outsideIf}`);
                  }
                  for (const s of (d as any).natStatic || []) {
                    out.push(` ${String(i++).padStart(2)} dstnat   netmap      ← ${s.global} → ${s.local}`);
                  }
                  if (i === 0) out.push(" (пусто — трафик за роутером без NAT не уйдёт в интернет)");
                  return out;
                } },
                { name: "add", help: "add chain=srcnat action=masquerade out-interface=<iface>", exec: (d, a) => {
                  const kv = kvArgs(a);
                  if (kv.chain === "srcnat" && kv.action === "masquerade") {
                    const outIf = kv["out-interface"];
                    if (!outIf || !d.applyMasquerade(outIf)) return [`input does not match any value of out-interface: ${outIf || ""}`];
                    d.ctx.onTopologyChange();
                    return [];
                  }
                  if (kv.chain === "dstnat" && kv.action === "dst-nat") {
                    const to = kv["to-addresses"];
                    const inIf = kv["in-interface"];
                    if (!to) return ["syntax error: to-addresses= required"];
                    (d as any).natStatic.push({ local: to, global: inIf || "—" });
                    (d as any).syncNatAcl();
                    return [];
                  }
                  return ["syntax error: поддерживается chain=srcnat action=masquerade out-interface=…"];
                } },
                { name: "remove", help: "remove <номер>", exec: (d, a) => {
                  const num = parseInt(positional(a, 0) || "", 10);
                  if (num === 0 && (d as any).natOverload) { d.clearMasquerade(); return []; }
                  const st = (d as any).natStatic || [];
                  const idx = num - ((d as any).natOverload ? 1 : 0) - 1;
                  if (st[idx]) { st.splice(idx, 1); (d as any).syncNatAcl(); return []; }
                  return [`numbers out of range: ${a[0] || ""}`];
                } },
              ],
            },
          ],
        },
      ],
    },
    { name: "ping", help: "ping <ip> [-c N]", exec: (d, a) => {
      const dst = positional(a, 0);
      if (!dst) return ["syntax error: ping <адрес>"];
      const ci = a.indexOf("-c");
      const kv = kvArgs(a);
      const count = Math.min(10, Math.max(1, parseInt((ci >= 0 ? a[ci + 1] : kv.count) || "4", 10) || 4));
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(dst)) return [`unknown host ${dst} — укажите IP (DNS-резолв в этом CLI по имени не выполняется)`];
      if (!d.rosPingStart(dst, count, (s: string) => d.ctx.consoleOut(d.id, s, true))) return ["уже выполняется ping — прервите Ctrl+C"];
      return [];
    } },
    { name: "export", help: "вся конфигурация командами", exec: (d) => d.exportConfig() },
    { name: "quit", help: "закрыть консоль", exec: () => ["good bye"] },
  ],
};

/* утилиты аргументов RouterOS: key=value, key=value,value */
function kvArgs(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of args) {
    const i = a.indexOf("=");
    if (i > 0) out[a.slice(0, i)] = a.slice(i + 1);
  }
  return out;
}
function positional(args: string[], i: number): string | undefined {
  const rest = args.filter((a) => !a.includes("=") && !a.startsWith("-c"));
  return rest[i];
}
function maskOf(pref: number): string {
  const n = pref <= 0 ? 0 : (0xffffffff << (32 - pref)) >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

void ipIfOf;
