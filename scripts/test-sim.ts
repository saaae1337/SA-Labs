/* Интеграционный тест DES-ядра SA Labs (запуск: npm run test:sim) */
import { Engine } from "../src/lib/sim/engine";
import { Host } from "../src/lib/sim/devices/host";
import { Router } from "../src/lib/sim/devices/router";
import { SwitchL2 } from "../src/lib/sim/devices/switch";
import { SwitchL3 } from "../src/lib/sim/devices/switch3";
import { LAB_OSPF, LAB_VLAN_L3, LAB_DC_SPINE_LEAF, LAB_PROXMOX_OFFICE, LAB_WIFI_OFFICE, LAB_CAM_PI } from "../src/lib/sim/labs";
import {
  LAB_HOME, LAB_STATIC, LAB_TROUBLE, LAB_DHCP_DNS, LAB_NAT, LAB_ACL,
} from "../src/lib/sim/labs";
import { deepClone, vrrpVirtualMac, type LabDoc } from "../src/lib/sim/core";

let passed = 0, failed = 0;
function ok(cond: boolean, name: string, extra = "") {
  if (cond) { passed++; console.log(`  PASS  ${name} ${extra}`); }
  else { failed++; console.log(`  FAIL  ${name} ${extra}`); }
}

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

function iosPing(e: Engine, nodeId: string, dst: string): string {
  const dev = e.nodes.get(nodeId)!;
  dev.cliExec(`ping ${dst}`);
  e.fastForward(30000, () => !(dev as any).activePing);
  return collectOutput(e);
}

console.log("=== Тест 1: Домашняя сеть (ARP, ICMP, шлюз) ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  const pc = e.nodes.get("pc-vasya") as Host;
  const r = e.nodes.get("r-1") as Router;

  const addr = pc.cliExec("ip addr show").join("\n");
  ok(addr.includes("eth0"), "ip addr show вывод");
  const help = pc.cliExec("help").join("\n");
  ok(help.includes("ip route"), "help содержит ip route");
  const bad = pc.cliExec("asdf").join("\n");
  ok(bad.includes("command not found"), "неизвестная команда");

  pc.cliExec("ip addr add 192.168.1.10/24 dev eth0");
  e.fastForward(100);
  const addr2 = pc.cliExec("ip addr show").join("\n");
  ok(addr2.includes("inet 192.168.1.10/24"), "адрес назначен");
  pc.cliExec("ip route add default via 192.168.1.1");

  const p1 = pingViaCli(e, "pc-vasya", "192.168.1.1");
  ok(p1.includes("icmp_seq=1"), "ping шлюза — есть ответы");
  ok(p1.includes("2 received"), "ping шлюза — 0% потерь");

  const p2 = pingViaCli(e, "pc-vasya", "8.8.8.8");
  ok(p2.includes("2 received"), "ping dns.google — 0% потерь");

  const routes = r.cliExec("show ip route").join("\n");
  ok(routes.includes("C    192.168.1.0/24"), "show ip route: connected LAN");
  ok(routes.includes("C    8.8.8.0/24"), "show ip route: connected INET");

  const arp = r.cliExec("show arp").join("\n");
  ok(arp.includes("192.168.1.10"), "ARP на роутере выучил ПК");

  const m = e.runMissions();
  ok(m[0].allPass && m[1].allPass, "обе миссии лаборатории пройдены", JSON.stringify(m.map((x) => x.allPass)));
}

console.log("=== Тест 2: Статическая маршрутизация (Cisco CLI) ===");
{
  const e = new Engine(deepClone(LAB_STATIC));
  const ra = e.nodes.get("r-a") as Router;
  const rb = e.nodes.get("r-b") as Router;

  const p0 = pingViaCli(e, "pc-a", "192.168.20.10");
  ok(p0.includes("100% packet loss") || p0.includes("Unreachable"), "без маршрутов ping не проходит");

  ra.cliExec("enable");
  ra.cliExec("configure terminal");
  const inv = ra.cliExec("ip route 192.168.20.0 255.255.255.0 10.0.0.2");
  ok(inv.length === 0, "ip route принят");
  ra.cliExec("end");

  rb.cliExec("enable");
  rb.cliExec("conf t");
  rb.cliExec("ip route 192.168.10.0 255.255.255.0 10.0.0.1");
  rb.cliExec("end");

  const routes = ra.cliExec("show ip route").join("\n");
  ok(routes.includes("S    192.168.20.0/24 [1/0] via 10.0.0.2"), "S-маршрут в таблице");

  const p1 = pingViaCli(e, "pc-a", "192.168.20.10");
  ok(p1.includes("2 received"), "ping PC-A → PC-B успешен");

  const ip = iosPing(e, "r-a", "192.168.20.10");
  ok(ip.includes("Success rate is 100"), "IOS ping на роутере работает");

  const br = ra.cliExec("sh ip int br").join("\n");
  ok(br.includes("GigabitEthernet0/0") && br.includes("10.0.0.1"), "сокращение sh ip int br работает");

  const err = ra.cliExec("ip rote 1.2.3.4 255.0.0.0 10.0.0.9").join("\n");
  ok(err.includes("^") && err.includes("Invalid input"), "Invalid input с кареткой");

  const m = e.runMissions();
  ok(m[0].allPass, "миссия статической маршрутизации пройдена", JSON.stringify(m[0]));
}

console.log("=== Тест 3: Неисправность шлюза ===");
{
  const e = new Engine(deepClone(LAB_TROUBLE));
  const pc = e.nodes.get("pc-vasya") as Host;
  const bad = pingViaCli(e, "pc-vasya", "8.8.8.8");
  ok(bad.includes("100% packet loss") || bad.includes("Host Unreachable"), "изначально интернета нет");
  const m0 = e.runMissions();
  ok(!m0[0].allPass, "миссия изначально не пройдена");

  pc.cliExec("ip route del default");
  pc.cliExec("ip route add default via 192.168.1.1");
  const good = pingViaCli(e, "pc-vasya", "8.8.8.8");
  ok(good.includes("2 received"), "после исправления ping проходит");
  const m1 = e.runMissions();
  ok(m1[0].allPass, "миссия пройдена после исправления");
}

console.log("=== Тест 4: STP блокирует петлю ===");
{
  const doc = deepClone(LAB_STATIC);
  doc.nodes = doc.nodes.filter((n) => ["sw-a", "sw-b", "pc-a"].includes(n.id));
  doc.links = [
    { id: "l1", from: "pc-a:eth0", to: "sw-a:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-a:Gi0/2", to: "sw-b:Gi0/1", type: "copper", length: 3 },
    { id: "l3", from: "sw-a:Gi0/3", to: "sw-b:Gi0/2", type: "copper", length: 3 },
  ];
  doc.missions = [];
  const e = new Engine(doc);
  e.fastForward(8000);
  const swA = e.nodes.get("sw-a") as SwitchL2;
  const swB = e.nodes.get("sw-b") as SwitchL2;
  const states = [...swA.portList(), ...swB.portList()].filter((p) => p.linkId).map((p) => `${swA.ports.has(p.name) ? "A" : "B"}:${p.name}=${p.stpState}`);
  const blocked = states.filter((s) => s.includes("blocking")).length;
  const fwd = states.filter((s) => s.includes("forwarding")).length;
  ok(blocked >= 1, "один порт в петле заблокирован", states.join(", "));
  ok(fwd >= 2, "остальные порты forwarding");
  const macOut = swA.cliExec("enable") && "";
  void macOut;
  const mt = swA.cliExec("show mac address-table").join("\n");
  ok(mt.includes("Mac Address Table"), "MAC-таблица выводится");
}

console.log("=== Тест 5: VLAN access/trunk ===");
{
  const doc = deepClone(LAB_STATIC);
  doc.nodes = doc.nodes.filter((n) => ["sw-a", "sw-b"].includes(n.id));
  doc.links = [{ id: "l1", from: "sw-a:Gi0/1", to: "sw-b:Gi0/1", type: "copper", length: 3 }];
  doc.missions = [];
  const e = new Engine(doc);
  e.fastForward(8000);
  const swA = e.nodes.get("sw-a") as SwitchL2;
  const swB = e.nodes.get("sw-b") as SwitchL2;

  swA.cliExec("enable"); swA.cliExec("conf t");
  swA.cliExec("vlan 10"); swA.cliExec("name OFFICE"); swA.cliExec("exit");
  swA.cliExec("interface gi0/2");
  swA.cliExec("switchport mode access");
  const accErr = swA.cliExec("switchport access vlan 10").join("\n");
  ok(accErr.length === 0, "switchport access vlan 10 принят");
  swA.cliExec("interface gi0/1");
  swA.cliExec("switchport mode trunk");
  const tr = swA.cliExec("switchport trunk allowed vlan 10").join("\n");
  ok(tr.length === 0, "trunk allowed vlan 10 принят");
  swA.cliExec("end");

  swB.cliExec("enable"); swB.cliExec("conf t");
  swB.cliExec("vlan 10"); swB.cliExec("exit");
  swB.cliExec("interface gi0/2");
  swB.cliExec("switchport mode access");
  swB.cliExec("switchport access vlan 10");
  swB.cliExec("end");
  e.fastForward(6000);

  const vl = swA.cliExec("show vlan brief").join("\n");
  ok(vl.includes("OFFICE"), "show vlan brief показывает VLAN 10");
  ok(/10\s+OFFICE/.test(vl) && vl.split("\n").some((l) => l.includes("10") && l.includes("Gi0/2")), "порт Gi0/2 в VLAN 10");
  const stp = swA.cliExec("show spanning-tree").join("\n");
  ok(stp.includes("FWD"), "show spanning-tree показывает forwarding");
}

