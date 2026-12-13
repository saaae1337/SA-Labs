/* SA Labs — Cisco IOS CLI: дерево команд, префиксное сопоставление (IOS-стиль),
   Tab-автодополнение, контекстная справка «?», ошибки вида % Invalid input. */
import { deepClone, isValidIp, isValidMask } from "../core";
import { Port } from "../devices/base";

export interface IosDev {
  id: string;
  type: string;
  cfg: any;
  startupCfg: any;
  cli: { mode: string; ifSel?: string; vlanSel?: number; history: string[] };
  ctx: any;
  ports: Map<string, Port>;
  arp: Map<string, { mac: string; port: string; expires: number }>;
  bridgePriority?: number;
  macTable?: Map<string, any>;
  routes?: any[];
  setAdminUp(name: string, up: boolean): void;
  pingStart(dst: string, count: number, out: (s: string) => void, interval?: number, onDone?: () => void): boolean;
  pingStop(): void;
  recomputeConnected?(): void;
  flushMacPort?(port: string): void;
  recalcOper(): void;
  applyStartup(): void;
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
  return m ? `GigabitEthernet${m[1]}/${m[2]}` : name;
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
};

function validateSlot(slot: string, tok: string): boolean {
  switch (slot) {
    case "ip": case "net": case "nexthop": case "dst": return isValidIp(tok);
    case "mask": return isValidMask(tok);
    case "vlan": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 4094;
    case "dist": return /^\d+$/.test(tok) && +tok >= 1 && +tok <= 255;
    case "list": return tok === "all" || tok.split(",").every((p) => /^\d+$/.test(p.trim()) && +p >= 1 && +p <= 4094);
    case "if": case "sif": return !!normalizeIfName(tok);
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
  { words: "ping <dst>", modes: ["user", "priv"], help: "Отправить ICMP-запросы", exec: execPing },
  { words: "exit", modes: ["user"], help: "Завершить сессию", exec: () => ["exit"] },

  /* ---- privileged exec ---- */
  { words: "disable", modes: ["priv"], help: "Выйти в user exec", exec: (d) => { d.cli.mode = "user"; return []; } },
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
  { words: "show ip route", modes: ["priv", "user"], kinds: ["router"], help: "Таблица маршрутизации", exec: execShowRoute },
  { words: "show ip interface brief", modes: ["priv", "user"], help: "Краткое состояние интерфейсов", exec: execShowIpIntBrief },
  { words: "show interfaces [<sif>]", modes: ["priv", "user"], help: "Подробное состояние интерфейсов", exec: execShowInterfaces },
  { words: "show arp", modes: ["priv", "user"], kinds: ["router"], help: "ARP-таблица", exec: execShowArp },
  { words: "show mac address-table", modes: ["priv", "user"], kinds: ["switch-l2"], help: "Таблица MAC-адресов", exec: execShowMac },
  { words: "show vlan brief", modes: ["priv", "user"], kinds: ["switch-l2"], help: "Список VLAN", exec: execShowVlan },
  { words: "show spanning-tree", modes: ["priv", "user"], kinds: ["switch-l2"], help: "Состояние STP", exec: execShowStp },
  { words: "show version", modes: ["priv", "user"], help: "Версия IOS", exec: execShowVersion },
  { words: "show clock", modes: ["priv", "user"], help: "Виртуальное время симуляции", exec: (d) => [fmtClockOf(d)] },
  { words: "clear mac address-table", modes: ["priv"], kinds: ["switch-l2"], help: "Очистить MAC-таблицу", exec: (d) => { d.macTable?.clear(); return []; } },
  { words: "clear arp", modes: ["priv"], kinds: ["router"], help: "Очистить ARP-таблицу", exec: (d) => { d.arp.clear(); return []; } },

  /* ---- global config ---- */
  { words: "hostname <word>", modes: ["conf"], help: "Имя устройства", exec: (d, a) => { d.cfg.hostname = a.word; return []; } },
  { words: "interface <if>", modes: ["conf", "if"], kinds: ["router"], help: "Настройка интерфейса", exec: (d, a) => {
      const canon = normalizeIfName(a["if"]);
      if (!canon || !d.ports.has(canon)) return [`% Invalid interface type or number`];
      d.cli.ifSel = canon; d.cli.mode = "if";
      return [];
    } },
  { words: "interface <sif>", modes: ["conf", "if"], kinds: ["switch-l2"], help: "Настройка порта", exec: (d, a) => {
      const canon = normalizeIfName(a.sif);
      if (!canon || !d.ports.has(canon)) return [`% Invalid interface type or number`];
      d.cli.ifSel = canon; d.cli.mode = "if";
      return [];
    } },
  { words: "ip route <net> <mask> <nexthop> [<dist>]", modes: ["conf"], kinds: ["router"], help: "Статический маршрут", exec: execIpRoute },
  { words: "no ip route <net> <mask> <nexthop>", modes: ["conf"], kinds: ["router"], help: "Удалить статический маршрут", exec: execNoIpRoute },
  { words: "vlan <vlan>", modes: ["conf"], kinds: ["switch-l2"], help: "Создать VLAN и войти в config-vlan", exec: (d, a) => {
      const id = +a.vlan;
      d.cfg.vlans = d.cfg.vlans || [];
      if (!d.cfg.vlans.some((v: any) => v.id === id)) d.cfg.vlans.push({ id, name: `VLAN00${id}` });
      d.cli.vlanSel = id; d.cli.mode = "vlan";
      return [];
    } },
  { words: "no vlan <vlan>", modes: ["conf"], kinds: ["switch-l2"], help: "Удалить VLAN", exec: (d, a) => {
      const id = +a.vlan;
      if (id === 1) return ["Default VLAN 1 may not be deleted."];
      d.cfg.vlans = (d.cfg.vlans || []).filter((v: any) => v.id !== id);
      for (const p of d.ports.values()) if (p.mode === "access" && p.vlan === id) p.vlan = 1;
      for (const ic of d.cfg.interfaces || []) if (ic.vlan === id) ic.vlan = 1;
      return [];
    } },

  /* ---- interface config (общие) ---- */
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
  { words: "ip address <ip> <mask>", modes: ["if"], kinds: ["router"], help: "Назначить IPv4-адрес", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      const prefix = prefixOfMask(a.mask);
      if (prefix < 0) return ["% Invalid mask"];
      (p as any).ip = a.ip;
      (p as any).prefix = prefix;
      upsertIfaceCfg(d, p.name, { ip: a.ip, prefix });
      d.recomputeConnected?.();
      return [];
    } },
  { words: "no ip address", modes: ["if"], kinds: ["router"], help: "Удалить IPv4-адрес", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      (p as any).ip = undefined;
      (p as any).prefix = undefined;
      upsertIfaceCfg(d, p.name, { ip: undefined, prefix: undefined });
      d.recomputeConnected?.();
      return [];
    } },

  /* ---- interface config: коммутатор ---- */
  { words: "switchport mode access|trunk", modes: ["if"], kinds: ["switch-l2"], help: "Режим порта", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      const mode = Object.values(a).find((v) => v === "access" || v === "trunk") as string;
      p.mode = mode === "trunk" ? "trunk" : "access";
      if (mode === "trunk") { p.trunkAllowed = "all"; p.vlan = 1; }
      else { p.vlan = p.vlan && p.vlan > 1 ? p.vlan : (p.vlan || 1); p.trunkAllowed = undefined; }
      upsertIfaceCfg(d, p.name, { mode, vlan: mode === "access" ? p.vlan : undefined, allowedVlans: mode === "trunk" ? [] : undefined });
      return [];
    } },
  { words: "switchport access vlan <vlan>", modes: ["if"], kinds: ["switch-l2"], help: "Access VLAN порта", exec: (d, a) => {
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
  { words: "switchport trunk allowed vlan <list>", modes: ["if"], kinds: ["switch-l2"], help: "Разрешённые VLAN транка", exec: (d, a) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.mode = "trunk";
      if (a.list === "all") { p.trunkAllowed = "all"; upsertIfaceCfg(d, p.name, { mode: "trunk", allowedVlans: [] }); return []; }
      const vlans = a.list.split(",").map((s) => +s.trim()).filter((v) => v >= 1 && v <= 4094);
      if (!vlans.length) return ["% Invalid VLAN list"];
      p.trunkAllowed = new Set(vlans);
      upsertIfaceCfg(d, p.name, { mode: "trunk", allowedVlans: vlans });
      return [];
    } },
  { words: "spanning-tree portfast", modes: ["if"], kinds: ["switch-l2"], help: "Быстрый переход в forwarding (edge)", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.stpPortfast = true;
      upsertIfaceCfg(d, p.name, { portfast: true });
      return ["%Warning: portfast should only be enabled on ports connected to a single host"];
    } },
  { words: "no spanning-tree portfast", modes: ["if"], kinds: ["switch-l2"], help: "Отключить portfast", exec: (d) => {
      const p = d.ports.get(d.cli.ifSel!)!;
      p.stpPortfast = false;
      upsertIfaceCfg(d, p.name, { portfast: false });
      return [];
    } },

  /* ---- config-vlan ---- */
  { words: "name <word>", modes: ["vlan"], kinds: ["switch-l2"], help: "Имя VLAN", exec: (d, a) => {
      const v = (d.cfg.vlans || []).find((x: any) => x.id === d.cli.vlanSel);
      if (v) v.name = a.word;
      return [];
    } },

  /* ---- выход ---- */
  { words: "exit", modes: ["conf", "if", "vlan"], help: "Выйти из режима", exec: (d) => {
      if (d.cli.mode === "if" || d.cli.mode === "vlan") d.cli.mode = "conf";
      else if (d.cli.mode === "conf") d.cli.mode = "priv";
      if (d.cli.mode !== "if") d.cli.ifSel = undefined;
      if (d.cli.mode !== "vlan") d.cli.vlanSel = undefined;
      return [];
    } },
  { words: "end", modes: ["conf", "if", "vlan"], help: "Вернуться в privileged exec", exec: (d) => {
      d.cli.mode = "priv"; d.cli.ifSel = undefined; d.cli.vlanSel = undefined;
      return [];
    } },
  { words: "do <rest>", modes: ["conf", "if", "vlan"], help: "Выполнить exec-команду из режима конфигурации", exec: (d, _a, raw) => {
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
  d.pingStart(a.dst, 5, (s) => {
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

/* ================= вывод show ================= */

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
  if (d.type === "switch-l2") {
    for (const v of (d.cfg.vlans || []).filter((x: any) => x.id !== 1).sort((x: any, y: any) => x.id - y.id)) {
      out.push(`vlan ${v.id}`);
      out.push(` name ${v.name}`);
      out.push("!");
    }
  }
  const named = [...d.ports.values()].filter((p) => {
    if (d.type === "router") return (p as any).ip || !p.adminUp || p.description;
    return p.mode === "trunk" || (p.vlan || 1) !== 1 || p.stpPortfast || !p.adminUp || p.description;
  });
  for (const p of named) {
    out.push(`interface ${fullIfName(p.name)}`);
    if (p.description) out.push(` description ${p.description}`);
    if (d.type === "router") {
      const ip = (p as any).ip, pref = (p as any).prefix;
      if (ip) out.push(` ip address ${ip} ${maskOfPrefix(pref)}`);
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
    for (const r of d.routes || []) {
      if (r.type !== "S") continue;
      out.push(`ip route ${r.net} ${maskOfPrefix(r.prefix)} ${r.nextHop}`);
    }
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

  if (/^do\s+/i.test(trimmed) && ["conf", "if", "vlan"].includes(mode)) {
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
        .replace(/<rest>/g, "<текст>").replace(/<text>/g, "<текст>");
      const key = shown + "|" + c.help;
      if (!seen.has(key)) { seen.add(key); lines.push(`${shown.padEnd(48)} ${c.help}`); }
    }
  }
  lines.sort();
  return lines;
}

void validateSlot;
