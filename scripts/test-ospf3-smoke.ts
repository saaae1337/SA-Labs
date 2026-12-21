/* Смоук OSPFv3 + IPv6-пересылка (запуск: npx tsx scripts/test-ospf3-smoke.ts) */
import { Engine } from "../src/lib/sim/engine";

let passed = 0, failed = 0;
function ok(cond: boolean, name: string, extra = "") {
  if (cond) { passed++; console.log(`  PASS  ${name} ${extra}`); }
  else { failed++; console.log(`  FAIL  ${name} ${extra}`); }
}

function collect(e: Engine): string {
  const buf = e.outBuf.map((o) => o.text + (o.nl ? "\n" : "")).join("");
  e.outBuf = [];
  return buf;
}
function exec(e: Engine, node: string, cmd: string): string[] {
  const lines = e.nodes.get(node)!.cliExec(cmd);
  const tail = collect(e).split("\n").filter((s) => s.trim());
  return [...lines, ...tail];
}

const e = new Engine({
  version: "1", meta: { id: "t", title: "t" }, simulation: { seed: 1 },
  nodes: [
    { id: "r1", type: "router", position: { x: 100, y: 100 }, config: { hostname: "r1", interfaces: [
      { name: "Gi0/0" }, { name: "Gi0/1" } ] } },
    { id: "r2", type: "router", position: { x: 400, y: 100 }, config: { hostname: "r2", interfaces: [
      { name: "Gi0/0" }, { name: "Gi0/1" } ] } },
    { id: "pc1", type: "pc", position: { x: 50, y: 250 }, config: { hostname: "pc1", interfaces: [{ name: "eth0" }] } },
    { id: "pc2", type: "pc", position: { x: 450, y: 250 }, config: { hostname: "pc2", interfaces: [{ name: "eth0" }] } },
  ],
  links: [
    { id: "l1", from: "r1:Gi0/0", to: "r2:Gi0/0" },
    { id: "l2", from: "r1:Gi0/1", to: "pc1:eth0" },
    { id: "l3", from: "r2:Gi0/1", to: "pc2:eth0" },
  ],
} as any);

exec(e, "r1", "enable");
exec(e, "r1", "conf t");
exec(e, "r1", "ipv6 unicast-routing");
exec(e, "r1", "interface Gi0/0");
exec(e, "r1", "ipv6 address 2001:db8:0::1/64");
exec(e, "r1", "interface Gi0/1");
exec(e, "r1", "ipv6 address 2001:db8:10::1/64");
exec(e, "r1", "exit");
const rid1 = exec(e, "r1", "ipv6 router ospf 1");
ok(rid1.some((l: string) => l.includes("запущен")), "r1: процесс OSPFv3 запущен");
exec(e, "r1", "router-id 10.255.0.1");
exec(e, "r1", "end");

exec(e, "r2", "enable");
exec(e, "r2", "conf t");
exec(e, "r2", "ipv6 unicast-routing");
exec(e, "r2", "interface Gi0/0");
exec(e, "r2", "ipv6 address 2001:db8:0::2/64");
exec(e, "r2", "interface Gi0/1");
exec(e, "r2", "ipv6 address 2001:db8:20::1/64");
exec(e, "r2", "exit");
exec(e, "r2", "ipv6 router ospf 1");
exec(e, "r2", "router-id 10.255.0.2");
exec(e, "r2", "end");

// без OSPFv3-включения на интерфейсах соседства нет
exec(e, "r1", "conf t");
exec(e, "r1", "interface Gi0/0");
const noProc = exec(e, "r1", "ipv6 ospf 2 area 0");
console.log("DEBUG noProc:", JSON.stringify(noProc));
ok(noProc.some((l: string) => l.includes("не запущен")), "r1: ipv6 ospf отклонён без процесса");