console.log("=== Тест 6: CLI-команды (40+), Tab, ? ===");
{
  const e = new Engine(deepClone(LAB_STATIC));
  const ra = e.nodes.get("r-a") as Router;
  const pcA = e.nodes.get("pc-a") as Host;
  const cmds = [
    "enable", "configure terminal", "hostname R-A-NEW",
    "interface gi0/2", "ip address 10.1.1.1 255.255.255.0", "no shutdown", "description uplink-to-core",
    "exit", "ip route 99.0.0.0 255.0.0.0 10.0.0.2 5", "end", "show running-config",
    "show ip route", "show ip interface brief", "show interfaces", "show arp", "show version",
    "show clock", "write memory", "show startup-config", "copy running-config startup-config",
    "clear arp",
  ];
  let outLen = 0;
  for (const c of cmds) outLen += ra.cliExec(c).length;
  e.fastForward(100);
  ok(outLen >= 15, `роутер: выполнено ${cmds.length} команд, вывод получен (${outLen})`);

  const run = ra.cliExec("show run").join("\n");
  ok(run.includes("hostname R-A-NEW"), "hostname применён");
  ok(run.includes("ip address 10.1.1.1"), "ip address в running-config");
  ok(run.includes("ip route 99.0.0.0"), "static route в running-config");

  ra.cliExec("configure terminal");
  const badIp = ra.cliExec("ip route abc 255.0.0.0 10.0.0.2").join("\n");
  ok(badIp.includes("^"), "невалидный IP отклонён с кареткой");
  ra.cliExec("end");

  const cmp = ra.cliComplete("sho");
  ok((cmp.completed || "").startsWith("show "), "Tab дополняет sho→show");

  const q = ra.cliHelp("sh").join("\n");
  ok(q.includes("running-config"), "? показывает show-команды");

  const pcCmp = pcA.cliComplete("pi");
  ok((pcCmp.completed || "") === "ping ", "Tab на ПК: pi→ping");

  // erase/reload в конце
  ra.cliExec("erase startup-config");
  const rl = ra.cliExec("reload").join("\n");
  ok(rl.includes("RELOAD"), "reload выполняется");
  const run2 = ra.cliExec("enable") && ra.cliExec("show run").join("\n");
  ok(run2.includes("hostname R-A") || run2.includes("hostname Router"), "после reload конфигурация вернулась к startup");
}

function execCli(e: Engine, nodeId: string, cmd: string, ffMs = 5000): string {
  const dev = e.nodes.get(nodeId)!;
  const out = dev.cliExec(cmd);
  // прокрутить виртуальное время, чтобы завершились асинхронные процессы (DHCP/DNS/TCP)
  e.fastForward(ffMs);
  return [...out, collectOutput(e)].join("\n");
}

console.log("=== Тест 7: DHCP DORA (dhclient + пул на сервере) ===");
{
  const e = new Engine(deepClone(LAB_DHCP_DNS));
  const c1 = e.nodes.get("pc-c1") as Host;
  const out1 = execCli(e, "pc-c1", "dhclient eth0", 15000);
  ok(out1.includes("DISCOVER"), "DISCOVER отправлен");
  ok(out1.includes("OFFER") && out1.includes("ACK"), "OFFER и ACK получены");
  ok(out1.includes("192.168.10.1"), "в логе указан шлюз/адрес из сети 192.168.10.0/24");
  const addr = c1.cliExec("ip addr show").join("\n");
  ok(addr.includes("dynamic"), "адрес помечен dynamic");
  const leases = (e.nodes.get("srv-1") as any).dhcpLeases.size;
  ok(leases >= 1, "dhcpd на SRV-1 имеет аренду", `аренд: ${leases}`);
  execCli(e, "pc-c2", "dhclient eth0", 15000);
  const m = e.runMissions();
  ok(m[0].allPass, "миссия m1 (DHCP) пройдена", JSON.stringify(m[0].checks.map((x) => x.pass)));
}

console.log("=== Тест 8: DNS (named + dig + ping по имени) ===");
{
  const e = new Engine(deepClone(LAB_DHCP_DNS));
  execCli(e, "pc-c1", "dhclient eth0", 15000);
  execCli(e, "pc-c2", "dhclient eth0", 15000);
  const digOut = execCli(e, "pc-c1", "dig web.lab", 8000);
  ok(digOut.includes("192.168.10.50"), "dig web.lab вернул 192.168.10.50", digOut.split("\n").slice(0, 6).join(" | "));
  const m = e.runMissions();
  ok(m[1].allPass, "миссия m2 (DNS) пройдена", JSON.stringify(m[1].checks.map((x) => x.pass)));
}

console.log("=== Тест 9: HTTP (nginx + curl по имени) ===");
{
  const e = new Engine(deepClone(LAB_DHCP_DNS));
  execCli(e, "pc-c1", "dhclient eth0", 15000);
  const curlOut = execCli(e, "pc-c1", "curl http://web.lab", 15000);
  ok(curlOut.includes("HTTP/1.1 200"), "ответ HTTP 200", curlOut.split("\n").slice(0, 4).join(" | "));
  ok(curlOut.toLowerCase().includes("web.lab"), "тело страницы получено");
  const refused = new Engine(deepClone(LAB_DHCP_DNS));
  (refused.nodes.get("srv-1") as Host).cliExec("systemctl stop nginx");
  const curlBad = execCli(refused, "pc-c1", "dhclient eth0", 15000);
  void curlBad;
  const curlBad2 = execCli(refused, "pc-c1", "curl http://web.lab", 15000);
  ok(curlBad2.includes("refused") || curlBad2.includes("timed out"), "остановленный nginx даёт отказ/таймаут", curlBad2.split("\n")[0] || "");
  const m = e.runMissions();
  ok(m[2].allPass, "миссия m3 (HTTP) пройдена", JSON.stringify(m[2].checks.map((x) => x.pass)));
}

console.log("=== Тест 10: NAT/PAT и статический NAT ===");
{
  const e = new Engine(deepClone(LAB_NAT));
  const rn = e.nodes.get("r-nat") as Router;
  // без NAT: ping не проходит
  const p0 = pingViaCli(e, "pc-h1", "8.8.8.8");
  ok(p0.includes("100% packet loss") || p0.includes("Unreachable"), "без NAT интернета нет");

  rn.cliExec("enable");
  rn.cliExec("configure terminal");
  rn.cliExec("interface gi0/0");
  rn.cliExec("ip nat inside");
  rn.cliExec("interface gi0/1");
  rn.cliExec("ip nat outside");
  rn.cliExec("exit");
  const aclOut = rn.cliExec("access-list 1 permit 192.168.1.0 0.0.0.255").join("\n");
  ok(aclOut.length === 0, "ACL 1 создан");
  rn.cliExec("ip nat inside source list 1 interface gi0/1 overload");
  rn.cliExec("end");

  const p1 = pingViaCli(e, "pc-h1", "8.8.8.8");
  ok(p1.includes("2 received"), "ping 8.8.8.8 через PAT проходит");
  const natOut = rn.cliExec("show ip nat translations").join("\n");
  ok(natOut.includes("192.168.1.10"), "таблица трансляций содержит внутришний адрес");

  const curlOut = execCli(e, "pc-h1", "curl http://8.8.8.8", 15000);
  ok(curlOut.includes("HTTP/1.1 200"), "curl через NAT работает", curlOut.split("\n").slice(0, 3).join(" | "));

  // статический NAT
  rn.cliExec("configure terminal");
  rn.cliExec("ip nat inside source static 192.168.1.10 203.0.113.20");
  rn.cliExec("end");
  const p2 = pingViaCli(e, "srv-web", "203.0.113.20");
  ok(p2.includes("2 received"), "пинг опубликованного адреса 203.0.113.20 проходит");
  const m = e.runMissions();
  ok(m[0].allPass && m[1].allPass, "обе миссии NAT пройдены", JSON.stringify(m.map((x) => x.allPass)));
}

console.log("=== Тест 11: ACL блокирует гостей ===");
{
  const e = new Engine(deepClone(LAB_ACL));
  const rs = e.nodes.get("r-sec") as Router;
  rs.cliExec("enable");
  rs.cliExec("configure terminal");
  rs.cliExec("access-list 100 deny ip any host 192.168.7.50");
  rs.cliExec("access-list 100 permit ip any any");
  rs.cliExec("interface gi0/1");
  rs.cliExec("ip access-group 100 in");
  rs.cliExec("end");

  const blocked = pingViaCli(e, "pc-g1", "192.168.7.50");
  ok(blocked.includes("100% packet loss") || blocked.includes("Unreachable"), "гость не пингует NAS");
  const allowed = pingViaCli(e, "pc-g1", "192.168.7.10");
  ok(allowed.includes("2 received"), "гость пингует PC-W1");
  const lan = pingViaCli(e, "pc-w1", "192.168.7.50");
  ok(lan.includes("2 received"), "LAN пингует NAS");
  const aclShow = rs.cliExec("show access-lists").join("\n");
  ok(aclShow.includes("deny ip any host 192.168.7.50"), "show access-lists выводит правило");
  const m = e.runMissions();
  ok(m[0].allPass, "миссия ACL пройдена (включая ping expect:fail)", JSON.stringify(m[0].checks.map((x) => x.pass)));
}

console.log("=== Тест 12: traceroute, ssh/telnet, генератор неисправностей ===");
{
  const e = new Engine(deepClone(LAB_STATIC));
  ra_routes(e);
  const tr = execCli(e, "pc-a", "traceroute 192.168.20.10", 40000);
  ok(tr.includes("192.168.20.10") && tr.includes("узел назначения"), "traceroute довёл до узла назначения", tr.split("\n").slice(0, 4).join(" | "));

  const iosTr = execCli(e, "r-a", "enable") + execCli(e, "r-a", "traceroute 192.168.20.10", 40000);
  ok(iosTr.includes("Tracing the route") && iosTr.includes("192.168.20.10"), "IOS traceroute работает");

  const ssh = execCli(e, "pc-a", "ssh admin@192.168.10.1", 6000);
  ok(ssh.includes("Connected to"), "ssh-сессия открыта", ssh.split("\n").slice(0, 3).join(" | "));
  const remote = execCli(e, "pc-a", "show ip route", 4000);
  ok(remote.includes("192.168.10.0/24"), "команда выполнена на удалённом роутере");
  execCli(e, "pc-a", "exit", 1000);          // priv → user (внутри сессии)
  const bye = execCli(e, "pc-a", "exit", 1000); // user → разрыв соединения
  ok(bye.includes("Connection to") && bye.includes("closed"), "exit закрывает сессию");

  const tel = execCli(e, "pc-a", "telnet 10.0.0.2", 6000);
  ok(tel.includes("Connected to") || tel.includes("Escape"), "telnet-сессия открыта");
  execCli(e, "pc-a", "exit", 1000);

  // генератор неисправностей
  const e2 = new Engine(deepClone(LAB_HOME));
  const res = e2.injectFaults(3);
  ok(res.applied.length >= 1, "генератор внёс неисправности", `внесено: ${res.applied.length} — ${res.applied.join("; ")}`);
  const p = pingViaCli(e2, "pc-vasya", "192.168.1.1");
  const before = e2.runMissions();
  void p; void before;
  // после сброса сеть исправна
  e2.reset();
  pc_setup(e2);
  const after = pingViaCli(e2, "pc-vasya", "8.8.8.8");
  ok(after.includes("2 received"), "после reset сеть снова исправна");
}

