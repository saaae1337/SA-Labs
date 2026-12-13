/* Интеграционный тест DES-ядра SA Labs (запуск: npm run test:sim) */
import { Engine } from "../src/lib/sim/engine";
import { Host } from "../src/lib/sim/devices/host";
import { Router } from "../src/lib/sim/devices/router";
import { SwitchL2 } from "../src/lib/sim/devices/switch";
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

console.log(`\nИтог: ${passed} OK, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
