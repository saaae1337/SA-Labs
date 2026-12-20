/* SA Labs — точка доступа Wi-Fi: мост между радиосредой и проводным портом.
   Наследует коммутацию L2 (MAC-таблица, VLAN) от SwitchL2; клиенты подключаются
   виртуальными портами Vi<k> через скрытые air-линки (создаёт движок). */
import { Frame, NodeCfg } from "../core";
import { Port, mkPort } from "./base";
import { SwitchL2 } from "./switch";
import { handleIosLine } from "../cli/ios";

export const MAX_AP_CLIENTS = 6;

export class AccessPoint extends SwitchL2 {
  /** конфиг Wi-Fi (SSID/клиенты) */
  get wlan(): NonNullable<NodeCfg["wlan"]> {
    if (!this.cfg.wlan) {
      this.cfg.wlan = { ssid: "SA-Labs-WiFi", wpa2: "salabs2024", channel: 6, clients: [] };
    }
    return this.cfg.wlan!;
  }

  applyLabConfig(cfg: NodeCfg): void {
    super.applyLabConfig(cfg);
    if (!cfg.wlan) cfg.wlan = { ssid: "SA-Labs-WiFi", wpa2: "salabs2024", channel: 6, clients: [] };
    // восстановление Vi-портов клиентов
    for (const c of cfg.wlan.clients) {
      if (!this.ports.has(c.vi)) this.ports.set(c.vi, this.mkViPort(c.vi));
    }
  }

  mkViPort(name: string): Port {
    const p = mkPort({ name, connector: "virtual", maxMbps: 300, kind: "eth" });
    p.mode = "access";
    p.vlan = 1;
    p.stpPortfast = true;
    /* MAC виртуального порта: производный от физического (иначе chaddr/кадры без источника) */
    const base = [...this.ports.values()].find((x) => !x.name.startsWith("Vi") && x.mac)?.mac;
    if (base) {
      const last = parseInt(base.slice(-2), 16);
      const idx = parseInt(name.slice(2), 10) || 0;
      const next = ((last + idx + 1) & 0xff).toString(16).padStart(2, "0").toUpperCase();
      p.mac = base.slice(0, -2) + next;
    }
    return p;
  }

  /** занять порт для клиента: вернуть имя Vi или null (лимит/занят) */
  takeVi(clientId: string): string | null {
    if (this.wlan.clients.some((c) => c.clientId === clientId)) return null;
    if (this.wlan.clients.length >= MAX_AP_CLIENTS) return null;
    const used = new Set(this.wlan.clients.map((c) => c.vi));
    for (let k = 0; k < MAX_AP_CLIENTS; k++) {
      const name = `Vi${k}`;
      if (!used.has(name)) {
        this.wlan.clients.push({ clientId, vi: name });
        this.ports.set(name, this.mkViPort(name));
        this.recalcOper();
        return name;
      }
    }
    return null;
  }

  /** освободить порт клиента: вернуть имя удалённого Vi */
  releaseVi(clientId: string): string | null {
    const idx = this.wlan.clients.findIndex((c) => c.clientId === clientId);
    if (idx < 0) return null;
    const vi = this.wlan.clients[idx].vi;
    this.wlan.clients.splice(idx, 1);
    this.ports.delete(vi);
    this.flushMacPort(vi);
    return vi;
  }

  hasClient(clientId: string): boolean {
    return this.wlan.clients.some((c) => c.clientId === clientId);
  }

  linkMsg(p: Port, up: boolean): string | null {
    if (p.name.startsWith("Vi")) {
      return up
        ? `*Mar  1 00:00:00: %DOT11-6-ASSOC: клиент ассоциирован (${p.name}, SSID ${this.wlan.ssid})`
        : `*Mar  1 00:00:00: %DOT11-6-DISASSOC: клиент отключён (${p.name})`;
    }
    return super.linkMsg(p, up);
  }

  /* Wi-Fi-команды поверх IOS */
  cliExec(line: string): string[] {
    const t = line.trim();
    const argv = t.split(/\s+/);
    if (argv[0] === "show" && argv[1] === "clients") {
      const out: string[] = [`Associations (SSID ${this.wlan.ssid}, канал ${this.wlan.channel}):`, ""];
      out.push("MAC адрес        Порт   Состояние   Сигнал");
      out.push("-".repeat(52));
      for (const c of this.wlan.clients) {
        const p = this.ports.get(c.vi);
        out.push(
          `${(p?.mac || "—").padEnd(16)} ${c.vi.padEnd(6)} ${p?.operUp ? "Associated" : "Orphaned"}     ${(this.wlan.clients.indexOf(c) % 4 === 0 ? "-42" : "-51") + " dBm"}`,
        );
      }
      if (!this.wlan.clients.length) out.push("(нет ассоциированных клиентов)");
      return out;
    }
    if (argv[0] === "ap") {
      if (argv[1] === "ssid" && argv[2]) {
        this.wlan.ssid = argv[2].replace(/^"|"$/g, "");
        return [`SSID изменён на «${this.wlan.ssid}». Клиенты должны переподключиться.`];
      }
      if (argv[1] === "wpa2" && argv[2]) {
        this.wlan.wpa2 = argv[2].replace(/^"|"$/g, "");
        return ["Пароль WPA2-PSK обновлён."];
      }
      if (argv[1] === "channel" && argv[2] && /^\d+$/.test(argv[2])) {
        this.wlan.channel = Math.max(1, Math.min(13, parseInt(argv[2], 10)));
        return [`Канал: ${this.wlan.channel} (2.4 ГГц).`];
      }
      return ["ap ssid <имя> | ap wpa2 <пароль> | ap channel <1..13>"];
    }
    return super.cliExec(line);
  }

  cliHelp(_line: string): string[] {
    return [
      "ap ssid <имя>              — изменить SSID",
      "ap wpa2 <пароль>           — сменить пароль WPA2",
      "ap channel <1..13>         — сменить канал",
      "show clients               — ассоциированные Wi-Fi-клиенты",
    ];
  }
}