exec(e, "r1", "ipv6 ospf 1 area 0");
exec(e, "r1", "end");
exec(e, "r1", "conf t");
exec(e, "r1", "interface Gi0/1");
exec(e, "r1", "ipv6 ospf 1 area 0");
exec(e, "r1", "end");
exec(e, "r2", "conf t");
exec(e, "r2", "interface Gi0/0");
exec(e, "r2", "ipv6 ospf 1 area 0");
exec(e, "r2", "end");
exec(e, "r2", "conf t");
exec(e, "r2", "interface Gi0/1");
exec(e, "r2", "ipv6 ospf 1 area 0");
exec(e, "r2", "end");

e.fastForward(30000);
const nb1 = exec(e, "r1", "show ipv6 ospf neighbor");
console.log("DEBUG nb1:", JSON.stringify(nb1));
const dbg = e.nodes.get("r1") as any;
console.log("DEBUG ospf3 state:", { started: dbg.ospf3.started, rid: dbg.ospf3.routerId, nbs: dbg.ospf3.neighbors.size, active: dbg.ospf3.active });
console.log("DEBUG l3if6:", JSON.stringify((dbg as any).ospf3.host.l3Interfaces6?.() ?? "no host ref"));
ok(nb1.some((l: string) => l.includes("FULL")), "r1: сосед r2 в FULL", nb1.filter((l: string) => l.includes("10.255")).join(" ").slice(0, 80));

const rt1 = exec(e, "r1", "show ipv6 route ospf");
ok(rt1.some((l: string) => l.includes("2001:db8:20::")), "r1: OSPFv3-маршрут к сети 20::", rt1.join(" ").slice(0, 120));

// ping шлюза с ПК
exec(e, "pc1", "ip -6 addr add 2001:db8:10::23/64 dev eth0");
exec(e, "pc1", "ip -6 route add default via 2001:db8:10::1");
exec(e, "pc2", "ip -6 addr add 2001:db8:20::23/64 dev eth0");
exec(e, "pc2", "ip -6 route add default via 2001:db8:20::1");

const gw6 = exec(e, "pc1", "ping -6 -c 2 2001:db8:10::1");
e.fastForward(15000);
const gwOut = collect(e);
ok(/2 received|2 packets transmitted, 2 received/.test(gwOut) || gwOut.includes("0% loss") || gwOut.includes(", 0% packet loss") || gwOut.includes("2 received"), "pc1: ping6 шлюза прошёл", gwOut.split("\n").slice(-2).join(" ").slice(0, 80));

const dev = e.nodes.get("pc1")!;
dev.cliExec(`ping -c 2 2001:db8:20::23`);
e.fastForward(20000, () => !(dev as any).activePing);
const p6 = collect(e);
ok(p6.includes(", 0% packet loss") || p6.includes("2 received"), "pc1 → pc2 сквозной ping6 через OSPFv3-транзит", p6.split("\n").slice(-2).join(" ").slice(0, 90));

// ICMPv6 echo до роутера по link-local
const iosPing = exec(e, "r1", "ping fe80::21a:2bff:fe00:0002");
e.fastForward(12000, () => !(e.nodes.get("r1") as any).activePing);
collect(e);

const nd1 = exec(e, "r1", "show ipv6 neighbors");
ok(nd1.some((l: string) => l.includes("2001:db8:10::23") && (l.includes("REACHABLE") || l.includes("STALE"))), "r1: NDP-кэш выучил адрес pc1 (NS/NA)", nd1.slice(2, 4).join(" ").slice(0, 80));

const brief = exec(e, "r1", "show ipv6 interface brief");
ok(brief.some((l: string) => l.includes("2001:db8:10::1")), "show ipv6 interface brief показывает глобальный адрес");
ok(brief.some((l: string) => l.includes("fe80")), "show ipv6 interface brief показывает link-local");

const run1 = exec(e, "r1", "show running-config");
ok(run1.some((l: string) => l.includes("ipv6 unicast-routing")), "running-config содержит ipv6 unicast-routing");
ok(run1.some((l: string) => l.includes("ipv6 ospf 1 area 0")), "running-config содержит ipv6 ospf 1 area 0");
ok(run1.some((l: string) => l.includes("ipv6 router ospf 1")), "running-config содержит ipv6 router ospf 1");

console.log(`\nИтог: ${passed} OK, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
