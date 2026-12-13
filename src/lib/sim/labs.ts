/* SA Labs — демо-лаборатории (формат JSON, раздел 13 плана) */
import { LabDoc } from "./core";

/* ---------- Лаборатория 1: Домашняя сеть ---------- */

export const LAB_HOME: LabDoc = {
  version: "1.0",
  meta: {
    id: "lab-home-basics",
    title: "Домашняя сеть: первый ping",
    author: "SA Labs",
    description:
      "Базовая домашняя сеть: ПК, коммутатор и роутер-шлюз. Назначьте адрес ПК, проверьте шлюз и отправьте первый ping до dns.google (8.8.8.8).",
    difficulty: "beginner",
    tags: ["beginner", "home", "ip", "ping"],
  },
  simulation: { seed: 42, timeScale: 1 },
  nodes: [
    {
      id: "pc-vasya", type: "pc", os: "linux", label: "PC-Вася",
      position: { x: 120, y: 190 },
      config: { hostname: "pc-vasya", interfaces: [{ name: "eth0", mac: "AA.BB.CC.00.00.10", up: true }] },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 360, y: 190 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз)",
      position: { x: 610, y: 190 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.1.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "8.8.8.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "srv-dns", type: "server", os: "linux", label: "dns.google",
      position: { x: 860, y: 190 },
      config: { hostname: "dns-google", interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }] },
    },
  ],
  links: [
    { id: "l1", from: "pc-vasya:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-1:Gi0/1", to: "srv-dns:eth0", type: "copper", length: 1000 },
  ],
  missions: [
    {
      id: "m1",
      title: "Шаг 1. Назначьте адрес на ПК",
      description:
        "На PC-Вася нет IP-адреса. Назначьте адрес 192.168.1.10/24 на eth0 (ip addr add 192.168.1.10/24 dev eth0) и убедитесь, что шлюз 192.168.1.1 отвечает на ping.",
      difficulty: "beginner",
      checks: [
        { type: "iface-up", node: "pc-vasya", iface: "eth0", desc: "Интерфейс eth0 на PC-Вася поднят и подключён" },
        { type: "ip-in-subnet", node: "pc-vasya", subnet: "192.168.1.0", prefix: 24, desc: "На eth0 назначен адрес из сети 192.168.1.0/24" },
        { type: "ping", from: "pc-vasya", to: "192.168.1.1", desc: "Шлюз 192.168.1.1 отвечает на ping" },
      ],
      hints: [
        "Откройте терминал ПК (клик по устройству → «Терминал»).",
        "ip addr show покажет текущее состояние интерфейса.",
        "ip addr add 192.168.1.10/24 dev eth0 назначает адрес.",
        "ping 192.168.1.1 проверит шлюз (на Linux удобно ping -c 4).",
      ],
      solution: "ip addr add 192.168.1.10/24 dev eth0 && ping -c 4 192.168.1.1",
    },
    {
      id: "m2",
      title: "Шаг 2. Первый ping до интернета",
      description:
        "Настройте маршрут по умолчанию на ПК (ip route add default via 192.168.1.1) и добейтесь успешного ping до dns.google (8.8.8.8).",
      difficulty: "beginner",
      checks: [
        { type: "ping", from: "pc-vasya", to: "192.168.1.1", desc: "Шлюз 192.168.1.1 отвечает" },
        { type: "ping", from: "pc-vasya", to: "8.8.8.8", desc: "dns.google (8.8.8.8) отвечает" },
      ],
      hints: [
        "Без маршрута по умолчанию ПК знает только свою сеть 192.168.1.0/24.",
        "ip route show покажет таблицу маршрутизации.",
        "ip route add default via 192.168.1.1 — маршрут по умолчанию.",
        "Смотрите путь пакета в инспекторе (вкладка «Пакеты»).",
      ],
      solution: "ip route add default via 192.168.1.1 && ping -c 4 8.8.8.8",
    },
  ],
};

/* ---------- Лаборатория 2: Статическая маршрутизация между офисами ---------- */

