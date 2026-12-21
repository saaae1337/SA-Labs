/* SA Labs — DES-ядро: типы, утилиты сети, PRNG, очередь событий.
   Детерминированная симуляция: один seed + одни действия = один результат. */

/* ---------- Формат лаборатории (открытый JSON, раздел 13 плана) ---------- */

export type NodeType =
  | "pc" | "server" | "laptop" | "phone" | "pi"
  | "switch-l2" | "switch-l3" | "router" | "firewall" | "proxmox"
  | "pdu" | "ups"
  | "printer" | "ap" | "cloud"
  | "nas"
  | "camera"
  | "mikrotik";

/* ---------- Площадки (физическая география сети) ---------- */

/* Иерархия реальной сети: провайдер → дата-центр → узлы агрегации →
   города → дома → квартиры. Каждая площадка — место на карте. */
export type SiteKind = "isp" | "dc" | "pop" | "city" | "house" | "flat" | "office";

export const SITE_KINDS: { kind: SiteKind; label: string; hint: string; level: number }[] = [
  { kind: "isp",   label: "Провайдер",       hint: "магистральный оператор / интернет-шлюз",        level: 0 },
  { kind: "dc",    label: "Дата-центр",      hint: "серверные стойки, ЦОД провайдера или компании", level: 1 },
  { kind: "pop",   label: "Узел агрегации",  hint: "POP: площадка агрегации района/микрорайона",    level: 2 },
  { kind: "city",  label: "Город",           hint: "городская площадка оператора",                  level: 3 },
  { kind: "house", label: "Дом",             hint: "домовая сеть: подъездные коммутаторы, PoE",     level: 4 },
  { kind: "flat",  label: "Квартира",        hint: "абонентская сторона: роутер, ПК, ТВ, телефон",  level: 5 },
  { kind: "office",label: "Офис",            hint: "корпоративный офис: стойка, рабочие места",     level: 3 },
];

export const siteKindLabel = (k?: string): string =>
  SITE_KINDS.find((s) => s.kind === k)?.label || "Площадка";

export const siteKindLevel = (k?: string): number =>
  SITE_KINDS.find((s) => s.kind === k)?.level ?? 3;

export interface SiteCfg {
  id: string;
  name: string;
  kind: SiteKind;
  x: number; y: number;           // позиция зоны на карте (geo-режим)
  parent?: string;                // родительская площадка (иерархия)
  address?: string;               // адрес/описание места
}

/* ---------- Операционные системы хостов ---------- */

export type OsKind = "linux" | "windows" | "proxmox" | "android";

export interface OsCfg {
  kind: OsKind;
  state: "none" | "installing" | "ready";
  distro: string;              // «Debian 12», «Windows 11», «Proxmox VE 8.2»…
  installedAt?: number;        // виртуальное время установки
  user?: string;
}

export const OS_CATALOG: Record<string, { distro: string; kind: OsKind }[]> = {
  pc: [
    { distro: "Debian 12", kind: "linux" },
    { distro: "Ubuntu 24.04", kind: "linux" },
    { distro: "Windows 11", kind: "windows" },
  ],
  laptop: [
    { distro: "Debian 12", kind: "linux" },
    { distro: "Ubuntu 24.04", kind: "linux" },
    { distro: "Windows 11", kind: "windows" },
  ],
  phone: [{ distro: "Android 15", kind: "android" }],
  server: [
    { distro: "Debian 12", kind: "linux" },
    { distro: "Ubuntu 24.04", kind: "linux" },
    { distro: "Proxmox VE 8.2", kind: "proxmox" },
    { distro: "Windows Server 2019", kind: "windows" },
    { distro: "Windows Server 2022", kind: "windows" },
  ],
  nas: [
    { distro: "Synology DSM 7.2", kind: "linux" },
    { distro: "OpenMediaVault 7", kind: "linux" },
  ],
  pi: [
    { distro: "Raspberry Pi OS 12", kind: "linux" },
    { distro: "Ubuntu Server 24.04 (ARM64)", kind: "linux" },
    { distro: "OpenWrt 23.05.3", kind: "linux" },
  ],
  camera: [],   // прошивка, не меняется
};

export const defaultOsOf = (type: string): OsCfg => {
  const first = (OS_CATALOG[type] || OS_CATALOG.pc)[0] || OS_CATALOG.pc[0];
  return { kind: first.kind, state: "ready", distro: first.distro, user: type === "phone" ? "u0_a" : "user" };
};

/* ---------- Гости Proxmox (ВМ и контейнеры) ---------- */

