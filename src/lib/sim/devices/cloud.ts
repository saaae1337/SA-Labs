/* SA Labs — облако провайдера (ISP): внешний мир симуляции.
   Роутер провайдера: DHCP-пул абонентской сети, DNS 8.8.8.8/8.8.4.4,
   HTTP-хосты (example.net, example.com), ICMP отвечает на служебные адреса.
   Трафик из лаборатории должен пройти NAT на своём роутере, чтобы «выйти в интернет». */
import {
  Frame, Ipv4Packet, PORT_DNS,
} from "../core";
import { Port } from "./base";
import { Router } from "./router";
import { DnsMsg, HttpMsg } from "../core";

/* служебные адреса внешнего мира и их сервисы */
const DNS_IPS = new Set(["8.8.8.8", "8.8.4.4"]);
const WEB_IPS = new Set(["93.184.216.34", "203.0.113.10"]);

const DEFAULT_RECORDS: Record<string, string> = {
  "example.net": "203.0.113.10",
  "example.com": "93.184.216.34",
  "www.example.net": "203.0.113.10",
  "www.example.com": "93.184.216.34",
  "ns1.example.net": "8.8.8.8",
};

function pageFor(host: string, path: string): string {
  const h = host || "example.net";
  const p = path || "/";
  return [
    "<!doctype html>",
    "<html>",
    "<head><title>" + h + "</title></head>",
    "<body>",
    `  <h1>${h}</h1>`,
    `  <p>Запрошен путь ${p}. Это страница внешнего HTTP-хоста симуляции (${h}).</p>`,
    "  <p>Пакет прошёл NAT на вашем роутере и был обслужен облаком провайдера.</p>",
    "</body>",
    "</html>",
  ].join("\n");
}

export class Cloud extends Router {
  /** все служебные адреса узла */
  private isServiceIp(ip: string): boolean {
    return DNS_IPS.has(ip) || WEB_IPS.has(ip);
  }

  handleFrame(frame: Frame, inPortName: string): void {
    const p = this.ports.get(inPortName);
    if (!p) { super.handleFrame(frame, inPortName); return; }
    if (frame.ethType === "arp") { super.handleFrame(frame, inPortName); return; }
    if (frame.ethType !== "ipv4" || !frame.ip) { super.handleFrame(frame, inPortName); return; }
    const ip = frame.ip;
    if (!this.isServiceIp(ip.dstIp)) { super.handleFrame(frame, inPortName); return; }

    p.counters.rx += 1;
    const replyIp = ip.srcIp;

    /* ICMP: служебные адреса отвечают на echo — ОТ имени служебного адреса
       (ping 8.8.8.8 → reply src 8.8.8.8, иначе обратный NAT у абонента не сматчится) */
    if (ip.icmp?.type === "echo") {
      this.ctx.scheduleLocal(0.6, this.id, () => {
        if (p.operUp) this.sendIcmp(inPortName, replyIp, { type: "echo-reply", id: ip.icmp!.id, seq: ip.icmp!.seq, size: ip.icmp!.size }, 255, ip.dstIp);
      });
      return;
    }
    if (ip.icmp?.type === "echo-reply") {
      if (this.trace && !this.trace.finished) this.onTraceReply(ip.srcIp);
      this.onPingReply(ip.icmp.seq, ip.ttl, ip.srcIp);
      return;
    }
    if (ip.icmp?.type === "unreachable") { this.onPingUnreachable(ip.icmp.seq); return; }
    if (ip.icmp?.type === "time-exceeded") { this.onTraceTimeExceeded(ip.srcIp); return; }

    /* DNS-резолвер провайдера */
    if (ip.proto === "udp" && ip.udp?.dns && ip.udp.dstPort === PORT_DNS && DNS_IPS.has(ip.dstIp)) {
      this.dnsHandle(ip.udp.dns, frame, p);
      return;
    }

    /* HTTP-хосты внешнего мира */
    if (ip.proto === "tcp" && ip.tcp && ip.tcp.dstPort === 80 && WEB_IPS.has(ip.dstIp)) {
      this.httpHandle(ip.tcp, frame, p);
      return;
    }

    super.handleFrame(frame, inPortName);
  }

  /* DNS: таблица записей ISP + cfg.isp.records */
  private dnsHandle(msg: DnsMsg, frame: Frame, inPort: Port): void {
    const records = { ...DEFAULT_RECORDS, ...(this.cfg.isp?.records || {}) };
    const answer = records[msg.name.toLowerCase()];
    const resp: DnsMsg = {
      id: msg.id, op: "response", name: msg.name,
      rcode: answer ? 0 : 3,
      answer, ttlSec: 60, server: "8.8.8.8",
    };
    const f: Frame = {
      srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4", bytes: 14 + 20 + 8 + 80,
      ip: { srcIp: "8.8.8.8", dstIp: frame.ip!.srcIp, ttl: 57, proto: "udp", udp: { srcPort: PORT_DNS, dstPort: frame.ip!.udp!.srcPort, dns: resp } },
    };
    this.ctx.scheduleLocal(1.2, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    this.ctx.log("info", `dns[8.8.8.8]: ${msg.name} → ${answer || "NXDOMAIN"}`, this.id);
  }

  /* TCP-сервер внешних хостов (упрощённый, как nginx у Host) */
  private httpHandle(pkt: NonNullable<Ipv4Packet["tcp"]>, frame: Frame, inPort: Port): void {
    const send = (t: NonNullable<Ipv4Packet["tcp"]>, delay = 0.3) => {
      const f: Frame = {
        srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4", bytes: 14 + 20 + 20 + (t.http ? Math.min(1400, 60 + (t.http.body?.length || 0)) : 0),
        ip: { srcIp: frame.ip!.dstIp, dstIp: frame.ip!.srcIp, ttl: 57, proto: "tcp", tcp: t },
      };
      this.ctx.scheduleLocal(delay, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    };
    if (pkt.flags.includes("syn")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["syn", "ack"], seq: 700, ackNum: pkt.seq + 1 });
      return;
    }
    if (pkt.http && pkt.http.kind === "request") {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 701, ackNum: pkt.seq + 1 }, 0.2);
      const body = pageFor(pkt.http.host || "", pkt.http.path || "/");
      const resp: HttpMsg = { kind: "response", status: 200, reason: "OK", server: "cloudnet-httpd", body };
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 701, ackNum: pkt.seq + 1, http: resp }, 0.6);
      this.ctx.log("info", `http[${frame.ip!.dstIp}]: GET ${pkt.http.host}${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 702, ackNum: pkt.seq + 1 });
    }
  }
}
