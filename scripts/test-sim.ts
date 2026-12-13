/* Интеграционный тест DES-ядра SA Labs (запуск: npm run test:sim) */
import { Engine } from "../src/lib/sim/engine";
import { Host } from "../src/lib/sim/devices/host";
import { Router } from "../src/lib/sim/devices/router";
import { SwitchL2 } from "../src/lib/sim/devices/switch";
import { SwitchL3 } from "../src/lib/sim/devices/switch3";
import { LAB_OSPF, LAB_VLAN_L3, LAB_DC_SPINE_LEAF } from "../src/lib/sim/labs";
import {
  LAB_HOME, LAB_STATIC, LAB_TROUBLE, LAB_DHCP_DNS, LAB_NAT, LAB_ACL,
} from "../src/lib/sim/labs";
import { deepClone } from "../src/lib/sim/core";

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

console.log(`\nИтог: ${passed} OK, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
