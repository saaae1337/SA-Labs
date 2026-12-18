/* Смоук новых фич: ИБП, апгрейд железа, лимиты ВМ Proxmox */
import { Engine } from "../src/lib/sim/engine";
import { LAB_PROXMOX_OFFICE } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

let okCount = 0, failCount = 0;
const ok = (c: boolean, name: string, extra = "") => {
  if (c) { okCount++; console.log(`  PASS  ${name} ${extra}`); }
  else { failCount++; console.log(`  FAIL  ${name} ${extra}`); }
};

const e = new Engine(deepClone(LAB_PROXMOX_OFFICE));
e.build(e.exportDoc());

// --- 1. UPS: создание, CLI, розетки ---
e.addNode("ups1", "ups", "UPS-1", { x: 100, y: 100 });
const ups = e.nodes.get("ups1")!;
ok(!!ups, "UPS создан");
ups.cliExec("ip address add 10.0.0.9/24 dev eth0");
const st = ups.cliExec("show ups").join(" ");
ok(st.includes("220В OK") && st.includes("out1: on"), "show ups: вход и розетки", st.slice(0, 60));
const off = ups.cliExec("ups outlet out1 off").join(" ");
ok(off.includes("выключена"), "ups outlet off");
ok(ups.cliExec("show ups").join(" ").includes("out1: off"), "show ups отражает off");

// --- 2. Апгрейд железа ---
let pcId = [...e.nodes.keys()].find((k) => ["pc", "laptop", "server"].includes(e.nodes.get(k)!.type));
if (!pcId) {
  e.addNode("pc-x", "pc", "PC-X", { x: 100, y: 100 });
  pcId = "pc-x";
}
const r1 = e.hwUpgrade(pcId, { cpuId: "ryzen9-5950x", ramKitId: "ram-32g", diskKitId: "nvme-1t", gpuId: "rtx-3060" });
ok(r1.ok, "hwUpgrade применён", r1.reason || "");
const pc = e.nodes.get(pcId)!;
ok(pc.spec.cores === 16 && pc.spec.ramMiB === 32768 && pc.spec.diskGiB === 1024, "spec отражает апгрейд полностью", `${pc.spec.cores}c/${pc.spec.ramMiB}MiB/${pc.spec.diskGiB}GiB`);

// --- 3. Лимиты ВМ Proxmox ---
const pveId = [...e.nodes.keys()].find((k) => e.nodes.get(k)!.type === "proxmox");
ok(!!pveId, "Proxmox в лабе найден");
if (pveId) {
  const pve = e.nodes.get(pveId)!;
  // lscpu на Proxmox (ОС готова) видит свежий CPU после апгрейда узла
  const upCpu = e.hwUpgrade(pveId, { cpuId: "epyc-7302p" });
  ok(upCpu.ok, "апгрейд CPU узла применён", upCpu.reason || "");
  ok(pve.spec.cores === 16, "spec узла = EPYC 16 ядер", `${pve.spec.cores}c`);
  // останавливаем всех гостей и урезаем ОЗУ узла до 4 ГБ
  const guestsAll = (pve.cfg as unknown as { guests: { vmid: number; state: string }[] }).guests;
  for (const g of guestsAll) if (g.state === "running") e.setGuestState(pveId, g.vmid, "stopped");
  const shrink = e.hwUpgrade(pveId, { ramKitId: "ram-4g" });
  ok(shrink.ok, "урезание ОЗУ до 4 ГБ прошло (гости остановлены)", shrink.reason || "");
  // ВМ с 8 ГБ на узле с 4 ГБ — запуск обязан быть отклонён
  const created = e.addGuest(pveId, { vmid: 150, kind: "vm", name: "vm-heavy", osKind: "linux", distro: "Debian 12", cores: 1, ramMiB: 8192, diskGiB: 8, bridge: "vmbr0", vlan: 1, state: "stopped" });
  ok(created === true, "ВМ 8 ГБ создана (stopped)");
  const started = e.setGuestState(pveId, 150, "running");
  const g150 = guestsAll.find((g) => g.vmid === 150);
  ok(started === false && g150?.state === "stopped", "запуск 8 ГБ на 4 ГБ отклонён движком", g150 ? g150.state : "нет гостя");
  // а ВМ с 2 ГБ — стартует
  const created2 = e.addGuest(pveId, { vmid: 151, kind: "vm", name: "vm-small", osKind: "linux", distro: "Debian 12", cores: 1, ramMiB: 2048, diskGiB: 4, bridge: "vmbr0", vlan: 1, state: "stopped" });
  const started2 = created2 ? e.setGuestState(pveId, 151, "running") : false;
  const guestsNow = (pve.cfg as unknown as { guests: { vmid: number; state: string }[] }).guests;
  const g151 = guestsNow.find((g) => g.vmid === 151);
  ok(created2 === true && started2 === true && g151?.state === "running", "ВМ 2 ГБ запускается — в лимитах", g151?.state);
}

console.log(`\nИтог: ${okCount} OK, ${failCount} FAIL`);
process.exit(failCount ? 1 : 0);
