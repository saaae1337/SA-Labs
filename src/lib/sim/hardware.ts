/* SA Labs — аппаратная модель: разъёмы, порты устройств, каталог кабелей.
   Реализм для сисадмина: кабель не воткнётся в неподходящий разъём,
   скорость согласуется по слабейшему звену, длина сегмента ограничена средой. */

export type Connector = "rj45" | "sfp" | "qsfp" | "console" | "usba" | "usbc" | "c13" | "c14" | "virtual";

export const CONNECTOR_LABEL: Record<Connector, string> = {
  rj45: "RJ45",
  sfp: "SFP+ (LC)",
  qsfp: "QSFP+ (40G)",
  console: "Console RJ45",
  usba: "USB-A",
  usbc: "USB-C",
  c13: "IEC C13 (розетка)",
  c14: "IEC C14 (вход БП)",
  virtual: "виртуальный",
};

/* ---------- Каталог кабелей ---------- */

export type CableId =
  | "utp-cat5" | "utp-cat5e" | "utp-cat6" | "utp-cat6a" | "utp-cat7" | "utp-cat8" | "utp-crossover"
  | "smf-lc" | "smf-er" | "mmf-lc" | "mmf-om4" | "dac-sfp" | "aoc-sfp" | "dac-25g" | "dac-40g"
  | "console" | "console-c" | "usb-eth-c"
  | "power"
  | "wifi-air";

export interface CableSpec {
  id: CableId;
  name: string;
  category: "Медь (Ethernet)" | "Оптика" | "Служебные" | "Электропитание";
  a: Connector;                  // разъём конца A
  b: Connector;                  // разъём конца B
  maxMbps: number;               // пропускная способность среды
  maxLen: number;                // максимальная длина сегмента, м
  note: string;
  /** стиль линии на канвасе */
  style: "copper" | "fiber" | "twinax" | "console" | "power" | "air";
  /** не показывать в каталоге кабелей (виртуальные среды) */
  hidden?: boolean;
}