export const LAB_STATIC: LabDoc = {
  version: "1.0",
  meta: {
    id: "lab-static-routing",
    title: "Два офиса: статическая маршрутизация",
    author: "SA Labs",
    description:
      "Два офиса связаны через WAN 10.0.0.0/30. Настройте статические маршруты на обоих роутерах, чтобы ПК офиса A связался с ПК офиса B.",
    difficulty: "intermediate",
    tags: ["static", "routing", "cisco", "ccna"],
  },
  simulation: { seed: 1337, timeScale: 1 },
  nodes: [
    {
      id: "pc-a", type: "pc", os: "linux", label: "PC-A (офис А)",
      position: { x: 110, y: 150 },
      config: {
        hostname: "pc-a",
        interfaces: [{ name: "eth0", ip: "192.168.10.10", prefix: 24, gateway: "192.168.10.1", mac: "AA.BB.CC.00.00.1A", up: true }],
      },
    },
    {
      id: "sw-a", type: "switch-l2", os: "cisco-ios-15", label: "SW-A",
      position: { x: 330, y: 150 },
      config: { hostname: "SW-A", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-a", type: "router", os: "cisco-ios-15", label: "R-A",
      position: { x: 550, y: 150 },
      config: {
        hostname: "R-A",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.10.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "10.0.0.1", prefix: 30, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "r-b", type: "router", os: "cisco-ios-15", label: "R-B",
      position: { x: 790, y: 150 },
      config: {
        hostname: "R-B",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.0.2", prefix: 30, up: true },
          { name: "Gi0/1", ip: "192.168.20.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "sw-b", type: "switch-l2", os: "cisco-ios-15", label: "SW-B",
      position: { x: 1010, y: 150 },
      config: { hostname: "SW-B", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "pc-b", type: "pc", os: "linux", label: "PC-B (офис B)",
      position: { x: 1230, y: 150 },
      config: {
        hostname: "pc-b",
        interfaces: [{ name: "eth0", ip: "192.168.20.10", prefix: 24, gateway: "192.168.20.1", mac: "AA.BB.CC.00.00.2B", up: true }],
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-a:eth0", to: "sw-a:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-a:Gi0/2", to: "r-a:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-a:Gi0/1", to: "r-b:Gi0/0", type: "copper", length: 500 },
    { id: "l4", from: "r-b:Gi0/1", to: "sw-b:Gi0/1", type: "copper", length: 3 },
    { id: "l5", from: "sw-b:Gi0/2", to: "pc-b:eth0", type: "copper", length: 5 },
  ],
  missions: [
    {
      id: "m1",
      title: "Маршруты до удалённой сети",
      description:
        "R-A не знает сеть 192.168.20.0/24, а R-B — сеть 192.168.10.0/24. Добавьте по одному статическому маршруту на каждом роутере и добейтесь ping от PC-A до PC-B (192.168.20.10).",
      difficulty: "intermediate",
      checks: [
        { type: "route-exists", node: "r-a", dest: "192.168.20.0", mask: "255.255.255.0", nextHop: "10.0.0.2", desc: "На R-A есть маршрут к 192.168.20.0/24 через 10.0.0.2" },
        { type: "route-exists", node: "r-b", dest: "192.168.10.0", mask: "255.255.255.0", nextHop: "10.0.0.1", desc: "На R-B есть маршрут к 192.168.10.0/24 через 10.0.0.1" },
        { type: "ping", from: "pc-a", to: "192.168.20.10", desc: "PC-A доступен PC-B по ping" },
      ],
      hints: [
        "show ip route на R-A: сеть B отсутствует.",
        "На R-A: configure terminal → ip route 192.168.20.0 255.255.255.0 10.0.0.2.",
        "На R-B: ip route 192.168.10.0 255.255.255.0 10.0.0.1.",
        "Проверка: show ip route должна показать S-маршрут; затем ping с PC-A.",
      ],
      solution: "R-A: ip route 192.168.20.0 255.255.255.0 10.0.0.2 | R-B: ip route 192.168.10.0 255.255.255.0 10.0.0.1",
    },
  ],
};

/* ---------- Лаборатория 3: Поиск неисправности ---------- */

export const LAB_TROUBLE: LabDoc = {
  version: "1.0",
  meta: {
    id: "lab-troubleshoot-gw",
    title: "Неисправность: интернет пропал у Васи",
    author: "SA Labs",
    description:
      "У PC-Вася пропал доступ в интернет. Сеть полностью настроена, но что-то сломалось. Найдите и устраните неисправность.",
    difficulty: "beginner",
    tags: ["troubleshooting", "gateway", "diagnostics"],
  },
  simulation: { seed: 2024, timeScale: 1 },
  nodes: [
    {
      id: "pc-vasya", type: "pc", os: "linux", label: "PC-Вася",
      position: { x: 120, y: 190 },
      config: {
        hostname: "pc-vasya",
        interfaces: [{ name: "eth0", ip: "192.168.1.10", prefix: 24, gateway: "192.168.1.254", mac: "AA.BB.CC.00.00.10", up: true }],
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 360, y: 190 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз)",
      position: { x: 610, y: 190 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.1.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "8.8.8.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "srv-dns", type: "server", os: "linux", label: "dns.google",
      position: { x: 860, y: 190 },
      config: { hostname: "dns-google", interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }] },
    },
  ],
  links: [
    { id: "l1", from: "pc-vasya:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-1:Gi0/1", to: "srv-dns:eth0", type: "copper", length: 1000 },
  ],
  missions: [
    {
      id: "m1",
      title: "Восстановите связность",
      description:
        "Проверьте ping 8.8.8.8 с PC-Вася, найдите причину отказа и устраните её. Проверка проходит, если dns.google снова отвечает.",
      difficulty: "beginner",
      checks: [
        { type: "ip-in-subnet", node: "pc-vasya", subnet: "192.168.1.0", prefix: 24, desc: "Адрес ПК остаётся в сети 192.168.1.0/24" },
        { type: "ping", from: "pc-vasya", to: "192.168.1.1", desc: "Настоящий шлюз 192.168.1.1 отвечает" },
        { type: "ping", from: "pc-vasya", to: "8.8.8.8", desc: "dns.google (8.8.8.8) снова отвечает" },
      ],
      hints: [
        "Начните с ip route show на ПК: куда отправляются пакеты в интернет?",
        "Сравните адрес шлюза на ПК с адресом LAN-интерфейса R-1 (show ip interface brief).",
        "Шлюз на ПК указывает на несуществующий адрес — исправьте его.",
        "ip route del default && ip route add default via 192.168.1.1",
      ],
      solution: "ip route del default; ip route add default via 192.168.1.1",
    },
  ],
};

export const DEMO_LABS: LabDoc[] = [LAB_HOME, LAB_STATIC, LAB_TROUBLE];