export interface GuestCfg {
  vmid: number;
  kind: "vm" | "ct";
  name: string;
  osKind: OsKind;              // ОС гостя
  distro: string;
  cores: number;
  ramMiB: number;
  diskGiB: number;
  bridge: string;              // vmbr0…
  vlan: number;                // тег VLAN бриджа (1 — без тега)
  state: "stopped" | "running";
  services?: string[];         // запускаемые службы гостя (nginx и т.п.)
  records?: Record<string, string>;  // DNS-записи зоны named (A-записи «имя → IP»)
  ipCfg?: { ip?: string; prefix?: number; gateway?: string; dns?: string[] };  // сеть гостя
  snapshots?: { name: string; at: number }[];  // снимки ВМ (qm snapshot)
}

export const guestNodeId = (parentId: string, vmid: number): string => `${parentId}-v${vmid}`;
export const tapPortName = (vmid: number): string => `tap${vmid}i0`;

export interface IfaceCfg {
  name: string;
  ip?: string;        // "192.168.1.10"
  prefix?: number;    // 24
  gateway?: string;   // только для хостов
  mac?: string;
  up?: boolean;       // adminUp (по умолчанию true)
  dhcp?: boolean;     // адрес по DHCP (клиент)
  mode?: "access" | "trunk";           // только коммутатор
  vlan?: number;                        // access vlan (по умолчанию 1)
  allowedVlans?: number[];              // trunk
  portfast?: boolean;
  description?: string;
  nat?: "inside" | "outside";           // роутер: роль интерфейса в NAT
  aclIn?: number;                       // роутер: входящий ACL
  aclOut?: number;                      // роутер: исходящий ACL
  ip6?: string;                         // IPv6-адрес (краткая запись)
  prefix6?: number;                     // префикс IPv6 (по умолчанию 64)
  ospf6?: { pid: number; area: number }; // OSPFv3 на интерфейсе
}

export interface RouteCfg {
  dest: string;        // "10.0.0.0"
  mask: string;        // "255.0.0.0"
  nextHop: string;
  distance?: number;   // AD, по умолчанию 1
}

/* NAT на роутере */
export interface NatStaticCfg { local: string; global: string }
export interface NatOverloadCfg { acl: number; outsideIf: string; insideIf?: string }

/* ACL: правило расширенного/стандартного списка */
export interface AclRule {
  action: "permit" | "deny";
  proto: "ip" | "icmp" | "tcp" | "udp";
  src: string; srcWc: string;      // "any" → 0.0.0.0/255.255.255.255
  dst: string; dstWc: string;
  eqPort?: number;                 // "eq N" — порт назначения
  ack?: boolean;                   // "ack" — флаг ACK (для возвратного трафика)
}

export interface DhcpPoolCfg {
  id: string;
  network: string;                 // "192.168.10.0"
  mask: string;                    // "255.255.255.0"
  defaultRouter?: string;
  dnsServer?: string;
  start?: string;                  // начало диапазона выдачи
  end?: string;
  leaseMin?: number;               // виртуальных минут
}

export interface ServiceCfg {
  sshd?: { running: boolean };
  nginx?: { running: boolean; index: string };
  named?: { running: boolean; records: Record<string, string> };
  dhcpd?: {
    running: boolean;
    interface: string;             // какой интерфейс слушает (подсеть определяется по IP интерфейса)
    start: string; end: string; prefix: number;
    gateway: string; dns?: string; leaseMin?: number;
  };
}

/* OSPF на роутере / L3-коммутаторе */
export interface OspfCfg {
  pid: number;
  routerId?: string;                          // по умолчанию — старший IP интерфейсов
  networks: { net: string; prefix: number; area: number }[];   // prefix = длина из wildcard
  passive?: string[];
}

/* ---------- Состояние Windows/Windows Server (роли, домен, настройки) ---------- */

export interface WinAdUser { name: string; ou?: string; enabled: boolean; desc?: string; password?: string }
export interface WinAdGroup { name: string; scope: "DomainLocal" | "Global" | "Universal"; members: string[]; desc?: string }
export interface WinAdOu { name: string; path: string }
export interface WinDhcpScope { name: string; start: string; end: string; prefix: number; gateway?: string; dns?: string[]; state: "Active" | "Inactive" }
export interface WinSite { name: string; port: number; state: "Started" | "Stopped"; path: string; index: string }
export interface WinFirewallRule { name: string; enabled: boolean; action: "Allow" | "Block"; direction: "Inbound" | "Outbound"; port?: number; profile: string }

export interface WinState {
  features: string[];                    // установленные роли (AD-Domain-Services, DNS, DHCP, Web-Server…)
  featureState: Record<string, "Installed" | "Available">;
  domain?: { name: string; netbios: string; forest: string };   // контроллер домена (Install-ADDSForest)
  computerName?: string;                 // имя компьютера (Rename-Computer)
  workgroup?: string;                    // рабочая группа
  ous?: WinAdOu[];
  users?: WinAdUser[];
  groups?: WinAdGroup[];
  dhcpScopes?: WinDhcpScope[];
  sites?: WinSite[];
  firewall?: { profile: "Domain" | "Private" | "Public"; enabled: boolean; rules: WinFirewallRule[] };
  rdpEnabled?: boolean;
  installedAt?: number;
}

