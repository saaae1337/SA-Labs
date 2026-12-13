/* SA Labs — аппаратная модель: разъёмы, порты устройств, каталог кабелей.
   Реализм для сисадмина: кабель не воткнётся в неподходящий разъём,
   скорость согласуется по слабейшему звену, длина сегмента ограничена средой. */

export type Connector = "rj45" | "sfp" | "console" | "usba" | "virtual";

export const CONNECTOR_LABEL: Record<Connector, string> = {
  rj45: "RJ45",
  sfp: "SFP+ (LC)",
  console: "Console RJ45",
  usba: "USB-A",
  virtual: "виртуальный",
};

/* ---------- Каталог кабелей ---------- */

export type CableId =
  | "utp-cat5" | "utp-cat5e" | "utp-cat6" | "utp-cat6a" | "utp-cat7"
  | "smf-lc" | "mmf-lc" | "dac-sfp" | "aoc-sfp"
  | "console";

export interface CableSpec {
  id: CableId;
  name: string;
  category: "Медь (Ethernet)" | "Оптика" | "Служебные";
  a: Connector;                  // разъём конца A
  b: Connector;                  // разъём конца B
  maxMbps: number;               // пропускная способность среды
  maxLen: number;                // максимальная длина сегмента, м
  note: string;
  /** стиль линии на канвасе */
  style: "copper" | "fiber" | "twinax" | "console";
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
    id: "smf-lc", name: "Одномод SMF (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 10000,
    note: "10GBASE-LR: узкое волокно, дальние линии — до 10 км.",
    style: "fiber",
  },
  {
    id: "mmf-lc", name: "Многомод MMF OM3 (LC)", category: "Оптика",
    a: "sfp", b: "sfp", maxMbps: 10000, maxLen: 550,
    note: "10GBASE-SR: толстое волокно, короткие линии внутри здания.",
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
    id: "console", name: "Консольный RJ45→USB-A", category: "Служебные",
    a: "usba", b: "console", maxMbps: 0, maxLen: 5,
    note: "Rollover-кабель управления: терминал ПК к console-порту Cisco.",
    style: "console",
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
  /** eth — Ethernet-порт данных; mgmt — служебный (console/usb) */
  kind: "eth" | "mgmt";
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
const conConsole = (name: string): PortHw => ({ name, connector: "console", maxMbps: 0, kind: "mgmt" });
const conUsba = (name: string): PortHw => ({ name, connector: "usba", maxMbps: 0, kind: "mgmt" });

export const DEVICE_SPECS: Record<string, DeviceSpec> = {
  pc: {
    platform: "Generic x86-64 Tower", cores: 4, ramMiB: 8192, diskGiB: 512,
    ports: [conRj("eth0"), conUsba("ttyUSB0")],
    desc: "Настольный ПК: один Ethernet-порт на материнской плате + USB-UART для консолей.",
  },
  laptop: {
    platform: "Generic x86-64 Laptop", cores: 4, ramMiB: 8192, diskGiB: 512,
    ports: [conRj("eth0"), conUsba("ttyUSB0")],
    desc: "Ноутбук инженера: Ethernet-порт и USB-UART адаптер (консольное управление).",
  },
  phone: {
    platform: "Android Smartphone (ARM64)", cores: 8, ramMiB: 8192, diskGiB: 128,
    ports: [conRj("usb0")],
    desc: "Смартфон: сеть только через USB-C→Ethernet адаптер (Wi-Fi не эмулируется).",
  },
  server: {
    platform: "Rack Server 1U", cores: 16, ramMiB: 65536, diskGiB: 2048,
    ports: [conRj("eno1"), conRj("eno2"), conSfp("eno3"), conUsba("ttyUSB0")],
    desc: "Стоечный сервер: 2×1G RJ45, 1×10G SFP+ и USB-UART для консоли.",
  },
  "switch-l2": {
    platform: "Access Switch 10-port", cores: 1, ramMiB: 512, diskGiB: 32,
    ports: [
      ...Array.from({ length: 8 }, (_, i) => conRj(`Gi0/${i + 1}`)),
      conSfp("Gi0/9"), conSfp("Gi0/10"),
      conConsole("Con0/0"),
    ],
    desc: "Коммутатор доступа: 8×1G RJ45 + 2×10G SFP+ uplink + console-порт.",
  },
  "switch-l3": {
    platform: "L3 Distribution Switch 10-port", cores: 2, ramMiB: 1024, diskGiB: 32,
    ports: [
      ...Array.from({ length: 8 }, (_, i) => conRj(`Gi0/${i + 1}`)),
      conSfp("Gi0/9"), conSfp("Gi0/10"),
      conConsole("Con0/0"),
    ],
    desc: "Коммутатор распределения: 8×1G RJ45 + 2×10G SFP+ + console-порт.",
  },
  router: {
    platform: "Enterprise Router", cores: 2, ramMiB: 1024, diskGiB: 64,
    ports: [conRj("Gi0/0"), conRj("Gi0/1"), conRj("Gi0/2"), conRj("Gi0/3"), conConsole("Con0/0")],
    desc: "Роутер: 4×1G RJ45 (Gi0/0…Gi0/3) и console-порт.",
  },
  firewall: {
    platform: "Firewall Appliance", cores: 4, ramMiB: 4096, diskGiB: 64,
    ports: [
      { name: "Gi0/0", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "WAN" },
      { name: "Gi0/1", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "LAN" },
      { name: "Gi0/2", connector: "rj45", maxMbps: 1000, kind: "eth", zone: "DMZ" },
      conConsole("Con0/0"),
    ],
    desc: "Межсетевой экран: WAN, LAN, DMZ и console-порт. Политики — ACL между зонами.",
  },
  /* Proxmox — физические порты как у сервера (tap-порты ВМ добавляются динамически) */
  proxmox: {
    platform: "PVE Hypervisor Node 1U", cores: 16, ramMiB: 65536, diskGiB: 2048,
    ports: [conRj("eno1"), conRj("eno2"), conSfp("eno3"), conUsba("ttyUSB0")],
    desc: "Гипервизор Proxmox VE: eno1/eno2 1G, eno3 10G SFP+; бридж vmbr0 и гости-ВМ/CT.",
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
  // SFP-слоты принимают DAC/AOC/оптику — всё с концом sfp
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
    // консольный кабель: скорость не согласуется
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
    : c.id === "smf-lc" ? "SMF"
    : c.id === "mmf-lc" ? "MMF"
    : c.id === "dac-sfp" ? "DAC"
    : c.id === "aoc-sfp" ? "AOC"
    : c.id.replace("utp-", "").toUpperCase();
};
