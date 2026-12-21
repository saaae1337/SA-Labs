/* SA Labs — Cisco IOS CLI: дерево команд, префиксное сопоставление (IOS-стиль),
   Tab-автодополнение, контекстная справка «?», ошибки вида % Invalid input.
   v1: + DHCP-пулы, ACL, NAT/PAT, traceroute. */
import { deepClone, isValidIp, isValidIp6, isValidMask, isValidWildcard, AclRule, ip2n, maskFromPrefix, n2ip, networkOf, prefixFromWildcard, splitIp6, norm6, fmt6, inSubnet, vrrpVirtualMac } from "../core";
import type { Ospf3Process } from "../protocols/ospf3";
import { Port } from "../devices/base";
import type { OspfProcess } from "../protocols/ospf";
import type { VrrpManager } from "../protocols/vrrp";

export interface IosDev {
  id: string;
  type: string;
  cfg: any;
  startupCfg: any;
  cli: { mode: string; ifSel?: string; vlanSel?: number; poolSel?: string; history: string[] };
  ctx: any;
  ports: Map<string, Port>;
  arp: Map<string, { mac: string; port: string; expires: number }>;
  bridgePriority?: number;
  macTable?: Map<string, any>;
  routes?: any[];
  acls?: Map<number, AclRule[]>;
  natTable?: Map<string, any>;
  dhcpLeases?: Map<string, { ip: string; mac: string; hostname?: string; expires: number }>;
  ospf?: OspfProcess;
  ospf3?: Ospf3Process;
  vrrp?: VrrpManager;
  syncOspfCfg?(): void;
  syncOspf3Cfg?(): void;
  syncVrrpCfg?(): void;
  recomputeConnected6?(): void;
  ospfAvailable?(): boolean;
  setAdminUp(name: string, up: boolean): void;
  portList(): Port[];
  pingStart(dst: string, count: number, out: (s: string) => void, interval?: number, onDone?: () => void): boolean;
  pingStop(): void;
  recomputeConnected?(): void;
  flushMacPort?(port: string): void;
  recalcOper(): void;
  applyStartup(): void;
  traceStart?(dst: string, out: (s: string) => void): void;
  syncNatAcl?(): void;
  startDhcpClient?(ifName: string): void;
  stopDhcpClient?(ifName: string): void;
}

export interface CmdDef {
  words: string;
  modes: string[];
  kinds?: string[];
  help: string;
  exec?: (d: IosDev, a: Record<string, string>, raw: string) => string[];
}

/* ================= нормализация имён интерфейсов ================= */

export function normalizeIfName(tok: string): string | null {
  const t = tok.trim();
  let m = /^(?:gig(?:abit)?ethernet|gi|g|gig)\s*(\d+)\s*\/\s*(\d+)$/i.exec(t);
  if (m) return `Gi${m[1]}/${m[2]}`;
  m = /^gi?(\d+)\/(\d+)$/i.exec(t);
  if (m) return `Gi${m[1]}/${m[2]}`;
  return null;
}

export function fullIfName(name: string): string {
  const m = /^Gi(\d+)\/(\d+)$/.exec(name);
  if (m) return `GigabitEthernet${m[1]}/${m[2]}`;
  const v = /^Vl(\d+)$/.exec(name);
  if (v) return `Vlan${v[1]}`;
  return name;
}

/** "vlan 10" | "Vlan10" | "Vl10" → "Vl10" (для switch-l3) */
export function normalizeSviName(tok: string): string | null {
  const t = tok.trim();
  let m = /^(?:vlan|vl)\s*(\d+)$/i.exec(t);
  if (m) return `Vl${m[1]}`;
  return null;
}

function wildcardOfPrefix(p: number): string {
  return n2ip((~maskFromPrefix(p)) >>> 0);
}

function maskOfPrefix(p: number): string {
  const n = p <= 0 ? 0 : (0xffffffff << (32 - p)) >>> 0;
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
}

/* ================= разбор шаблона команды ================= */

type PatternTok =
  | { lit: string }
  | { alt: string[] }
  | { slot: string }
  | { opt: PatternTok[] };

function parseWords(words: string): PatternTok[] {
  const out: PatternTok[] = [];
  for (const t of words.split(/\s+/).filter(Boolean)) {
    if (t.startsWith("[") && t.endsWith("]")) out.push({ opt: parseWords(t.slice(1, -1)) });
    else if (t.includes("|") && !t.startsWith("<")) out.push({ alt: t.split("|") });
    else if (t.startsWith("<") && t.endsWith(">")) out.push({ slot: t.slice(1, -1) });
    else out.push({ lit: t.toLowerCase() });
  }
  return out;
}

function flattenPattern(toks: PatternTok[]): PatternTok[] {
  const out: PatternTok[] = [];
  for (const t of toks) {
    if ("opt" in t) out.push(...flattenPattern(t.opt));
    else out.push(t);
  }
  return out;
}

const ACL_NUM_HELP = "<1-199>";
const SLOT_HELP: Record<string, string> = {
  ip: "A.B.C.D",
  mask: "A.B.C.D",
  net: "A.B.C.D",
  nexthop: "A.B.C.D",
  dst: "A.B.C.D",
  if: "GiX/Y",
  sif: "GiX/Y",
  vlan: "<1-4094>",
  list: "<список|all>",
  word: "<слово>",
  text: "<текст>",
  rest: "…",
  dist: "<1-255>",
  num: ACL_NUM_HELP,
  port: "<0-65535>",
  dst6: "A.B.C.D | X::Y",
  addr6: "X::Y[/префикс]",
  num6: "<1-65535>",
};

function validateSlot(slot: string, tok: string): boolean {
  switch (slot) {
    case "ip": case "net": case "nexthop": case "dst": return isValidIp(tok);
    case "dst6": return isValidIp(tok) ? false : isValidIp6(tok);  // только IPv6 — IPv4 ловит <dst>
    case "addr6": return splitIp6(tok) !== null;
    case "num6": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 65535;
    case "mask": return isValidMask(tok);
    case "vlan": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 4094;
    case "dist": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 255;
    case "num": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 199;
    case "port": return /^\d+$/.test(tok) && +tok >= 0 && +tok <= 65535;
    case "list": return tok === "all" || tok.split(",").every((p) => /^\d+$/.test(p.trim()) && +p >= 1 && +p <= 4094);
    case "if": case "sif": return !!normalizeIfName(tok) || !!normalizeSviName(tok);
    case "rest": case "text": case "word": return tok.length > 0;
    default: return tok.length > 0;
  }
}

/* ================= сопоставление ввода с шаблоном ================= */

export interface MatchResult {
  status: "full" | "incomplete" | "fail";
  args: Record<string, string>;
  consumed: number;    // сколько токенов ввода потреблено до ошибки
  failIdx: number;     // индекс токена, где ошибка (-1 — нет)
  exact: number;       // точных совпадений литералов
  depth: number;       // сколько элементов шаблона пройдено
}

function slotKey(slot: string, args: Record<string, string>): string {
  let k = slot, i = 2;
  while (k in args) k = slot + "_" + i++;
  return k;
}

function matchSeq(pat: PatternTok[], input: string[], startPi: number, startIi: number,
  startArgs: Record<string, string>, startExact: number): MatchResult {
  let args = { ...startArgs };
  let exact = startExact;

  const rec = (pi: number, ii: number): MatchResult => {
    if (pi >= pat.length) {
      if (ii >= input.length) return { status: "full", args, consumed: ii, failIdx: -1, exact, depth: pi };
      return { status: "fail", args, consumed: ii, failIdx: ii, exact, depth: pi };
    }
    const pt = pat[pi];

    if ("opt" in pt) {
      // вариант 1: сопоставить содержимое opt и продолжить
      const sub = matchSeq(pt.opt, input, 0, ii, args, exact);
      if (sub.status === "full") {
        args = { ...args, ...sub.args };
        exact = sub.exact;
        const cont = rec(pi + 1, input.length);
        return cont;
      }
      // вариант 2: пропустить опцию
      return rec(pi + 1, ii);
    }

    if (ii >= input.length) {
      return { status: "incomplete", args, consumed: ii, failIdx: -1, exact, depth: pi };
    }
    const tok = input[ii];
    const lc = tok.toLowerCase();

    if ("lit" in pt) {
      if (pt.lit === lc) { exact++; return rec(pi + 1, ii + 1); }
      if (tok.length >= 1 && pt.lit.startsWith(lc)) return rec(pi + 1, ii + 1);
      return { status: "fail", args, consumed: ii, failIdx: ii, exact, depth: pi };
    }
    if ("alt" in pt) {
      const hitExact = pt.alt.find((a) => a === lc);
      const hit = hitExact || pt.alt.find((a) => a.startsWith(lc));
      if (!hit) return { status: "fail", args, consumed: ii, failIdx: ii, exact, depth: pi };
      if (hitExact) exact++;
      args = { ...args, [slotKey(`alt${pi}`, args)]: hit };
      return rec(pi + 1, ii + 1);
    }
    // slot
    if (!validateSlot(pt.slot, tok)) {
      return { status: "fail", args, consumed: ii, failIdx: ii, exact, depth: pi };
    }
    if (pt.slot === "rest") {
      args = { ...args, [slotKey("rest", args)]: input.slice(ii).join(" ") };
      return { status: "full", args, consumed: input.length, failIdx: -1, exact, depth: pi + 1 };
    }
    args = { ...args, [slotKey(pt.slot, args)]: tok };
    return rec(pi + 1, ii + 1);
  };

  return rec(startPi, startIi);
}

function matchCmd(def: CmdDef, input: string[]): MatchResult {
  const pat = parseWords(def.words);
  return matchSeq(pat, input, 0, 0, {}, 0);
}

/* ================= команды ================= */