export interface NodeCfg {
  hostname: string;
  interfaces: IfaceCfg[];
  os?: OsCfg;                                  // хост: установленная ОС
  guests?: GuestCfg[];                         // proxmox: ВМ и контейнеры
  powered?: boolean;                           // питание (по умолчанию true)
  mgmt?: { ip?: string; prefix?: number; gateway?: string; dns?: string[] };  // mgmt Proxmox (vmbr0)
  vlans?: { id: number; name: string }[];  // коммутатор
  routes?: RouteCfg[];                      // роутер
  dnsServers?: string[];                    // хост: /etc/resolv.conf
  hosts?: Record<string, string>;           // /etc/hosts: имя → IP
  acls?: Record<string, AclRule[]>;         // роутер: "100" → правила
  natStatic?: NatStaticCfg[];               // роутер
  natOverload?: NatOverloadCfg;             // роутер
  dhcpPools?: DhcpPoolCfg[];                // роутер
  services?: ServiceCfg;                    // сервер
  ospf?: OspfCfg;                           // роутер / switch-l3
  ip6Routing?: boolean;                     // роутер: ipv6 unicast-routing
  ospf3?: { pid: number; routerId?: string }; // роутер: процесс OSPFv3
  vrrp?: VrrpGroupCfg[];                    // роутер / switch-l3: группы резервного шлюза
  ipRouting?: boolean;                      // switch-l3: маршрутизация между SVI
  wlan?: WlanCfg;                           // точка доступа Wi-Fi
  isp?: { records?: Record<string, string> };  // облако провайдера: DNS-записи
  site?: string;                            // площадка размещения (geo-карта сети)
  win?: WinState;                           // Windows/Windows Server: роли, домен, AD, DHCP, IIS
}

/* точка доступа Wi-Fi: SSID, WPA2, ассоциированные клиенты */
export interface WlanCfg {
  ssid: string;
  wpa2?: string;                 // пароль (пустой — открытая сеть)
  channel?: number;              // 1..13
  clients: { clientId: string; vi: string }[];
}

export interface LabNode {
  id: string;
  type: NodeType;
  os?: string;
  label?: string;
  position: { x: number; y: number };
  config: NodeCfg;
}

export interface LabLink {
  id: string;
  from: string;  // "nodeId:portName"
  to: string;
  type?: "copper" | "fiber";
  length?: number; // метров
  cable?: string;    // CableId из каталога hardware.ts
  speedMbps?: number; // согласованная скорость
  hidden?: boolean;   // внутренний линк (tap внутри Proxmox)
  air?: boolean;      // беспроводной линк (Wi-Fi клиент ↔ точка доступа)
}

export type MissionCheck =
  | { type: "ping"; from: string; to: string; expect?: "pass" | "fail"; desc: string }
  | { type: "iface-up"; node: string; iface?: string; desc: string }
  | { type: "ip-in-subnet"; node: string; subnet: string; prefix: number; desc: string }
  | { type: "route-exists"; node: string; dest: string; mask?: string; nextHop?: string; desc: string }
  | { type: "vlan-access"; node: string; iface: string; vlan: number; desc: string }
  | { type: "vlan-trunk-allows"; node: string; iface: string; vlans: number[]; desc: string }
  | { type: "ospf-neighbor-count"; node: string; min: number; desc: string }
  | { type: "vrrp-state"; node: string; vip?: string; group?: number; state: "master" | "backup"; desc: string }
  | { type: "ip-routing-enabled"; node: string; desc: string }
  | { type: "dhcp-lease"; node: string; desc: string; prefix?: number; subnet?: string }
  | { type: "dns-resolves"; node: string; name: string; expect?: string; desc: string }
  | { type: "http-ok"; from: string; host: string; path?: string; desc: string }
  | { type: "service-state"; node: string; service: "sshd" | "nginx" | "named" | "dhcpd"; state: "running" | "stopped"; desc: string }
  | { type: "acl-present"; node: string; num: number; iface?: string; dir?: "in" | "out"; action?: "permit" | "deny"; desc: string }
  | { type: "nat-translation"; node: string; insideIp?: string; desc: string }
  | { type: "os-installed"; node: string; os?: string; desc: string }
  | { type: "vm-running"; node: string; vmid: number; desc: string };

export const MISSION_CHECK_LABEL: Record<string, string> = {
  "os-installed": "ОС установлена",
  "vm-running": "гость запущен",
};

export interface Mission {
  id: string;
  title: string;
  description: string;
  difficulty?: "beginner" | "intermediate" | "advanced";
  checks: MissionCheck[];
  hints: string[];
  solution?: string;
}

export interface LabDoc {
  version: string;
  meta: {
    id: string;
    title: string;
    author?: string;
    description?: string;
    difficulty?: string;
    created?: string;
    tags?: string[];
    examMinutes?: number;
  };
  simulation: { seed: number; timeScale?: number };
  nodes: LabNode[];
  links: LabLink[];
  missions?: Mission[];
  sites?: SiteCfg[];                        // площадки для физической карты сети
}

