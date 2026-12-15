import { Engine } from "../src/lib/sim/engine";
import { LAB_PROVIDER_MAP } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

const e = new Engine(deepClone(LAB_PROVIDER_MAP));
e.fastForward(8000);
// вызвать открытый метод через any
const anyE = e as any;
const switches = [...(e.nodes as Map<string, any>).values()].filter((d) => ["switch-l2","switch-l3","proxmox","ap"].includes(d.type));
for (const s of switches) {
  const mac = s.portList()[0]?.mac;
  console.log(`${s.id.padEnd(8)} type=${s.type.padEnd(10)} prio=${s.bridgePriority} mac=${mac} powered=${s.powered}`);
}
