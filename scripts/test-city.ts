/* Тест городской лабы LAB_CITY: связность всех сегментов, DHCP, DNS, HTTP,
   NAT, MikroTik, миссии, производительность на ~63 узлах. */
import { Engine } from "../src/lib/sim/engine";
import { LAB_CITY } from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";
import { Host } from "../src/lib/sim/devices/host";

let pass = 0, fail = 0;
const ok = (cond: boolean, name: string, extra = "") => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${extra ? ` — ${extra}` : ""}`); }
};

const t0 = Date.now();
const e = new Engine(deepClone(LAB_CITY));
const tBuild = Date.now() - t0;
const t1 = Date.now();
e.fastForward(4000);
const tFf = Date.now() - t1;
console.log(`=== LAB_CITY: ${e.nodes.size} узлов, build ${tBuild}ms, fastForward(4s) ${tFf}ms ===`);

const ipOf = (id: string): string => {
  const d = e.nodes.get(id) as Host;
  for (const p of d.portList()) { const ip = (p as any).ip; if (ip) return ip; }
  return "";
};

console.log("\n--- 1. DHCP квартир и офиса 2 ---");
for (const id of ["pc-12a", "pc-22", "pc-31", "pc-32", "pc-o2-1", "pc-o2-2", "ph-21"]) {
  const ip = ipOf(id);
  const subnet = ip.split(".").slice(0, 3).join(".");
  ok(/^((192\.168\.(11|22|31|32))|172\.16\.40)\.\d+$/.test(ip) || ip.startsWith("192.168.21."), `DHCP ${id} получил адрес (${ip})`);
  void subnet;
}

console.log("\n--- 2. Интернет из сегментов (NAT + транзит НЕОН) ---");
for (const [id, dst] of [["pc-12a", "8.8.8.8"], ["pc-22", "8.8.8.8"], ["ph-21", "8.8.8.8"], ["pc-o2-1", "8.8.8.8"], ["pc-12b", "8.8.8.8"], ["pc-o1-1", "8.8.8.8"]] as const) {
  const r = e.simPing(id, dst, 3);
  ok(r.received >= 2, `${id} → ${dst} (${r.received}/3)`);
}

console.log("\n--- 3. Запуск ДЦ и городской портал ---");
const pve1 = e.nodes.get("pve-1")!;
const pve2 = e.nodes.get("pve-2")!;
pve1.cliExec("qm start 100");
pve1.cliExec("pct start 101");
pve2.cliExec("qm start 200");
pve2.cliExec("pct start 201");
e.fastForward(3000);
const rPortal = e.simPing("pc-12a", "10.10.0.21", 3);
ok(rPortal.received === 3, "pc-12a → портал 10.10.0.21 (сквозь весь город)");
const http = e.simHttp(e.nodes.get("pc-12a") as Host, "10.10.0.21", "/");
ok(http.status === 200, `HTTP портала с pc-12a (${http.status ?? http.err})`);
const dns1 = e.simDns(e.nodes.get("pc-22") as Host, "gorod.verhnegorsk.ru");
ok(dns1.answer === "10.10.0.21", `DNS pc-22 → gorod.verhnegorsk.ru (${dns1.answer ?? dns1.err})`);
const dns2 = e.simDns(e.nodes.get("pc-o2-1") as Host, "nvr.verhnegorsk.ru");
ok(dns2.answer === "10.10.0.23", `DNS nvr.verhnegorsk.ru с pc-o2-1 (${dns2.answer ?? dns2.err})`);

console.log("\n--- 4. Офисы ---");
const rSrv = e.simPing("pc-o1-1", "172.16.10.5", 3);
ok(rSrv.received === 3, "pc-o1-1 → srv-o1 (Windows Server)");
const rPrn = e.simPing("pc-o1-1", "172.16.30.20", 3);
ok(rPrn.received === 3, "pc-o1-1 → МФУ 172.16.30.20 (меж-VLAN через o1-sw)");
const rNas = e.simPing("pc-o1-3", "172.16.30.30", 3);
ok(rNas.received === 3, "pc-o1-3 → NAS-O1 (меж-VLAN)");
const httpSrv = e.simHttp(e.nodes.get("pc-o1-1") as Host, "172.16.10.5", "/");
ok(httpSrv.status === 200, `HTTP IIS srv-o1 (${httpSrv.status ?? httpSrv.err})`);
const rCam2 = e.simPing("pc-o2-2", "172.16.40.30", 3);
ok(rCam2.received === 3, "pc-o2-2 → камера офиса 2");

console.log("\n--- 5. Городские сервисы между сегментами ---");
const rH1h3 = e.simPing("pc-12a", "192.168.31.20", 3);
ok(rH1h3.received === 0, "pc-12a НЕ видит Pi-31 (NAT квартиры прячет) — реализм");
const rDcNas = e.simPing("nas-dc", "10.10.0.30", 3);
ok(rDcNas.received === 3, "NAS-DC → карта ИБП (тот же сегмент)");
const rOrbita = e.simPing("dc-gw2", "100.64.1.1", 3);
ok(rOrbita.received === 3, "dc-gw2 → ОРБИТА (резервный транзит жив)");

console.log("\n--- 6. Умный дом и камеры ---");
const httpPi = e.simHttp(e.nodes.get("pc-31") as Host, "192.168.31.20", "/");
ok(httpPi.status === 200, `HTTP Raspberry Pi «Умный дом» (${httpPi.status ?? httpPi.err})`);
const rCam = e.simPing("pc-12b", "192.168.88.20", 3);
ok(rCam.received === 3, "pc-12b → камера двора (за MikroTik)");

console.log("\n--- 7. Wi-Fi: подключаем ноутбуки и проверяем DHCP по воздуху ---");
const wifiJoins: [string, string, string][] = [
  ["lt-21", "ap-21", "mira12345"],
  ["lt-o1-1", "ap-o1", "office2024"],
  ["lt-o1-2", "ap-o1", "office2024"],
  ["lt-12a", "ap-12a", "dom12345"],
  ["lt-o2-1", "ap-o2", "media2024"],
];
for (const [cl, ap, pwd] of wifiJoins) {
  const r = (e as any).wifiAssociate(cl, ap, pwd);
  ok(!!r.ok, `Wi-Fi ${cl} → ${ap}`, r.reason);
}
e.fastForward(6000);
for (const [id, subnet] of [["lt-21", "192.168.21."], ["lt-o1-1", "172.16.20."], ["lt-o1-2", "172.16.20."], ["lt-12a", "192.168.11."], ["lt-o2-1", "172.16.40."]] as const) {
  const ip = ipOf(id);
  ok(ip.startsWith(subnet), `DHCP по воздуху ${id} (${ip})`);
}
const rWifiInet = e.simPing("lt-21", "8.8.8.8", 3);
ok(rWifiInet.received >= 2, `lt-21 → интернет по Wi-Fi (${rWifiInet.received}/3)`);

console.log("\n--- 8. Миссии ---");
const m = e.runMissions();
for (const s of m) {
  console.log(`  ${s.allPass ? "PASS" : "FAIL"} ${s.title}`);
  for (const c of s.checks) if (!c.pass) console.log(`       ✗ ${c.desc}: ${c.detail}`);
}
ok(m.every((x) => x.allPass), "все 5 миссий города пройдены");

console.log(`\nИтог: ${pass} OK, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