/* ---------- Пакеты ---------- */

export type EthType = "arp" | "ipv4" | "ipv6" | "stp" | "lldp";
export type IpProto = "icmp" | "udp" | "tcp" | "ospf" | "vrrp";

/* ---------- LLDP (IEEE 802.1AB) — обнаружение соседей ---------- */

export const macLldp = "0180.C200.000E";   // multicast-адрес LLDP-кадров (802.1AB)
export const LLDP = { txInterval: 30_000, ttl: 120_000, holdMultiplier: 4 };

/* ---------- VRRP (RFC 3768, упрощённо) — резервирование шлюза ---------- */

export const VRRP = {
  advIp: "224.0.0.18",            // multicast-адрес VRRP-пакетов
  advMac: "0100.5E00.0012",       // 01:00:5e:00:00:12
  ttl: 255,
};

/** виртуальный MAC группы: 0000.5e:00:01:<VRID> (RFC 3768 §7.3) */
export const vrrpVirtualMac = (group: number): string =>
  `0000.5E00.01${group.toString(16).toUpperCase().padStart(2, "0")}`;

export interface VrrpPacket {
  kind: "adv";
  group: number;                  // VRID
  vip: string;                    // виртуальный IP группы
  priority: number;               // приоритет отправителя
  intervalSec: number;            // интервал advertisements отправителя
}

export interface VrrpGroupCfg {
  group: number;                  // VRID 1..255
  iface: string;
  vip: string;
  priority: number;               // 1..254, дефолт 100
  preempt: boolean;               // дефолт true (как в IOS)
  advSec?: number;                // интервал advertisements, сек (дефолт 1)
}

export interface LldpPayload {
  chassisId: string;      // MAC управления или hostname
  portId: string;         // имя порта отправителя
  sysName: string;        // hostname отправителя
  sysDesc: string;        // платформа/тип устройства
  ttl: number;            // мс, сколько хранить запись соседа
}

/* ---------- OSPFv2 (RFC 2328, упрощённая P2P-модель) ---------- */

export interface OspfHello {
  kind: "hello";
  routerId: string;          // RID источника
  ip: string;                // IP интерфейса-источника (для nextHop)
  area: number;
  net: string;               // сеть интерфейса-источника
  prefix: number;
  seen: string[];            // RID соседей, видимых источником
}

export interface OspfLsaLink {
  type: "stub" | "p2p";
  net?: string;              // stub: сеть
  prefix?: number;
  cost: number;
  toRouter?: string;         // p2p: RID соседа
  iface?: string;
}

export interface OspfLsa {
  adv: string;               // RID анонсера
  seq: number;
  area: number;
  links: OspfLsaLink[];
}

export interface OspfPacket {
  kind: "hello" | "lsa";
  routerId: string;
  area: number;
  hello?: OspfHello;
  lsas?: OspfLsa[];
}

export interface ArpPacket {
  op: "request" | "reply";
  senderIp: string;
  senderMac: string;
  targetIp: string;
  targetMac?: string;
}

export type IcmpType = "echo" | "echo-reply" | "unreachable" | "time-exceeded";

export interface IcmpPacket {
  type: IcmpType;
  code?: "net" | "host" | "port";
  id: number;
  seq: number;
  size: number;
}

/* UDP: DNS и DHCP */
export interface DnsMsg {
  id: number;
  op: "query" | "response";
  name: string;
  qtype?: "A";
  rcode?: 0 | 3;              // NOERROR / NXDOMAIN
  answer?: string;
  ttlSec?: number;
  server?: string;            // кто ответил (для вывода dig)
}

export interface DhcpMsg {
  op: "discover" | "offer" | "request" | "ack" | "nak";
  xid: number;
  yiaddr?: string;            // предлагаемый адрес
  serverId?: string;          // адрес DHCP-сервера
  leaseMin?: number;
  prefix?: number;
  gateway?: string;
  dns?: string;
  requestedIp?: string;       // в request от клиента
  clientMac?: string;         // chaddr
  hostname?: string;
}

export interface UdpPacket {
  srcPort: number;
  dstPort: number;
  dns?: DnsMsg;
  dhcp?: DhcpMsg;
}

/* TCP: HTTP */
export interface HttpMsg {
  kind: "request" | "response";
  method?: "GET";
  path?: string;
  host?: string;
  userAgent?: string;
  status?: number;
  reason?: string;
  body?: string;
  server?: string;
}

export interface TcpPacket {
  srcPort: number;
  dstPort: number;
  flags: ("syn" | "ack" | "fin" | "rst")[];
  seq: number;
  ackNum: number;
  http?: HttpMsg;
}

