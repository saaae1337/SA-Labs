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
  e.fastForward(30000, () => !(dev as any).activePing);
  return collectOutput(e);
}

const e = new Engine(deepClone(LAB_PROVIDER_MAP));
e.fastForward(6000);
e.setGuestState("pve-1", 100, "running");
e.setGuestState("pve-1", 101, "running");
e.fastForward(3000);

const vm = e.nodes.get("pve-1-v100")!;
console.log("vm powered:", vm.powered, "os state:", JSON.stringify((vm.cfg as any).os));
for (const p of vm.portList()) console.log(`  ${p.name} admin=${p.adminUp} oper=${p.operUp} mac=${p.mac} ip=${(p as any).ip}`);

const pve = e.nodes.get("pve-1")!;
console.log("pve ports:");
for (const p of pve.portList()) console.log(`  ${p.name} admin=${p.adminUp} oper=${p.operUp} ip=${(p as any).ip || "-"} link=${p.linkId || "-"}`);

console.log("\npve-1 → VM (10.20.0.21):");
console.log(pingViaCli(e, "pve-1", "10.20.0.21"));

console.log("pc-1 → VM (10.20.0.21):");
console.log(pingViaCli(e, "flat-1-pc", "10.20.0.21"));

console.log("\n--- capture (последние 20) ---");
for (const c of e.capture.slice(-20)) {
  console.log(`${c.t.toFixed(0)}ms ${c.srcNode}:${c.srcPort} → ${c.dstNode}:${c.dstPort} [${c.proto}] ${c.outcome}${c.dropReason ? " (" + c.dropReason + ")" : ""} :: ${c.summary}`);
}
