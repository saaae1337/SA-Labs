/* SA Labs — PDU (распределитель питания стойки, Rack Power Distribution Unit).
   Реализм: вход IEC C14 от ИБП/розетки стены, розетки C13 к устройствам.
   Розетка обесточена — подключённые устройства теряют питание (гейтинг в engine). */
import { NodeCfg } from "../core";
import { SimDevice, mkPort } from "./base";

export class Pdu extends SimDevice {
  applyLabConfig(cfg: NodeCfg): void {
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) this.ports.set(hw.name, mkPort(hw));
    }
    // PDU не имеет сетевой конфигурации: интерфейсы не применяются
    this.cfg.interfaces = [];
    this.cli.mode = "sh";
  }

  cliPrompt(): string {
    return `${this.cfg.hostname}# `;
  }

  cliExec(line: string): string[] {
    if (!this.powered) return ["(питание отключено)"];
    const argv = line.trim().split(/\s+/).filter(Boolean);
    const out: string[] = [];
    if (!argv.length) return out;
    const c = argv[0].toLowerCase();
    if (c === "clear") { out.push("%%CLEAR%%"); return out; }
    if (c === "help") return this.cmdHelp();
    if (c === "show" && (argv[1] === "outlets" || argv[1] === "pdu")) return this.cmdOutlets();
    if (c === "poweroff" || c === "shutdown") { this.ctx.setPower(this.id, false); return ["PDU уходит в shutdown — все розетки обесточены…"]; }
    out.push(`pdu: unknown command "${argv[0]}" (help — список команд)`);
    return out;
  }

  private cmdHelp(): string[] {
    return [
      "PDU (распределитель питания):",
      "  show outlets        — состояние входа и розеток C13",
      "  poweroff            — обесточить PDU (устройства потеряют питание)",
      "  clear               — очистить экран",
      "Питание втыкается шнуром IEC C13→C14: вход БП устройства ↔ розетка PDU.",
      "Пока шнур не воткнут в розетку PDU, у стойки нет электричества.",
    ];
  }

  private cmdOutlets(): string[] {
    const out: string[] = [`PDU ${this.cfg.hostname} — вход ${this.powered ? "220В OK" : "НЕТ ПИТАНИЯ"}`];
    for (let i = 1; i <= 8; i++) {
      const p = this.port(`out${i}`);
      const peer = p?.peer ? this.ctx.deviceHostname(p.peer.node) : null;
      const state = !this.powered ? "off "
        : peer ? "on  " : "free";
      out.push(`  out${i}: ${state}${peer ? ` → ${peer}` : "  (пусто)"}`);
    }
    return out;
  }

  cliComplete(line: string): { completed?: string; lines?: string[] } {
    const tokens = line.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? "").toLowerCase();
    if (tokens.length <= 1) {
      const cands = ["show", "poweroff", "help", "clear"].filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: cands[0] + " ", lines: [] };
      if (cands.length > 1) return { lines: cands };
    }
    if (tokens.length === 2 && tokens[0].toLowerCase() === "show") {
      const cands = ["outlets"].filter((x) => x.startsWith(last));
      if (cands.length === 1) return { completed: "show outlets ", lines: [] };
    }
    return {};
  }

  cliHelp(_line: string): string[] {
    return this.cmdHelp();
  }

  handleFrame(): void { /* PDU не участвует в передаче кадров */ }
}