export interface Ipv4Packet {
  srcIp: string;
  dstIp: string;
  ttl: number;
  proto: IpProto;
  icmp?: IcmpPacket;
  udp?: UdpPacket;
  tcp?: TcpPacket;
  ospf?: OspfPacket;
  vrrp?: VrrpPacket;
}

export interface Frame {
  srcMac: string;
  dstMac: string;
  vlan?: number;        // тег 802.1Q, если передаётся тегированным
  ethType: EthType;
  bytes: number;
  arp?: ArpPacket;
  ip?: Ipv4Packet;
  ip6?: Ipv6Packet;
  lldp?: LldpPayload;
}

/* ---------- ICMPv6 + NDP + OSPFv3 (RFC 4443/4861/5340, P2P-модель как в v2) ---------- */

export type Ip6Proto = "icmpv6" | "ospfv3";

export interface Icmpv6Packet {
  type: "echo" | "echo-reply" | "unreachable" | "time-exceeded" | "ns" | "na";
  code?: "net" | "host" | "port";
  id: number;
  seq: number;
  size: number;
  target?: string;        // ns/na: адрес, разрешаемый/анонсируемый
  targetMac?: string;     // na: MAC-ответ владельца адреса
  solicited?: boolean;    // na: флаг Solicited
}

export interface Ospf3Hello {
  kind: "hello";
  routerId: string;       // 32-бит RID обязателен и в v3
  ip6: string;            // link-local источника
  area: number;
  net6: string;           // сеть интерфейса-источника (/64)
  prefix6: number;
  seen: string[];         // RID соседей, видимых источником
}

export interface Ospf3LsaLink {
  type: "stub" | "p2p";
  net6?: string;
  prefix6?: number;
  cost: number;
  toRouter?: string;
  iface?: string;
}

export interface Ospf3Lsa {
  adv: string;            // RID анонсера
  seq: number;
  area: number;
  links: Ospf3LsaLink[];
}

export interface Ospf3Packet {
  kind: "hello" | "lsa";
  routerId: string;
  area: number;
  hello?: Ospf3Hello;
  lsas?: Ospf3Lsa[];
}

export interface Ipv6Packet {
  srcIp6: string;
  dstIp6: string;
  hopLimit: number;
  proto6: Ip6Proto;
  icmpv6?: Icmpv6Packet;
  ospfv3?: Ospf3Packet;
}

export const macOspf3 = "3333.0000.0005";          // ff02::5 (AllSPFRouters v3)
export const macIcmpv6AllNodes = "3333.0000.0001"; // ff02::1 (all nodes)

/* ---------- Утилиты IPv6 (BigInt внутри, детерминированно) ---------- */

const macBytes = (mac: string): number[] =>
  mac.replace(/[.:\-]/g, "").match(/.{2}/g)?.map((b) => parseInt(b, 16)) || [];

/** нормализованный адрес: 8 групп по 4 hex, lowercase, без сокращений; null — не адрес */
export function norm6(s: string): string | null {
  const t = s.trim().toLowerCase();
  const dc = t.split("::");
  if (dc.length > 2) return null;
  let head: string[], tail: string[];
  if (dc.length === 2) {
    head = dc[0] ? dc[0].split(":") : [];
    tail = dc[1] ? dc[1].split(":") : [];
    if (head.length + tail.length > 7) return null;
  } else {
    head = t.split(":");
    tail = [];
    if (head.length !== 8) return null;
  }
  const mid = Array(8 - head.length - tail.length).fill("0");
  const groups = [...head, ...mid, ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0")).join(":");
}

export const isValidIp6 = (s: string): boolean => {
  const parts = s.split("/");
  if (parts.length > 2) return false;
  if (parts.length === 2 && !(/^\d{1,3}$/.test(parts[1]) && +parts[1] >= 0 && +parts[1] <= 128)) return false;
  return norm6(parts[0]) !== null;
};

const ip6Big = (s: string): bigint => BigInt("0x" + norm6(s)!.replace(/:/g, ""));

/** RFC 5952: краткая запись нормализованного адреса */
export function fmt6(s: string): string {
  const n = norm6(s);
  if (!n) return s;
  const groups = n.split(":");
  /* самая длинная серия полностью нулевых групп (сжимаем, только если их >= 2) */
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  groups.forEach((g, i) => {
    if (g === "0000") {
      if (curStart < 0) curStart = i;
      curLen++;
      if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
    } else { curStart = -1; curLen = 0; }
  });
  const short = (g: string) => g.replace(/^0{1,3}/, "");  // 0001→1, 0db8→db8, 0000→0
  if (bestLen >= 2) {
    const left = groups.slice(0, bestStart).map(short);
    const right = groups.slice(bestStart + bestLen).map(short);
    /* join вставляет разделитель по обе стороны каждого «пустого»: в середине
       хватает одного (a:b::c), на краю нужно два (::1 или 2001:db8::) */
    const mid = bestStart === 0 || bestStart + bestLen === 8 ? ["", ""] : [""];
    return [...left, ...mid, ...right].join(":");
  }
  return groups.map(short).join(":");
}

/** «адрес/префикс» → { addr (краткая запись), prefix } */
export function splitIp6(s: string): { addr: string; prefix: number } | null {
  const m = /^([^/]+)(?:\/(\d{1,3}))?$/.exec(s.trim());
  if (!m || !isValidIp6(m[1])) return null;
  const prefix = m[2] !== undefined ? parseInt(m[2], 10) : 128;
  if (prefix < 0 || prefix > 128) return null;
  return { addr: fmt6(m[1]), prefix };
}

export const networkOf6 = (addr: string, prefix: number): string => {
  const v = ip6Big(addr);
  const mask = prefix === 0 ? 0n : ((1n << BigInt(prefix)) - 1n) << BigInt(128 - prefix);
  const net = v & mask;
  const hex = net.toString(16).padStart(32, "0");
  return fmt6(hex.match(/.{4}/g)!.join(":"));
};

export const inSubnet6 = (a: string, b: string, prefix: number): boolean => {
  const sh = BigInt(128 - prefix);
  return ip6Big(a) >> sh === ip6Big(b) >> sh;
};

/** link-local fe80::/64 из MAC по EUI-64 (вставка ff:fe + смена бита U/L) */
export function eui64LinkLocal(mac: string): string {
  const b = macBytes(mac);
  while (b.length < 6) b.push(0);
  const eui = [b[0] ^ 0x02, b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]];
  const hex = eui.map((x) => x.toString(16).padStart(2, "0")).join("");
  return fmt6("fe80:0000:0000:0000:" + hex.match(/.{4}/g)!.join(":"));
}

