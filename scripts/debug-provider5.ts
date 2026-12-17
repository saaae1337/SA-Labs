import { Engine } from "../src/lib/sim/engine";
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
  e.fastForward(15000, () => !(dev as any).activePing);
  return collectOutput(e);
}
const e = new Engine(deepClone(LAB_PROVIDER_MAP));
e.fastForward(6000);
e.setGuestState("pve-1", 100, "running");
e.setGuestState("pve-1", 101, "running");
e.fastForward(2000);
collectOutput(e);

console.log("CT 101 → VM 100 (обе за бриджем):");
console.log(pingViaCli(e, "pve-1-v101", "10.20.0.21"));
console.log("dc-fw → VM:");
console.log(pingViaCli(e, "dc-fw", "10.20.0.21"));
console.log("--- ARP последние ---");
for (const c of e.capture.filter((x) => x.proto.startsWith("ARP")).slice(-8)) {
  console.log(`${c.t.toFixed(0)}ms ${c.srcNode}:${c.srcPort} → ${c.dstNode}:${c.dstPort} [${c.outcome}] ${c.summary}`);
}