export const CABLES: CableSpec[] = [
  {
    id: "utp-cat5", name: "UTP Cat5", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 100, maxLen: 100,
    note: "Устаревшая витая пара: 100BASE-TX, 100 Мбит/с до 100 м.",
    style: "copper",
  },
  {
    id: "utp-cat5e", name: "UTP Cat5e", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 1000, maxLen: 100,
    note: "Базовый стандарт домашней и офисной сети: 1 Гбит/с до 100 м.",
    style: "copper",
  },
  {
    id: "utp-cat6", name: "UTP Cat6", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 1000, maxLen: 100,
    note: "1 Гбит/с до 100 м, улучшенный шлейф и PoE++ (категория запаса).",
    style: "copper",
  },
  {
    id: "utp-cat6a", name: "UTP Cat6a", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 10000, maxLen: 100,
    note: "10GBASE-T: 10 Гбит/с до 100 м — серверные и агрегирующие линии.",
    style: "copper",
  },
  {
    id: "utp-cat7", name: "S/FTP Cat7", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 10000, maxLen: 100,
    note: "Экранированная витая пара: 10 Гбит/с до 100 м, защита от наводок.",
    style: "copper",
  },
  {
    id: "utp-cat8", name: "S/FTP Cat8.1", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 25000, maxLen: 30,
    note: "25/40GBASE-T до 30 м — стойка-сервер; на 1G/10G-портах работает как Cat6a.",
    style: "copper",
  },
  {
    id: "utp-crossover", name: "UTP Cat5e кроссовер", category: "Медь (Ethernet)",
    a: "rj45", b: "rj45", maxMbps: 1000, maxLen: 100,
    note: "Перекрёстная обжимка TX↔RX: PC-PC и старые свитчи без uplink. Современные порты с Auto-MDIX распрямляют.",
    style: "copper",
  },
  {
    id: "smf-lc", name: "Одномод SMF (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 10000,
    note: "10GBASE-LR: узкое волокно, дальние линии — до 10 км.",
    style: "fiber",
  },
  {
    id: "smf-er", name: "Одномод SMF ER (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 40000,
    note: "10GBASE-ER: до 40 км — связь между зданиями и городскими площадками.",
    style: "fiber",
  },
  {
    id: "mmf-lc", name: "Многомод MMF OM3 (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 300,
    note: "10GBASE-SR: толстое волокно, короткие линии внутри здания (до 300 м).",
    style: "fiber",
  },
  {
    id: "mmf-om4", name: "Многомод MMF OM4 (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 400,
    note: "10GBASE-SR на OM4: лазер 850 нм, до 400 м — межэтажные магистрали.",
    style: "fiber",
  },
  {
    id: "dac-sfp", name: "DAC twinax (SFP+)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 3,
    note: "Direct-Attach Copper: медный twinax 10 Гбит/с, внутри стойки до 3 м.",
    style: "twinax",
  },
  {
    id: "aoc-sfp", name: "AOC (SFP+)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 100,
    note: "Active Optical Cable: волоконный «патч-корд» 10 Гбит/с до 100 м.",
    style: "fiber",
  },
  {
    id: "dac-25g", name: "DAC SFP28 25G", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 25000, maxLen: 3,
    note: "25 Gigabit twinax: слот SFP28 принимает и SFP+ — скорость согласуется по слабейшему.",
    style: "twinax",
  },
  {
    id: "dac-40g", name: "DAC QSFP+ 40G", category: "Оптика",
    a: "qsfp", b: "qsfp", maxMbps: 40000, maxLen: 5,
    note: "40GBASE-CR4: толстый twinax x4 внутри стойки до 5 м. В SFP+ слот физически не входит.",
    style: "twinax",
  },
  {
    id: "console", name: "Консольный RJ45→USB-A", category: "Служебные",
    a: "usba", b: "console", maxMbps: 0, maxLen: 5,
    note: "Rollover-кабель управления: терминал ПК к console-порту Cisco.",
    style: "console",
  },
  {
    id: "console-c", name: "Консольный RJ45→USB-C", category: "Служебные",
    a: "usbc", b: "console", maxMbps: 0, maxLen: 3,
    note: "Современный rollover для ноутбуков без USB-A: терминал к console-порту.",
    style: "console",
  },
  {
    id: "usb-eth-c", name: "USB-C → RJ45 адаптер", category: "Служебные",
    a: "usbc", b: "rj45", maxMbps: 1000, maxLen: 2,
    note: "Сетевая карта в USB-C: единственный способ дать телефону/ультрабуку проводную сеть.",
    style: "copper",
  },
  {
    id: "power", name: "Шнур питания IEC C13→C14", category: "Электропитание",
    a: "c13", b: "c14", maxMbps: 0, maxLen: 15,
    note: "Шнур 220В: вход БП устройства (C14) ↔ розетка PDU (C13). До 15 м (с удлинителем). Розетка выключена — устройство обесточено.",
    style: "power",
  },
  {
    id: "wifi-air", name: "Радиоканал Wi-Fi (2.4 ГГц)", category: "Служебные",
    a: "virtual", b: "virtual", maxMbps: 300, maxLen: 45,
    note: "Беспроводной линк: создаётся автоматически при ассоциации клиента с точкой доступа. До 300 Мбит/с (802.11n), до ~45 м в помещении.",
    style: "air",
    hidden: true,
  },
];

export const cableById = (id: string): CableSpec | undefined =>
  CABLES.find((c) => c.id === id);

export const isConsoleCable = (id?: string): boolean => id === "console";

/* ---------- Порты устройств ---------- */

export interface PortHw {
  name: string;
  connector: Connector;
  maxMbps: number;
  /** eth — Ethernet-порт данных; mgmt — служебный (console/usb); power — IEC вход/розетка */
  kind: "eth" | "mgmt" | "power";
  zone?: string;                 // WAN/LAN/DMZ у файрвола
}

export interface DeviceSpec {
  platform: string;              // название модели для show version / инвентаря
  cores: number;
  ramMiB: number;
  diskGiB: number;
  ports: PortHw[];
  desc: string;
}