/** solicited-node multicast ff02::1:ffXX:XXXX и его Ethernet-MAC 33:33:FF:XX:XX:XX */
export function solicitedNode6(target: string): { addr6: string; mac: string } {
  const n = norm6(target)!;
  const bytes = n.replace(/:/g, "").slice(-6).match(/.{2}/g)!;  // последние 3 байта
  const addr6 = fmt6(`ff02:0000:0000:0000:0000:0001:ff${bytes[0]}:${bytes[1]}${bytes[2]}`);
  const mac = ("3333FF" + bytes.join("")).match(/.{4}/g)!.join(".").toUpperCase();
  return { addr6, mac };
}

export const isLinkLocal6 = (addr: string): boolean => norm6(addr)?.startsWith("fe80") === true;
export const isMulticast6 = (addr: string): boolean => {
  const n = norm6(addr);
  return !!n && n.startsWith("ff");
};

/* ---------- Порты приложений ---------- */

export const PORT_DHCP_SERVER = 67;
export const PORT_DHCP_CLIENT = 68;
export const PORT_DNS = 53;
export const PORT_HTTP = 80;
export const PORT_SSH = 22;
export const PORT_TELNET = 23;

/* ---------- PRNG (mulberry32) ---------- */

export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number { return min + this.next() * (max - min); }
  int(min: number, max: number): number { return Math.floor(this.range(min, max + 1)); }
}

/* ---------- Min-heap очередь событий ---------- */

export interface SimEvent {
  t: number;          // виртуальное время, мс
  seq: number;        // порядок при равном времени (детерминизм)
  type: string;
  key?: string;       // для замены таймеров
  data: any;
}

export class EventHeap {
  private a: SimEvent[] = [];
  private seq = 0;
  get size() { return this.a.length; }
  push(e: Omit<SimEvent, "seq">) {
    const ev: SimEvent = { ...e, seq: this.seq++ };
    const a = this.a;
    a.push(ev);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cmp(a[i], a[p]) < 0) { [a[i], a[p]] = [a[p], a[i]]; i = p; } else break;
    }
  }
  private cmp(x: SimEvent, y: SimEvent) { return x.t - y.t || x.seq - y.seq; }
  peek(): SimEvent | undefined { return this.a[0]; }
  pop(): SimEvent | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.cmp(a[l], a[m]) < 0) m = l;
        if (r < a.length && this.cmp(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
  /** удалить события по ключу (замена таймера) */
  removeKey(key: string) {
    this.a = this.a.filter((e) => e.key !== key);
    // восстановить кучу
    for (let i = Math.floor(this.a.length / 2) - 1; i >= 0; i--) this.siftDown(i);
  }
  private siftDown(i: number) {
    const a = this.a;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < a.length && this.cmp(a[l], a[m]) < 0) m = l;
      if (r < a.length && this.cmp(a[r], a[m]) < 0) m = r;
      if (m === i) break;
      [a[i], a[m]] = [a[m], a[i]]; i = m;
    }
  }
  clear() { this.a = []; }
}

/* ---------- Утилиты IPv4 / MAC ---------- */

export const ip2n = (ip: string): number =>
  ip.split(".").reduce((acc, o) => (acc << 8) + (parseInt(o, 10) & 255), 0) >>> 0;

