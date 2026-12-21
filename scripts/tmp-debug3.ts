import { Engine } from "../src/lib/sim/engine";

const e = new Engine({
  version: "1", meta: { id: "t", title: "t" }, simulation: { seed: 7 },
  nodes: [
    { id: "r1", type: "router", position: { x: 100, y: 100 }, config: { hostname: "r1", interfaces: [{ name: "Gi0/0" }, { name: "Gi0/1" }] } },
    { id: "r2", type: "router", position: { x: 400, y: 100 }, config: { hostname: "r2", interfaces: [{ name: "Gi0/0" }, { name: "Gi0/1" }] } },
    { id: "pc1", type: "pc", position: { x: 50, y: 250 }, config: { hostname: "pc1", interfaces: [{ name: "eth0" }] } },
    { id: "pc2", type: "pc", position: { x: 450, y: 250 }, config: { hostname: "pc2", interfaces: [{ name: "eth0" }] } },
  ],
  links: [
    { id: "l1", from: "r1:Gi0/0", to: "r2:Gi0/0" },
    { id: "l2", from: "r1:Gi0/1", to: "pc1:eth0" },
    { id: "l3", from: "r2:Gi0/1", to: "pc2:eth0" },
  ],
} as any);

const collect = () => {
  const s = e.outBuf.map((o) => o.text + (o.nl ? "\n" : "")).join("");
  e.outBuf = [];
  return s;
};
const exec = (node: string, cmd: string) => {
  const lines = e.nodes.get(node)!.cliExec(cmd);
  const tail = collect().split("\n").filter((s) => s.trim());
  const all = [...lines, ...tail];
  if (all.length) console.log(`[${cmd}] ->`, JSON.stringify(all.slice(0, 2)));
  return all;
};

for (const [node, transit, lan] of [["r1", "2001:db8:0::1/64", "2001:db8:10::1/64"], ["r2", "2001:db8:0::2/64", "2001:db8:20::1/64"]] as const) {
  exec(node, "enable"); exec(node, "conf t"); exec(node, "ipv6 unicast-routing");
  exec(node, "interface Gi0/0"); exec(node, `ipv6 address ${transit}`);
  exec(node, "interface Gi0/1"); exec(node, `ipv6 address ${lan}`);
  exec(node, "exit"); exec(node, "ipv6 router ospf 1");
  exec(node, "router-id " + (node === "r1" ? "10.255.0.1" : "10.255.0.2"));
  exec(node, "exit");
  exec(node, "interface Gi0/0"); exec(node, "ipv6 ospf 1 area 0"); exec(node, "end");
  exec(node, "conf t"); exec(node, "interface Gi0/1"); exec(node, "ipv6 ospf 1 area 0"); exec(node, "end");
}
e.fastForward(30000);
console.log("NB:", JSON.stringify(exec("r1", "show ipv6 ospf neighbor").slice(0, 5)));
console.log("RUN:", (exec("r1", "show running-config").join("\n").match(/ipv6[^\n]*/g) || []).slice(0, 6));
