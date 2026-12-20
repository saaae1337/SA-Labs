import { Engine } from "../src/lib/sim/engine";
import { LAB_CITY } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

for (const min of [2, 5, 10, 20, 40]) {
  const e = new Engine(deepClone(LAB_CITY));
  e.fastForward(min * 60_000);
  const r = e.simPing("dc-gw1", "10.10.0.1", 2);
  console.log(`uptime ${min} мин: gw1→10.10.0.1 = ${r.received}/2`);
}
