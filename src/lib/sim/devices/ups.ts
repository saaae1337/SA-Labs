/* SA Labs — ИБП (источник бесперебойного питания) с сетевой картой управления.
   Реализм: вход IEC C14 (от стены/сети), розетки C13 на устройства стойки,
   карта управления на Ethernet: веб-морда HTTP :80, CLI show ups / ups outlet.
   Розетки ИБП участвуют в гейтинге питания как у PDU — обесточили розетку,
   подключённое устройство теряет питание. Батарея и нагрузка — в веб-интерфейсе. */
import { NodeCfg, TcpPacket, Frame } from "../core";
import { Port } from "./base";
import { Host } from "./host";

export interface UpsState {
  batteryPct: number;       // заряд батареи
  onBattery: boolean;       // питается от батареи (вход обесточен)
  outlets: Record<string, boolean>; // розетки out1..out4: вкл/выкл
}

export class Ups extends Host {
  get os() {
    if (!this.cfg.os) {
      this.cfg.os = { kind: "linux", state: "ready", distro: "SmartConnect Card FW 3.2", user: "admin" };
    }
    return this.cfg.os;
  }

  applyLabConfig(cfg: NodeCfg): void {
    super.applyLabConfig(cfg);
    if (!cfg.os || cfg.os.state !== "ready") {
      cfg.os = { kind: "linux", state: "ready", distro: "SmartConnect Card FW 3.2", user: "admin" };
    }
    if (!(cfg as unknown as { ups?: UpsState }).ups) {
      (cfg as unknown as { ups?: UpsState }).ups = {
        batteryPct: 100,
        onBattery: false,
        outlets: { out1: true, out2: true, out3: true, out4: true },
      };
    }
    this.cli.mode = "sh";
  }

  private state(): UpsState {
    return (this.cfg as unknown as { ups: UpsState }).ups;
  }

  /** нагрузка в Вт: по подключённым к розеткам устройствам (сервер ~350Вт, свитч ~60Вт…) */
  loadWatts(): number {
    let w = 25; // собственное потребление карты управления
    for (let i = 1; i <= 4; i++) {
      const p = this.port(`out${i}`);
      if (!p?.peer || !this.state().outlets[`out${i}`]) continue;
      const t = this.ctx.deviceType(p.peer.node);
      w += t === "server" || t === "proxmox" ? 350 : t === "nas" ? 120 : t === "switch-l2" || t === "switch-l3" ? 60 : 45;
    }
    return w;
  }

  runtimeMinutes(): number {
    const s = this.state();
    if (s.onBattery) return Math.round((s.batteryPct / 100) * 35 * (450 / Math.max(60, this.loadWatts())));
    return 0;
  }