const CMD: CmdDef[] = [
  /* ---- user exec ---- */
  { words: "enable", modes: ["user"], help: "Войти в привилегированный режим", exec: (d) => { d.cli.mode = "priv"; return []; } },
  { words: "ping <dst>", modes: ["user", "priv"], help: "Отправить ICMP-запросы (IPv4)", exec: execPing },
  { words: "ping <dst6>", modes: ["user", "priv"], help: "ICMPv6-запросы по IPv6-адресу", exec: execPing },
  { words: "traceroute <dst>", modes: ["user", "priv"], kinds: ["router", "cloud"], help: "Трассировка пути по TTL (IPv4)", exec: execTraceroute },
  { words: "traceroute <dst6>", modes: ["user", "priv"], kinds: ["router", "cloud"], help: "Трассировка по hop limit (IPv6)", exec: execTraceroute },
  { words: "exit", modes: ["user"], help: "Завершить сессию", exec: () => ["exit"] },

  /* ---- privileged exec ---- */
  { words: "disable", modes: ["priv"], help: "Выйти в user exec", exec: (d) => { d.cli.mode = "user"; return []; } },
  { words: "exit", modes: ["priv"], help: "Выйти в user exec (в telnet-сессии — разрыв соединения)", exec: (d) => { d.cli.mode = "user"; return []; } },
  { words: "configure terminal", modes: ["priv"], help: "Режим глобальной конфигурации", exec: (d) => { d.cli.mode = "conf"; return []; } },
  { words: "copy running-config startup-config", modes: ["priv"], help: "Сохранить конфигурацию в NVRAM", exec: execSave },
  { words: "write memory", modes: ["priv"], help: "Сохранить конфигурацию (синоним copy run start)", exec: execSave },
  { words: "erase startup-config", modes: ["priv"], help: "Стереть startup-config", exec: (d) => {
      d.startupCfg = {
        hostname: d.type === "router" ? "Router" : "Switch",
        interfaces: d.type === "router" ? [{ name: "Gi0/0" }, { name: "Gi0/1" }, { name: "Gi0/2" }, { name: "Gi0/3" }] : [],
        vlans: d.type === "switch-l2" ? [{ id: 1, name: "default" }] : undefined,
        routes: [],
      };
      return ["Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]", "[OK]", "Erase of nvram: complete"];
    } },
  { words: "reload", modes: ["priv"], help: "Перезагрузка: возврат к startup-config", exec: (d) => {
      d.applyStartup();
      d.cli.mode = "user";
      d.cli.ifSel = undefined;
      d.cli.vlanSel = undefined;
      return ["Proceed with reload? [confirm]", "%SYS-5-RELOAD: Reload requested by console. Reload Reason: Reload Command."];
    } },
  { words: "show running-config", modes: ["priv"], help: "Текущая конфигурация", exec: execShowRun },
  { words: "show startup-config", modes: ["priv"], help: "Сохранённая конфигурация", exec: execShowStartup },
  { words: "show ip route", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "Таблица маршрутизации", exec: execShowRoute },
  { words: "show ip interface brief", modes: ["priv", "user"], help: "Краткое состояние интерфейсов", exec: execShowIpIntBrief },
  { words: "show interfaces [<sif>]", modes: ["priv", "user"], help: "Подробное состояние интерфейсов", exec: execShowInterfaces },
  { words: "show interfaces status", modes: ["priv", "user"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Таблица портов: порт, разъём, согласование, VLAN, статус", exec: execShowIfStatus },
  { words: "show cdp neighbors [detail]", modes: ["priv", "user"], help: "Соседи по CDP (по физическим кабелям)", exec: execShowCdp },
  { words: "show cdp neighbors", modes: ["priv", "user"], help: "Соседи по CDP", exec: execShowCdp },
  { words: "show lldp neighbors", modes: ["priv", "user"], help: "Соседи по LLDP (протокол 802.1AB, живая таблица)", exec: execShowLldp },
  { words: "show arp", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "ARP-таблица", exec: execShowArp },
  { words: "show mac address-table", modes: ["priv", "user"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Таблица MAC-адресов", exec: execShowMac },
  { words: "show vlan brief", modes: ["priv", "user"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Список VLAN", exec: execShowVlan },
  { words: "show spanning-tree", modes: ["priv", "user"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Состояние STP", exec: execShowStp },
  { words: "show access-lists", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Списки ACL", exec: execShowAcls },
  { words: "show ip ospf", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "Состояние OSPF-процесса", exec: execShowOspf },
  { words: "show ip ospf neighbor", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "Соседи OSPF и их состояния", exec: execShowOspfNeighbor },
  { words: "show ip ospf interface [<word>]", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "OSPF на интерфейсах (brief)", exec: execShowOspfIfaces },
  { words: "show vrrp", modes: ["priv", "user"], kinds: ["router", "switch-l3"], help: "Состояние VRRP-групп (master/backup, VIP, приоритеты)", exec: execShowVrrp },
  { words: "show vrrp brief", modes: ["priv", "user"], kinds: ["router", "switch-l3"], help: "VRRP-группы одной таблицей", exec: execShowVrrp },
  { words: "show vrrp interface <sif>", modes: ["priv", "user"], kinds: ["router", "switch-l3"], help: "VRRP на выбранном интерфейсе", exec: execShowVrrp },
  { words: "show ip ospf database", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "LSDB: база данных Router-LSA", exec: execShowOspfDb },
  { words: "show ip protocols", modes: ["priv", "user"], kinds: ["router", "switch-l3", "cloud"], help: "Активные протоколы маршрутизации", exec: execShowIpProtocols },
  { words: "show ip nat translations", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Таблица трансляций NAT", exec: execShowNat },
  { words: "show ip nat statistics", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Статистика NAT", exec: execShowNatStat },
  { words: "show ip dhcp binding", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Аренды DHCP-сервера", exec: execShowDhcpBinding },
  { words: "show ip dhcp pool", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Пулы DHCP-сервера", exec: execShowDhcpPool },

  /* ---- IPv6 / OSPFv3 ---- */
  { words: "show ipv6 interface brief", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "IPv6-адреса интерфейсов (глобальный + link-local)", exec: execShowIpv6IntBrief },
  { words: "show ipv6 route [ospf]", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Таблица маршрутизации IPv6", exec: execShowIpv6Route },
  { words: "show ipv6 ospf", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Состояние OSPFv3-процесса", exec: execShowOspf3 },
  { words: "show ipv6 ospf neighbor", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Соседи OSPFv3 (link-local, состояния)", exec: execShowOspf3Neighbor },
  { words: "show ipv6 ospf interface [brief]", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "OSPFv3 на интерфейсах", exec: execShowOspf3Ifaces },
  { words: "show ipv6 ospf database", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "LSDB OSPFv3", exec: execShowOspf3Db },
  { words: "show ipv6 protocols", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "Активные протоколы маршрутизации IPv6", exec: execShowIpv6Protocols },
  { words: "show ipv6 neighbors", modes: ["priv", "user"], kinds: ["router", "cloud"], help: "NDP-кэш (аналог show arp для IPv6)", exec: execShowIpv6Neighbors },
  { words: "show version", modes: ["priv", "user"], help: "Версия IOS", exec: execShowVersion },
  { words: "show interfaces trunk", modes: ["priv", "user"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Транковые порты и разрешённые VLAN", exec: execShowTrunk },
  { words: "show inventory", modes: ["priv", "user"], help: "Инвентаризация: платформа и серийник", exec: execShowInventory },
  { words: "write", modes: ["priv"], help: "Сохранить конфиг (синоним copy run start)", exec: execSave },
  { words: "wr", modes: ["priv"], help: "Сохранить конфиг (синоним copy run start)", exec: execSave },
  { words: "show clock", modes: ["priv", "user"], help: "Виртуальное время симуляции", exec: (d) => [fmtClockOf(d)] },
  { words: "clear mac address-table", modes: ["priv"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Очистить MAC-таблицу", exec: (d) => { d.macTable?.clear(); return []; } },
  { words: "clear arp", modes: ["priv"], kinds: ["router", "switch-l3", "cloud"], help: "Очистить ARP-таблицу", exec: (d) => { d.arp.clear(); return []; } },
  { words: "clear ip nat translation *", modes: ["priv"], kinds: ["router", "cloud"], help: "Очистить таблицу NAT", exec: (d) => { d.natTable?.clear(); return ["Таблица трансляций NAT очищена"]; } },
  { words: "clear ip dhcp binding *", modes: ["priv"], kinds: ["router", "cloud"], help: "Очистить аренды DHCP", exec: (d) => { d.dhcpLeases?.clear(); return ["Аренды DHCP удалены"]; } },

  /* ---- global config ---- */
  { words: "hostname <word>", modes: ["conf"], help: "Имя устройства", exec: (d, a) => { d.cfg.hostname = a.word; return []; } },
  { words: "interface <if>", modes: ["conf", "if"], kinds: ["router", "cloud"], help: "Настройка интерфейса", exec: (d, a) => {
      const canon = normalizeIfName(a["if"]);
      if (!canon || !d.ports.has(canon)) return [`% Invalid interface type or number`];
      d.cli.ifSel = canon; d.cli.mode = "if";
      return [];
    } },
  { words: "interface <sif>", modes: ["conf", "if"], kinds: ["switch-l2", "ap"], help: "Настройка порта", exec: (d, a) => {
      const canon = normalizeIfName(a.sif);
      if (!canon || !d.ports.has(canon)) return [`% Invalid interface type or number`];
      d.cli.ifSel = canon; d.cli.mode = "if";
      return [];
    } },
  { words: "interface <sif>", modes: ["conf", "if"], kinds: ["switch-l3"], help: "Настройка порта или SVI", exec: (d, a) => {
      const canon = normalizeIfName(a.sif) || normalizeSviName(a.sif);
      if (!canon || !d.ports.has(canon)) return [`% Invalid interface type or number`];
      d.cli.ifSel = canon; d.cli.mode = "if";
      return [];
    } },
  { words: "ip route <net> <mask> <nexthop> [<dist>]", modes: ["conf"], kinds: ["router", "cloud"], help: "Статический маршрут", exec: execIpRoute },
  { words: "no ip route <net> <mask> <nexthop>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить статический маршрут", exec: execNoIpRoute },
  { words: "router ospf <pid>", modes: ["conf"], kinds: ["router", "switch-l3", "cloud"], help: "Запустить процесс OSPF (config-router)", exec: execRouterOspf },
  { words: "no router ospf <pid>", modes: ["conf"], kinds: ["router", "switch-l3", "cloud"], help: "Удалить процесс OSPF", exec: execNoRouterOspf },
  { words: "ipv6 unicast-routing", modes: ["conf"], kinds: ["router", "cloud"], help: "Разрешить транзитную пересылку IPv6", exec: execIpv6Routing },
  { words: "no ipv6 unicast-routing", modes: ["conf"], kinds: ["router", "cloud"], help: "Запретить пересылку IPv6", exec: execNoIpv6Routing },
  { words: "ipv6 router ospf <num6>", modes: ["conf"], kinds: ["router", "cloud"], help: "Запустить процесс OSPFv3 (config-router)", exec: execRouterOspf3 },
  { words: "no ipv6 router ospf <num6>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить процесс OSPFv3", exec: execNoRouterOspf3 },
  { words: "ip routing", modes: ["conf"], kinds: ["switch-l3"], help: "Включить маршрутизацию между SVI", exec: (d) => {
      if (d.cfg.ipRouting) return ["% IP routing уже включена"];
      d.cfg.ipRouting = true;
      (d as any).recomputeConnected?.();
      return ["% IP routing включена: SVI участвуют в маршрутизации"];
    } },
  { words: "no ip routing", modes: ["conf"], kinds: ["switch-l3"], help: "Выключить маршрутизацию между SVI", exec: (d) => {
      if (!d.cfg.ipRouting) return ["% IP routing не включена"];
      d.cfg.ipRouting = false;
      (d as any).recomputeConnected?.();
      return [];
    } },
  { words: "vlan <vlan>", modes: ["conf"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Создать VLAN и войти в config-vlan", exec: (d, a) => {
      const id = +a.vlan;
      d.cfg.vlans = d.cfg.vlans || [];
      if (!d.cfg.vlans.some((v: any) => v.id === id)) d.cfg.vlans.push({ id, name: `VLAN00${id}` });
      d.cli.vlanSel = id; d.cli.mode = "vlan";
      return [];
    } },
  { words: "no vlan <vlan>", modes: ["conf"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Удалить VLAN", exec: (d, a) => {
      const id = +a.vlan;
      if (id === 1) return ["Default VLAN 1 may not be deleted."];
      d.cfg.vlans = (d.cfg.vlans || []).filter((v: any) => v.id !== id);
      for (const p of d.ports.values()) if (p.mode === "access" && p.vlan === id) p.vlan = 1;
      for (const ic of d.cfg.interfaces || []) if (ic.vlan === id) ic.vlan = 1;
      // SVI удаляется вместе с VLAN
      const svi = `Vl${id}`;
      if (d.ports.has(svi)) {
        d.cfg.interfaces = (d.cfg.interfaces || []).filter((ic: any) => ic.name !== svi);
        (d as any).removeSvi?.(svi);
      }
      return [];
    } },
  { words: "interface vlan <vlan>", modes: ["conf", "if"], kinds: ["switch-l3"], help: "Создать/открыть SVI виртуального интерфейса VLAN", exec: (d, a) => {
      const id = +a.vlan;
      if (!(id >= 1 && id <= 4094)) return ["% VLAN ID must be 1-4094"];
      d.cfg.vlans = d.cfg.vlans || [];
      if (!d.cfg.vlans.some((v: any) => v.id === id)) d.cfg.vlans.push({ id, name: `VLAN00${id}` });
      (d as any).ensureSvi?.(id);
      d.cli.ifSel = `Vl${id}`; d.cli.mode = "if";
      return [];
    } },

  /* ---- global config: NAT ---- */
  { words: "ip nat inside source static <ip> <ip>", modes: ["conf"], kinds: ["router", "cloud"], help: "Статическая трансляция NAT", exec: execNatStatic },
  { words: "ip nat inside source list <num> interface <if> overload", modes: ["conf"], kinds: ["router", "cloud"], help: "PAT: перегрузка по ACL к интерфейсу", exec: execNatOverload },
  { words: "no ip nat inside source static <ip> <ip>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить статическую трансляцию", exec: execNoNatStatic },
  { words: "no ip nat inside source list <num>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить PAT-правило", exec: execNoNatOverload },

  /* ---- global config: ACL ---- */
  { words: "access-list <num> <act> <rest>", modes: ["conf"], kinds: ["router", "cloud"], help: "Строка ACL (standard/extended)", exec: execAclLine },
  { words: "no access-list <num>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить весь ACL с номером", exec: execNoAcl },

  /* ---- global config: DHCP-пулы ---- */
  { words: "ip dhcp pool <word>", modes: ["conf"], kinds: ["router", "cloud"], help: "Создать/править пул DHCP", exec: (d, a) => {
      d.cfg.dhcpPools = d.cfg.dhcpPools || [];
      let pool = d.cfg.dhcpPools.find((x: any) => x.id === a.word);
      if (!pool) { pool = { id: a.word, network: "", mask: "255.255.255.0" }; d.cfg.dhcpPools.push(pool); }
      d.cli.poolSel = a.word;
      d.cli.mode = "dhcp";
      return [];
    } },
  { words: "no ip dhcp pool <word>", modes: ["conf"], kinds: ["router", "cloud"], help: "Удалить пул DHCP", exec: (d, a) => {
      d.cfg.dhcpPools = (d.cfg.dhcpPools || []).filter((x: any) => x.id !== a.word);
      return [];
    } },

  /* ---- config-dhcp ---- */
  { words: "network <ip> <mask>", modes: ["dhcp"], kinds: ["router", "cloud"], help: "Сеть пула DHCP", exec: (d, a) => {      const pool = dhcpPool(d);
      if (!pool) return ["% No pool selected"];
      pool.network = a.ip; pool.mask = a.mask;
      return [];
    } },
  { words: "default-router <ip>", modes: ["dhcp"], kinds: ["router", "cloud"], help: "Шлюз для клиентов", exec: (d, a) => {
      const pool = dhcpPool(d);
      if (!pool) return ["% No pool selected"];
      pool.defaultRouter = a.ip;
      return [];
    } },
  { words: "dns-server <ip>", modes: ["dhcp"], kinds: ["router", "cloud"], help: "DNS-сервер для клиентов", exec: (d, a) => {
      const pool = dhcpPool(d);
      if (!pool) return ["% No pool selected"];
      pool.dnsServer = a.ip;
      return [];
    } },
  { words: "range <ip> <ip>", modes: ["dhcp"], kinds: ["router", "cloud"], help: "Диапазон выдаваемых адресов", exec: (d, a) => {
      const pool = dhcpPool(d);
      if (!pool) return ["% No pool selected"];
      const first = Object.values(a)[0], second = Object.values(a)[1];
      pool.start = first; pool.end = second;
      return [];
    } },
  { words: "lease <dist>", modes: ["dhcp"], kinds: ["router", "cloud"], help: "Срок аренды, минут", exec: (d, a) => {
      const pool = dhcpPool(d);
      if (!pool) return ["% No pool selected"];
      pool.leaseMin = +Object.values(a)[0];
      return [];
    } },

  /* ---- interface config (общие) ---- */
  { words: "network <ip> <wc> area <area>", modes: ["ospf"], help: "Анонсировать сеть в область OSPF", exec: execOspfNetwork },
  { words: "no network <ip> <wc>", modes: ["ospf"], help: "Убрать network-стейтмент", exec: execNoOspfNetwork },
  { words: "router-id <ip>", modes: ["ospf"], help: "Задать Router ID процесса", exec: execOspfRid },
  { words: "router-id <ip>", modes: ["ospf3"], help: "Router ID процесса OSPFv3 (32 бита, обязателен)", exec: execOspf3Rid },
  { words: "passive-interface <sif>", modes: ["ospf"], help: "Пассивный интерфейс (hello не отправляются)", exec: execOspfPassive },
  { words: "no passive-interface <sif>", modes: ["ospf"], help: "Убрать пассивный интерфейс", exec: execNoOspfPassive },
  { words: "description <rest>", modes: ["if"], help: "Описание интерфейса", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.description = a.rest;
      upsertIfaceCfg(d, p.name, { description: a.rest });
      return [];
    } },
  { words: "shutdown", modes: ["if"], help: "Административно выключить интерфейс", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      setIfaceUp(d, p.name, false);
      return [];
    } },
  { words: "no shutdown", modes: ["if"], help: "Включить интерфейс", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      setIfaceUp(d, p.name, true);
      return [];
    } },

  /* ---- interface config: роутер ---- */
  { words: "ip address <ip> <mask>", modes: ["if"], kinds: ["router", "switch-l3", "cloud"], help: "Назначить IPv4-адрес", exec: (d, a) => {
      if (d.type === "switch-l3" && !d.cli.ifSel!.startsWith("Vl")) return ["% IP address не назначается на switchport — используйте interface vlan <n>"];
      const p = d.ports.get(d.cli.ifSel!)!;
      const prefix = prefixOfMask(a.mask);
      if (prefix < 0) return ["% Invalid mask"];
      (p as any).ip = a.ip;
      (p as any).prefix = prefix;
      upsertIfaceCfg(d, p.name, { ip: a.ip, prefix });
      d.recomputeConnected?.();
      return [];
    } },
  { words: "no ip address", modes: ["if"], kinds: ["router", "switch-l3", "cloud"], help: "Удалить IPv4-адрес", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      (p as any).ip = undefined;
      (p as any).prefix = undefined;
      upsertIfaceCfg(d, p.name, { ip: undefined, prefix: undefined });
      d.recomputeConnected?.();
      return [];
    } },
  { words: "ipv6 address <addr6>", modes: ["if"], kinds: ["router", "cloud"], help: "Назначить IPv6-адрес и префикс (например 2001:DB8:10::1/64)", exec: execIpv6Address },
  { words: "no ipv6 address", modes: ["if"], kinds: ["router", "cloud"], help: "Удалить IPv6-адрес", exec: execNoIpv6Address },
  { words: "ipv6 ospf <num6> area <area>", modes: ["if"], kinds: ["router", "cloud"], help: "Включить OSPFv3 на интерфейсе (area ≥ 0)", exec: execIpv6OspfArea },
  { words: "no ipv6 ospf", modes: ["if"], kinds: ["router", "cloud"], help: "Выключить OSPFv3 на интерфейсе", exec: execNoIpv6Ospf },
  { words: "ip address dhcp", modes: ["if"], kinds: ["router", "cloud"], help: "Получить адрес по DHCP", exec: (d) => {
      const name = d.cli.ifSel!;
      upsertIfaceCfg(d, name, { ip: undefined, prefix: undefined, dhcp: true });
      if (d.startDhcpClient) d.startDhcpClient(name);
      return [];
    } },
  { words: "no ip address dhcp", modes: ["if"], kinds: ["router", "cloud"], help: "Отключить DHCP-клиент", exec: (d) => {
      const name = d.cli.ifSel!;
      upsertIfaceCfg(d, name, { dhcp: undefined });
      if (d.stopDhcpClient) d.stopDhcpClient(name);
      return [];
    } },
  { words: "ip nat inside|outside", modes: ["if"], kinds: ["router", "cloud"], help: "Роль интерфейса в NAT", exec: (d, a) => {
      const role = Object.values(a).find((v) => v === "inside" || v === "outside") as string;
      const ic = ifaceCfg(d, d.cli.ifSel!);
      ic.nat = role === "outside" ? "outside" : "inside";
      return [`% Интерфейс ${fullIfName(d.cli.ifSel!)} помечен как NAT ${ic.nat}`];
    } },
  { words: "no ip nat inside|outside", modes: ["if"], kinds: ["router", "cloud"], help: "Убрать роль NAT", exec: (d) => {
      const ic = ifaceCfg(d, d.cli.ifSel!);
      ic.nat = undefined;
      delete ic.nat;
      return [];
    } },
  { words: "ip access-group <num> in|out", modes: ["if"], kinds: ["router", "cloud"], help: "Применить ACL к интерфейсу", exec: (d, a) => {
      const num = +a.num;
      const dir = Object.values(a).find((v) => v === "in" || v === "out") as string;
      const ic = ifaceCfg(d, d.cli.ifSel!);
      if (dir === "in") ic.aclIn = num; else ic.aclOut = num;
      d.syncNatAcl?.();
      return [];
    } },
  { words: "no ip access-group <num> in|out", modes: ["if"], kinds: ["router", "cloud"], help: "Убрать ACL с интерфейса", exec: (d, a) => {
      const dir = Object.values(a).find((v) => v === "in" || v === "out") as string;
      const ic = ifaceCfg(d, d.cli.ifSel!);
      if (dir === "in") { ic.aclIn = undefined; delete ic.aclIn; } else { ic.aclOut = undefined; delete ic.aclOut; }
      d.syncNatAcl?.();
      return [];
    } },
  { words: "vrrp <num> ip <ip>", modes: ["if"], kinds: ["router", "switch-l3"], help: "Группа VRRP и виртуальный IP шлюза (VRID 1-255)", exec: execVrrpIp },
  { words: "no vrrp <num> ip", modes: ["if"], kinds: ["router", "switch-l3"], help: "Удалить VRRP-группу с интерфейса", exec: execNoVrrpIp },
  { words: "vrrp <num> priority <num2>", modes: ["if"], kinds: ["router", "switch-l3"], help: "Приоритет группы 1-254 (100 по умолчанию; больше — сильнее)", exec: execVrrpPriority },
  { words: "vrrp <num> preempt", modes: ["if"], kinds: ["router", "switch-l3"], help: "Вернуть роль мастера при восстановлении (по умолчанию включён)", exec: (d, a) => execVrrpPreempt(d, a, true) },
  { words: "no vrrp <num> preempt", modes: ["if"], kinds: ["router", "switch-l3"], help: "Запретить preemption — мастер остаётся backup до нового сбоя", exec: (d, a) => execVrrpPreempt(d, a, false) },

  /* ---- interface config: коммутатор ---- */
  { words: "switchport mode access|trunk", modes: ["if"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Режим порта", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      const mode = Object.values(a).find((v) => v === "access" || v === "trunk") as string;
      p.mode = mode === "trunk" ? "trunk" : "access";
      if (mode === "trunk") { p.trunkAllowed = "all"; p.vlan = 1; }
      else { p.vlan = p.vlan && p.vlan > 1 ? p.vlan : (p.vlan || 1); p.trunkAllowed = undefined; }
      upsertIfaceCfg(d, p.name, { mode, vlan: mode === "access" ? p.vlan : undefined, allowedVlans: mode === "trunk" ? [] : undefined });
      return [];
    } },
  { words: "switchport access vlan <vlan>", modes: ["if"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Access VLAN порта", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      const id = +a.vlan;
      if (!(d.cfg.vlans || []).some((v: any) => v.id === id)) {
        return ["% Access VLAN does not exist. Please add it to vlan database"];
      }
      p.mode = "access";
      p.vlan = id;
      upsertIfaceCfg(d, p.name, { mode: "access", vlan: id });
      return [];
    } },
  { words: "switchport trunk allowed vlan <list>", modes: ["if"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Разрешённые VLAN транка", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.mode = "trunk";
      if (a.list === "all") { p.trunkAllowed = "all"; upsertIfaceCfg(d, p.name, { mode: "trunk", allowedVlans: [] }); return []; }
      const vlans = a.list.split(",").map((s) => +s.trim()).filter((v) => v >= 1 && v <= 4094);
      if (!vlans.length) return ["% Invalid VLAN list"];
      p.trunkAllowed = new Set(vlans);
      upsertIfaceCfg(d, p.name, { mode: "trunk", allowedVlans: vlans });
      return [];
    } },
  { words: "spanning-tree portfast", modes: ["if"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Быстрый переход в forwarding (edge)", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.stpPortfast = true;
      upsertIfaceCfg(d, p.name, { portfast: true });
      return ["%Warning: portfast should only be enabled on ports connected to a single host"];
    } },
  { words: "no spanning-tree portfast", modes: ["if"], kinds: ["switch-l2", "switch-l3", "ap"], help: "Отключить portfast", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.stpPortfast = false;
      upsertIfaceCfg(d, p.name, { portfast: false });
      return [];
    } },

  /* ---- config-vlan ---- */
  { words: "name <word>", modes: ["vlan"], kinds: ["switch-l2", "ap"], help: "Имя VLAN", exec: (d, a) => {
      const v = (d.cfg.vlans || []).find((x: any) => x.id === d.cli.vlanSel);
      if (v) v.name = a.word;
      return [];
    } },

  /* ---- выход ---- */
  { words: "exit", modes: ["conf", "if", "vlan", "dhcp", "ospf", "ospf3"], help: "Выйти из режима", exec: (d) => {
      if (d.cli.mode === "if" || d.cli.mode === "vlan" || d.cli.mode === "dhcp" || d.cli.mode === "ospf" || d.cli.mode === "ospf3") d.cli.mode = "conf";
      else if (d.cli.mode === "conf") d.cli.mode = "priv";
      if (d.cli.mode !== "if") d.cli.ifSel = undefined;
      if (d.cli.mode !== "vlan") d.cli.vlanSel = undefined;
      if (d.cli.mode !== "dhcp") d.cli.poolSel = undefined;
      return [];
    } },
  { words: "end", modes: ["conf", "if", "vlan", "dhcp", "ospf", "ospf3"], help: "Вернуться в privileged exec", exec: (d) => {
      d.cli.mode = "priv"; d.cli.ifSel = undefined; d.cli.vlanSel = undefined; d.cli.poolSel = undefined;
      return [];
    } },
  { words: "do <rest>", modes: ["conf", "if", "vlan", "dhcp", "ospf"], help: "Выполнить exec-команду из режима конфигурации", exec: (d, _a, raw) => {
      return handleIosLine(d, raw.replace(/^\s*do\s+/i, ""), "priv");
    } },
];

/* ================= вспомогательные ================= */

function prefixOfMask(mask: string): number {
  const n = mask.split(".").reduce((acc, o) => (acc << 8) + (+o & 255), 0) >>> 0;
  if (n === 0) return 0;
  const inv = (~n) >>> 0;
  if (((inv + 1) & inv) !== 0) return -1;
  let c = 0, v = n;
  while (v & 0x80000000) { c++; v = (v << 1) >>> 0; }
  return c;
}

function upsertIfaceCfg(d: IosDev, name: string, patch: any): void {
  d.cfg.interfaces = d.cfg.interfaces || [];
  let ic = d.cfg.interfaces.find((x: any) => x.name === name);
  if (!ic) { ic = { name }; d.cfg.interfaces.push(ic); }
  Object.assign(ic, patch);
  for (const k of Object.keys(ic)) if (ic[k] === undefined) delete ic[k];
}

function setIfaceUp(d: IosDev, name: string, up: boolean): void {
  const ic = (d.cfg.interfaces || []).find((x: any) => x.name === name);
  if (ic) ic.up = up;
  d.setAdminUp(name, up);
}

function fmtClockOf(d: IosDev): string {
  const ms = d.ctx?.now?.() ?? 0;
  const total = Math.floor(ms / 1000);
  const hh = Math.floor(total / 3600) % 24, mm = Math.floor((total % 3600) / 60), ss = total % 60;
  return `*${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.000 UTC`;
}

function execPing(d: IosDev, a: Record<string, string>): string[] {
  const dst = a.dst || a.dst6 || Object.values(a)[0] || "";
  if (dst.includes(":")) {
    // ping по IPv6: hopLimit вместо TTL, тот же ping-станок
    d.pingStart(norm6(dst) ? dst : dst, 5, (s) => {
      const raw = /^[.!U]$/.test(s);
      d.ctx.consoleOut(d.id, s, !raw);
    }, 1000);
    return [];
  }
  d.pingStart(dst, 5, (s) => {
    const raw = /^[.!U]$/.test(s);
    d.ctx.consoleOut(d.id, s, !raw);
  }, 1000);
  return [];
}

function execSave(d: IosDev): string[] {
  d.startupCfg = deepClone(d.cfg);
  return ["Building configuration...", "[OK]"];
}

function execIpRoute(d: IosDev, a: Record<string, string>): string[] {
  const net = a.net, mask = a.mask, nh = a.nexthop;
  const dist = a.dist ? +a.dist : 1;
  d.routes = d.routes || [];
  const prefix = prefixOfMask(mask);
  // дубликат?
  if (d.routes.some((r) => r.type === "S" && r.net === net && r.prefix === prefix && r.nextHop === nh)) return [];
  d.routes.push({ net, prefix, nextHop: nh, ad: dist, metric: 0, type: "S" });
  const routesCfg = d.cfg.routes || [];
  routesCfg.push({ dest: net, mask, nextHop: nh, distance: dist });
  d.cfg.routes = routesCfg;
  return [];
}

function execNoIpRoute(d: IosDev, a: Record<string, string>): string[] {
  const net = a.net, mask = a.mask, nh = a.nexthop;
  const prefix = prefixOfMask(mask);
  const before = (d.routes || []).length;
  d.routes = (d.routes || []).filter((r) => !(r.type === "S" && r.net === net && r.prefix === prefix && r.nextHop === nh));
  if ((d.routes || []).length === before) return ["% No matching route to delete"];
  d.cfg.routes = (d.cfg.routes || []).filter((r: any) => !(r.dest === net && r.mask === mask && r.nextHop === nh));
  return [];
}

/* ================= NAT / ACL / DHCP / traceroute ================= */

function dhcpPool(d: IosDev): any | null {
  return (d.cfg.dhcpPools || []).find((x: any) => x.id === d.cli.poolSel) || null;
}

function ifaceCfg(d: IosDev, name: string): any {
  d.cfg.interfaces = d.cfg.interfaces || [];
  let ic = d.cfg.interfaces.find((x: any) => x.name === name);
  if (!ic) { ic = { name }; d.cfg.interfaces.push(ic); }
  return ic;
}

function execNatStatic(d: IosDev, a: Record<string, string>): string[] {
  const vals = Object.values(a);
  const local = vals[0], global = vals[1];
  d.cfg.natStatic = d.cfg.natStatic || [];
  if (d.cfg.natStatic.some((x: any) => x.local === local)) return ["% трансляция для этого локального адреса уже есть"];
  d.cfg.natStatic.push({ local, global });
  d.syncNatAcl?.();
  return [];
}

function execNoNatStatic(d: IosDev, a: Record<string, string>): string[] {
  const vals = Object.values(a);
  const local = vals[0], global = vals[1];
  const before = (d.cfg.natStatic || []).length;
  d.cfg.natStatic = (d.cfg.natStatic || []).filter((x: any) => !(x.local === local && (!global || x.global === global)));
  if ((d.cfg.natStatic || []).length === before) return ["% No matching translation"];
  d.syncNatAcl?.();
  return [];
}

function execNatOverload(d: IosDev, a: Record<string, string>): string[] {
  const vals = Object.values(a);
  const num = +vals[0];
  const ifCanon = normalizeIfName(vals[1] || "");
  if (!ifCanon) return ["% Invalid interface"];
  d.cfg.natOverload = { acl: num, outsideIf: ifCanon };
  d.syncNatAcl?.();
  return [];
}

function execNoNatOverload(d: IosDev, a: Record<string, string>): string[] {
  const num = +Object.values(a)[0];
  if (!d.cfg.natOverload || d.cfg.natOverload.acl !== num) return ["% No matching NAT configuration"];
  d.cfg.natOverload = undefined;
  delete d.cfg.natOverload;
  d.syncNatAcl?.();
  return [];
}

/** разбор адрес-спецификации ACL: any | host X | X <wildcard> */
function parseAddrSpec(tokens: string[], i: number): { addr: string; wc: string; next: number } | null {
  const t = tokens[i]?.toLowerCase();
  if (t === "any") return { addr: "0.0.0.0", wc: "255.255.255.255", next: i + 1 };
  if (t === "host" && tokens[i + 1] && isValidIp(tokens[i + 1])) return { addr: tokens[i + 1], wc: "0.0.0.0", next: i + 2 };
  if (t && isValidIp(t)) {
    // второй токен — wildcard-маска ACL (например 0.0.0.255), это любой валидный IP
    if (tokens[i + 1] && isValidIp(tokens[i + 1])) return { addr: t, wc: tokens[i + 1], next: i + 2 };
    return { addr: t, wc: "0.0.0.0", next: i + 1 }; // host без ключевого слова
  }
  return null;
}

function execAclLine(d: IosDev, _a: Record<string, string>, raw: string): string[] {
  const tokens = raw.trim().split(/\s+/);
  // tokens: ["access-list"(или сокращение), <num>, <act>, ...спецификации]
  const num = parseInt(tokens[1], 10);
  if (!(num >= 1 && num <= 199)) return ["% ACL number must be 1-199"];
  const act = tokens[2]?.toLowerCase();
  if (act !== "permit" && act !== "deny") return ["% Invalid action: ожидалось permit или deny"];
  const specs = tokens.slice(3);
  const standard = num < 100;
  let proto: "ip" | "icmp" | "tcp" | "udp" = "ip";
  let i = 0;
  if (!standard) {
    const p = specs[0]?.toLowerCase();
    if (p === "ip" || p === "icmp" || p === "tcp" || p === "udp") { proto = p; i = 1; }
    else return ["% Ожидался протокол: ip | icmp | tcp | udp"];
  }
  const src = parseAddrSpec(specs, i);
  if (!src) return ["% Invalid source address specification (any | host A.B.C.D | A.B.C.D <wildcard>)"];
  let dst = { addr: "0.0.0.0", wc: "255.255.255.255", next: src.next };
  let eqPort: number | undefined;
  let ack = false;
  if (!standard) {
    const dspec = parseAddrSpec(specs, src.next);
    if (!dspec) return ["% Invalid destination address specification (any | host A.B.C.D | A.B.C.D <wildcard>)"];
    dst = dspec;
    let j = dspec.next;
    while (j < specs.length) {
      const t = specs[j].toLowerCase();
      if (t === "eq" && specs[j + 1] && /^\d+$/.test(specs[j + 1])) { eqPort = +specs[j + 1]; j += 2; continue; }
      if (t === "ack") { ack = true; j += 1; continue; }
      return [`% Invalid input: "${specs[j]}" — ожидалось eq <порт> или ack`];
    }
  }
  const rule: AclRule = { action: act, proto, src: src.addr, srcWc: src.wc, dst: dst.addr, dstWc: dst.wc, eqPort, ack };
  d.cfg.acls = d.cfg.acls || {};
  d.cfg.acls[String(num)] = d.cfg.acls[String(num)] || [];
  d.cfg.acls[String(num)].push(rule);
  d.syncNatAcl?.();
  return [];
}

function execNoAcl(d: IosDev, a: Record<string, string>): string[] {
  const num = +Object.values(a)[0];
  if (!d.cfg.acls || !d.cfg.acls[String(num)]) return ["% No matching access-list"];
  delete d.cfg.acls[String(num)];
  d.syncNatAcl?.();
  return [];
}

function execTraceroute(d: IosDev, a: Record<string, string>): string[] {
  if (!d.traceStart) return ["% traceroute недоступен на этом устройстве"];
  const traceDst = a.dst || a.dst6 || "";
  if (traceDst.includes(":")) { a.dst = traceDst; }
  d.traceStart(a.dst, (s) => d.ctx.consoleOut(d.id, s, true));
  return [];
}

/* ================= OSPF ================= */

function ospfOf(d: IosDev): OspfProcess | null {
  if (d.ospfAvailable && !d.ospfAvailable()) return null;
  return d.ospf || null;
}

function execRouterOspf(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o) return ["% OSPF недоступен на этом устройстве"];
  const pid = parseInt(Object.values(a)[0], 10);
  if (!(pid >= 1 && pid <= 65535)) return ["% Process ID must be 1-65535"];
  o.setPid(pid);
  d.syncOspfCfg?.();
  d.cli.mode = "ospf";
  return [`% OSPF процесс ${pid} запущен — задайте network-стейтменты`];
}

function execNoRouterOspf(d: IosDev, _a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured"];
  o.stopAll();
  d.syncOspfCfg?.();
  (d as any).recomputeConnected?.();
  return ["% OSPF процесс остановлен, OSPF-маршруты удалены"];
}

function execOspfNetwork(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured — router ospf <pid>"];
  if (!isValidIp(a.ip)) return ["% Invalid input: ожидался IP-адрес"];
  if (!isValidWildcard(a.wc)) return ["% Invalid input: ожидалась wildcard-маска (например 0.0.0.255)"];
  const area = parseInt(a.area, 10);
  if (!(area >= 0)) return ["% Invalid area (целое число ≥ 0)"];
  const prefix = prefixFromWildcard(a.wc);
  const net = networkOf(a.ip, prefix);
  o.addNetwork(net, prefix, area);
  d.syncOspfCfg?.();
  return [];
}

function execNoOspfNetwork(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured"];
  if (!isValidIp(a.ip) || !isValidWildcard(a.wc)) return ["% Invalid input"];
  const prefix = prefixFromWildcard(a.wc);
  if (!o.removeNetwork(networkOf(a.ip, prefix), prefix)) return ["% No matching network statement"];
  d.syncOspfCfg?.();
  (d as any).recomputeConnected?.();
  return [];
}

function execOspfRid(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured — router ospf <pid>"];
  if (!isValidIp(a.ip)) return ["% Invalid Router ID"];
  o.setRouterId(a.ip);
  d.syncOspfCfg?.();
  return ["% Router ID изменён — пересчёт LSDB запущен"];
}

function execOspfPassive(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured — router ospf <pid>"];
  const canon = normalizeIfName(a.sif) || normalizeSviName(a.sif);
  if (!canon) return ["% Invalid interface"];
  o.setPassive(canon, true);
  d.syncOspfCfg?.();
  return [];
}

function execNoOspfPassive(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF process not configured — router ospf <pid>"];
  const canon = normalizeIfName(a.sif) || normalizeSviName(a.sif);
  if (!canon) return ["% Invalid interface"];
  if (!o.setPassive(canon, false)) return ["% Interface not passive"];
  d.syncOspfCfg?.();
  return [];
}

/* ================= VRRP ================= */

function vrrpOf(d: IosDev): VrrpManager | null {
  if (d.type !== "router" && d.type !== "switch-l3") return null;
  return d.vrrp || null;
}

function execVrrpIp(d: IosDev, a: Record<string, string>): string[] {
  const v = vrrpOf(d);
  if (!v) return ["% VRRP недоступен на этом устройстве"];
  const g = parseInt(a.num, 10);
  if (!(g >= 1 && g <= 255)) return ["% Group range is 1-255"];
  if (!isValidIp(a.ip)) return ["% Invalid input: ожидался IP-адрес"];
  const ifSel = d.cli.ifSel!;
  const p = d.ports.get(ifSel);
  if (!p) return ["% Invalid interface"];
  const ip = (p as any).ip, prefix = (p as any).prefix ?? 24;
  if (!ip) return ["% Назначьте интерфейсу IPv4-адрес до настройки VRRP"];
  if (a.ip === ip) return ["% VIP совпадает с физическим адресом интерфейса — выберите другой адрес подсети"];
  if (!inSubnet(a.ip, ip, prefix)) return [`% VIP ${a.ip} не входит в подсеть интерфейса ${ip}/${prefix}`];
  const cur = v.getCfg(ifSel, g);
  v.setGroup({ group: g, iface: ifSel, vip: a.ip, priority: cur?.priority ?? 100, preempt: cur?.preempt ?? true, advSec: cur?.advSec ?? 1 });
  d.syncVrrpCfg?.();
  return [`% VRRP группа ${g} на ${fullIfName(ifSel)}: VIP ${a.ip} — выборы мастера идут`];
}

function execNoVrrpIp(d: IosDev, a: Record<string, string>): string[] {
  const v = vrrpOf(d);
  if (!v) return ["% VRRP недоступен на этом устройстве"];
  const g = parseInt(a.num, 10);
  if (!(g >= 1 && g <= 255)) return ["% Group range is 1-255"];
  if (!v.removeGroup(d.cli.ifSel!, g)) return [`% VRRP group ${g} not configured on ${d.cli.ifSel!}`];
  d.syncVrrpCfg?.();
  return [`% VRRP группа ${g} удалена`];
}

function execVrrpPriority(d: IosDev, a: Record<string, string>): string[] {
  const v = vrrpOf(d);
  if (!v) return ["% VRRP недоступен на этом устройстве"];
  const g = parseInt(a.num, 10);
  const pri = parseInt(a.num2, 10);
  if (!(g >= 1 && g <= 255)) return ["% Group range is 1-255"];
  if (!(pri >= 1 && pri <= 254)) return ["% Priority range is 1-254 (100 — по умолчанию)"];
  const cur = v.getCfg(d.cli.ifSel!, g);
  if (!cur) return [`% VRRP group ${g} not configured — сначала "vrrp ${g} ip <vip>"`];
  v.setGroup({ ...cur, priority: pri });
  d.syncVrrpCfg?.();
  return [`% Приоритет группы ${g} изменён на ${pri} — выборы пересчитаны`];
}

function execVrrpPreempt(d: IosDev, a: Record<string, string>, on: boolean): string[] {
  const v = vrrpOf(d);
  if (!v) return ["% VRRP недоступен на этом устройстве"];
  const g = parseInt(a.num, 10);
  if (!(g >= 1 && g <= 255)) return ["% Group range is 1-255"];
  const cur = v.getCfg(d.cli.ifSel!, g);
  if (!cur) return [`% VRRP group ${g} not configured — сначала "vrrp ${g} ip <vip>"`];
  v.setGroup({ ...cur, preempt: on });
  d.syncVrrpCfg?.();
  return [`% Preemption группы ${g}: ${on ? "enabled" : "disabled"}`];
}

function execShowVrrp(d: IosDev, a: Record<string, string>): string[] {
  const v = vrrpOf(d);
  if (!v) return ["% VRRP недоступен на этом устройстве"];
  const rows = v.rows();
  const selTok = a.sif || a.word || "";
  const sel = selTok && selTok !== "brief" ? normalizeIfName(selTok) || normalizeSviName(selTok) : null;
  if (selTok && selTok !== "brief" && !sel) return ["% Invalid interface"];
  const shown = rows.filter((r) => !sel || r.iface === sel);
  if (!shown.length) return ["% VRRP не настроен (interface → vrrp <group> ip <vip>)"];
  const brief = a.word === "brief" || !!(selTok && selTok === "brief");
  if (brief) {
    const out = ["Interface          Grp Pri  Pre  State     Master addr      VIP"];
    for (const r of shown) {
      out.push(
        `${fullIfName(r.iface).padEnd(18)} ${String(r.group).padEnd(3)} ${String(r.priority).padEnd(4)} ${r.preempt ? "on " : "off"} ${r.state.padEnd(9)} ${(r.masterIp || "?").padEnd(16)} ${r.vip}`,
      );
    }
    return out;
  }
  const out: string[] = [];
  for (const r of shown) {
    out.push(`${fullIfName(r.iface)} - Group ${r.group}`);
    out.push(`  State is ${r.state === "master" ? "Master" : r.state === "backup" ? "Backup" : "Init"}`);
    out.push(`  Virtual IP address is ${r.vip}`);
    out.push(`  Virtual MAC address is ${vrrpVirtualMac(r.group)}`);
    out.push(`  Advertisement interval is ${r.intervalSec} sec`);
    out.push(`  Priority is ${r.priority}${r.priority === 100 ? " (default 100)" : ""}`);
    out.push(`  Preemption ${r.preempt ? "enabled" : "disabled"}`);
    if (r.state === "backup" && r.masterIp) out.push(`  Master Router is ${r.masterIp}, priority is unknown`);
    out.push("");
  }
  return out;
}

function execShowOspf(d: IosDev): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF routing process not configured"];
  const out = [`${d.cfg.hostname}#show ip ospf`];
  out.push(...o.protocolSummary());
  if (!o.active) out.push("(network-стейтменты не настроены — маршрутизация неактивна)");
  return out;
}

function execShowOspfNeighbor(d: IosDev): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF routing process not configured"];
  const out = ["Neighbor ID     Pri   State           Dead Time   Address         Interface"];
  const rows = o.neighborRows();
  for (const n of rows) {
    const dead = `${Math.floor(n.deadInSec / 60)}:${String(n.deadInSec % 60).padStart(2, "0")}`;
    out.push(
      `${n.routerId.padEnd(15)} ${"1".padEnd(5)} ${n.state === "full" ? "FULL/  -" : n.state === "init" ? "INIT/  -" : "2WAY/  -".padEnd(15)} ${dead.padEnd(11)} ${n.ip.padEnd(15)} ${fullIfName(n.iface)}`,
    );
  }
  if (!rows.length) out.push("(соседей нет — проверьте network-стейтменты и линию)");
  return out;
}

function execShowOspfIfaces(d: IosDev, a: Record<string, string>): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF routing process not configured"];
  const rows = o.ifaceRows();
  const selTok = a.word || a.sif || "";
  const sel = selTok && selTok !== "brief" ? normalizeIfName(selTok) || normalizeSviName(selTok) : null;
  if (selTok && selTok !== "brief" && !sel) return ["% Invalid interface"];
  const brief = rows.filter((r) => !sel || r.name === sel);
  if (!brief.length) return ["% OSPF не включён ни на одном интерфейсе"];
  const out = ["Interface      PID   Area   IP Address/Mask        Cost  State    Nbrs"];
  for (const r of brief) {
    out.push(
      `${fullIfName(r.name).padEnd(14)} ${String(o.pid).padEnd(5)} ${String(r.area).padEnd(6)} ${`${r.net}/${r.prefix}`.padEnd(22)} ${String(r.cost).padEnd(5)} ${r.state.padEnd(8)} ${r.neighbors}`,
    );
  }
  return out;
}

function execShowOspfDb(d: IosDev): string[] {
  const o = ospfOf(d);
  if (!o || !o.started) return ["% OSPF routing process not configured"];
  const out = [`            OSPF Router with ID (${o.routerId || "—"}) (Process ID ${o.pid})`];
  out.push("");
  out.push("                Router Link States (Area 0)");
  out.push("Link ID         ADV Router      Age  Seq#        CkSum  Links");
  for (const r of o.databaseRows()) {
    out.push(`${r.adv.padEnd(15)} ${r.adv.padEnd(15)} ${"—".padStart(4)} ${"0x8000" + r.seq.toString().padStart(2, "0").padEnd(11)} ${"—".padStart(6)} ${r.links}`);
  }
  out.push("");
  out.push("Связи каждого Router-LSA:");
  for (const r of o.databaseRows()) out.push(`  ${r.adv}: ${r.linksText}`);
  if (!o.databaseRows().length) out.push("(база пуста)");
  return out;
}

function execShowIpProtocols(d: IosDev): string[] {
  const out = ["Routing Protocol Flags: B - BGP, D - EIGRP, O - OSPF"];  
  const o = ospfOf(d);
  if (o?.active) out.push(...o.protocolSummary());
  const statics = (d.routes || []).filter((r: any) => r.type === "S").length;
  out.push(`Static Routing: ${statics} маршрут(ов), distance 1`);
  out.push(`Connected: ${d.portList().filter((p) => (p as any).ip && p.adminUp).length} интерфейс(ов), distance 0`);
  return out;
}

function aclRuleStr(num: number, r: AclRule): string {
  const spec = (addr: string, wc: string) => wc === "255.255.255.255" ? "any" : wc === "0.0.0.0" ? `host ${addr}` : `${addr} ${wc}`;
  const extended = num >= 100;
  const proto = r.proto !== "ip" || extended ? r.proto + " " : "";
  const dstPart = extended || r.proto !== "ip" ? ` ${spec(r.dst, r.dstWc)}` : "";
  const portPart = r.eqPort != null ? ` eq ${r.eqPort}` : "";
  const ackPart = r.ack ? " ack" : "";
  return ` access-list ${num} ${r.action} ${proto}${spec(r.src, r.srcWc)}${dstPart}${portPart}${ackPart}`;
}

function execShowAcls(d: IosDev): string[] {
  const out: string[] = [];
  const acls = d.cfg.acls || {};
  const nums = Object.keys(acls).map(Number).sort((x, y) => x - y);
  if (!nums.length) return ["(списки ACL не настроены)"];
  for (const num of nums) {
    out.push(`Extended IP access list ${num}`);
    for (const r of acls[String(num)]) out.push(aclRuleStr(num, r));
    // применён ли
    const applied: string[] = [];
    for (const ic of d.cfg.interfaces || []) {
      if (ic.aclIn === num) applied.push(`${fullIfName(ic.name)} in`);
      if (ic.aclOut === num) applied.push(`${fullIfName(ic.name)} out`);
    }
    if (applied.length) out.push(`  применён: ${applied.join(", ")}`);
  }
  return out;
}

function execShowNat(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Pro  Inside global      Inside local       Outside local      Outside global");
  const table = d.natTable || new Map();
  const entries = [...table.values()].sort((x, y) => x.insideIp.localeCompare(y.insideIp, undefined, { numeric: true }));
  if (!entries.length) {
    out.push("(трансляций нет — трафик inside→outside создаст записи автоматически)");
    return out;
  }
  for (const e of entries) {
    const pro = e.proto === "icmp" ? "icmp" : e.proto;
    out.push(`${pro.padEnd(4)} ${`${e.outsideIp}:${e.outsidePort}`.padEnd(18)} ${`${e.insideIp}:${e.insidePort}`.padEnd(18)} ${`${e.dstIp}:${e.dstPort}`.padEnd(18)} ${`${e.dstIp}:${e.dstPort}`}`);
  }
  return out;
}

function execShowNatStat(d: IosDev): string[] {
  const out: string[] = [];
  const insideIf = (d.cfg.interfaces || []).filter((ic: any) => ic.nat === "inside").map((ic: any) => fullIfName(ic.name));
  const outsideIf = (d.cfg.interfaces || []).filter((ic: any) => ic.nat === "outside").map((ic: any) => fullIfName(ic.name));
  out.push(`${d.cfg.hostname}#show ip nat statistics`);
  out.push(`Total active translations: ${(d.natTable || new Map()).size} (0 static, ${(d.natTable || new Map()).size} dynamic)`);
  out.push(`Outside interfaces: ${outsideIf.length ? outsideIf.join(", ") : "—"}`);
  out.push(`Inside interfaces: ${insideIf.length ? insideIf.join(", ") : "—"}`);
  const st = d.cfg.natStatic || [];
  out.push(`Static translations: ${st.length ? st.map((s: any) => `${s.local}→${s.global}`).join(", ") : "—"}`);
  const ov = d.cfg.natOverload;
  out.push(`PAT (overload): ${ov ? `ACL ${ov.acl} → ${fullIfName(ov.outsideIf)}` : "—"}`);
  out.push(`Hits: ${0}  Misses: ${0}`);
  return out;
}

function execShowDhcpBinding(d: IosDev): string[] {
  const out: string[] = [];
  out.push("IP address       Client MAC          Lease expiration     Type");
  const now = d.ctx.now();
  const leases = [...(d.dhcpLeases || new Map()).values()].filter((l) => l.expires > now);
  if (!leases.length) {
    out.push("(аренд нет — клиенты получат адреса при ip address dhcp / dhclient)");
    return out;
  }
  for (const l of leases) {
    out.push(`${l.ip.padEnd(16)} ${l.mac.padEnd(19)} ${Math.round((l.expires - now) / 60000) + " мин".padEnd(8)}      automatic`);
  }
  return out;
}

function execShowDhcpPool(d: IosDev): string[] {
  const out: string[] = [];
  const pools = d.cfg.dhcpPools || [];
  if (!pools.length) return ["(пулы DHCP не настроены: ip dhcp pool <имя>)"];
  for (const p of pools) {
    out.push(`Pool ${p.id} :`);
    out.push(`  network        ${p.network || "—"} ${p.mask || ""}`);
    out.push(`  default-router ${p.defaultRouter || "—"}`);
    out.push(`  dns-server     ${p.dnsServer || "—"}`);
    out.push(`  range          ${p.start || "(по умолчанию +100)"} — ${p.end || "(до +254)"}`);
    out.push(`  lease          ${p.leaseMin ?? 60} мин`);
    const active = [...(d.dhcpLeases || new Map()).values()].filter((l) => l.expires > d.ctx.now()).length;
    out.push(`  активных аренд: ${active}`);
    out.push("");
  }
  return out;
}

/* ================= вывод show ================= */

function ospf3Of(d: IosDev): Ospf3Process | null {
  const o = (d as any).ospf3 as Ospf3Process | undefined;
  return o && typeof o.setPid === "function" ? o : null;
}

/* ================= IPv6 / OSPFv3 ================= */

function execIpv6Routing(d: IosDev): string[] {
  if (d.type !== "router") return ["% ipv6 unicast-routing доступен на роутерах"];
  if (d.cfg.ip6Routing) return ["% IPv6 routing уже включена"];
  d.cfg.ip6Routing = true;
  (d as any).ospf3?.syncNow?.();
  return ["% IPv6 unicast routing включена — роутер пересылает IPv6-трафик"];
}

function execNoIpv6Routing(d: IosDev): string[] {
  if (!d.cfg.ip6Routing) return ["% IPv6 routing не включена"];
  d.cfg.ip6Routing = false;
  return ["% IPv6 unicast routing выключена — транзитные пакеты отбрасываются"];
}

function execRouterOspf3(d: IosDev, a: Record<string, string>): string[] {
  const o = ospf3Of(d);
  if (!o) return ["% OSPFv3 недоступен на этом устройстве"];
  const pid = parseInt(Object.values(a)[0], 10);
  if (!(pid >= 1 && pid <= 65535)) return ["% Process ID must be 1-65535"];
  o.setPid(pid);
  d.syncOspf3Cfg?.();
  d.cli.mode = "ospf3";
  return [
    `% OSPFv3 процесс ${pid} запущен`,
    "% Задайте router-id (<ip>) и включите протокол на интерфейсах: ipv6 ospf " + pid + " area <n>",
  ];
}

function execNoRouterOspf3(d: IosDev, _a: Record<string, string>): string[] {
  const o = ospf3Of(d);
  if (!o || !o.started) return ["% OSPFv3 process not configured"];
  o.stopAll();
  // снять ipv6 ospf с интерфейсов конфига
  for (const ic of d.cfg.interfaces || []) delete ic.ospf6;
  for (const p of d.ports.values()) (p as any).ospf6 = undefined;
  d.syncOspf3Cfg?.();
  d.recomputeConnected6?.();
  return ["% OSPFv3 процесс остановлен, IPv6-маршруты O удалены"];
}

function execOspf3Rid(d: IosDev, a: Record<string, string>): string[] {
  const o = ospf3Of(d);
  if (!o || !o.started) return ["% OSPFv3 process not configured — ipv6 router ospf <pid>"];
  if (!isValidIp(a.ip)) return ["% Invalid Router ID (ожидается 32-битный адрес A.B.C.D)"];
  o.setRouterId(a.ip);
  d.syncOspf3Cfg?.();
  return ["% Router ID изменён — пересчёт LSDB OSPFv3 запущен"];
}

function execIpv6Address(d: IosDev, a: Record<string, string>): string[] {
  const p = d.ports.get(d.cli.ifSel!);
  if (!p) return ["% Interface not selected"];
  const s = splitIp6(a.addr6);
  if (!s) return ["% Invalid IPv6 address"];
  if (d.type === "switch-l3" && !d.cli.ifSel!.startsWith("Vl")) return ["% IPv6 address не назначается на switchport — используйте interface vlan <n>"];
  const prefix = s.prefix === 128 ? 128 : Math.min(128, Math.max(1, s.prefix || 64));
  (p as any).ip6 = s.addr;
  (p as any).prefix6 = prefix;
  upsertIfaceCfg(d, p.name, { ip6: s.addr, prefix6: prefix });
  d.recomputeConnected6?.();
  (d as any).ospf3?.syncNow?.();
  return [];
}

function execNoIpv6Address(d: IosDev): string[] {
  const p = d.ports.get(d.cli.ifSel!);
  if (!p) return ["% Interface not selected"];
  (p as any).ip6 = undefined;
  (p as any).prefix6 = undefined;
  (p as any).ospf6 = undefined;
  upsertIfaceCfg(d, p.name, { ip6: undefined, prefix6: undefined, ospf6: undefined });
  d.recomputeConnected6?.();
  (d as any).ospf3?.syncNow?.();
  return [];
}

function execIpv6OspfArea(d: IosDev, a: Record<string, string>): string[] {
  const o = ospf3Of(d);
  if (!o || !o.started) return ["% OSPFv3 process not configured — ipv6 router ospf <pid>"];
  const p = d.ports.get(d.cli.ifSel!);
  if (!p) return ["% Interface not selected"];
  const pid = parseInt(Object.values(a)[0], 10);
  const area = parseInt(a.area, 10);
  if (!(area >= 0)) return ["% Invalid area (целое число ≥ 0)"];
  if (!(p as any).ip6) return ["% Назначьте сначала IPv6-адрес: ipv6 address <X::Y/64>"];
  if (pid !== (o.pid)) return [`% Процесс OSPFv3 ${pid} не запущен — ipv6 router ospf ${pid}`];
  (p as any).ospf6 = { pid, area };
  upsertIfaceCfg(d, p.name, { ospf6: { pid, area } });
  o.syncNow();
  return [];
}

function execNoIpv6Ospf(d: IosDev): string[] {
  const p = d.ports.get(d.cli.ifSel!);
  if (!p) return ["% Interface not selected"];
  delete (p as any).ospf6;
  upsertIfaceCfg(d, p.name, { ospf6: undefined });
  (d as any).ospf3?.syncNow?.();
  return [];
}

function execShowIpv6IntBrief(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Interface              IPv6-address                          Status");
  for (const p of d.ports.values()) {
    const ip6 = (p as any).ip6 as string | undefined;
    const status = !p.adminUp ? "administratively down" : p.operUp ? "up" : "down";
    if (!ip6) {
      if (!(d.type === "router")) continue;
      out.push(`${fullIfName(p.name).padEnd(22)} unassigned                              ${status}`);
      continue;
    }
    const ll = (d as any).linkLocalOfPort?.(p) || "";
    out.push(`${fullIfName(p.name).padEnd(22)} ${ip6.padEnd(38)}${status}`);
    if (ll) out.push(`${" ".repeat(22)} ${ll.padEnd(38)}`);
  }
  return out;
}

function execShowIpv6Route(d: IosDev, a: Record<string, string>): string[] {
  const routes6 = (d as any).routes6 || [];
  const onlyOspf = Object.values(a).some((v) => v === "ospf");
  const out: string[] = [];
  out.push("Codes: L - local, C - connected, O - OSPFv3");
  out.push("");
  const sorted = [...routes6].sort((x, y) => y.prefix6 - x.prefix6 || x.net6.localeCompare(y.net6));
  let shown = 0;
  for (const r of sorted) {
    if (onlyOspf && r.type !== "O") continue;
    if (r.type === "O") out.push(`O   ${r.net6}/${r.prefix6} [${r.ad}/${r.metric}] via ${r.nextHop6}, ${fullIfName(r.iface!)}`);
    else if (r.type === "C") out.push(`C   ${r.net6}/${r.prefix6} is directly connected, ${fullIfName(r.iface!)}`);
    else if (r.type === "L") out.push(`L   ${r.net6}/128 is directly connected, ${fullIfName(r.iface!)}`);
    shown++;
  }
  if (!shown) out.push(onlyOspf ? "(OSPFv3-маршрутов нет)" : "(таблица IPv6 пуста)");
  return out;
}

function execShowOspf3(d: IosDev): string[] {
  const o = ospf3Of(d);
  out: {
    if (!o) return ["% OSPFv3 недоступен на этом устройстве"];
    if (!o.started) return ["% OSPFv3 process not configured"];
    break out;
  }
  return [`${d.cfg.hostname}#show ipv6 ospf`, ...o.protocolSummary()];
}

function execShowOspf3Neighbor(d: IosDev): string[] {
  const o = ospf3Of(d);
  if (!o) return ["% OSPFv3 недоступен на этом устройстве"];
  const out = [`${d.cfg.hostname}#show ipv6 ospf neighbor`, ""];
  out.push("Neighbor ID     Pri   Dead-Time   State    Interface           Nbr IPv6");
  const rows = o.neighborRows();
  if (!rows.length) out.push("(соседей нет — проверьте ipv6 ospf на интерфейсах и router-id)");
  for (const r of rows) {
    out.push(`${r.routerId.padEnd(16)}1   ${String(r.deadInSec).padStart(6)} sec   ${r.state.toUpperCase().padEnd(8)} ${fullIfName(r.iface).padEnd(18)} ${r.ip6}`);
  }
  return out;
}

function execShowOspf3Ifaces(d: IosDev): string[] {
  const o = ospf3Of(d);
  if (!o) return ["% OSPFv3 недоступен на этом устройстве"];
  const out = [`${d.cfg.hostname}#show ipv6 ospf interface brief`, ""];
  out.push("Interface    Area     Cost   Nbrs  State    Address");
  for (const r of o.ifaceRows()) {
    out.push(`${fullIfName(r.name).padEnd(13)}${String(r.area).padEnd(9)}${String(r.cost).padEnd(7)}${String(r.neighbors).padEnd(6)}${r.state.padEnd(9)}${r.ip6}`);
  }
  if (!o.ifaceRows().length) out.push("(интерфейсов с ipv6 ospf нет)");
  return out;
}

function execShowOspf3Db(d: IosDev): string[] {
  const o = ospf3Of(d);
  if (!o) return ["% OSPFv3 недоступен на этом устройстве"];
  const out = [`${d.cfg.hostname}#show ipv6 ospf database`, ""];
  const rows = o.databaseRows();
  if (!rows.length) out.push("(база пуста)");
  for (const r of rows) out.push(`  Router-LSA adv ${r.adv} seq 0x${r.seq.toString(16)} links ${r.links}  ${r.linksText}`);
  return out;
}

function execShowIpv6Protocols(d: IosDev): string[] {
  const o = ospf3Of(d);
  const out = [`${d.cfg.hostname}#show ipv6 protocols`];
  if (!o?.started) {
    out.push('% Routing Protocol is "ospfv3" — не настроен');
    return out;
  }
  out.push(...o.protocolSummary());
  return out;
}

function execShowIpv6Neighbors(d: IosDev): string[] {
  const nd = (d as any).nd as Map<string, { mac: string; port: string; expires: number }> | undefined;
  const out = [`${d.cfg.hostname}#show ipv6 neighbors`];
  if (!nd || nd.size === 0) {
    out.push("(NDP-кэш пуст — соседи ещё не разрешались)");
    return out;
  }
  const now = (d as any).ctx.now() as number;
  out.push("Address                                     Link-layer     Interface  Age      State");
  for (const [addr, e] of [...nd.entries()].sort((x, y) => x[0].localeCompare(y[0]))) {
    const age = Math.max(0, Math.round((240_000 - (e.expires - now)) / 1000));
    const state = e.expires > now ? "REACHABLE" : "STALE";
    out.push(`${fmt6(addr).padEnd(44)}${e.mac.padEnd(15)}${fullIfName(e.port).padEnd(11)}${String(age).padEnd(9)}${state}`);
  }
  return out;
}

function execShowRun(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Building configuration...");
  out.push("");
  out.push("Current configuration : 712 bytes");
  out.push("!");
  out.push("version 15.2");
  out.push("service timestamps log datetime msec");
  out.push("!");
  out.push(`hostname ${d.cfg.hostname}`);
  out.push("!");
  const isSwitch = d.type === "switch-l2" || d.type === "switch-l3";
  if (isSwitch) {
    for (const v of (d.cfg.vlans || []).filter((x: any) => x.id !== 1).sort((x: any, y: any) => x.id - y.id)) {
      out.push(`vlan ${v.id}`);
      out.push(` name ${v.name}`);
      out.push("!");
    }
    if (d.type === "switch-l3" && d.cfg.ipRouting) {
      out.push("ip routing");
      out.push("!");
    }
  }
  if (d.cfg.ip6Routing) {
    out.push("ipv6 unicast-routing");
    out.push("!");
  }
  const named = [...d.ports.values()].filter((p) => {
    if (d.type === "router") return (p as any).ip || (p as any).ip6 || (p as any).ospf6 || !p.adminUp || p.description;
    if (p.name.startsWith("Vl")) return true;
    return p.mode === "trunk" || (p.vlan || 1) !== 1 || p.stpPortfast || !p.adminUp || p.description;
  });
  for (const p of named) {
    out.push(`interface ${fullIfName(p.name)}`);
    if (p.description) out.push(` description ${p.description}`);
    if (d.type === "router" || p.name.startsWith("Vl")) {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (ip) out.push(` ip address ${ip} ${maskOfPrefix(pref)}`);
      const ip6 = (p as any).ip6, pref6 = (p as any).prefix6;
      if (ip6) out.push(` ipv6 address ${ip6}/${pref6 ?? 64}`);
      const o6 = (p as any).ospf6;
      if (ip6 && o6) out.push(` ipv6 ospf ${o6.pid} area ${o6.area}`);
      // VRRP-группы на интерфейсе
      for (const g of (d.cfg.vrrp || []).filter((x: any) => x.iface === p.name)) {
        out.push(` vrrp ${g.group} ip ${g.vip}`);
        if (g.priority !== 100) out.push(` vrrp ${g.group} priority ${g.priority}`);
        if (!g.preempt) out.push(` no vrrp ${g.group} preempt`);
      }
      if (!p.adminUp) out.push(" shutdown");
    } else {
      if (p.mode === "trunk") {
        out.push(" switchport mode trunk");
        if (p.trunkAllowed instanceof Set) out.push(` switchport trunk allowed vlan ${[...(p.trunkAllowed as Set<number>)].sort((x, y) => x - y).join(",")}`);
      } else {
        out.push(" switchport mode access");
        out.push(` switchport access vlan ${p.vlan ?? 1}`);
      }
      if (p.stpPortfast) out.push(" spanning-tree portfast");
      if (!p.adminUp) out.push(" shutdown");
    }
    out.push("!");
  }
  if (d.type === "router") {
    for (const p of [...d.ports.values()]) {
      const ic = (d.cfg.interfaces || []).find((x: any) => x.name === p.name);
      if (ic?.nat) {
        out.push(`interface ${fullIfName(p.name)}`);
        out.push(` ip nat ${ic.nat}`);
        out.push("!");
      }
    }
    for (const r of d.routes || []) {
      if (r.type !== "S") continue;
      out.push(`ip route ${r.net} ${maskOfPrefix(r.prefix)} ${r.nextHop}`);
    }
    for (const [num, rules] of Object.entries(d.cfg.acls || {})) {
      for (const r of rules as AclRule[]) out.push(aclRuleStr(+num, r).trim());
      for (const ic of d.cfg.interfaces || []) {
        if (ic.aclIn === +num) out.push(`interface ${fullIfName(ic.name)}\n ip access-group ${num} in`);
        if (ic.aclOut === +num) out.push(`interface ${fullIfName(ic.name)}\n ip access-group ${num} out`);
      }
    }
    const st = d.cfg.natStatic || [];
    for (const s of st) out.push(`ip nat inside source static ${s.local} ${s.global}`);
    const ov = d.cfg.natOverload;
    if (ov) out.push(`ip nat inside source list ${ov.acl} interface ${fullIfName(ov.outsideIf)} overload`);
    for (const pool of d.cfg.dhcpPools || []) {
      out.push(`ip dhcp pool ${pool.id}`);
      if (pool.network) out.push(` network ${pool.network} ${pool.mask}`);
      if (pool.defaultRouter) out.push(` default-router ${pool.defaultRouter}`);
      if (pool.dnsServer) out.push(` dns-server ${pool.dnsServer}`);
      if (pool.start && pool.end) out.push(` range ${pool.start} ${pool.end}`);
      if (pool.leaseMin) out.push(` lease ${pool.leaseMin}`);
      out.push("!");
    }
    out.push("!");
  }
  // OSPFv3 (роутер): процесс + router-id
  const o3 = (d as any).ospf3;
  if (o3?.started) {
    out.push(`ipv6 router ospf ${o3.pid}`);
    if (o3.routerId) out.push(` router-id ${o3.routerId}`);
    out.push("!");
  }
  // OSPF (роутер и switch-l3)
  const o = d.ospf;
  if (o?.active) {
    out.push(`router ospf ${o.pid}`);
    if (o.routerId) out.push(` router-id ${o.routerId}`);
    for (const n of [...o.networks].sort((x, y) => ip2n(x.net) - ip2n(y.net) || x.area - y.area)) {
      out.push(` network ${n.net} ${wildcardOfPrefix(n.wildcardPrefix)} area ${n.area}`);
    }
    for (const p of [...o.passive].sort()) out.push(` passive-interface ${fullIfName(p)}`);
    out.push("!");
  }
  out.push("end");
  out.push("");
  return out;
}

function execShowStartup(d: IosDev): string[] {
  const s = d.startupCfg;
  if (!s || !s.hostname || (!s.interfaces?.length && !s.routes?.length && !(s.vlans?.length))) {
    return ["startup-config is not present"];
  }
  const keepCfg = d.cfg;
  d.cfg = s;
  const lines = execShowRun(d);
  d.cfg = keepCfg;
  return lines;
}

function execShowRoute(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Codes: L - local, C - connected, S - static, M - mobile, B - BGP");
  out.push("       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area");
  const def = (d.routes || []).find((r) => r.net === "0.0.0.0" && r.prefix === 0);
  out.push(def ? `Gateway of last resort is ${def.nextHop} to network 0.0.0.0` : "Gateway of last resort is not set");
  out.push("");
  const sorted = [...(d.routes || [])].sort((x, y) => y.prefix - x.prefix || x.net.localeCompare(y.net));
  for (const r of sorted.filter((x) => x.type === "S")) out.push(`S    ${r.net}/${r.prefix} [${r.ad}/0] via ${r.nextHop}`);
  for (const r of sorted.filter((x) => x.type === "O")) out.push(`O    ${r.net}/${r.prefix} [${r.ad}/${r.metric}] via ${r.nextHop}, ${fullIfName(r.iface!)}`);
  for (const r of sorted.filter((x) => x.type === "C")) out.push(`C    ${r.net}/${r.prefix} is directly connected, ${fullIfName(r.iface!)}`);
  for (const r of sorted.filter((x) => x.type === "L")) out.push(`L    ${r.net}/32 is directly connected, ${fullIfName(r.iface!)}`);
  if (!sorted.length) out.push("(таблица маршрутизации пуста)");
  return out;
}

function execShowIpIntBrief(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Interface                  IP-Address      OK? Method Status                Protocol");
  for (const p of d.ports.values()) {
    const ip = (p as any).ip || "unassigned";
    const status = !p.adminUp ? "administratively down" : p.operUp ? (d.type === "switch-l2" ? "connected" : "up") : "down";
    const proto = p.operUp ? "up" : "down";
    out.push(`${fullIfName(p.name).padEnd(26)} ${String(ip).padEnd(15)} YES ${ip === "unassigned" ? "unset" : "manual"} ${status.padEnd(21)} ${proto}`);
  }
  return out;
}

function execShowInterfaces(d: IosDev, a: Record<string, string>): string[] {
  const out: string[] = [];
  const selTok = a.sif || a["if"] || "";
  const sel = selTok ? normalizeIfName(selTok) : null;
  if (selTok && !sel) return ["% Invalid input detected at \'^\' marker."];
  for (const p of d.ports.values()) {
    if (sel && p.name !== sel) continue;
    const status = !p.adminUp ? "administratively down" : p.operUp ? "up" : "down";
    const proto = p.operUp ? "up" : "down";
    out.push(`${fullIfName(p.name)} is ${status}, line protocol is ${proto}`);
    out.push(`  Hardware is CN Gigabit Ethernet, address is ${(p.mac || "").toLowerCase()}`);
    const ip = (p as any).ip, pref = (p as any).prefix;
    if (ip) out.push(`  Internet address is ${ip}/${pref}`);
    out.push(`  MTU 1500 bytes, BW 1000000 Kbit/sec, DLY 10 usec`);
    out.push(`  ${p.counters.rx} packets input, ${p.counters.tx} packets output, ${p.counters.drops || 0} drops`);
    if (p.description) out.push(`  Description: ${p.description}`);
    out.push("");
  }
  return out;
}

function execShowIfStatus(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Port      Name    Status       Vlan   Duplex Speed Connector    Type");
  out.push("--------- ------- ------------ ------ ------ ----- ------------ --------------");
  for (const p of d.ports.values()) {
    if (p.name.startsWith("Vl")) continue;
    const info = d.ctx.linkInfoOf?.(d.id, p.name);
    const status = !p.adminUp ? "disabled" : p.linkId ? (p.operUp ? "connected" : "notconnect") : "notconnect";
    const vlan = p.mode === "trunk" ? "trunk" : String(p.vlan ?? 1);
    const speed = p.linkId && info?.speedMbps ? (info.speedMbps >= 1000 ? `${info.speedMbps / 1000}G` : `${info.speedMbps / 1000 < 1 ? info.speedMbps : info.speedMbps / 1000 === 1 ? "1G" : info.speedMbps}`) : "auto";
    const conn = p.connector === "sfp" ? "SFP+" : p.connector === "console" ? "RJ45(cons)" : "RJ45";
    const cableType = info ? (info.cableId?.startsWith("smf") ? "SMF LR" : info.cableId?.startsWith("mmf") ? "MMF SR" : info.cableId?.startsWith("dac") ? "DAC" : info.cableId?.startsWith("aoc") ? "AOC" : info.cableId === "console" ? "rollover" : info.cableId?.replace("utp-", "cat") || "—") : "—";
    out.push(
      `${p.name.padEnd(9)} ${(p.description || "").padEnd(7).slice(0, 7)} ${status.padEnd(12)} ${vlan.padEnd(6)} ${p.operUp ? "full" : "—".padEnd(6)} ${(speed || "auto").padEnd(5)} ${conn.padEnd(12)} ${cableType}`,
    );
  }
  return out;
}

function execShowCdp(d: IosDev, _a: Record<string, string>, raw: string): string[] {
  const detail = /\bdetail\b/.test(raw);
  const out: string[] = [];
  const rows: { local: string; peer: string; peerPort: string; cable: string }[] = [];
  for (const p of d.ports.values()) {
    if (!p.peer || p.name.startsWith("Vl")) continue;
    const info = d.ctx.linkInfoOf?.(d.id, p.name);
    if (!info?.peer) continue;
    rows.push({
      local: p.name,
      peer: info.peer,
      peerPort: info.peerPort || "?",
      cable: info.cableName,
    });
  }
  if (detail) {
    if (!rows.length) out.push("(соседей CDP нет — нет подключённых кабелей)");
    for (const r of rows) {
      out.push(`Device ID:        ${r.peer}`);
      out.push(`Platform: SA Labs Device, Capabilities: Router Switch IGMP`);
      out.push(`Port ID (outgoing port): ${r.peerPort}`);
      out.push(`Local Interface: ${fullIfName(r.local)}, Link: ${r.cable}`);
      out.push("Version: SA Labs IOS 15.x");
      out.push("Advertisement ver: 2");
      out.push("");
    }
    return out;
  }
  out.push("Device ID        Local Intrfce     Holdtme    Capability  Platform         Port ID");
  if (!rows.length) out.push("(соседей CDP нет — нет подключённых кабелей)");
  for (const r of rows) {
    out.push(`${r.peer.padEnd(16)} ${fullIfName(r.local).padEnd(17)} ${String(150).padEnd(10)} ${"R S".padEnd(11)} ${"SA Labs".padEnd(16)} ${fullIfName(r.peerPort)}`);
  }
  return out;
}

/** show lldp neighbors — живая таблица соседей, собранная протоколом 802.1AB */
function execShowLldp(d: IosDev): string[] {
  const out: string[] = [];
  const now = d.ctx.now();
  const nbMap = (d as unknown as { lldpNb?: Map<string, { sysName: string; portId: string; sysDesc: string; at: number; expires: number }> }).lldpNb;
  const rows: { local: string; sysName: string; portId: string; ttl: number; desc: string }[] = [];
  for (const [local, nb] of nbMap?.entries() || []) {
    if (nb.expires <= now) continue;
    rows.push({ local, sysName: nb.sysName, portId: nb.portId, ttl: Math.round((nb.expires - now) / 1000), desc: nb.sysDesc });
  }
  rows.sort((a, b) => a.local.localeCompare(b.local, undefined, { numeric: true }));
  out.push("Device ID        Local Intf           Hold-time  Capability     Port ID");
  out.push("---------------- -------------------- ---------- -------------- --------------------");
  if (!rows.length) {
    out.push("Total entries displayed: 0");
    out.push("(таблица пуста: LLDP-соседи появляются через ~30 с после подъёма линков,");
    out.push(" или устройство на том конце не говорит LLDP — проверьте 'show cdp neighbors')");
    return out;
  }
  for (const r of rows) {
    const cap = /router|firewall|cloud/.test(r.desc) ? "R" : /switch|proxmox|ap/.test(r.desc) ? "B R" : "H";
    out.push(`${r.sysName.padEnd(16)} ${r.local.padEnd(20)} ${String(r.ttl).padEnd(10)} ${cap.padEnd(14)} ${r.portId}`);
  }
  out.push(`Total entries displayed: ${rows.length}`);
  return out;
}

function execShowArp(d: IosDev): string[] {
  const out: string[] = [];
  out.push("Protocol  Address          Age (min)  Hardware Addr   Type   Interface");
  const now = d.ctx.now();
  for (const [ip, e] of [...d.arp.entries()].sort((x, y) => x[0].localeCompare(y[0], undefined, { numeric: true }))) {
    const age = Math.max(0, Math.floor((e.expires - now) / 60000));
    out.push(`Internet  ${ip.padEnd(16)} ${String(age).padEnd(10)} ${e.mac.padEnd(15)} ARPA   ${fullIfName(e.port)}`);
  }
  if (!d.arp.size) out.push("(таблица ARP пуста — выполните ping, чтобы заполнить её)");
  return out;
}

function execShowMac(d: IosDev): string[] {
  const out: string[] = [];
  out.push("          Mac Address Table");
  out.push("-------------------------------------------");
  out.push("Vlan    Mac Address       Type        Ports");
  out.push("----    -----------       --------    -----");
  let total = 0;
  for (const [key, e] of [...(d.macTable?.entries() || [])].sort((x, y) => x[0].localeCompare(y[0]))) {
    const [vlan, mac] = key.split(":");
    out.push(` ${String(vlan).padStart(3)}    ${mac.padEnd(17)} DYNAMIC     ${e.port}`);
    total++;
  }
  out.push(`Total Mac Addresses for this criterion: ${total}`);
  return out;
}

function execShowVlan(d: IosDev): string[] {
  const out: string[] = [];
  out.push("VLAN Name                             Status    Ports");
  out.push("---- -------------------------------- --------- -------------------------------");
  const vlans = [...(d.cfg.vlans || [])].sort((x: any, y: any) => x.id - y.id);
  for (const v of vlans) {
    const ports = [...d.ports.values()].filter((p) => p.mode === "access" && p.vlan === v.id).map((p) => p.name);
    out.push(`${String(v.id).padStart(4)} ${v.name.padEnd(34)} active    ${ports.join(", ")}`);
  }
  return out;
}

function execShowStp(d: IosDev): string[] {
  const out: string[] = [];
  out.push("VLAN0001");
  out.push("  Spanning tree enabled protocol ieee");
  out.push("  Root ID    Priority    32768");
  out.push("");
  out.push("  Interface        Role Sts Cost      Prio.Nbr Type");
  out.push("  ---------------- ---- --- --------- -------- --------------------------------");
  for (const p of d.ports.values()) {
    const role = { root: "Root", designated: "Desg", alternate: "Altn", disabled: "Dis" }[p.stpRole || "disabled"]!;
    const sts = { forwarding: "FWD", learning: "LRN", listening: "LIS", blocking: "BLK", disabled: "DOWN" }[p.stpState || "disabled"]!;
    const type = p.stpPortfast ? "Edge" : "P2p";
    out.push(`  ${fullIfName(p.name).padEnd(16)} ${role.padEnd(4)} ${sts.padEnd(3)} ${String(4).padEnd(9)} 128.${String(+p.name.split("/")[1]).padStart(2, "0")}   ${type}`);
  }
  return out;
}

function execShowTrunk(d: IosDev): string[] {
  const out: string[] = [];
  const trunks = [...d.ports.values()].filter((p) => p.mode === "trunk" && !p.name.startsWith("Vl"));
  if (!trunks.length) return ["(нет транковых портов — switchport mode trunk настраивается в conf-if)"];
  out.push("Port        Mode             Encapsulation  Status        Native vlan");
  out.push("----------  ---------------  -------------  ------------  -----------");
  for (const p of trunks) {
    const status = p.adminUp && p.operUp ? "trunking" : p.adminUp ? "down" : "disabled";
    out.push(`${p.name.padEnd(12)}${"trunk".padEnd(17)}${"802.1q".padEnd(15)}${status.padEnd(14)}1`);
  }
  out.push("");
  out.push("Port        Vlans allowed on trunk");
  out.push("----------  ---------------------------------------------------------------------");
  for (const p of trunks) {
    const ta = (p as any).trunkAllowed as string | number[] | undefined;
    const allowed = ta === "all" || !ta || (Array.isArray(ta) && ta.length === 0)
      ? "1-4094"
      : Array.isArray(ta) ? ta.join(",") : String(ta);
    out.push(`${p.name.padEnd(12)}${allowed}`);
  }
  out.push("");
  out.push("Port        Vlans in spanning tree forwarding state and not pruned");
  out.push("----------  ---------------------------------------------------------------------");
  for (const p of trunks) {
    const fwd = p.stpState === "forwarding" && p.adminUp && p.operUp;
    out.push(`${p.name.padEnd(12)}${fwd ? "1-4094" : "(none)"}`);
  }
  return out;
}

function execShowInventory(d: IosDev): string[] {
  const serial = (() => {
    // детерминированный «серийник» из id устройства
    let h = 0;
    for (const ch of d.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `SAL${h.toString(16).toUpperCase().padStart(8, "0").slice(0, 8)}`;
  })();
  const out: string[] = [];
  out.push("NAME: \"Chassis\", DESCR: \"SA Labs chassis\"");
  out.push(`PID: ${d.type === "router" ? "C2900-K9" : d.type === "switch-l3" ? "WS-C3750X" : d.type === "ap" ? "AIR-AP1142" : "WS-C2960-X"}  VID: V01  SN: ${serial}`);
  out.push("");
  out.push("NAME: \"Power Supply 0\", DESCR: \"Internal power supply\"");
  out.push(`PID: PWR-C1  VID: V01  SN: ${serial.slice(0, 6)}PS0`);
  return out;
}

function execShowVersion(d: IosDev): string[] {
  if (d.type === "router") {
    return [
      "Cisco IOS Software, C2900 Software (C2900-UNIVERSALK9-M), Version 15.2(4)M5, RELEASE SOFTWARE (fc1)",
      "Copyright (c) 1986-2013 by Cisco Systems, Inc.",
      "",
      "System image file is \"flash0:c2900-universalk9-mz.SPA.154-3.M5.bin\"",
      "",
      "Cisco CISCO2921/K9 (revision 1.0) with 513024K/61440K bytes of memory.",
      "Processor board ID FTX16280YGB",
      "4 Gigabit Ethernet interfaces",
      "255K bytes of non-volatile configuration memory.",
      "",
      "Configuration register is 0x2102",
    ];
  }
  return [
    "Cisco IOS Software, C2960 Software (C2960-LANBASEK9-M), Version 15.0(2)SE4, RELEASE SOFTWARE (fc1)",
    "",
    "Switch uptime is simulated",
    "Cisco WS-C2960-24TT (RC32300) processor (revision C0) with 20992K bytes of memory.",
    "24 FastEthernet interfaces, 2 Gigabit Ethernet interfaces",
    "",
    "Configuration register is 0xF",
  ];
}

/* ================= выполнение строки ================= */

export function handleIosLine(d: IosDev, line: string, modeOverride?: string): string[] {
  const trimmed = line.trim();
  d.cli.history.push(line);
  const mode = modeOverride || d.cli.mode;
  if (!trimmed) return [];

  if (/^do\s+/i.test(trimmed) && ["conf", "if", "vlan", "dhcp"].includes(mode)) {
    return handleIosLine(d, trimmed.replace(/^do\s+/i, ""), "priv");
  }

  const input = trimmed.split(/\s+/);
  const candidates = CMD.filter((c) => c.modes.includes(mode) && (!c.kinds || c.kinds.includes(d.type)));
  const results = candidates.map((c) => ({ c, m: matchCmd(c, input) }));

  const full = results.filter((x) => x.m.status === "full");
  if (full.length >= 1) {
    if (full.length === 1) return full[0].c.exec!(d, full[0].m.args, trimmed);
    // несколько совпадений: выбрать самый специфичный и с наибольшим числом точных литералов
    full.sort((x, y) => (y.m.exact - x.m.exact) || (y.m.depth - x.m.depth));
    if (full[0].m.exact > full[1].m.exact || full[0].m.depth > full[1].m.depth) {
      return full[0].c.exec!(d, full[0].m.args, trimmed);
    }
    return ["% Ambiguous command."];
  }

  // диагностика
  const incomplete = results.filter((x) => x.m.status === "incomplete");
  if (incomplete.length) {
    incomplete.sort((x, y) => y.m.consumed - x.m.consumed || y.m.depth - x.m.depth);
    const best = incomplete[0];
    if (best.m.consumed === input.length) {
      if (best.c.words === "configure terminal" && input.length === 1) {
        return ["Config mode requires an argument."];
      }
      return ["% Incomplete command."];
    }
  }

  const failed = results.filter((x) => x.m.status === "fail");
  if (failed.length) {
    const maxConsumed = Math.max(...failed.map((x) => x.m.consumed));
    const atErr = failed.filter((x) => x.m.consumed === maxConsumed && x.m.failIdx >= 0);
    if (atErr.length) {
      const errIdx = Math.min(...atErr.map((x) => x.m.failIdx));
      return [caretLine(input, errIdx), "% Invalid input detected at '^' marker."];
    }
  }

  return ["% Invalid input detected at '^' marker."];
}

function caretLine(input: string[], errIdx: number): string {
  let pos = 0;
  for (let i = 0; i < errIdx && i < input.length; i++) pos += input[i].length + 1;
  return " ".repeat(pos) + "^";
}

/* ================= Tab ================= */

export function iosComplete(d: IosDev, line: string): { completed?: string; lines?: string[] } {
  const mode = d.cli.mode;
  const trailingSpace = /\s$/.test(line) || line.trim() === "";
  const tokens = line.trim() === "" ? [] : line.trim().split(/\s+/);
  const partial = trailingSpace ? "" : (tokens.pop() || "").toLowerCase();
  const prefixTokens = tokens.map((t) => t.toLowerCase());

  const candidates = CMD.filter((c) => c.modes.includes(mode) && (!c.kinds || c.kinds.includes(d.type)));
  const words = new Set<string>();
  const hints: string[] = [];

  for (const c of candidates) {
    const flat = flattenPattern(parseWords(c.words));
    // prefixTokens должны совпадать с началом шаблона
    if (prefixTokens.length > flat.length) continue;
    let ok = true;
    for (let i = 0; i < prefixTokens.length; i++) {
      const pt = flat[i];
      const tok = prefixTokens[i];
      if ("lit" in pt) { if (!pt.lit.startsWith(tok)) { ok = false; break; } }
      else if ("alt" in pt) { if (!pt.alt.some((a) => a.startsWith(tok))) { ok = false; break; } }
      // слот съедает любой токен
    }
    if (!ok) continue;
    const next = flat[prefixTokens.length];
    if (!next) continue;
    if ("lit" in next) {
      if (partial === "" || next.lit.startsWith(partial)) words.add(next.lit);
    } else if ("alt" in next) {
      for (const a of next.alt) if (partial === "" || a.startsWith(partial)) words.add(a);
    } else if ("slot" in next) {
      if (partial === "") hints.push(SLOT_HELP[next.slot] || "<значение>");
    }
  }

  const list = [...words].sort();
  if (list.length === 1 && partial !== "" && list[0] !== partial) {
    const before = line.slice(0, line.length - partial.length);
    return { completed: before + list[0] + " ", lines: [] };
  }
  if (list.length === 1 && partial === "" && trailingSpace) {
    return { lines: [list[0]] };
  }
  if (list.length >= 1) {
    const outLines: string[] = [];
    for (let i = 0; i < list.length; i += 6) outLines.push(list.slice(i, i + 6).join("  "));
    return { lines: outLines };
  }
  if (hints.length) return { lines: hints };
  return {};
}

/* ================= «?» ================= */

export function iosHelp(d: IosDev, line: string): string[] {
  const mode = d.cli.mode;
  const raw = line.replace(/\?\s*$/, "");
  const trailingSpace = /\s$/.test(raw) || raw.trim() === "";
  const tokens = raw.trim() === "" ? [] : raw.trim().split(/\s+/).map((t) => t.toLowerCase());
  const candidates = CMD.filter((c) => c.modes.includes(mode) && (!c.kinds || c.kinds.includes(d.type)));

  const lines: string[] = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    const flat = flattenPattern(parseWords(c.words));
    if (tokens.length > flat.length) continue;
    let ok = true;
    for (let i = 0; i < tokens.length; i++) {
      const pt = flat[i];
      const tok = tokens[i];
      if ("lit" in pt) { if (!pt.lit.startsWith(tok)) { ok = false; break; } }
      else if ("alt" in pt) { if (!pt.alt.some((a) => a.startsWith(tok))) { ok = false; break; } }
    }
    if (!ok) continue;

    if (trailingSpace) {
      // что может идти дальше
      const next = flat[tokens.length];
      if (!next) continue;
      const expand = (t: PatternTok): string[] => {
        if ("lit" in t) return [t.lit];
        if ("alt" in t) return [...t.alt];
        if ("slot" in t) return [SLOT_HELP[t.slot] || "<значение>"];
        return t.opt.flatMap(expand);
      };
      for (const w of expand(next)) {
        const key = `${c.words}|next|${w}`;
        if (!seen.has(key)) { seen.add(key); lines.push(`${w.padEnd(24)} ${c.help}`); }
      }
    } else {
      // список команд, начинающихся с введённых токенов
      const shown = c.words
        .replace(/<ip>/g, "A.B.C.D").replace(/<dst>/g, "A.B.C.D")
        .replace(/<net>/g, "A.B.C.D").replace(/<mask>/g, "A.B.C.D")
        .replace(/<nexthop>/g, "A.B.C.D")
        .replace(/<if>/g, "GiX/Y").replace(/<sif>/g, "GiX/Y")
        .replace(/<vlan>/g, "<1-4094>").replace(/<list>/g, "<список>")
        .replace(/<dist>/g, "<1-255>").replace(/<word>/g, "<слово>")
        .replace(/<num>/g, "<1-199>").replace(/<port>/g, "<0-65535>")
        .replace(/<rest>/g, "<текст>").replace(/<text>/g, "<текст>");
      const key = shown + "|" + c.help;
      if (!seen.has(key)) { seen.add(key); lines.push(`${shown.padEnd(48)} ${c.help}`); }
    }
  }
  lines.sort();
  return lines;
}

void validateSlot;