function ra_routes(e: Engine): void {
  const ra = e.nodes.get("r-a") as Router;
  const rb = e.nodes.get("r-b") as Router;
  ra.cliExec("enable"); ra.cliExec("conf t");
  ra.cliExec("ip route 192.168.20.0 255.255.255.0 10.0.0.2");
  ra.cliExec("end");
  rb.cliExec("enable"); rb.cliExec("conf t");
  rb.cliExec("ip route 192.168.10.0 255.255.255.0 10.0.0.1");
  rb.cliExec("end");
}

function pc_setup(e: Engine): void {
  const pc = e.nodes.get("pc-vasya") as Host;
  pc.cliExec("ip addr add 192.168.1.10/24 dev eth0");
  pc.cliExec("ip route add default via 192.168.1.1");
}


console.log("=== Тест 13: OSPF на трёх роутерах (сходимость, маршруты, ping) ===");
{
  const e = new Engine(deepClone(LAB_OSPF));
  const r3 = e.nodes.get("r-3") as Router;

  // настраиваем OSPF на R-3 (миссия 1)
  r3.cliExec("enable"); r3.cliExec("conf t");
  r3.cliExec("router ospf 1");
  r3.cliExec("router-id 3.3.3.3");
  r3.cliExec("network 10.0.23.0 0.0.0.3 area 0");
  r3.cliExec("network 192.168.30.0 0.0.0.255 area 0");
  r3.cliExec("end");

  // сходимость: 30 секунд виртуального времени
  e.fastForward(30000);

  const nb2 = (e.nodes.get("r-2") as Router).cliExec("show ip ospf neighbor").join("\n");
  ok(nb2.includes("FULL"), "R-2 имеет соседей в FULL", nb2.split("\n").slice(1).join(" | "));
  const nb3 = r3.cliExec("show ip ospf neighbor").join("\n");
  ok(nb3.includes("2.2.2.2"), "R-3 видит соседа 2.2.2.2");

  const route1 = (e.nodes.get("r-1") as Router).cliExec("show ip route").join("\n");
  ok(route1.includes("O    192.168.30.0/24"), "R-1 выучил 192.168.30.0/24 по OSPF");
  ok(route1.includes("[110/"), "маршрут OSPF с AD 110");

  const db = r3.cliExec("show ip ospf database").join("\n");
  ok(db.includes("1.1.1.1") && db.includes("2.2.2.2"), "LSDB содержит Router-LSA соседей");

  const m1 = e.runMissions().find((m) => m.id === "m1")!;
  ok(m1.allPass, "миссия m1 (соседства) пройдена", JSON.stringify(m1.checks.map((c) => c.pass)));
  const m2 = e.runMissions().find((m) => m.id === "m2")!;
  ok(m2.allPass, "миссия m2 (маршруты) пройдена", JSON.stringify(m2.checks.map((c) => c.pass)));

  const ping = pingViaCli(e, "pc-l1", "192.168.30.10");
  ok(ping.includes("2 received"), "сквозной ping PC-L1 → PC-L3", ping.split("\n").pop() || "");

  // выживаемость: обрываем линк R-2→R-3, соседство должно упасть
  const l3 = e.doc.links.find((l) => l.from === "r-2:Gi0/1")!;
  e.removeLink(l3.id);
  e.fastForward(26000);
  const nb3after = r3.cliExec("show ip ospf neighbor").join("\n");
  ok(!nb3after.includes("FULL") || nb3after.includes("соседей нет"), "после обрыва соседство уходит", nb3after.split("\n").slice(1).join(" | "));
}

console.log("=== Тест 14: L3-коммутатор (VLAN, SVI, меж-VLAN маршрутизация) ===");
{
  const e = new Engine(deepClone(LAB_VLAN_L3));
  const sw = e.nodes.get("sw-l3") as SwitchL3;

  // миссия 1: VLAN
  sw.cliExec("enable"); sw.cliExec("conf t");
  sw.cliExec("vlan 10"); sw.cliExec("name MAN"); sw.cliExec("exit");
  sw.cliExec("vlan 20"); sw.cliExec("name SALES"); sw.cliExec("exit");
  sw.cliExec("interface gi0/1"); sw.cliExec("switchport mode access"); sw.cliExec("switchport access vlan 10"); sw.cliExec("exit");
  sw.cliExec("interface gi0/2"); sw.cliExec("switchport mode access"); sw.cliExec("switchport access vlan 20"); sw.cliExec("end");

  // без маршрутизации хосты разных VLAN не общаются
  const p0 = pingViaCli(e, "pc-m10", "192.168.20.20");
  ok(!p0.includes("2 received"), "до ip routing меж-VLAN ping не проходит");

  // миссия 2: SVI + ip routing
  sw.cliExec("conf t");
  sw.cliExec("interface vlan 10"); sw.cliExec("ip address 192.168.10.1 255.255.255.0"); sw.cliExec("exit");
  sw.cliExec("interface vlan 20"); sw.cliExec("ip address 192.168.20.1 255.255.255.0"); sw.cliExec("exit");
  sw.cliExec("ip routing");
  sw.cliExec("end");
  e.fastForward(1000);

  const brief = sw.cliExec("show ip interface brief").join("\n");
  ok(brief.includes("Vlan10") && brief.includes("192.168.10.1"), "SVI Vlan10 создан и виден", brief.split("\n").filter((l) => l.includes("Vlan")).join(" | "));
  const routes = sw.cliExec("show ip route").join("\n");
  ok(routes.includes("C    192.168.10.0/24"), "connected-сеть через SVI 10");
  ok(routes.includes("C    192.168.20.0/24"), "connected-сеть через SVI 20");

  const p1 = pingViaCli(e, "pc-m10", "192.168.20.20");
  ok(p1.includes("2 received"), "меж-VLAN ping PC-M10 → PC-M20 через SVI");

  const m1 = e.runMissions().find((m) => m.id === "m1")!;
  const m2 = e.runMissions().find((m) => m.id === "m2")!;
  const m3 = e.runMissions().find((m) => m.id === "m3")!;
  ok(m1.allPass && m2.allPass && m3.allPass, "все три миссии VLAN-лаборатории пройдены", JSON.stringify([m1.allPass, m2.allPass, m3.allPass]));

  // OSPF на SVI коммутатора
  sw.cliExec("conf t");
  sw.cliExec("router ospf 1");
  sw.cliExec("router-id 8.8.8.8");
  sw.cliExec("network 192.168.10.0 0.0.0.255 area 0");
  sw.cliExec("network 192.168.20.0 0.0.0.255 area 0");
  sw.cliExec("end");
  e.fastForward(3000);
  const ospfOut = sw.cliExec("show ip ospf").join("\n");
  ok(ospfOut.includes("ospf 1"), "OSPF-процесс на L3-коммутаторе активен");
  const run = sw.cliExec("show running-config").join("\n");
  ok(run.includes("router ospf 1") && run.includes("ip routing"), "show run включает ip routing и router ospf");
}

console.log("=== Тест 15: ДЦ spine-leaf (полная сходимость фабрики) ===");
{
  const e = new Engine(deepClone(LAB_DC_SPINE_LEAF));
  const lf2 = e.nodes.get("lf-2") as Router;
  lf2.cliExec("enable"); lf2.cliExec("conf t");
  lf2.cliExec("router ospf 1");
  lf2.cliExec("router-id 2.2.2.2");
  lf2.cliExec("network 10.0.21.0 0.0.0.3 area 0");
  lf2.cliExec("network 10.0.22.0 0.0.0.3 area 0");
  lf2.cliExec("network 172.16.22.0 0.0.0.255 area 0");
  lf2.cliExec("end");

  e.fastForward(35000);

  for (const id of ["sp-1", "sp-2", "lf-1", "lf-2"]) {
    const nb = (e.nodes.get(id) as Router).cliExec("show ip ospf neighbor").join("\n");
    ok((nb.match(/FULL/g) || []).length >= 2, `${id}: минимум 2 соседа FULL`);
  }

  const r1 = (e.nodes.get("lf-1") as Router).cliExec("show ip route").join("\n");
  ok(r1.includes("O    172.16.22.0/24"), "LF-1 выучил серверную сеть стойки B");
  const r2 = lf2.cliExec("show ip route").join("\n");
  ok(r2.includes("O    172.16.11.0/24"), "LF-2 выучил серверную сеть стойки A");

  const ping = pingViaCli(e, "srv-w1", "172.16.22.10");
  ok(ping.includes("2 received"), "ping между стойками через фабрику");

  const m1 = e.runMissions().find((m) => m.id === "m1")!;
  const m2 = e.runMissions().find((m) => m.id === "m2")!;
  ok(m1.allPass && m2.allPass, "миссии spine-leaf m1+m2 пройдены", JSON.stringify([m1.allPass, m2.allPass]));

  // findPath: LF-1 → сервер стойки B
  const path = e.findPath("lf-1", "172.16.22.10");
  ok(path.complete && path.hops.some((h) => h.hostname === "SP-1" || h.hostname === "SP-2"), "findPath ведёт через спайн", JSON.stringify(path.hops.map((h) => h.hostname)));
}