export const n2ip = (n: number): string =>
  [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");

export const maskFromPrefix = (p: number): number =>
  p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0;

export const prefixFromMask = (mask: string): number => {
  const n = ip2n(mask);
  let c = 0, v = n;
  while (v & 0x80000000) { c++; v = (v << 1) >>> 0; }
  return c;
};

export const networkOf = (ip: string, prefix: number): string =>
  n2ip((ip2n(ip) & maskFromPrefix(prefix)) >>> 0);

export const inSubnet = (ip: string, netIp: string, prefix: number): boolean =>
  (ip2n(ip) & maskFromPrefix(prefix)) >>> 0 === (ip2n(netIp) & maskFromPrefix(prefix)) >>> 0;

export const wildcardOf = (mask: string): string => n2ip((~ip2n(mask)) >>> 0);

/** совпадает ли ip с net по wildcard-маске ACL */
export const wildcardMatch = (ip: string, net: string, wc: string): boolean =>
  ((ip2n(ip) ^ ip2n(net)) & ~ip2n(wc)) >>> 0 === 0;

export const isValidIp = (s: string): boolean => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return false;
  return m.slice(1).every((o) => { const v = parseInt(o, 10); return v >= 0 && v <= 255; });
};

export const isValidMask = (s: string): boolean => {
  if (!isValidIp(s)) return false;
  const n = ip2n(s);
  if (n === 0) return true;
  const inv = (~n) >>> 0;
  return ((inv + 1) & inv) === 0; // непрерывная маска
};

/** wildcard OSPF/ACL: непрерывные единичные биты от младшего (0, 1, 3, 7, 255…) */
export const isValidWildcard = (s: string): boolean => {
  if (!isValidIp(s)) return false;
  const n = ip2n(s);
  return ((n & (n + 1)) >>> 0) === 0;
};

/** адрес +1 (для диапазонов DHCP) */
export function ipNext(ip: string, step = 1): string {
  return n2ip((ip2n(ip) + step) >>> 0);
}

export function ipInRange(ip: string, start: string, end: string): boolean {
  const v = ip2n(ip);
  return v >= ip2n(start) && v <= ip2n(end);
}

/** первый свободный адрес диапазона с учётом занятых */
export function pickLease(start: string, end: string, taken: Set<string>): string | null {
  let cur = start;
  for (let i = 0; i < 1024; i++) {
    if (ip2n(cur) > ip2n(end)) return null;
    if (!taken.has(cur)) return cur;
    cur = ipNext(cur);
  }
  return null;
}

export function randomMac(rng: Rng): string {
  const h = () =>
    Math.floor(rng.next() * 256).toString(16).padStart(2, "0").toUpperCase();
  // локально администрируемый, unicast
  return `${(parseInt(h(), 16) | 0x02).toString(16).padStart(2, "0").toUpperCase()}${h()}.${h()}${h()}.${h()}${h()}`;
}

export const macBroadcast = "FFFF.FFFF.FFFF";
export const macStp = "0180.C200.0000";
export const macOspf = "0100.5E00.0005";   // multicast 224.0.0.5 (AllSPFRouters)
export const ipOspfAll = "224.0.0.5";

export const isMulticastMac = (m: string) => (parseInt(m.slice(0, 2), 16) & 1) === 1;

export function fmtMac(m: string): string { return m.toUpperCase(); }

export const isValidHostname = (s: string): boolean => /^[a-zA-Z0-9][a-zA-Z0-9\-.]{0,62}$/.test(s);

/* ---------- Хелперы форматирования ---------- */

