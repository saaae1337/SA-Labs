import { Engine } from "../src/lib/sim/engine";
import { LAB_PROVIDER_MAP } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

const e = new Engine(deepClone(LAB_PROVIDER_MAP));
e.fastForward(8000);

for (const id of ["pop-sw", "dc-sw", "city-r", "dc-fw", "dc-gw"]) {
  const d = e.nodes.get(id)!;
  console.log(`\n=== ${id} (${d.type}) ===`);
  for (const p of d.portList()) {
    const ip = (p as any).ip;
    console.log(`${p.name.padEnd(8)} admin=${p.adminUp ? 1 : 0} oper=${p.operUp ? 1 : 0} stp=${p.stpState || "-"} role=${p.stpRole || "-"} mode=${(p as any).mode || "-"} vlan=${(p as any).vlan ?? "-"} ip=${ip || "-"}`);
  }
  const routes = (d as any).routes;
  if (routes?.length) console.log("routes:", routes.map((r: any) => `${r.net}/${r.prefix}${r.type === "static" || r.nextHop ? "→" + r.nextHop : ""}`).join(", "));
}