const conRj = (name: string, maxMbps = 1000): PortHw => ({ name, connector: "rj45", maxMbps, kind: "eth" });
const conSfp = (name: string, maxMbps = 10000): PortHw => ({ name, connector: "sfp", maxMbps, kind: "eth" });
const conQsfp = (name: string): PortHw => ({ name, connector: "qsfp", maxMbps: 40000, kind: "eth" });
const conConsole = (name: string): PortHw => ({ name, connector: "console", maxMbps: 0, kind: "mgmt" });
const conUsba = (name: string): PortHw => ({ name, connector: "usba", maxMbps: 0, kind: "mgmt" });
const conUsbc = (name: string, kind: "eth" | "mgmt" = "eth", maxMbps = 5000): PortHw => ({ name, connector: "usbc", maxMbps, kind });
const conC14 = (name = "PS1"): PortHw => ({ name, connector: "c14", maxMbps: 0, kind: "power" });
const conC13 = (name: string): PortHw => ({ name, connector: "c13", maxMbps: 0, kind: "power" });

export const DEVICE_SPECS: Record<string, DeviceSpec> = {
  pc: {
    platform: "Generic x86-64 Tower", cores: 4, ramMiB: 8192, diskGiB: 512,
    ports: [conRj("eth0"), conUsba("ttyUSB0"), conC14()],
    desc: "Настольный ПК: Ethernet-порт, USB-UART для консолей, вход БП IEC C14.",
  },
  laptop: {
    platform: "Generic x86-64 Laptop", cores: 4, ramMiB: 8192, diskGiB: 512,
    ports: [conRj("eth0"), conUsba("ttyUSB0"), conUsbc("usb1")],
    desc: "Ноутбук инженера: Ethernet, USB-A/USB-C, работает от батареи — шнур питания не нужен.",
  },
  phone: {
    platform: "Android Smartphone (ARM64)", cores: 8, ramMiB: 8192, diskGiB: 128,
    ports: [conUsbc("usb0")],
    desc: "Смартфон: сеть только через адаптер USB-C→RJ45 (Wi-Fi не эмулируется), питание от батареи.",
  },
  server: {
    platform: "Rack Server 1U", cores: 16, ramMiB: 65536, diskGiB: 2048,
    ports: [conRj("eno1"), conRj("eno2"), conSfp("eno3"), conQsfp("eno4"), conUsba("ttyUSB0"), conC14()],
    desc: "Стоечный сервер: 2×1G RJ45, 1×10G SFP+, 1×40G QSFP+, USB-UART, вход БП IEC C14.",
  },
  "switch-l2": {
    platform: "Access Switch 10-port", cores: 1, ramMiB: 512, diskGiB: 32,
    ports: [
      ...Array.from({ length: 8 }, (_, i) => conRj(`Gi0/${i + 1}`)),
      conSfp("Gi0/9"), conSfp("Gi0/10"),
      conConsole("Con0/0"), conC14(),
    ],
    desc: "Коммутатор доступа: 8×1G RJ45 + 2×10G SFP+ uplink + console + вход БП C14.",
  },
  "switch-l3": {
    platform: "L3 Distribution Switch 12-port", cores: 2, ramMiB: 1024, diskGiB: 32,
    ports: [
      ...Array.from({ length: 8 }, (_, i) => conRj(`Gi0/${i + 1}`)),
      conSfp("Gi0/9"), conSfp("Gi0/10"),
      conQsfp("Fo0/25"), conQsfp("Fo0/26"),
      conConsole("Con0/0"), conC14(),
    ],
    desc: "Коммутатор распределения: 8×1G RJ45 + 2×10G SFP+ + 2×40G QSFP+ (Fo0/25-26) + console + C14.",
  },
  router: {
    platform: "Enterprise Router", cores: 2, ramMiB: 1024, diskGiB: 64,
    ports: [conRj("Gi0/0"), conRj("Gi0/1"), conRj("Gi0/2"), conRj("Gi0/3"), conConsole("Con0/0"), conC14()],
    desc: "Роутер: 4×1G RJ45 (Gi0/0…Gi0/3), console-порт и вход БП C14.",
  },
  mikrotik: {
    platform: "MikroTik hEX RB750Gr3", cores: 2, ramMiB: 256, diskGiB: 1,
    ports: [
      conRj("ether1"), conRj("ether2"), conRj("ether3"), conRj("ether4"), conRj("ether5"),
      conUsba("usb1"),
    ],
    desc: "MikroTik hEX: 5×1G RJ45, USB. RouterOS 7 из коробки: ether1 — WAN с DHCP-клиентом, LAN 192.168.88.1/24 на ether2; CLI с деревом меню (/ip address…), ping в формате RouterOS, masquerade, /export, WebFig на порту 80. Питание — внешний БП.",
  },
  firewall: {
    platform: "Firewall Appliance", cores: 4, ramMiB: 4096, diskGiB: 64,
    ports: [
      { name: "Gi0/0", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "WAN" },
      { name: "Gi0/1", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "LAN" },
      { name: "Gi0/2", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "DMZ" },
      conConsole("Con0/0"), conC14(),
    ],
    desc: "Межсетевой экран: WAN, LAN, DMZ, console и вход БП C14. Политики — ACL между зонами.",
  },
  /* Proxmox — физические порты как у сервера (tap-порты ВМ добавляются динамически) */
  proxmox: {
    platform: "PVE Hypervisor Node 1U", cores: 16, ramMiB: 65536, diskGiB: 2048,
    ports: [conRj("eno1"), conRj("eno2"), conSfp("eno3"), conQsfp("eno4"), conUsba("ttyUSB0"), conC14()],
    desc: "Гипервизор Proxmox VE: eno1/eno2 1G, eno3 10G SFP+, eno4 40G QSFP+; бридж vmbr0 и гости-ВМ/CT.",
  },
  pdu: {
    platform: "Rack PDU 8-outlet", cores: 1, ramMiB: 128, diskGiB: 4,
    ports: [conC14("in0"), ...Array.from({ length: 8 }, (_, i) => conC13(`out${i + 1}`))],
    desc: "Сетевой фильтр стойки: вход C14 от ИБП/стены и 8 розеток C13. Розетка выключена — устройства обесточены.",
  },
  nas: {
    platform: "NAS Appliance 4-bay (DSM)", cores: 4, ramMiB: 8192, diskGiB: 8192,
    ports: [conRj("eth0"), conRj("eth1"), conSfp("eth2"), conUsba("usb0"), conC14()],
    desc: "Сетевое хранилище: 2×1G RJ45 (link aggregation), 1×10G SFP+, USB, вход БП C14. Из коробки: DSM с веб-мордой на порту 5000, SMB/NFS.",
  },
  camera: {
    platform: "IP Dome Camera (ONVIF)", cores: 1, ramMiB: 512, diskGiB: 32,
    ports: [conRj("eth0"), conC14("psu")],
    desc: "IP-камера: RJ45 (PoE/данные), вход блока питания. Прошивка из коробки: HTTP 80 (веб-морда), RTSP 554, ONVIF 8899, запись на SD-карту.",
  },
  pi: {
    platform: "Raspberry Pi 5 (ARM64)", cores: 4, ramMiB: 8192, diskGiB: 64,
    ports: [conRj("eth0"), conUsba("ttyUSB0")],
    desc: "Одноплатный компьютер: Gigabit Ethernet, USB-UART, собственный БП (шнур не нужен). Ставьте ОС и превращайте в DNS/DHCP/веб-сервер или аналога Pi-hole.",
  },
  printer: {
    platform: "LaserJet Pro M404 (JetDirect)", cores: 1, ramMiB: 512, diskGiB: 2,
    ports: [conRj("eth0"), conUsba("usb0"), conC14()],
    desc: "Сетевой принтер: прошивка JetDirect (HTTP 80, LPD 515, RAW 9100), Ethernet RJ45, вход БП C14.",
  },
  ap: {
    platform: "Wireless-AC Access Point", cores: 2, ramMiB: 512, diskGiB: 64,
    ports: [
      conRj("Gi0/1"), conConsole("Con0/0"), conC14(),
    ],
    desc: "Точка доступа Wi-Fi: мост между радиосредой и проводным портом Gi0/1. Клиенты подключаются по SSID (до 6 одновременно), скорость 300 Мбит/с.",
  },
  cloud: {
    platform: "ISP Edge Router (CloudNet)", cores: 4, ramMiB: 2048, diskGiB: 128,
    ports: [conRj("Gi0/0"), conRj("Gi0/1"), conRj("Gi0/2"), conRj("Gi0/3"), conConsole("Con0/0"), conC14()],
    desc: "Облако провайдера: DHCP-пул абонентов, DNS 8.8.8.8/8.8.4.4, HTTP-хосты example.net/example.com. Подключайте WAN своего роутера к Gi0/0.",
  },
};

