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
e.fastForward(2000);
collectOutput(e);

console.log("pop-sw → dc-fw (10.20.0.1):");
console.log(pingViaCli(e, "pop-sw", "10.20.0.1"));
console.log("pop arp:", [...(e.nodes.get("pop-sw") as any).arp.entries()].map(([k, v]: any) => `${k}→${v.mac}@${v.port}`).join(", ") || "(empty)");
console.log("--- ARP записи ---");
for (const c of e.capture.filter((x) => x.proto.startsWith("ARP"))) {
  console.log(`${c.t.toFixed(0)}ms ${c.srcNode}:${c.srcPort} → ${c.dstNode}:${c.dstPort} [${c.outcome}] ${c.summary}`);
}