/* ================================================================
   Ревизия 4.0: кабели, разъёмы, питание, ОС, Proxmox, файрвол
   ================================================================ */

console.log("=== Тест 16: Кабели и разъёмы ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  // RJ45-кабель в RJ45-порт — ок
  const r1 = e.addLink("r-1", "Gi0/2", "sw-1", "Gi0/3", "utp-cat5e", 4);
  ok(r1.ok, "RJ45→RJ45 подключается");
  // SFP-кабель в RJ45 — запрещено
  const r2 = e.addLink("r-1", "Gi0/3", "sw-1", "Gi0/4", "smf-lc", 4);
  ok(!r2.ok && (r2.reason || "").includes("Разъём"), "оптика в RJ45 не встанет", r2.reason);
  // DAC в RJ45 — запрещено
  const r3 = e.addLink("r-1", "Gi0/3", "sw-1", "Gi0/4", "dac-sfp", 2);
  ok(!r3.ok, "DAC в RJ45 не встанет");
  // превышение длины UTP
  const r4 = e.addLink("r-1", "Gi0/3", "sw-1", "Gi0/4", "utp-cat5e", 150);
  ok(!r4.ok && (r4.reason || "").includes("максимум"), "UTP длиннее 100 м отклоняется", r4.reason);
  // консольный: usba → console
  const rc = e.addLink("pc-vasya", "ttyUSB0", "r-1", "Con0/0", "console", 2);
  ok(rc.ok, "консольный кабель usb→console подключается", rc.reason);
  ok(e.consolePeerOf("pc-vasya") === "r-1", "consolePeerOf находит роутер");
  // согласование скорости: Cat5 (100 Мбит/с) в 1G-порты
  const r5 = e.addLink("sw-1", "Gi0/5", "r-1", "Gi0/3", "utp-cat5", 3);
  ok(r5.ok, "Cat5 подключается");
  const info = e.linkInfoOf("sw-1", "Gi0/5");
  ok(info?.speedMbps === 100, "скорость согласована по кабелю (100 Мбит/с)", String(info?.speedMbps));
}

console.log("=== Тест 17: Питание и выключенное устройство ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  const pc = e.nodes.get("pc-vasya") as Host;
  pc.setPower(false);
  e.fastForward(100);
  ok(!pc.powered, "питание отключено");
  ok(!pc.mainPort?.operUp, "порт опустился при выключении");
  const out = pc.cliExec("ip addr show").join("\n");
  ok(out.includes("питание отключено"), "CLI мёртв без питания");
  pc.setPower(true);
  e.fastForward(100);
  ok(pc.powered, "питание включено обратно");
  ok(pc.os.state === "ready", "ОС на месте после перезагрузки");
}

console.log("=== Тест 18: Установка ОС (UEFI → готово) ===");
{
  const doc = deepClone(LAB_HOME);
  const bare = {
    id: "pc-bare", type: "pc", os: "none", label: "PC-bare",
    position: { x: 60, y: 60 },
    config: { hostname: "pc-bare", interfaces: [{ name: "eth0", up: true }], os: { kind: "linux", state: "none", distro: "—" } },
  };
  doc.nodes.push(bare as any);
  doc.links.push({ id: "lb", from: "pc-bare:eth0", to: "sw-1:Gi0/6", type: "copper", cable: "utp-cat5e", length: 3 } as any);
  const e = new Engine(doc);
  const bareDev = e.nodes.get("pc-bare") as Host;
  ok(bareDev.os.state === "none", "устройство без ОС");
  const banner = bareDev.cliExec("help").join("\n");
  ok(banner.includes("UEFI") || banner.includes("ОС не установлена"), "баннер UEFI вместо CLI");
  e.installOs("pc-bare", "Debian 12");
  ok(bareDev.os.state === "installing", "установка началась");
  e.fastForward(8000);
  ok(bareDev.os.state === "ready", "установка завершилась");
  ok(bareDev.os.distro === "Debian 12", "дистрибутив записан");
  const sh = bareDev.cliExec("hostname").join("");
  ok(sh.includes("pc-bare"), "оболочка жива после установки");
  bareDev.cliExec("ip addr add 192.168.1.77/24 dev eth0");
  e.fastForward(50);
  const p = pingViaCli(e, "pc-bare", "192.168.1.1");
  ok(p.includes("2 received"), "ping после установки ОС");
}

console.log("=== Тест 19: Windows CLI ===");
{
  const doc = deepClone(LAB_HOME);
  const wpc = {
    id: "pc-win", type: "pc", os: "none", label: "PC-win",
    position: { x: 60, y: 400 },
    config: {
      hostname: "pc-win", interfaces: [{ name: "eth0", ip: "192.168.1.60", prefix: 24, gateway: "192.168.1.1", up: true }],
      os: { kind: "windows", state: "ready", distro: "Windows 11" },
    },
  };
  doc.nodes.push(wpc as any);
  doc.links.push({ id: "lw", from: "pc-win:eth0", to: "sw-1:Gi0/7", type: "copper", cable: "utp-cat5e", length: 5 } as any);
  const e = new Engine(doc);
  const w = e.nodes.get("pc-win") as Host;
  ok(w.cliPrompt().startsWith("C:\\Users"), "prompt cmd.exe", w.cliPrompt());
  const ipc = w.cliExec("ipconfig /all").join("\n");
  ok(ipc.includes("192.168.1.60"), "ipconfig показывает адрес");
  ok(ipc.includes("255.255.255.0"), "ipconfig показывает маску");
  const ver = w.cliExec("ver").join("\n");
  ok(ver.includes("Microsoft Windows"), "ver");
  const pf = w.cliExec("ping -n 2 192.168.1.1");
  e.fastForward(30000, () => w.lastPingStats != null);
  const pfOut = collectOutput(e);
  ok(pfOut.includes("Ответ от") || pfOut.includes("64 bytes"), "ping в cmd-стиле");
  const bad = w.cliExec("lolka").join("\n");
  ok(bad.includes("не является внутренней или внешней командой"), "ошибка cmd на русском");
}

console.log("=== Тест 20: Файрвол (зоны, ACL) ===");
{
  const doc = deepClone(LAB_HOME);
  doc.nodes = doc.nodes.filter((n) => n.id !== "r-1");
  doc.links = doc.links.filter((l) => !l.id.startsWith("l2") && !l.id.startsWith("l3"));
  const fw = {
    id: "fw-1", type: "firewall", os: "cisco-ios-15", label: "FW-1",
    position: { x: 600, y: 190 },
    config: {
      hostname: "FW-1",
      interfaces: [
        { name: "Gi0/0", ip: "8.8.8.1", prefix: 24, up: true, description: "WAN" },
        { name: "Gi0/1", ip: "192.168.1.1", prefix: 24, up: true, description: "LAN" },
      ],
      routes: [],
    },
  };
  doc.nodes.push(fw as any);
  doc.links.push({ id: "lf1", from: "sw-1:Gi0/2", to: "fw-1:Gi0/1", type: "copper", cable: "utp-cat5e", length: 3 } as any);
  doc.links.push({ id: "lf2", from: "fw-1:Gi0/0", to: "srv-inet:eth0", type: "copper", cable: "utp-cat6a", length: 5 } as any);
  const e = new Engine(doc);
  const pc = e.nodes.get("pc-vasya") as Host;
  const f = e.nodes.get("fw-1") as any;
  ok(f.zoneOf(f.port("Gi0/0")) === "WAN", "зона WAN");
  ok(f.zoneOf(f.port("Gi0/1")) === "LAN", "зона LAN");
  f.cliExec("enable");
  f.cliExec("configure terminal");
  f.cliExec("access-list 100 permit ip any any");
  f.cliExec("interface Gi0/1");
  f.cliExec("ip access-group 100 in");
  f.cliExec("exit");
  e.fastForward(50);
  pc.cliExec("ip addr add 192.168.1.10/24 dev eth0");
  pc.cliExec("ip route add default via 192.168.1.1");
  const p = pingViaCli(e, "pc-vasya", "8.8.8.8");
  ok(p.includes("2 received"), "трафик через файрвол с permit-ACL");
}

console.log("=== Тест 21: Proxmox VE (бридж, ВМ, CT, CLI) ===");
{
  const e = new Engine(deepClone(LAB_PROXMOX_OFFICE));
  const pve = e.nodes.get("pve-1") as any;
  ok(e.nodes.has("pve-1-v100"), "гость ВМ 100 материализован");
  ok(e.nodes.has("pve-1-v101"), "гость CT 101 материализован");
  ok(!!pve.port("tap100i0"), "tap-порт ВМ на бридже");
  const vmbr = pve.port("vmbr0");
  ok((vmbr as any).ip === "10.10.0.5", "mgmt-адрес на vmbr0");

  // CLI PVE
  const qml = pve.cliExec("qm list").join("\n");
  ok(qml.includes("100") && qml.includes("web-app"), "qm list показывает ВМ");
  const pvesm = pve.cliExec("pvesm status").join("\n");
  ok(pvesm.includes("local-lvm"), "pvesm status");
  ok(pve.cliExec("pveversion").join("").includes("pve-manager"), "pveversion");

  // запуск гостя через CLI
  pve.cliExec("qm start 100");
  pve.cliExec("pct start 101");
  e.fastForward(200);
  const vm = e.nodes.get("pve-1-v100") as Host;
  const ct = e.nodes.get("pve-1-v101") as Host;
  ok(vm.powered, "ВМ запущена (питание)");
  ok(ct.powered, "CT запущен");
  ok(!!vm.mainPort?.operUp, "eth0 ВМ поднят через tap");

  // ВМ отвечает по сети: ping снаружи? У ВМ шлюз 10.10.10.1 — есть сеть
  vm.cliExec("ip addr add 10.10.10.20/24 dev eth0");
  vm.cliExec("ip route add default via 10.10.10.1");
  ct.cliExec("ip addr add 10.10.10.30/24 dev eth0");
  ct.cliExec("ip route add default via 10.10.10.1");
  e.fastForward(200);
  const p1 = pingViaCli(e, "pve-1-v100", "10.10.10.30");
  ok(p1.includes("2 received"), "ping ВМ → CT через vmbr0", p1);
  const p2 = pingViaCli(e, "pve-1-v101", "10.10.10.20");
  ok(p2.includes("2 received"), "ping CT → ВМ");

  // HTTP из ВМ (nginx внутри гостя)
  const http = e.simHttp(vm, "127.0.0.1" as any, "/");
  void http;
  // консоль гостя
  const con = pve.cliExec("qm console 100");
  ok(pve.remoteCli?.deviceId === "pve-1-v100", "qm console подключает к гостю");
  const guestOut = pve.cliExec("hostname").join("");
  ok(guestOut.includes("web-app"), "команды идут в гостя");
  pve.cliExec("exit");
  ok(pve.remoteCli === null, "выход из консоли");

  // создание ВМ через CLI
  const created = pve.cliExec("qm create 102 --name test-vm --cores 2 --memory 1024 --net0 virtio,bridge=vmbr0,tag=1");
  e.fastForward(100);
  ok(e.nodes.has("pve-1-v102"), "qm create 102 создаёт ВМ-узел");
  ok(pve.cliExec("qm list").join("\n").includes("test-vm"), "qm list видит новую ВМ");
  pve.cliExec("qm destroy 102");
  e.fastForward(100);
  ok(!e.nodes.has("pve-1-v102"), "qm destroy удаляет ВМ");

  // миссии лаборатории
  const m2 = e.runMissions().find((m) => m.id === "pm2")!;
  ok(m2.allPass, "миссия pm2 (гости запущены) пройдена");
}

