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
collectOutput(e);

console.log("pc-1 → dc-fw LAN:");
console.log(pingViaCli(e, "flat-1-pc", "10.20.0.1"));
console.log("--- ARP/ICMP записи, связанные с 10.20.0.1 ---");
for (const c of e.capture.filter((x) => x.summary.includes("10.20.0.1") || x.proto.startsWith("ARP")).slice(0, 25)) {
  console.log(`${c.t.toFixed(0)}ms ${c.srcNode}:${c.srcPort} → ${c.dstNode}:${c.dstPort} [${c.proto}] ${c.outcome}${c.dropReason ? " (" + c.dropReason + ")" : ""} :: ${c.summary}`);
}
