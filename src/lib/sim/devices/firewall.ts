/* SA Labs — межсетевой экран (аппаратный): зоны WAN/LAN/DMZ на базе IOS-CLI.
   Политики между зонами реализуются ACL (ip access-list + ip access-group),
   NAT — как на роутере. Console-порт для управления. */
import { NodeCfg } from "../core";
import { Port, mkPort } from "./base";
import { Router } from "./router";

export class Firewall extends Router {
  applyLabConfig(cfg: NodeCfg): void {
    // аппаратные порты из спецификации (WAN/LAN/DMZ + console)
    for (const hw of this.spec.ports) {
      if (!this.ports.has(hw.name)) this.ports.set(hw.name, mkPort(hw));
    }
    super.applyLabConfig(cfg);
    for (const ic of cfg.interfaces) {
      const p = this.ports.get(ic.name);
      if (p?.zone && ic.description) p.description = ic.description;
    }
    this.cli.mode = "user";
  }

  /** роль интерфейса в зоне файрвола */
  zoneOf(p: Port): string {
    return p.zone || (p.name === "Gi0/0" ? "WAN" : p.name === "Gi0/1" ? "LAN" : p.name === "Gi0/2" ? "DMZ" : "—");
  }
}