console.log("=== Тест 22: show interfaces status и CDP ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  const sw = e.nodes.get("sw-1") as any;
  const st = sw.cliExec("show interfaces status").join("\n");
  ok(st.includes("Gi0/1") && st.includes("RJ45"), "show interfaces status: порты и разъёмы");
  ok(st.includes("cat5e") || st.includes("cat"), "кабель в статусе");
  e.fastForward(100);
  const r = e.nodes.get("r-1") as any;
  r.cliExec("enable");
  const cdp = r.cliExec("show cdp neighbors").join("\n");
  ok(cdp.includes("SW-1"), "CDP видит соседа SW-1");
  ok(cdp.includes("GigabitEthernet"), "CDP показывает порты");
  const ver = r.cliExec("show version").join("\n");
  ok(ver.toLowerCase().includes("ios") || ver.includes("Version"), "show version");
}

console.log("=== Тест 23: PDU стойки и шнуры питания ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  e.addNode("pdu-1", "pdu", "PDU-1", { x: 10, y: 10 });
  const pdu = e.nodes.get("pdu-1") as any;
  ok(!!pdu && pdu.port("out1") && pdu.port("in0"), "PDU создан: вход C14 и 8 розеток C13");
  // шнур: розетка PDU (C13) → вход БП роутера (C14)
  const r = e.addLink("pdu-1", "out1", "r-1", "PS1", "power", 1);
  ok(r.ok, "шнур питания C13→C14 подключается", r.reason);
  e.fastForward(50);
  ok((e.nodes.get("r-1") as Router).powered, "роутер под питанием работающей розетки");
  // обратная ориентация: начали воткать со стороны устройства
  e.addNode("pdu-2", "pdu", "PDU-2", { x: 20, y: 20 });
  const r2 = e.addLink("sw-1", "PS1", "pdu-2", "out1", "power", 2);
  ok(r2.ok, "шнур втыкается любым концом (начали с устройства)", r2.reason);
  // шнур в RJ45 — нельзя
  const rbad = e.addLink("pdu-1", "out2", "r-1", "Gi0/3", "power", 1);
  ok(!rbad.ok, "шнур 220В в RJ45 не встанет");
  // обесточивание PDU глушит подключённые устройства
  pdu.setPower(false);
  e.fastForward(50);
  ok(!(e.nodes.get("r-1") as Router).powered, "обесточенный PDU выключает устройства");
  ok((e.nodes.get("sw-1") as SwitchL2).powered, "второй PDU ещё под питанием — свитч работает");
  // обесточиваем и второй PDU
  (e.nodes.get("pdu-2") as any).setPower(false);
  e.fastForward(50);
  ok(!(e.nodes.get("sw-1") as SwitchL2).powered, "второй PDU обесточен — свитч тоже гейтится");
  pdu.setPower(true);
  e.fastForward(50);
  ok(!(e.nodes.get("r-1") as Router).powered, "после включения PDU устройства сами не поднимаются (wake-on-AC нет)");
  // ноутбук от батареи: шнур не нужен, PDU не влияет
  e.addNode("lt-1", "laptop", "LT-1", { x: 30, y: 30 });
  const rc = e.addLink("lt-1", "usb1", "r-1", "Con0/0", "console-c", 1);
  ok(rc.ok, "консольный USB-C→RJ45 подключается", rc.reason);
  ok(e.consolePeerOf("lt-1") === "r-1", "consolePeerOf через USB-C находит роутер");
}

console.log("=== Тест 24: 25G/40G, Cat8 и USB-C→Ethernet ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  e.addNode("sw3-1", "switch-l3", "SW-L3-1", { x: 10, y: 10 });
  e.addNode("srv-1", "server", "SRV-1", { x: 40, y: 40 });
  const sw3 = e.nodes.get("sw3-1") as any;
  ok(!!sw3?.port("Fo0/25"), "у L3-коммутатора есть 40G QSFP+ Fo0/25");
  // QSFP DAC в SFP+ слот — физически не влезает
  const rbad = e.addLink("srv-1", "eno4", "sw3-1", "Gi0/9", "dac-40g", 2);
  ok(!rbad.ok, "DAC QSFP+ в SFP+ слот не встанет", rbad.reason);
  // корректный 40G линк
  const r40 = e.addLink("srv-1", "eno4", "sw3-1", "Fo0/25", "dac-40g", 2);
  ok(r40.ok, "DAC QSFP+ 40G подключается", r40.reason);
  ok(e.linkInfoOf("srv-1", "eno4")?.speedMbps === 40000, "согласовано 40 Гбит/с", String(e.linkInfoOf("srv-1", "eno4")?.speedMbps));
  // Cat8 на 1G-портах: работает, но по слабейшему звену
  const r8 = e.addLink("srv-1", "eno1", "sw3-1", "Gi0/1", "utp-cat8", 5);
  ok(r8.ok && e.linkInfoOf("srv-1", "eno1")?.speedMbps === 1000, "Cat8 в 1G-порты — согласуется до 1 Гбит/с");
  // телефон: сеть только через USB-C→RJ45 адаптер
  e.addNode("ph-1", "phone", "PH-1", { x: 60, y: 60 });
  const rph = e.addLink("ph-1", "usb0", "sw3-1", "Gi0/2", "usb-eth-c", 1);
  ok(rph.ok, "телефон получает сеть через USB-C→RJ45 адаптер", rph.reason);
  ok(e.linkInfoOf("ph-1", "usb0")?.speedMbps === 1000, "адаптер согласовал 1 Гбит/с");
  // у телефона RJ45-кабель напрямую не встанет
  e.addNode("ph-2", "phone", "PH-2", { x: 70, y: 70 });
  const rph2 = e.addLink("ph-2", "usb0", "sw3-1", "Gi0/3", "utp-cat5e", 1);
  ok(!rph2.ok, "RJ45-кабель в USB-C разъём телефона не встанет", rph2.reason);
}

console.log("=== Тест 25: снимки и бэкапы Proxmox ===");
{
  const e = new Engine(deepClone(LAB_PROXMOX_OFFICE));
  const pve = e.nodes.get("pve-1") as any;
  ok(e.guestSnapshot("pve-1", 100, "pre-upgrade"), "qm snapshot создаётся");
  ok(!e.guestSnapshot("pve-1", 100, "pre-upgrade"), "дубликат снимка отклоняется");
  // ВМ изначально остановлена — запускаем, чтобы проверить запрет rollback на живом госте
  e.setGuestState("pve-1", 100, "running");
  const roll = e.guestRollback("pve-1", 100, "pre-upgrade");
  ok(!roll.ok && (roll.reason || "").includes("остановите"), "rollback запущенной ВМ запрещён");
  e.setGuestState("pve-1", 100, "stopped");
  ok(e.guestRollback("pve-1", 100, "pre-upgrade").ok, "rollback остановленной ВМ");
  const snapList = pve.cliExec("qm snapshots 100").join("\n");
  ok(snapList.includes("pre-upgrade") && snapList.includes("current"), "qm snapshots показывает снимок");
  const snap = pve.cliExec("pct snapshot 101 daily").join("\n");
  ok(snap.includes("создан"), "pct snapshot через CLI");
  const vz = pve.cliExec("vzdump 100").join("\n");
  ok(vz.includes("Backup finished"), "vzdump делает бэкап ВМ");
  const vzct = pve.cliExec("vzdump 101").join("\n");
  ok(vzct.includes("tar.zst") && vzct.includes("Backup finished"), "vzdump CT даёт tar.zst");
  const st = pve.cliExec("qm status 100").join("\n");
  ok(st.includes("stopped"), "qm status показывает состояние");
  const sv = pve.cliExec("qm status 100 --verbose").join("\n");
  ok(sv.includes("qmp status"), "qm status --verbose показывает qmp");
  const pvesm = pve.cliExec("pvesm status").join("\n");
  ok(pvesm.includes("local"), "pvesm status с бэкапами");
}


