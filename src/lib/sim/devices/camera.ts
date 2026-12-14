/* SA Labs — IP-камера наблюдения: прошивка из коробки (ОС не ставится),
   веб-морда HTTP 80 (страница рендерится в WebWindow), RTSP 554 и ONVIF 8899
   как слушающие службы (показываются в tcpdump/ss), ограниченный CLI прошивки. */
import { TcpPacket, Frame, NodeCfg } from "../core";
import { Port } from "./base";
import { Host } from "./host";

const ALLOWED = new Set([
  "ping", "arp", "exit", "help", "clear", "hostname",
  "rtsp", "onvif", "motion", "sdcard",
  "ip", "dhclient", "ethtool",   // busybox-оболочка прошивки
]);

export class Camera extends Host {
  get os() {
    if (!this.cfg.os) {
      this.cfg.os = { kind: "linux", state: "ready", distro: "IPCAM Firmware 4.36", user: "admin" };
    }
    return this.cfg.os;
  }

  /* детерминированные параметры прошивки: счётчики движений и битрейт от имени узла */
  get seed(): number {
    return this.cfg.hostname.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
  }

  applyLabConfig(cfg: NodeCfg): void {
    super.applyLabConfig(cfg);
    if (!cfg.os || cfg.os.state !== "ready") {
      cfg.os = { kind: "linux", state: "ready", distro: "IPCAM Firmware 4.36", user: "admin" };
    }
    this.cli.mode = "sh";
  }

  /** веб-морда камеры: HTTP 80 отвечает всегда собственной страницей */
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
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["syn", "ack"], seq: 700, ackNum: pkt.seq + 1 });
      return;
    }
    if (pkt.http && pkt.http.kind === "request") {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 701, ackNum: pkt.seq + 1 }, 0.2);
      const cam = pkt.http.path?.startsWith("/stream");
      const body = cam
        ? "<mjpeg>motion-jpeg поток 1920×1080@25fps — откройте веб-интерфейс в браузере (двойной клик → «Открыть веб»)</mjpeg>"
        : [
            "<!doctype html>", "<html>", "<head><title>IPCAM</title></head>", "<body>",
            `  <h1>${this.cfg.hostname} — IP Dome Camera (ONVIF S/T)</h1>`,
            `  <p>Канал 1: 1920×1080 @ 25 fps · H.264 · битрейт ${4 + (this.seed % 3)} Мбит/с</p>`,
            `  <p>Службы: RTSP 554 (/stream1), ONVIF 8899, HTTP 80</p>`,
            `  <p>Детекция движения: ${this.motionOn ? "включена, зон 3" : "выключена"} · SD-карта: циклическая запись</p>`,
            "  <p>SA Labs: страница встроенного веб-сервера камеры.</p>",
            "</body>", "</html>",
          ].join("\n");
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["ack"], seq: 701, ackNum: pkt.seq + 1, http: { kind: "response", status: 200, reason: "OK", server: "IPCAM-HTTPD", body } }, 0.6);
      this.ctx.log("info", `ipcam: GET ${pkt.http.path} → 200 (${frame.ip!.srcIp})`, this.id);
      return;
    }
    if (pkt.flags.includes("fin")) {
      send({ srcPort: pkt.dstPort, dstPort: pkt.srcPort, flags: ["fin", "ack"], seq: 702, ackNum: pkt.seq + 1 });
    }
  }

  motionOn = true;

  cliPrompt(): string {
    return `${this.cfg.hostname}> `;
  }

  cliExec(line: string): string[] {
    const argv = line.trim().split(/\s+/).filter(Boolean);
    const cmd = argv[0]?.toLowerCase();
    if (cmd && !ALLOWED.has(cmd)) {
      return ["% Invalid input detected at '^' marker.", "% Доступно: ip, dhclient, ping, arp, ethtool, rtsp, onvif, motion, sdcard, hostname, exit (busybox прошивки камеры)"];
    }
    if (cmd === "rtsp") return [
      `RTSP-сервер: rtsp://${(this.ports.get("eth0") as any)?.ip || "<нет адреса>"}/stream1 (порт 554)`,
      "  профиль 1: H.264 1920×1080 @ 25 fps, 4 Мбит/с (main)",
      "  профиль 2: H.264 1280×720 @ 15 fps, 1 Мбит/с (sub)",
    ];
    if (cmd === "onvif") return [
      "ONVIF Profile S/T: service on :8899",
      `  device XAddr: http://${(this.ports.get("eth0") as any)?.ip || "<нет адреса>"}/onvif/device_service`,
      "  discovery: WS-Discovery (UDP 239.255.255.250:3702)",
    ];
    if (cmd === "motion") {
      if (argv[1] === "on" || argv[1] === "off") { this.motionOn = argv[1] === "on"; return [`детекция движения ${this.motionOn ? "включена" : "выключена"}`]; }
      return [`детекция движения: ${this.motionOn ? "вкл" : "выкл"} · зон: 3 · чувствительность: ${(this.seed % 5) + 5}/10`];
    }
    if (cmd === "sdcard") {
      const used = 6 + (this.seed % 14);
      return [
        `SD-карта: 32 ГБ, циклическая запись, файлы .mp4 (1 мин/сегмент)`,
        `  занято ${used} ГБ · свободно ${32 - used} ГБ · событий движения: ${(this.seed % 40) + 8}`,
      ];
    }
    return super.cliExec(line);
  }

  cliHelp(): string[] {
    return [
      "Прошивка IPCAM 4.36 (busybox shell). Команды:",
      "  ip addr [show|add|del] — сеть камеры (статический адрес)",
      "  dhclient [eth0]        — получить адрес по DHCP",
      "  ping <ip>              — проверка достижимости",
      "  arp                    — таблица соседей",
      "  ethtool [eth0]         — линк и кабель",
      "  rtsp                   — адреса RTSP-потоков",
      "  onvif                  — статус ONVIF-службы",
      "  motion [on|off]        — детекция движения",
      "  sdcard                 — состояние SD-карты и записей",
      "  hostname <имя>         — сетевое имя камеры",
      "  exit                   — закрыть сессию",
    ];
  }
}