export const specOf = (type: string, osKind?: string): DeviceSpec =>
  DEVICE_SPECS[type === "server" && osKind === "proxmox" ? "proxmox" : type] || DEVICE_SPECS.pc;

/* eth-порты спецификации (для конфигурации по умолчанию) */
export const ethPortsOf = (spec: DeviceSpec): PortHw[] => spec.ports.filter((p) => p.kind === "eth");

/* ---------- Согласование кабеля с портом ---------- */

export interface ConnectCheck {
  ok: boolean;
  reason?: string;
  /** согласованная скорость линка, Мбит/с (0 — консоль) */
  speedMbps: number;
  /** фиктивная длина, м — вычисляется по канвасу */
  length?: number;
}

export function checkConnector(portConnector: Connector, cableEnd: Connector): boolean {
  if (portConnector === cableEnd) return true;
  // шнур питания втыкается любым концом: C13-вилка в розетку PDU, C14-вилка во вход БП
  if ((portConnector === "c13" && cableEnd === "c14") || (portConnector === "c14" && cableEnd === "c13")) return true;
  return false;
}

/**
 * Полная проверка подключения кабеля к паре портов.
 * speedMbps = min(порт A, порт B, кабель) — согласование по слабейшему звену.
 */
export function checkCableConnect(
  cableId: string,
  a: { connector: Connector; maxMbps: number },
  b: { connector: Connector; maxMbps: number },
  lengthM: number,
): ConnectCheck {
  const c = cableById(cableId);
  if (!c) return { ok: false, reason: "Неизвестный тип кабеля", speedMbps: 0 };
  if (!checkConnector(a.connector, c.a)) {
    return {
      ok: false, speedMbps: 0,
      reason: `Разъём не подходит: у порта ${CONNECTOR_LABEL[a.connector]}, у кабеля ${CONNECTOR_LABEL[c.a]}`,
    };
  }
  if (!checkConnector(b.connector, c.b)) {
    return {
      ok: false, speedMbps: 0,
      reason: `Разъём не подходит: у порта ${CONNECTOR_LABEL[b.connector]}, у кабеля ${CONNECTOR_LABEL[c.b]}`,
    };
  }
  if (lengthM > c.maxLen) {
    return {
      ok: false, speedMbps: 0,
      reason: `Сегмент ${lengthM} м превышает максимум для ${c.name} (${c.maxLen} м) — прокладывайте ближе или возьмите другой кабель`,
    };
  }
  if (c.maxMbps === 0) {
    // консольный/питание: скорость не согласуется
    return { ok: true, speedMbps: 0, length: lengthM };
  }
  const portA = a.connector === "sfp" || a.maxMbps >= 10000 ? a.maxMbps : a.maxMbps;
  const speed = Math.min(a.maxMbps, b.maxMbps, c.maxMbps);
  void portA;
  return { ok: true, speedMbps: speed, length: lengthM };
}