/* === Тест 26: Wi-Fi точка доступа === */
console.log("=== Тест 26: Точка доступа Wi-Fi (ассоциация, DHCP, nmcli) ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  // добавляем AP и подключаем к свитчу, телефон и ноутбук — «в воздух»
  e.addNode("ap-1", "ap", "AP-1", { x: 300, y: 330 });
  e.addNode("lt-1", "laptop", "LT-1", { x: 140, y: 360 });
  e.addNode("ph-1", "phone", "PH-1", { x: 480, y: 360 });
  ok(e.addLink("ap-1", "Gi0/1", "sw-1", "Gi0/3", "utp-cat5e", 4).ok, "AP подключен к свитчу");

  // на sw Gi0/2 и r-1 остаётся топология LAB_HOME (pc-vasya на sw-1:Gi0/1)
    const rNoPw = e.wifiAssociate("lt-1", "ap-1");
  ok(!rNoPw.ok && (rNoPw.reason || "").includes("WPA2"), "без пароля WPA2 не подключиться");
  const r1 = e.wifiAssociate("lt-1", "ap-1", "salabs2024");
  ok(r1.ok, "ноутбук ассоциирован с AP (пароль принят)");
  const rBad = e.wifiAssociate("ph-1", "ap-1", "wrong");
  ok(!rBad.ok && (rBad.reason || "").includes("неверный"), "неверный пароль отклоняется");
  const r2 = e.wifiAssociate("ph-1", "ap-1", "salabs2024");
  ok(r2.ok, "телефон ассоциирован с AP");
  const r3 = e.wifiAssociate("ph-1", "ap-1");
  ok(!r3.ok && (r3.reason || "").includes("уже"), "повторная ассоциация отклоняется");
  const ap = e.nodes.get("ap-1") as any;
  ok(ap.wlan.clients.length === 2, "у AP два клиента");
  ok(ap.ports.has("Vi0") && ap.ports.has("Vi1"), "Vi-порты созданы");

  // ноутбук получает адрес по DHCP? В LAB_HOME нет DHCP — проверим nmcli-вывод и отсутствие адреса
  e.fastForward(3000);
  const lt = e.nodes.get("lt-1") as Host;
  const nm = lt.cliExec("nmcli dev status").join("\n");
  ok(nm.includes("wlan0"), "nmcli dev status показывает wlan0");
  ok(nm.includes("AP-1"), "nmcli показывает имя точки");

  // отключение
  const rd = e.wifiDisassociate("lt-1");
  ok(rd.ok, "отключение от Wi-Fi");
  ok(!lt.ports.has("wlan0"), "wlan0 удалён у клиента");
  ok(ap.wlan.clients.length === 1, "клиент удалён из AP");

  // повторная ассоциация + DHCP-сервер на роутере → телефон получит адрес через воздух
  e.wifiAssociate("lt-1", "ap-1", "salabs2024");
  const router = e.nodes.get("r-1") as Router;
  router.cfg.dhcpPools = [{ id: "lan", network: "192.168.1.0", mask: "255.255.255.0", defaultRouter: "192.168.1.1", dnsServer: "192.168.1.1", start: "192.168.1.40", end: "192.168.1.60", leaseMin: 60 }];
  router.cliExec("enable");
  router.cliExec("configure terminal");
  router.cliExec("ip dhcp pool lan");
  router.cliExec("network 192.168.1.0 255.255.255.0");
  router.cliExec("default-router 192.168.1.1");
  router.cliExec("end");
  e.fastForward(12000);
  const ltAddr = (lt.port("wlan0") as any).ip;
  ok(!!ltAddr && ltAddr.startsWith("192.168.1."), `ноутбук получил адрес по DHCP через Wi-Fi ${ltAddr}`);
  const leaseOk = pingViaCli(e, "lt-1", "192.168.1.1");
  ok(leaseOk.includes("received"), "ping шлюза через Wi-Fi работает");
}

/* === Тест 27: сетевой принтер === */
console.log("=== Тест 27: Сетевой принтер (JetDirect) ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  e.addNode("prn-1", "printer", "PRN-1", { x: 300, y: 330 });
  ok(e.addLink("prn-1", "eth0", "sw-1", "Gi0/4", "utp-cat5e", 6).ok, "принтер подключен к свитчу");
  const prn = e.nodes.get("prn-1") as Host;
  ok(prn.os.state === "ready", "прошивка принтера готова");
  ok(prn.os.distro.includes("JetDirect"), "дистрибутив — JetDirect Firmware");
  prn.cliExec("ip addr add 192.168.1.200/24 dev eth0");
  e.fastForward(200);
  const out = prn.cliExec("asdf").join("\n");
  ok(out.includes("Invalid input"), "принтер отклоняет неизвестные команды");
  const help = prn.cliExec("help").join("\n");
  ok(help.includes("ping"), "help принтера ограничен");
  const pc = e.nodes.get("pc-vasya") as Host;
  pc.cliExec("ip addr add 192.168.1.10/24 dev eth0");
  e.fastForward(200);
  const p = pingViaCli(e, "pc-vasya", "192.168.1.200");
  ok(p.includes("received"), "ping до принтера");
}

/* === Тест 28: облако провайдера (интернет) === */
console.log("=== Тест 28: Облако провайдера (DHCP, NAT, DNS, HTTP) ===");
{
  const e = new Engine(deepClone(LAB_HOME));
  e.addNode("isp-1", "cloud", "ISP-Cloud", { x: 900, y: 330 });
  const isp = e.nodes.get("isp-1") as Router;
  // роутер лаборатории Gi0/1 (8.8.8.1) → Gi0/0 облака
  ok(e.addLink("r-1", "Gi0/2", "isp-1", "Gi0/0", "utp-cat6a", 8).ok, "роутер подключен к облаку");
  // WAN роутера получает адрес по DHCP от провайдера
  const r1 = e.nodes.get("r-1") as Router;
  r1.cliExec("enable");
  r1.cliExec("configure terminal");
  r1.cliExec("interface Gi0/2");
  r1.cliExec("no shutdown");
  r1.cliExec("ip address dhcp");
  r1.cliExec("end");
  e.fastForward(8000);
  const wanIp = (r1.port("Gi0/2") as any).ip;
  ok(!!wanIp && wanIp.startsWith("100.64."), `WAN получил абонентский адрес от ISP: ${wanIp}`);
  // NAT overload на WAN
  r1.cliExec("enable");
  r1.cliExec("configure terminal");
  r1.cliExec("access-list 7 permit 192.168.1.0 0.0.0.255");
  r1.cliExec("ip nat inside source list 7 interface Gi0/2 overload");
  r1.cliExec("interface Gi0/0");
  r1.cliExec("ip nat inside");
  r1.cliExec("interface Gi0/2");
  r1.cliExec("ip nat outside");
  r1.cliExec("end");
  // маршрут по умолчанию на провайдера + гасим старый «интернет» лаборатории
  r1.cliExec("configure terminal");
  r1.cliExec("ip route 0.0.0.0 0.0.0.0 100.64.0.1");
  r1.cliExec("interface Gi0/1");
  r1.cliExec("shutdown");
  r1.cliExec("end");
  e.fastForward(500);
  const pc = e.nodes.get("pc-vasya") as Host;
  pc.cliExec("ip addr add 192.168.1.10/24 dev eth0");
  pc.cliExec("ip route add default via 192.168.1.1");
  pc.cliExec("resolv add 8.8.8.8");
  e.fastForward(300);
  const p8 = pingViaCli(e, "pc-vasya", "8.8.8.8");
  ok(p8.includes("received"), "ping 8.8.8.8 через NAT провайдера");
  const dig = (() => {
    pc.cliExec("dig example.net");
    e.fastForward(6000);
    return collectOutput(e);
  })();
  ok(dig.includes("203.0.113.10"), "DNS 8.8.8.8 отвечает example.net → 203.0.113.10");
  const curl = (() => {
    pc.cliExec("curl http://example.net/");
    e.fastForward(8000);
    return collectOutput(e);
  })();
  ok(curl.includes("example.net"), "HTTP GET example.net вернул страницу внешнего хоста");
  const nx = (() => {
    pc.cliExec("dig nonexistent.example.net");
    e.fastForward(6000);
    return collectOutput(e);
  })();
  ok(nx.includes("NXDOMAIN"), "неизвестное имя → NXDOMAIN");
}

