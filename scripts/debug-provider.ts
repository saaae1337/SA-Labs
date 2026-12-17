/* Отладка лаборатории провайдера: полный путь квартира → ЦОД */
import { Engine } from "../src/lib/sim/engine";
import { Host } from "../src/lib/sim/devices/host";
import { LAB_PROVIDER_MAP } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

function collectOutput(e: Engine): string {
  const buf = e.outBuf.map((o) => o.text + (o.nl ? "\n" : "")).join("");
  e.outBuf = [];
  return buf;
}

function pingViaCli(e: Engine, nodeId: string, dst: string, count = 2): string {
  const dev = e.nodes.get(nodeId)!;
  dev.cliExec(`ping -c ${count} ${dst}`);
  e.fastForward(30000, () => !(dev as any).activePing);
  return collectOutput(e);
}

const e = new Engine(deepClone(LAB_PROVIDER_MAP));

console.log("--- лог загрузки ---");
console.log(collectOutput(e));

// старт гостей как в миссии
e.setGuestState("pve-1", 100, "running");
e.setGuestState("pve-1", 101, "running");
e.fastForward(2000);
console.log("--- после старта гостей ---");
console.log(collectOutput(e));

const pve = e.nodes.get("pve-1")!;
console.log("PVE mgmt:", JSON.stringify((pve.cfg as any).mgmt));

// 1. ping шлюза квартиры
console.log("pc-1 → 192.168.10.1");
console.log(pingViaCli(e, "flat-1-pc", "192.168.10.1"));

// 2. ping WAN квартирного роутера (city-r Gi0/1)
console.log("pc-1 → 10.40.0.1 (city-r)");
console.log(pingViaCli(e, "flat-1-pc", "10.40.0.1"));

// 3. ping поп-узла SVI
console.log("pc-1 → 10.30.0.1 (pop Vl100)");
console.log(pingViaCli(e, "flat-1-pc", "10.30.0.1"));

// 4. ping ДЦ файрвол LAN
console.log("pc-1 → 10.20.0.1 (dc-fw LAN)");
console.log(pingViaCli(e, "flat-1-pc", "10.20.0.1"));

// 5. ping ВМ
console.log("pc-1 → 10.20.0.21 (VM web-app)");
console.log(pingViaCli(e, "flat-1-pc", "10.20.0.21"));

// причины отбросов
console.log("--- capture (последние 12) ---");
for (const c of e.capture.slice(-12)) {
  console.log(`${c.t.toFixed(0)}ms ${c.srcNode}:${c.srcPort} → ${c.dstNode}:${c.dstPort} [${c.proto}] ${c.outcome}${c.dropReason ? " (" + c.dropReason + ")" : ""} :: ${c.summary}`);
}