  /** веб-карта управления всегда отвечает на HTTP 80 */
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
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["syn", "ack"], seq: 1200, ackNum: pkt.seq + 1 });
      return;
    }
    if (pkt.http && pkt.http.kind === "request") {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 1201, ackNum: pkt.seq + 1 }, 0.2);
      const s = this.state();
      const rows = [1, 2, 3, 4].map((i) => {
        const p = this.port(`out${i}`);
        const peer = p?.peer ? this.ctx.deviceHostname(p.peer.node) : null;
        const on = s.outlets[`out${i}`];
        return `    <tr><td>out${i}</td><td>${on ? "ON" : "OFF"}</td><td>${peer || "—"}</td></tr>`;
      }).join("\n");
      const body = [
        "<!doctype html>", "<html>", "<head><title>Smart-UPS Network Card</title></head>", "<body>",
        `  <h1>${this.cfg.hostname} — Smart-UPS 1500</h1>`,
        `  <p>Вход: <b>${s.onBattery ? "НЕТ СЕТИ — работа от батареи" : "220В OK"}</b> · Батарея: <b>${s.batteryPct}%</b>${s.onBattery ? ` · автономность ≈ ${this.runtimeMinutes()} мин` : ""}</p>`,
        `  <p>Нагрузка: <b>${this.loadWatts()} ВА</b> · События: карта управления, SNMP v3, NTP</p>`,
        "  <table border='1' cellpadding='4'>",
        "    <tr><th>Розетка</th><th>Состояние</th><th>Нагрузка</th></tr>",
        rows,
        "  </table>",
        "  <p>SA Labs: управление розетками — из CLI устройства (<code>ups outlet out2 off</code>).</p>",
        "</body>", "</html>",
      ].join("\n");
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 1201, ackNum: pkt.seq + 1, http: { kind: "response", status: 200, reason: "OK", server: "SmartConnect", body } }, 0.6);
      this.ctx.log("info", `ups-card: GET ${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 1202, ackNum: pkt.seq + 1 });
    }
  }

  cliPrompt(): string {
    return `${this.cfg.hostname}> `;
  }

  cliExec(line: string): string[] {
    if (!this.powered) return ["(питание отключено)"];
    const argv = line.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    if (!argv.length) return out;
    const c = argv[0].toLowerCase();
    if (c === "clear") { out.push("%%CLEAR%%"); return out; }
    if (c === "help") return this.cmdUpsHelp();
    if (c === "show" && (argv[1] === "ups" || argv[1] === "outlets")) {
      const s = this.state();
      out.push(`UPS ${this.cfg.hostname} — вход ${s.onBattery ? "ОТ БАТАРЕИ" : "220В OK"} · батарея ${s.batteryPct}%`);
      if (s.onBattery) out.push(`автономность ≈ ${this.runtimeMinutes()} мин при нагрузке ${this.loadWatts()} ВА`);
      for (let i = 1; i <= 4; i++) {
        const p = this.port(`out${i}`);
        const peer = p?.peer ? this.ctx.deviceHostname(p.peer.node) : null;
        const on = s.outlets[`out${i}`];
        out.push(`  out${i}: ${on && this.powered ? "on  " : "off "}${peer ? ` → ${peer}` : "  (пусто)"}`);
      }
      return out;
    }
    if (c === "ups" && argv[1] === "outlet" && /^out[1-4]$/.test(argv[2] || "") && (argv[3] === "on" || argv[3] === "off")) {
      const name = argv[2];
      const on = argv[3] === "on";
      this.state().outlets[name] = on;
      out.push(`${name}: ${on ? "розетка включена" : "розетка выключена — подключённое устройство обесточено"}`);
      this.ctx.log(on ? "success" : "warning", `${this.cfg.hostname}: ${name} ${on ? "включена" : "выключена"}`, this.id);
      return out;
    }
    if (c === "selftest") {
      this.state().batteryPct = Math.max(5, this.state().batteryPct - 1);
      out.push("Self-test: батарея OK, инвертор OK, выходные реле OK (заряд −1%)");
      return out;
    }
    if (c === "ping" || c === "arp" || c === "hostname" || c === "exit") return super.cliExec(line);
    out.push(`% Invalid input. Доступно: show ups, ups outlet out<N> on|off, selftest, ping, hostname`);
    return out;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    const tokens = line.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
    if (tokens.length <= 1) {
      const cands = ["show", "ups", "selftest", "ping", "hostname", "help", "clear"].filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
      if (cands.length > 1) return { lines: cands };
    }
    if (tokens.length === 2 && tokens[1].toLowerCase().startsWith("o")) {
      return { completed: "outlet ", lines: [] };
    }
    return {};
  }

  cliHelp(_line: string): string[] {
    return this.cmdUpsHelp();
  }

  private cmdUpsHelp(): string[] {
    return [
      "Карта управления Smart-UPS:",
      "  show ups                  — вход, батарея, розетки",
      "  ups outlet out<N> on|off  — управление розеткой C13",
      "  selftest                  — тест батареи",
      "  ping <ip> · hostname      — сеть",
      "Питание стойки: вход C14 ← стена, розетки C13 → входы БП устройств.",
      "Веб-интерфейс: http://<этот-IP>:80",
    ];
  }

  handleFrame(frame: Frame, port: string): void {
    super.handleFrame(frame, port);
  }
}