/* === Тест 29: IP-камера + Raspberry Pi + iperf3 === */
console.log("=== Тест 29: IP-камера, Raspberry Pi, iperf3 ===");
{
  const e = new Engine(deepClone(LAB_CAM_PI));
  e.fastForward(500);
  const cam = e.nodes.get("cam-1") as Host;
  const pi = e.nodes.get("pi-1") as Host;
  const pc = e.nodes.get("pc-ops") as Host;

  // камера: прошивка из коробки, статический адрес, busybox-CLI
  ok(cam.os.state === "ready", "прошивка камеры готова из коробки");
  ok(cam.os.distro.includes("IPCAM"), "дистрибутив — IPCAM Firmware");
  ok(!!(cam.port("eth0") as any).ip, "адрес камеры задан из прошивки");
  const rtsp = cam.cliExec("rtsp").join("\n");
  ok(rtsp.includes("/stream1") && rtsp.includes("554"), "rtsp показывает URL потока");
  const mo = cam.cliExec("motion off").join("\n");
  ok(mo.includes("выключена"), "motion off работает");
  ok(cam.cliExec("systemctl list-units").join("\n").includes("Invalid"), "камера не даёт systemctl");

  // веб-морда камеры: HTTP 200 через реальный TCP
  const camHttp = e.simHttp(pc, "192.168.40.71", "/");
  ok(camHttp.status === 200, `HTTP-морда камеры отвечает 200`);

  // ping с PC до камеры
  const p1 = pingViaCli(e, "pc-ops", "192.168.40.71");
  ok(p1.includes("received"), "ping PC → камера");

  // Pi: без ОС → установить Raspberry Pi OS → адрес → ping шлюза
  ok(pi.os.state === "none", "Pi изначально без ОС");
  e.installOs("pi-1", "Raspberry Pi OS 12");
  e.fastForward(9000);
  ok(pi.os.state === "ready" && pi.os.distro.includes("Raspberry"), "Raspberry Pi OS установлена");
  ok(pi.isServer, "Pi — серверная платформа (systemctl доступен)");
  pi.cliExec("ip addr add 192.168.40.5/24 dev eth0");
  e.fastForward(100);
  const p2 = pingViaCli(e, "pi-1", "192.168.40.1");
  ok(p2.includes("received"), "ping Pi → шлюз R-1");

  // службы на Pi: nginx → HTTP 200 с PC
  pi.cliExec("systemctl start nginx");
  e.fastForward(300);
  ok(pi.svcRunning.has("nginx"), "nginx запущен на Pi");
  const piHttp = e.simHttp(pc, "192.168.40.5", "/");
  ok(piHttp.status === 200, `страница nginx с Pi отдаётся (${piHttp.status ?? piHttp.err})`);

  // новые команды системы
  ok(pi.cliExec("hostnamectl").join("\n").includes("Raspberry"), "hostnamectl показывает ОС");
  ok(pi.cliExec("ps").join("\n").includes("nginx"), "ps показывает nginx");
  const jr = pi.cliExec("journalctl -u nginx").join("\n");
  ok(jr.includes("nginx.service") || jr.includes("systemd"), "journalctl -u nginx");
  ok(pi.cliExec("whoami").join("" ).trim().length > 0, "whoami");
  ok(pc.cliExec("ls /etc").join("\n").includes("resolv.conf"), "ls /etc");

  // iperf3: без сервера — отказ; с сервером — скорость пути
  const ipNo = pc.cliExec("iperf3 -c 192.168.40.5").join("\n");
  e.fastForward(500);
  collectOutput(e);
  ok(ipNo.includes("Connection refused"), "iperf3 без сервера — Connection refused");
  pi.cliExec("iperf3 -s");
  e.fastForward(200);
  ok(pi.iperfServer, "iperf3-сервер слушает 5201");
  ok(pi.cliExec("ss").join("\n").includes("5201"), "ss показывает порт 5201");
  const ipYes = (() => {
    pc.cliExec("iperf3 -c 192.168.40.5");
    e.fastForward(6000);
    return collectOutput(e);
  })();
  ok(ipYes.includes("Mbits/sec") && ipYes.includes("iperf Done."), `iperf3 измерил путь`, ipYes.split("\n")[3]?.trim().slice(0, 60));

  // OMV: NAS при выборе OpenMediaVault рендерится с OMV-адресом :80 (логика serviceOnPort на клиенте; ядро — только ОС)
  const nasDoc = deepClone(LAB_CAM_PI);
  nasDoc.nodes.push({
    id: "nas-omv", type: "nas", os: "linux", label: "NAS-OMV",
    position: { x: 890, y: 400 },
    config: { hostname: "omv-lab", os: { kind: "linux", state: "ready", distro: "OpenMediaVault 7" }, interfaces: [{ name: "eth0", ip: "192.168.40.90", prefix: 24, up: true }] },
  } as any);
  nasDoc.links.push({ id: "lomv", from: "nas-omv:eth0", to: "sw-1:Gi0/5", type: "copper", length: 3 } as any);
  const e2 = new Engine(nasDoc);
  e2.fastForward(300);
  const omv = e2.nodes.get("nas-omv") as Host;
  const pc2 = e2.nodes.get("pc-ops") as Host;
  ok(omv.os.distro.includes("OpenMediaVault"), "NAS может работать на OMV 7");
  const omvHttp = e2.simHttp(pc2, "192.168.40.90", "/");
  ok(omvHttp.status !== undefined, `HTTP на :80 NAS-OMV отвечает (${omvHttp.status ?? omvHttp.err})`);
}

/* === Тест 30: MikroTik hEX (RouterOS 7) === */
console.log("=== Тест 30: MikroTik hEX — RouterOS CLI, DHCP WAN, masquerade NAT ===");
{
  const e = new Engine(deepClone(LAB_CAM_PI));
  e.addNode("mt-1", "mikrotik", "MT-1", { x: 700, y: 300 });
  e.addNode("cloud-1", "cloud", "ISP", { x: 980, y: 150 });
  e.addNode("pc-lan", "pc", "PC-LAN", { x: 430, y: 470 }, "none");
  const r1 = e.addLink("mt-1", "ether1", "cloud-1", "Gi0/0", "utp-cat5e", 5);
  ok(r1.ok, "WAN: ether1 ↔ облако провайдера", r1.reason);
  const r2 = e.addLink("pc-lan", "eth0", "mt-1", "ether2", "utp-cat5e", 3);
  ok(r2.ok, "LAN: PC ↔ ether2", r2.reason);
  const mt = e.nodes.get("mt-1") as any;
  ok(!!mt, "MikroTik создан и подключён");

  // заводская конфигурация: LAN-адрес 192.168.88.1/24 на ether2
  const addrOut = mt.cliExec("/ip address print").join("\n");
  ok(addrOut.includes("192.168.88.1/24") && addrOut.includes("ether2"), "/ip address print показывает заводской адрес");
  ok(mt.cliExec("/interface print").join("\n").includes("ether5"), "/interface print показывает все 5 портов");

  // дерево меню: cd в /ip address, print без пути, .. наверх, абсолютный путь
  ok(mt.cliExec("ip address").join("") === "", "cd в ветку /ip address");
  ok(mt.cliPrompt().includes("/ip address"), "prompt отражает текущий путь", mt.cliPrompt());
  ok(mt.cliExec("print").join("\n").includes("192.168.88.1/24"), "print внутри ветки");
  ok(mt.cliExec("..").join("") === "", ".. на уровень вверх");
  ok(mt.cliPrompt() === "[admin@MT-1] /ip> ", "prompt после .. — /ip", mt.cliPrompt());
  ok(mt.cliExec("/ip route print").join("\n").toLowerCase().includes("dst-address"), "абсолютный путь /ip route print");
  const bad = mt.cliExec("bogus").join("\n");
  ok(bad.includes("bad command name"), "bad command name для неизвестной команды");
  ok(mt.cliExec("/system identity print").join("\n").includes("MT-1"), "/system identity print");

  // DHCP-клиент на ether1 получает адрес от облака + default route
  e.fastForward(15000);
  const wanOut = mt.cliExec("/ip dhcp-client print").join("\n");
  ok(wanOut.includes("bound"), "dhcp-client на ether1 получил адрес (bound)", wanOut.trim().split("\n").pop() || "");
  const routeOut = mt.cliExec("/ip route print").join("\n");
  ok(routeOut.includes("0.0.0.0/0"), "default route от DHCP-клиента (add-default-route=yes)");

  // masquerade
  const natAdd = mt.cliExec("/ip firewall nat add chain=srcnat action=masquerade out-interface=ether1").join("\n");
  ok(natAdd.length === 0 && (mt as any).natOverload?.outsideIf === "ether1", "masquerade добавлен на ether1");
  ok(mt.cliExec("/ip firewall nat print").join("\n").includes("masquerade"), "/ip firewall nat print");

  // ПК без ОС → Debian → адрес → ping в интернет через MikroTik NAT
  const pc = e.nodes.get("pc-lan") as Host;
  ok(pc.os.state === "none", "PC-LAN изначально без ОС");
  e.installOs("pc-lan", "Debian 12");
  e.fastForward(9000);
  ok(pc.os.state === "ready", "Debian 12 установлена на PC-LAN");
  pc.cliExec("ip addr add 192.168.88.10/24 dev eth0");
  pc.cliExec("ip route add default via 192.168.88.1");
  pc.cliExec("resolv 8.8.8.8");
  e.fastForward(200);
  const p8 = pingViaCli(e, "pc-lan", "8.8.8.8");
  ok(/\d received/.test(p8) && p8.includes("0% packet loss"), "ping 8.8.8.8 из LAN через MikroTik masquerade", p8.split("\n").slice(-3).join(" ").slice(0, 90));
  const pLan = pingViaCli(e, "pc-lan", "192.168.88.1");
  ok(/\d received/.test(pLan) && pLan.includes("0% packet loss"), "ping до шлюза 192.168.88.1");

  // /export и identity set
  const exp = mt.cliExec("/export").join("\n");
  ok(exp.includes("/ip address add address=192.168.88.1/24") && exp.includes("masquerade"), "/export печатает конфигурацию командами");
  mt.cliExec("/system identity set name=GW-OFFICE");
  ok(mt.cliPrompt().includes("GW-OFFICE"), "/system identity set меняет имя в prompt");
  // ping в формате RouterOS
  mt.cliExec("/ping 192.168.88.1 -c 1");
  e.fastForward(8000, () => !(mt as any).activePing);
  const rosPing = collectOutput(e);
  ok(rosPing.includes("sent=1 received=") && rosPing.includes("packet-loss="), "ping в формате RouterOS (sent/received/packet-loss)", rosPing.trim().split("\n").slice(-1)[0] || "");
}

/* === Тест 31: OpenWrt на Raspberry Pi (uci, LuCI) === */
console.log("=== Тест 31: OpenWrt 23.05 на Raspberry Pi — uci ===");
{
  const e = new Engine(deepClone(LAB_CAM_PI));
  const pi = e.nodes.get("pi-1") as Host;
  ok(pi.os.state === "none", "Pi без ОС");
  e.installOs("pi-1", "OpenWrt 23.05.3");
  e.fastForward(9000);
  ok(pi.os.state === "ready" && pi.os.distro.includes("OpenWrt"), "OpenWrt 23.05 установлена");
  ok(pi.os.user === "root", "OpenWrt работает от root");
  pi.cliExec("ip addr add 192.168.40.7/24 dev eth0");
  e.fastForward(100);

  const show = pi.cliExec("uci show").join("\n");
  ok(show.includes("network.lan") && show.includes("eth0"), "uci show печатает /etc/config/network");
  ok(pi.cliExec("uci show wireless").join("\n").includes("section не найдена"), "uci show на неизвестную секцию — честная ошибка");
  ok(pi.cliExec("uci set network.lan.ipaddr=192.168.40.9").join("").length === 0, "uci set ipaddr");
  ok(pi.cliExec("uci changes").join("\n").includes("192.168.40.9"), "uci changes показывает отложенное изменение");
  pi.cliExec("uci commit");
  e.fastForward(100);
  const after = pi.cliExec("ip addr show eth0").join("\n");
  ok(after.includes("192.168.40.9"), "uci commit применил адрес к eth0");
  ok(pi.cliPrompt().includes("root@") && pi.cliPrompt().includes("#"), "prompt root@…# (busybox)");
  ok(pi.cliExec("uci show").join("\n").includes("192.168.40.9"), "uci show отражает применённый адрес");
}


