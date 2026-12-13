/* SA Labs — сетевой принтер: прошивка JetDirect, ограниченный CLI,
   собственная веб-страница состояния (HTTP 80 отвечает всегда, как у настоящего принтера). */
import { TcpPacket, Frame, NodeCfg } from "../core";
import { Port } from "./base";
import { Host } from "./host";

const ALLOWED = new Set(["ping", "arp", "exit", "help", "clear", "hostname"]);

export class Printer extends Host {
  get os() {
    if (!this.cfg.os) {
      this.cfg.os = { kind: "linux", state: "ready", distro: "JetDirect Firmware 5.61", user: "hp" };
    }
    return this.cfg.os;
  }

  applyLabConfig(cfg: NodeCfg): void {
    super.applyLabConfig(cfg);
    // прошивка всегда готова: ОС не устанавливается
    if (!cfg.os || cfg.os.state !== "ready") {
      cfg.os = { kind: "linux", state: "ready", distro: "JetDirect Firmware 5.61", user: "hp" };
    }
    this.cli.mode = "sh";
  }

  /** JetDirect всегда отвечает на HTTP 80 — собственной страницей состояния */
  protected httpdHandle(pkt: TcpPacket, frame: Frame, inPort: Port): void {
    const send = (t: TcpPacket, delay = 0.3) => {
      const f: Frame = {
        srcMac: inPort.mac, dstMac: frame.srcMac, ethType: "ipv4",
        bytes: 14 + 20 + 20 + (t.http ? Math.min(1400, 60 + (t.http.body?.length || 0)) : 0),
        ip: { srcIp: (inPort as any).ip || "0.0.0.0", dstIp: frame.ip!.srcIp, ttl: 64, proto: "tcp", tcp: t },
      };
      this.ctx.scheduleLocal(delay, this.id, () => { if (inPort.operUp) this.ctx.sendFrame(this.id, inPort.name, f); });
    };
    if (pkt.flags.includes("syn")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["syn", "ack"], seq: 900, ackNum: pkt.seq + 1 });
      return;
    }
    if (pkt.http && pkt.http.kind === "request") {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 901, ackNum: pkt.seq + 1 }, 0.2);
      const body = [
        "<!doctype html>", "<html>", "<head><title>JetDirect</title></head>", "<body>",
        `  <h1>${this.cfg.hostname} — LaserJet Pro M404</h1>`,
        "  <p>Состояние: Ready · тонер 68% · лоток 1: пусто</p>",
        "  <p>Службы: HTTP 80, LPD 515, IPP 631, RAW 9100</p>",
        "  <p>SA Labs: страница встроенного сервера печати.</p>",
        "</body>", "</html>",
      ].join("\n");
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 901, ackNum: pkt.seq + 1, http: { kind: "response", status: 200, reason: "OK", server: "JetDirect", body } }, 0.6);
      this.ctx.log("info", `jetdirect: GET ${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 902, ackNum: pkt.seq + 1 });
    }
  }

  cliPrompt(): string {
    return `${this.cfg.hostname}> `;
  }

  cliExec(line: string): string[] {
    const cmd = line.trim().split(/\s+/)[0]?.toLowerCase();
    if (cmd && !ALLOWED.has(cmd)) {
      return ["% Invalid input detected at '^' marker.", "% Доступно: ping, arp, hostname, exit (прошивка принтера)"];
    }
    const out = super.cliExec(line);
    return out;
  }

  cliHelp(): string[] {
    return [
      "Прошивка JetDirect 5.61. Команды:",
      "  ping <ip>      — проверка достижимости",
      "  arp            — таблица соседей",
      "  hostname <имя> — сетевое имя принтера",
      "  exit           — закрыть сессию",
    ];
  }
}