/** длина сегмента по расстоянию на канвасе (1 м ≈ 12 px, минимум 1 м) */
export const lengthFromCanvas = (distPx: number): number =>
  Math.max(1, Math.round(distPx / 12));

/** компактная подпись кабеля для канваса */
export const cableShort = (id?: string): string => {
  const c = id ? cableById(id) : undefined;
  if (!c) return "UTP 5e";
  return c.id === "console" ? "console"
    : c.id === "console-c" ? "console-C"
    : c.id === "usb-eth-c" ? "USB⇢eth"
    : c.id === "power" ? "220V"
    : c.id === "smf-lc" ? "SMF"
    : c.id === "smf-er" ? "SMF-ER"
    : c.id === "mmf-lc" ? "MMF3"
    : c.id === "mmf-om4" ? "MMF4"
    : c.id === "dac-sfp" ? "DAC"
    : c.id === "dac-25g" ? "DAC25"
    : c.id === "dac-40g" ? "DAC40"
    : c.id === "aoc-sfp" ? "AOC"
    : c.id === "utp-crossover" ? "cross"
    : c.id.replace("utp-", "").toUpperCase();
};

/** категории каталога в порядке отображения */
export const CABLE_CATEGORIES = ["Медь (Ethernet)", "Оптика", "Служебные", "Электропитание"] as const;