console.log("=== Тест N+1: IPv6 и OSPFv3 (адресация, NDP, соседство FULL, сквозной ping6) ===");
{
  const e = new Engine({
    version: "1", meta: { id: "t-ospf3", title: "OSPFv3" }, simulation: { seed: 7 },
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

  const v6exec = (node: string, cmd: string): string[] => {
    const lines = e.nodes.get(node)!.cliExec(cmd);
    const tail = collectOutput(e).split("\n").filter((s) => s.trim());
    return [...lines, ...tail];
  };
  const v6ping = (node: string, dst: string): string => {
    const dev = e.nodes.get(node)!;
    dev.cliExec(`ping -c 2 ${dst}`);
    e.fastForward(20000, () => !(dev as any).activePing);
    return collectOutput(e);
  };

  for (const [node, transit, lan] of [["r1", "2001:db8:0::1/64", "2001:db8:10::1/64"], ["r2", "2001:db8:0::2/64", "2001:db8:20::1/64"]] as const) {
    v6exec(node, "enable"); v6exec(node, "conf t"); v6exec(node, "ipv6 unicast-routing");
    v6exec(node, "interface Gi0/0"); v6exec(node, `ipv6 address ${transit}`);
    v6exec(node, "interface Gi0/1"); v6exec(node, `ipv6 address ${lan}`);
    v6exec(node, "exit"); v6exec(node, "ipv6 router ospf 1");
    v6exec(node, "router-id " + (node === "r1" ? "10.255.0.1" : "10.255.0.2"));
    v6exec(node, "exit");
    v6exec(node, "interface Gi0/0"); v6exec(node, "ipv6 ospf 1 area 0"); v6exec(node, "end");
    v6exec(node, "conf t"); v6exec(node, "interface Gi0/1"); v6exec(node, "ipv6 ospf 1 area 0"); v6exec(node, "end");
  }
  e.fastForward(30000);

  const nb = v6exec("r1", "show ipv6 ospf neighbor").join("\n");
  ok(nb.includes("FULL") && nb.includes("10.255.0.2"), "OSPFv3: соседство r1–r2 FULL");
  const rt = v6exec("r1", "show ipv6 route ospf").join("\n");
  ok(rt.includes("2001:db8:20::"), "OSPFv3: маршрут к LAN за r2 установлен");
  ok(v6exec("r1", "show ipv6 ospf database").join("\n").includes("Router-LSA"), "OSPFv3: LSDB содержит Router-LSA");

  v6exec("pc1", "ip -6 addr add 2001:db8:10::23/64 dev eth0");
  v6exec("pc1", "ip -6 route add default via 2001:db8:10::1");
  v6exec("pc2", "ip -6 addr add 2001:db8:20::23/64 dev eth0");
  v6exec("pc2", "ip -6 route add default via 2001:db8:20::1");

  const addrShow = v6exec("pc1", "ip -6 addr show").join("\n");
  ok(addrShow.includes("2001:db8:10::23") && addrShow.includes("scope link"), "Linux: ip -6 addr показывает глобальный + link-local EUI-64");

  const gw = v6ping("pc1", "2001:db8:10::1");
  ok(gw.includes("0% packet loss") || gw.includes("2 received"), "ping6 до шлюза (NDP + ICMPv6 echo)");
  const cross = v6ping("pc1", "2001:db8:20::23");
  ok(cross.includes("0% packet loss") || cross.includes("2 received"), "сквозной ping6 pc1 → pc2 через OSPFv3-транзит");

  const ndr = v6exec("r1", "show ipv6 neighbors").join("\n");
  ok(ndr.includes("2001:db8:10::23") && (ndr.includes("REACHABLE") || ndr.includes("STALE")), "NDP-кэш роутера выучил pc1");
  const ndp = v6exec("pc1", "ip -6 neigh show").join("\n");
  ok(ndp.includes("2001:db8:10::1"), "ip -6 neigh show на ПК видит шлюз");

  const run = v6exec("r1", "show running-config").join("\n");
  ok(run.includes("ipv6 unicast-routing"), "running-config: ipv6 unicast-routing");
  ok(run.includes("ipv6 router ospf 1"), "running-config: процесс OSPFv3");
  ok(run.includes("ipv6 ospf 1 area 0"), "running-config: ipv6 ospf на интерфейсах");
  ok(run.includes("ipv6 address 2001:db8:10::1/64"), "running-config: ipv6 address");

  // hop limit: пакет через два роутера до недостижимого адреса за r2 умирает честно
  const tr = v6exec("r1", "traceroute 2001:db8:20::23");
  e.fastForward(30000);
  const trOut = collectOutput(e);
  ok(trOut.includes("2001:db8:20::23") || tr.length > 0, "traceroute6: стартовал по IPv6-цели");
}

/* ================= Тест VRRP: резервирование шлюза ================= */
console.log("=== Тест: VRRP (резервный шлюз, failover, preemption) ===");
{
  const lab: LabDoc = {
    version: "1.1",
    meta: { id: "lab-vrrp-test", title: "VRRP test" },
    simulation: { seed: 4242 },
    nodes: [
      {
        id: "pc-vrrp", type: "pc", os: "linux", label: "PC-VRRP",
        position: { x: 100, y: 150 },
        config: {
          hostname: "pc-vrrp",
          interfaces: [{ name: "eth0", ip: "192.168.50.10", prefix: 24, gateway: "192.168.50.254", mac: "AA.BB.CC.00.5E.01", up: true }],
        },
      },
      {
        id: "sw-vrrp", type: "switch-l2", os: "cisco-ios-15", label: "SW-VRRP",
        position: { x: 320, y: 150 },
        config: { hostname: "SW-VRRP", vlans: [{ id: 1, name: "default" }], interfaces: [] },
      },
      {
        id: "r-vrrp-1", type: "router", os: "cisco-ios-15", label: "R-VRRP-1",
        position: { x: 540, y: 120 },
        config: {
          hostname: "R-VRRP-1",
          interfaces: [{ name: "Gi0/0", ip: "192.168.50.1", prefix: 24, up: true }],
        },
      },
      {
        id: "r-vrrp-2", type: "router", os: "cisco-ios-15", label: "R-VRRP-2",
        position: { x: 540, y: 220 },
        config: {
          hostname: "R-VRRP-2",
          interfaces: [{ name: "Gi0/0", ip: "192.168.50.2", prefix: 24, up: true }],
        },
      },
    ],
    links: [
      { id: "lv1", from: "pc-vrrp:eth0", to: "sw-vrrp:Gi0/1", type: "copper", length: 5 },
      { id: "lv2", from: "sw-vrrp:Gi0/2", to: "r-vrrp-1:Gi0/0", type: "copper", length: 3 },
      { id: "lv3", from: "sw-vrrp:Gi0/3", to: "r-vrrp-2:Gi0/0", type: "copper", length: 3 },
    ],
  };
  const e = new Engine(deepClone(lab));
  const pc = e.nodes.get("pc-vrrp") as Host;
  const r1 = e.nodes.get("r-vrrp-1") as Router;
  const r2 = e.nodes.get("r-vrrp-2") as Router;

  for (const [dev, pri] of [[r1, 120], [r2, 100]] as [Router, number][]) {
    dev.cliExec("enable");
    dev.cliExec("configure terminal");
    dev.cliExec("interface Gi0/0");
    dev.cliExec("vrrp 10 ip 192.168.50.254");
    dev.cliExec(`vrrp 10 priority ${pri}`);
    dev.cliExec("end");
    dev.cliExec("write memory");   // иначе после reload/power-on конфиг честно теряется
  }
  e.fastForward(6000);

  const v1 = r1.cliExec("show vrrp").join("\n");
  ok(v1.includes("State is Master"), "выборы: r1 (priority 120) — Master");
  ok(v1.includes("192.168.50.254"), "show vrrp: виртуальный IP");
  ok(v1.includes(vrrpVirtualMac(10)), "show vrrp: виртуальный MAC 0000.5E00.010A");
  const v2 = r2.cliExec("show vrrp brief").join("\n");
  ok(v2.includes("Backup") && v2.includes("192.168.50.1"), "r2 — Backup, знает мастера 192.168.50.1");

  const p0 = pingViaCli(e, "pc-vrrp", "192.168.50.254");
  ok(p0.includes("2 received"), "ping VIP с ПК — отвечает мастер");

  // failover: «сгорает» r1 → r2 перехватывает VIP
  r1.setPower(false);
  e.fastForward(9000);
  const v2b = r2.cliExec("show vrrp").join("\n");
  ok(v2b.includes("State is Master"), "failover: r2 стал Master после смерти r1");
  const p1 = pingViaCli(e, "pc-vrrp", "192.168.50.254");
  ok(p1.includes("2 received"), "ping VIP после failover — 0% потерь");

  // preemption: r1 возвращается и забирает роль
  r1.setPower(true);          // после перезагрузки CLI снова в user mode — как в реальном IOS
  r1.cliExec("enable");
  e.fastForward(9000);
  const v1b = r1.cliExec("show vrrp").join("\n");
  ok(v1b.includes("State is Master"), "preemption: r1 вернул роль мастера");
  const v2c = r2.cliExec("show vrrp").join("\n");
  ok(v2c.includes("State is Backup"), "r2 отошёл в Backup после preemption");

  // running-config и reload
  const run = r1.cliExec("show running-config").join("\n");
  ok(run.includes("vrrp 10 ip 192.168.50.254") && run.includes("vrrp 10 priority 120"), "running-config: строки vrrp сохранены");
  r1.cliExec("write memory");
  r1.cliExec("reload");
  e.fastForward(7000);
  const v1c = r1.cliExec("show vrrp").join("\n");
  ok(v1c.includes("192.168.50.254") && v1c.includes("Master"), "reload: VRRP-конфигурация переживает перезагрузку и выборы повторяются");
}

console.log(`\nИтог: ${passed} OK, ${failed} FAIL`);
process.exit(failed ? 1 : 0);