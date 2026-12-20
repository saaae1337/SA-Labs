import { LAB_CITY } from "../src/lib/sim/labs";
const types: Record<string, number> = {};
for (const n of LAB_CITY.nodes) types[n.type] = (types[n.type] || 0) + 1;
console.log(`Узлов: ${LAB_CITY.nodes.length}, связей: ${LAB_CITY.links.length}, площадок: ${LAB_CITY.sites?.length ?? 0}, миссий: ${LAB_CITY.missions?.length ?? 0}`);
console.log(types);