export function fmtClock(ms: number): string {
  const t = Math.max(0, ms);
  const mm = Math.floor(t / 60000);
  const ss = Math.floor((t % 60000) / 1000);
  const mmm = Math.floor(t % 1000);
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(mmm).padStart(3, "0")}`;
}

/** Время в стиле Wireshark: секунды от начала захвата */
export function fmtCapTime(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  return s < 0.0005 ? "0.000000" : s.toFixed(6);
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function deepClone<T>(x: T): T { return JSON.parse(JSON.stringify(x)); }

/* ---------- Общие типы представлений для UI ---------- */

export interface PortView {
  name: string;
  mac?: string;
  adminUp: boolean;
  operUp: boolean;
  connected: boolean;
  connector?: string;    // rj45/sfp/qsfp/console/usba/usbc/c13/c14/virtual
  portKind?: "eth" | "mgmt" | "power";
  speedMbps?: number;
  zone?: string;         // WAN/LAN/DMZ файрвола
  ip?: string;
  prefix?: number;
  ip6?: string;
  prefix6?: number;
  gateway?: string;
  mode?: "access" | "trunk" | "routed";
  vlan?: number;
  allowedVlans?: number[];
  stpRole?: string;
  stpState?: string;
  stpType?: string;
  counters: { rx: number; tx: number; errors: number };
}

export interface TopoNodeView {
  id: string;
  type: NodeType;
  label: string;
  hostname: string;
  os: string;
  osKind?: OsKind;                // linux/windows/proxmox/android
  osState?: "none" | "installing" | "ready";
  powered: boolean;
  guestOf?: string;               // узел — гость Proxmox (на канвасе не рисуется)
  guestMeta?: { vmid: number; kind: "vm" | "ct"; state: string };
  position: { x: number; y: number };
  ports: PortView[];
  configDirty: boolean; // running ≠ startup
  services?: string[];
  hasLease?: boolean;
  ipRouting?: boolean;            // switch-l3: включена маршрутизация
  ospf?: { pid: number; routerId: string; neighbors: number; passive: number };
  guests?: { vmid: number; kind: "vm" | "ct"; name: string; state: string; osKind: string }[];
  ssid?: string;                  // AP: транслируемый SSID
  wlanClients?: number;           // AP: число ассоциированных клиентов
  wifiAp?: string;                // клиент: hostname точки доступа, к которой подключён
  site?: string;                  // площадка размещения (geo-карта)
}

export interface TopoLinkView {
  id: string;
  fromNode: string; fromPort: string;
  toNode: string; toPort: string;
  up: boolean;         // физический линк жив
  aOper: boolean; bOper: boolean;
  type: string;
  length: number;
  cable?: string;       // CableId
  speedMbps?: number;   // согласованная скорость
  hidden?: boolean;
  air?: boolean;        // Wi-Fi линк (рисуется пунктиром с радио-глифом)
}

/* ---------- Инспектор пакетов ---------- */

export interface CaptureRecord {
  n: number;
  t: number;               // виртуальное время, мс
  srcNode: string;         // узел-отправитель (где захвачен исходящий)
  srcPort: string;
  dstNode: string;         // узел-получатель
  dstPort: string;
  outcome: "sent" | "dropped" | "processed";
  dropReason?: string;
  proto: string;           // ARP / ICMP / STP / DHCP / DNS / TCP / HTTP
  summary: string;         // краткое описание
  length: number;
  frame: Frame;            // полный разбор в UI
}

export interface LogRecord {
  t: number;
  node?: string;
  severity: "info" | "warning" | "error" | "success";
  text: string;
}

export interface AnimPkt {
  id: number;
  linkId: string;
  dir: 1 | -1;             // 1: from→to, -1: to→from
  proto: string;
  t0: number;              // виртуальное время старта
  dur: number;             // длительность пролёта в виртуальных мс
  kind: string;            // для иконки/цвета
  bytes: number;           // размер кадра (для расчёта загрузки в режиме «Трафик»)
}

/* событие «кадр прибыл в устройство и обрабатывается» — пульс на канвасе */
export interface NodeFx {
  id: number;
  node: string;
  t0: number;              // виртуальное время начала обработки
  dur: number;             // длительность пульса, виртуальные мс
  kind: string;            // цвет по типу пакета (как у AnimPkt.kind)
  label?: string;          // подпись действия: «маршрутизация: TTL 64→63», «ARP: who-has?»
}

/* ---------- Константы симуляции ---------- */

export const MAC_AGING_MS = 300_000;      // 300 с
export const ARP_AGING_MS = 240_000;
export const STP = {
  hello: 2000,
  forwardDelay: 1500,   // сжато: 15 c → 1.5 c виртуальных (настраивается для UX)
  maxAge: 4000,
  cost: 4,              // gigabit
};
export const LINK_PROPAGATION_PER_M = 0.000005;   // мс на метр (≈200 000 км/с)
export const NODE_PROC_DELAY = 0.6;               // базовая задержка обработки, мс
export const DHCP_DEFAULT_LEASE_MIN = 60;         // виртуальных минут
export const DNS_TIMEOUT_MS = 2000;
export const TCP_TIMEOUT_MS = 3000;
export const NAT_TIMEOUT_ICMP_MS = 30_000;
export const NAT_TIMEOUT_UDP_MS = 30_000;
export const NAT_TIMEOUT_TCP_MS = 120_000;
export const OSPF = {
  helloInterval: 5000,      // сжато: 10 c → 5 c виртуальных
  deadInterval: 20000,      // 4×hello
  spfDelay: 120,            // задержка пересчёта SPF, мс
  ad: 110,                  // administrative distance OSPF
  cost: 4,                  // стоимость гигабитного линка
};
export const OSPF3 = {
  helloInterval: 5000,      // те же сжатые таймеры, что и в v2
  deadInterval: 20000,
  spfDelay: 120,
  ad: 110,
  cost: 4,
};

/** префикс из wildcard-маски OSPF network-стейтмента */
export const prefixFromWildcard = (wc: string): number => {
  const inv = ip2n(wc);
  let c = 0, v = (~inv) >>> 0;
  if (v === 0) return 0;
  while (v & 0x80000000) { c++; v = (v << 1) >>> 0; }
  return c;
};
