/* SA Labs — демо-лаборатории (формат JSON, раздел 13 плана).
   Шесть лабораторий: базовая IP-связность, статика, траблшутинг,
   DHCP+DNS, NAT в интернет, ACL-безопасность. */
import { LabDoc } from "./core";

/* ---------- Лаборатория 1: Домашняя сеть ---------- */

export const LAB_HOME: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-home-basics",
    title: "Домашняя сеть: первый ping",
    author: "SA Labs",
    description:
      "Базовая домашняя сеть: ПК, коммутатор и роутер-шлюз. Назначьте адрес ПК, проверьте шлюз, откройте интернет и заберите страницу с веб-сервера.",
    difficulty: "beginner",
    tags: ["beginner", "home", "ip", "ping", "http"],
    examMinutes: 10,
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
      id: "srv-inet", type: "server", os: "linux", label: "srv-inet (8.8.8.8)",
      position: { x: 880, y: 190 },
      config: {
        hostname: "dns-google",
        interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>dns.google</title></head>\n  <body>\n    <h1>dns.google</h1>\n    <p>Служебная страница публичного узла SA Labs.</p>\n  </body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-vasya:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-1:Gi0/1", to: "srv-inet:eth0", type: "copper", length: 1000 },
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
        "Настройте маршрут по умолчанию на ПК (ip route add default via 192.168.1.1) и добейтесь успешного ping до узла 8.8.8.8.",
      difficulty: "beginner",
      checks: [
        { type: "ping", from: "pc-vasya", to: "192.168.1.1", desc: "Шлюз 192.168.1.1 отвечает" },
        { type: "ping", from: "pc-vasya", to: "8.8.8.8", desc: "Публичный узел 8.8.8.8 отвечает" },
      ],
      hints: [
        "Без маршрута по умолчанию ПК знает только свою сеть 192.168.1.0/24.",
        "ip route show покажет таблицу маршрутизации.",
        "ip route add default via 192.168.1.1 — маршрут по умолчанию.",
        "Смотрите путь пакета в инспекторе (вкладка «Пакеты»).",
      ],
      solution: "ip route add default via 192.168.1.1 && ping -c 4 8.8.8.8",
    },
    {
      id: "m3",
      title: "Шаг 3. HTTP: заберите страницу",
      description:
        "На узле 8.8.8.8 работает веб-сервер nginx. Выполните curl http://8.8.8.8 с PC-Вася и получите ответ HTTP 200 с телом страницы.",
      difficulty: "beginner",
      checks: [
        { type: "ping", from: "pc-vasya", to: "8.8.8.8", desc: "Узел 8.8.8.8 по-прежнему доступен" },
        { type: "http-ok", from: "pc-vasya", host: "8.8.8.8", desc: "curl http://8.8.8.8 возвращает HTTP 200" },
      ],
      hints: [
        "curl строит TCP-соединение (SYN → SYN-ACK → ACK) и отправляет GET.",
        "Если соединение висит — проверьте маршрут и порт 80 (curl пишет причину).",
        "Команда: curl http://8.8.8.8",
        "Разбор кадров смотрите во вкладке «Пакеты»: там виден весь handshake.",
      ],
      solution: "curl http://8.8.8.8",
    },
  ],
};

/* ---------- Лаборатория 2: Статическая маршрутизация между офисами ---------- */

export const LAB_STATIC: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-static-routing",
    title: "Два офиса: статическая маршрутизация",
    author: "SA Labs",
    description:
      "Два офиса связаны через WAN 10.0.0.0/30. Настройте статические маршруты на обоих роутерах, чтобы ПК офиса A связался с ПК офиса B.",
    difficulty: "intermediate",
    tags: ["static", "routing", "cisco", "ccna"],
    examMinutes: 12,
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
        "Проверка пути: traceroute 192.168.20.10 с PC-A покажет оба роутера.",
      ],
      solution: "R-A: ip route 192.168.20.0 255.255.255.0 10.0.0.2 | R-B: ip route 192.168.10.0 255.255.255.0 10.0.0.1",
    },
  ],
};

/* ---------- Лаборатория 3: Поиск неисправности ---------- */

export const LAB_TROUBLE: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-troubleshoot-gw",
    title: "Неисправность: интернет пропал у Васи",
    author: "SA Labs",
    description:
      "У PC-Вася пропал доступ в интернет. Сеть полностью настроена, но что-то сломалось. Найдите и устраните неисправность.",
    difficulty: "beginner",
    tags: ["troubleshooting", "gateway", "diagnostics"],
    examMinutes: 8,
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
      id: "srv-inet", type: "server", os: "linux", label: "srv-inet (8.8.8.8)",
      position: { x: 880, y: 190 },
      config: {
        hostname: "dns-google",
        interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>dns.google</title></head>\n  <body><h1>dns.google</h1></body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-vasya:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-1:Gi0/1", to: "srv-inet:eth0", type: "copper", length: 1000 },
  ],
  missions: [
    {
      id: "m1",
      title: "Восстановите связность",
      description:
        "Проверьте ping 8.8.8.8 с PC-Вася, найдите причину отказа и устраните её. Проверка проходит, если узел снова отвечает.",
      difficulty: "beginner",
      checks: [
        { type: "ip-in-subnet", node: "pc-vasya", subnet: "192.168.1.0", prefix: 24, desc: "Адрес ПК остаётся в сети 192.168.1.0/24" },
        { type: "ping", from: "pc-vasya", to: "192.168.1.1", desc: "Настоящий шлюз 192.168.1.1 отвечает" },
        { type: "ping", from: "pc-vasya", to: "8.8.8.8", desc: "Узел 8.8.8.8 снова отвечает" },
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

/* ---------- Лаборатория 4: DHCP и DNS ---------- */

export const LAB_DHCP_DNS: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-dhcp-dns",
    title: "DHCP и DNS: адреса и имена",
    author: "SA Labs",
    description:
      "Сервер SRV-1 раздаёт адреса по DHCP (isc-dhcp-server) и отвечает на DNS-запросы (bind9). Получите адреса на двух ПК по DHCP, разрешите имя web.lab и откройте сайт по имени.",
    difficulty: "intermediate",
    tags: ["dhcp", "dns", "services", "linux"],
    examMinutes: 15,
  },
  simulation: { seed: 777, timeScale: 1 },
  nodes: [
    {
      id: "pc-c1", type: "pc", os: "linux", label: "PC-C1",
      position: { x: 110, y: 120 },
      config: { hostname: "pc-c1", interfaces: [{ name: "eth0", mac: "AA.BB.CC.00.00.31", up: true }] },
    },
    {
      id: "pc-c2", type: "pc", os: "linux", label: "PC-C2",
      position: { x: 110, y: 260 },
      config: { hostname: "pc-c2", interfaces: [{ name: "eth0", mac: "AA.BB.CC.00.00.32", up: true }] },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 350, y: 190 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "srv-1", type: "server", os: "linux", label: "SRV-1 (dhcpd+dns+web)",
      position: { x: 600, y: 190 },
      config: {
        hostname: "srv-1",
        interfaces: [{ name: "eth0", ip: "192.168.10.50", prefix: 24, gateway: "192.168.10.1", mac: "AA.BB.CC.00.00.50", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>web.lab</title></head>\n  <body>\n    <h1>Добро пожаловать на web.lab</h1>\n    <p>Внутренний сайт компании за NAT/DNS — страница обслуживается SRV-1.</p>\n  </body>\n</html>" },
          named: { running: true, records: { "web.lab": "192.168.10.50", "srv-1.lab": "192.168.10.50" } },
          dhcpd: { running: true, interface: "eth0", start: "192.168.10.100", end: "192.168.10.149", prefix: 24, gateway: "192.168.10.1", dns: "192.168.10.50", leaseMin: 60 },
        },
      },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз)",
      position: { x: 840, y: 190 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.10.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "8.8.8.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "srv-inet", type: "server", os: "linux", label: "srv-inet (8.8.8.8)",
      position: { x: 1090, y: 190 },
      config: {
        hostname: "dns-google",
        interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html><head><title>dns.google</title></head><body><h1>dns.google</h1></body></html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-c1:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "pc-c2:eth0", to: "sw-1:Gi0/2", type: "copper", length: 7 },
    { id: "l3", from: "sw-1:Gi0/3", to: "srv-1:eth0", type: "copper", length: 4 },
    { id: "l4", from: "sw-1:Gi0/4", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "l5", from: "r-1:Gi0/1", to: "srv-inet:eth0", type: "copper", length: 1000 },
  ],
  missions: [
    {
      id: "m1",
      title: "Получите адреса по DHCP",
      description:
        "На PC-C1 и PC-C2 адресов нет. Выполните dhclient eth0 на обоих — они должны получить адреса из пула 192.168.10.100–149 от SRV-1 (последовательность DORA видна во вкладке «Пакеты»).",
      difficulty: "intermediate",
      checks: [
        { type: "dhcp-lease", node: "pc-c1", subnet: "192.168.10.0", prefix: 24, desc: "PC-C1 получил адрес по DHCP из сети 192.168.10.0/24" },
        { type: "dhcp-lease", node: "pc-c2", subnet: "192.168.10.0", prefix: 24, desc: "PC-C2 получил адрес по DHCP из сети 192.168.10.0/24" },
        { type: "ping", from: "pc-c1", to: "192.168.10.1", desc: "Шлюз 192.168.10.1 отвечает с PC-C1" },
      ],
      hints: [
        "dhcpd уже запущен на SRV-1: systemctl status dhcpd покажет состояние.",
        "На ПК введите: dhclient eth0 — в терминале появится лог DISCOVER/OFFER/REQUEST/ACK.",
        "Проверка адреса: ip addr show (адрес помечен как dynamic) и dhcpd leases на SRV-1.",
        "Если адреса нет — проверьте, на каком интерфейсе слушает dhcpd (dhcpd interface eth0).",
      ],
      solution: "на обоих ПК: dhclient eth0",
    },
    {
      id: "m2",
      title: "Разрешите имя web.lab",
      description:
        "DNS-сервер bind9 на SRV-1 хранит запись web.lab → 192.168.10.50. После DHCP адреса DNS-сервер уже прописан в /etc/resolv.conf. Выполните dig web.lab на PC-C1.",
      difficulty: "intermediate",
      checks: [
        { type: "dns-resolves", node: "pc-c1", name: "web.lab", expect: "192.168.10.50", desc: "web.lab разрешается в 192.168.10.50 через DNS" },
        { type: "dns-resolves", node: "pc-c2", name: "web.lab", expect: "192.168.10.50", desc: "web.lab разрешается и с PC-C2" },
      ],
      hints: [
        "cat /etc/resolv.conf покажет nameserver — он прилетел с DHCP (dns-server в пуле).",
        "dig web.lab отправит UDP-запрос на порт 53 — наблюдайте его в инспекторе.",
        "Если таймаут — проверьте systemctl status named на SRV-1.",
        "nslookup web.lab — то же самое другим синтаксисом.",
      ],
      solution: "dig web.lab",
    },
    {
      id: "m3",
      title: "Откройте сайт по имени",
      description:
        "Теперь соедините всё вместе: curl http://web.lab на PC-C1 должен вернуть HTTP 200 и HTML страницы внутреннего сайта.",
      difficulty: "intermediate",
      checks: [
        { type: "http-ok", from: "pc-c1", host: "web.lab", desc: "curl http://web.lab с PC-C1 возвращает HTTP 200" },
        { type: "service-state", node: "srv-1", service: "nginx", state: "running", desc: "nginx на SRV-1 работает" },
      ],
      hints: [
        "curl сам разрешит имя через DNS и откроет TCP:80.",
        "В инспекторе видно полную цепочку: DNS-запрос → SYN → GET → 200.",
        "Если refused — systemctl start nginx на SRV-1.",
      ],
      solution: "curl http://web.lab",
    },
  ],
};

/* ---------- Лаборатория 5: NAT в интернет ---------- */

export const LAB_NAT: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-nat-inet",
    title: "NAT и PAT: выход частной сети в интернет",
    author: "SA Labs",
    description:
      "LAN 192.168.1.0/24 выходит в интернет через R-NAT. Провайдер маршрутизирует только публичную сеть 203.0.113.0/24 — без NAT пакеты частной сети не вернутся. Настройте PAT (overload), а затем статический NAT.",
    difficulty: "advanced",
    tags: ["nat", "pat", "cisco", "ccna"],
    examMinutes: 20,
  },
  simulation: { seed: 2026, timeScale: 1 },
  nodes: [
    {
      id: "pc-h1", type: "pc", os: "linux", label: "PC-H1",
      position: { x: 110, y: 170 },
      config: {
        hostname: "pc-h1",
        interfaces: [{ name: "eth0", ip: "192.168.1.10", prefix: 24, gateway: "192.168.1.1", mac: "AA.BB.CC.00.00.41", up: true }],
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 320, y: 170 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-nat", type: "router", os: "cisco-ios-15", label: "R-NAT",
      position: { x: 540, y: 170 },
      config: {
        hostname: "R-NAT",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.1.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "203.0.113.2", prefix: 24, up: true },
        ],
        // маршрут по умолчанию выдан провайдером вместе с адресом
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "203.0.113.1" }],
      },
    },
    {
      id: "r-isp", type: "router", os: "cisco-ios-15", label: "R-ISP",
      position: { x: 780, y: 170 },
      config: {
        hostname: "R-ISP",
        interfaces: [
          { name: "Gi0/0", ip: "203.0.113.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "8.8.8.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "srv-web", type: "server", os: "linux", label: "srv-web (8.8.8.8)",
      position: { x: 1010, y: 170 },
      config: {
        hostname: "srv-web",
        interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.00.00.88", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>internet</title></head>\n  <body>\n    <h1>Вы в интернете</h1>\n    <p>Страница пришла с публичного сервера 8.8.8.8 через NAT.</p>\n  </body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-h1:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "sw-1:Gi0/2", to: "r-nat:Gi0/0", type: "copper", length: 3 },
    { id: "l3", from: "r-nat:Gi0/1", to: "r-isp:Gi0/0", type: "copper", length: 200 },
    { id: "l4", from: "r-isp:Gi0/1", to: "srv-web:eth0", type: "copper", length: 800 },
  ],
  missions: [
    {
      id: "m1",
      title: "PAT: вся LAN за одним адресом",
      description:
        "Настройте NAT на R-NAT: Gi0/0 — ip nat inside, Gi0/1 — ip nat outside, ACL 1 с разрешением сети 192.168.1.0/24 и правило overload на Gi0/1. После этого ping 8.8.8.8 и curl http://8.8.8.8 с PC-H1 должны работать, а в таблице трансляций появится запись.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "pc-h1", to: "8.8.8.8", desc: "PC-H1 пингует 8.8.8.8 через PAT" },
        { type: "nat-translation", node: "r-nat", insideIp: "192.168.1.10", desc: "На R-NAT есть трансляция для 192.168.1.10" },
        { type: "http-ok", from: "pc-h1", host: "8.8.8.8", desc: "curl http://8.8.8.8 с PC-H1 возвращает HTTP 200" },
        { type: "acl-present", node: "r-nat", num: 1, desc: "ACL 1 с разрешением LAN создан на R-NAT" },
      ],
      hints: [
        "Роли интерфейсов: interface gi0/0 → ip nat inside; interface gi0/1 → ip nat outside.",
        "ACL: access-list 1 permit 192.168.1.0 0.0.0.255 (wildcard, а не маска!).",
        "Правило PAT: ip nat inside source list 1 interface gi0/1 overload.",
        "Проверка: show ip nat translations во время ping; без трансляции провайдер не знает обратного пути.",
      ],
      solution: "conf t → int gi0/0: ip nat inside | int gi0/1: ip nat outside | access-list 1 permit 192.168.1.0 0.0.0.255 | ip nat inside source list 1 interface gi0/1 overload",
    },
    {
      id: "m2",
      title: "Статический NAT: публикуем хост",
      description:
        "Сделайте PC-H1 доступным из интернета по адресу 203.0.113.20: ip nat inside source static 192.168.1.10 203.0.113.20. Проверка — ping 203.0.113.20 с сервера 8.8.8.8.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "srv-web", to: "203.0.113.20", desc: "Публичный адрес 203.0.113.20 отвечает с srv-web" },
        { type: "ping", from: "pc-h1", to: "8.8.8.8", desc: "PAT-путь по-прежнему работает" },
      ],
      hints: [
        "ip nat inside source static 192.168.1.10 203.0.113.20 — в режиме глобальной конфигурации.",
        "Адрес 203.0.113.20 принадлежит сети 203.0.113.0/24 — провайдер доставит пакет до R-NAT.",
        "show ip nat translations покажет статическую запись с пометкой.",
      ],
      solution: "ip nat inside source static 192.168.1.10 203.0.113.20",
    },
  ],
};

/* ---------- Лаборатория 6: ACL-безопасность ---------- */

export const LAB_ACL: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-acl-security",
    title: "ACL: гостевая сеть без доступа к серверу",
    author: "SA Labs",
    description:
      "В офисе есть гостевая Wi-Fi-подсеть 172.16.5.0/24 и сервер NAS 192.168.7.50 в LAN. Настройте на R-SEC расширенный ACL, который запрещает гостям доступ к серверу, но не ломает остальной трафик.",
    difficulty: "advanced",
    tags: ["acl", "security", "cisco", "ccna"],
    examMinutes: 15,
  },
  simulation: { seed: 999, timeScale: 1 },
  nodes: [
    {
      id: "pc-w1", type: "pc", os: "linux", label: "PC-W1 (LAN)",
      position: { x: 110, y: 120 },
      config: {
        hostname: "pc-w1",
        interfaces: [{ name: "eth0", ip: "192.168.7.10", prefix: 24, gateway: "192.168.7.1", mac: "AA.BB.CC.00.00.61", up: true }],
      },
    },
    {
      id: "srv-nas", type: "server", os: "linux", label: "SRV-NAS (файлы+web)",
      position: { x: 110, y: 260 },
      config: {
        hostname: "srv-nas",
        interfaces: [{ name: "eth0", ip: "192.168.7.50", prefix: 24, gateway: "192.168.7.1", mac: "AA.BB.CC.00.00.62", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>SRV-NAS</title></head>\n  <body><h1>NAS компании</h1><p>Только для сотрудников.</p></body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 340, y: 190 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-sec", type: "router", os: "cisco-ios-15", label: "R-SEC",
      position: { x: 570, y: 190 },
      config: {
        hostname: "R-SEC",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.7.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "172.16.5.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "pc-g1", type: "pc", os: "linux", label: "PC-G1 (гость)",
      position: { x: 810, y: 190 },
      config: {
        hostname: "pc-g1",
        interfaces: [{ name: "eth0", ip: "172.16.5.10", prefix: 24, gateway: "172.16.5.1", mac: "AA.BB.CC.00.00.63", up: true }],
      },
    },
  ],
  links: [
    { id: "l1", from: "pc-w1:eth0", to: "sw-1:Gi0/1", type: "copper", length: 5 },
    { id: "l2", from: "srv-nas:eth0", to: "sw-1:Gi0/2", type: "copper", length: 5 },
    { id: "l3", from: "sw-1:Gi0/3", to: "r-sec:Gi0/0", type: "copper", length: 3 },
    { id: "l4", from: "r-sec:Gi0/1", to: "pc-g1:eth0", type: "copper", length: 9 },
  ],
  missions: [
    {
      id: "m1",
      title: "Изолируйте гостей от NAS",
      description:
        "Создайте расширенный ACL 100: запрещаем любой трафик от любых источников к серверу 192.168.7.50, остальное разрешаем. Примените его на Gi0/1 (интерфейс в сторону гостей) входящим направлением.",
      difficulty: "advanced",
      checks: [
        { type: "acl-present", node: "r-sec", num: 100, iface: "Gi0/1", dir: "in", desc: "ACL 100 применён на Gi0/1 входящим" },
        { type: "ping", from: "pc-g1", to: "192.168.7.50", expect: "fail", desc: "Гость НЕ пингует сервер (запрещено ACL)" },
        { type: "ping", from: "pc-g1", to: "192.168.7.10", desc: "Гость по-прежнему пингует PC-W1" },
        { type: "ping", from: "pc-w1", to: "192.168.7.50", desc: "LAN-хост пингует сервер как раньше" },
      ],
      hints: [
        "Строка запрета: access-list 100 deny ip any host 192.168.7.50",
        "Строка разрешения: access-list 100 permit ip any any — без неё сработает неявный deny и гостям запретят всё.",
        "Применение: interface gi0/1 → ip access-group 100 in.",
        "Проверка: show access-lists покажет счётчики; отброшенные пакеты видны в инспекторе (фильтр «Только отброшенные»).",
      ],
      solution: "conf t → access-list 100 deny ip any host 192.168.7.50 → access-list 100 permit ip any any → int gi0/1 → ip access-group 100 in",
    },
  ],
};

/* ---------- Лаборатория 7: OSPF на трёх роутерах ---------- */

export const LAB_OSPF: LabDoc = {
  version: "1.2",
  meta: {
    id: "lab-ospf-3r",
    title: "OSPF: три роутера и динамическая маршрутизация",
    author: "SA Labs",
    description:
      "Линейная сеть из трёх роутеров с транзитными сетями /30 и двумя LAN. OSPF настроен на R-1 и R-2 — добейте R-3, дождитесь смежности и убедитесь, что маршруты пришли сами, без единой статической записи.",
    difficulty: "intermediate",
    tags: ["ospf", "routing", "ccna", "dynamic"],
    examMinutes: 15,
  },
  simulation: { seed: 77, timeScale: 1 },
  nodes: [
    {
      id: "pc-l1", type: "pc", os: "linux", label: "PC-L1 (LAN 10)",
      position: { x: 100, y: 200 },
      config: { hostname: "pc-l1", interfaces: [{ name: "eth0", ip: "192.168.10.10", prefix: 24, gateway: "192.168.10.1", mac: "AA.BB.CC.00.00.31", up: true }] },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (RID 1.1.1.1)",
      position: { x: 330, y: 200 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.10.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "10.0.12.1", prefix: 30, up: true },
        ],
        routes: [],
        ospf: { pid: 1, routerId: "1.1.1.1", networks: [
          { net: "192.168.10.0", prefix: 24, area: 0 },
          { net: "10.0.12.0", prefix: 30, area: 0 },
        ] },
      },
    },
    {
      id: "r-2", type: "router", os: "cisco-ios-15", label: "R-2 (RID 2.2.2.2)",
      position: { x: 570, y: 200 },
      config: {
        hostname: "R-2",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.12.2", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.0.23.2", prefix: 30, up: true },
        ],
        routes: [],
        ospf: { pid: 1, routerId: "2.2.2.2", networks: [
          { net: "10.0.12.0", prefix: 30, area: 0 },
          { net: "10.0.23.0", prefix: 30, area: 0 },
        ] },
      },
    },
    {
      id: "r-3", type: "router", os: "cisco-ios-15", label: "R-3 (OSPF не настроен)",
      position: { x: 810, y: 200 },
      config: {
        hostname: "R-3",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.23.3", prefix: 30, up: true },
          { name: "Gi0/1", ip: "192.168.30.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "pc-l3", type: "pc", os: "linux", label: "PC-L3 (LAN 30)",
      position: { x: 1030, y: 200 },
      config: { hostname: "pc-l3", interfaces: [{ name: "eth0", ip: "192.168.30.10", prefix: 24, gateway: "192.168.30.1", mac: "AA.BB.CC.00.00.32", up: true }] },
    },
  ],
  links: [
    { id: "l1", from: "pc-l1:eth0", to: "r-1:Gi0/0", type: "copper", length: 4 },
    { id: "l2", from: "r-1:Gi0/1", to: "r-2:Gi0/0", type: "copper", length: 20 },
    { id: "l3", from: "r-2:Gi0/1", to: "r-3:Gi0/0", type: "copper", length: 20 },
    { id: "l4", from: "r-3:Gi0/1", to: "pc-l3:eth0", type: "copper", length: 4 },
  ],
  missions: [
    {
      id: "m1",
      title: "Шаг 1. Включите OSPF на R-3",
      description:
        "На R-3 OSPF-процесс не настроен. Запустите процесс (router ospf 1), задайте router-id 3.3.3.3 и анонсируйте обе сети R-3: 10.0.23.0 с wildcard 0.0.3.255 (или точнее 0.0.0.3) и 192.168.30.0 с wildcard 0.0.0.255 — обе в area 0.",
      difficulty: "intermediate",
      checks: [
        { type: "ospf-neighbor-count", node: "r-3", min: 1, desc: "R-3 имеет хотя бы одного соседа OSPF в состоянии FULL" },
        { type: "ospf-neighbor-count", node: "r-2", min: 2, desc: "R-2 видит обоих соседей (R-1 и R-3) в FULL" },
      ],
      hints: [
        "conf t → router ospf 1 — вход в режим config-router.",
        "router-id 3.3.3.3 задаёт идентификатор процесса.",
        "network 10.0.23.0 0.0.0.3 area 0 — транзитная сеть /30.",
        "network 192.168.30.0 0.0.0.255 area 0 — LAN. Проверка: show ip ospf neighbor.",
      ],
      solution: "conf t → router ospf 1 → router-id 3.3.3.3 → network 10.0.23.0 0.0.0.3 area 0 → network 192.168.30.0 0.0.0.255 area 0",
    },
    {
      id: "m2",
      title: "Шаг 2. Маршруты пришли динамически",
      description:
        "Дождитесь сходимости: на R-1 должен появиться маршрут O к сети 192.168.30.0/24 через R-2, а на R-3 — к 192.168.10.0/24. Проверьте show ip route: перед маршрутом будет код O [110/…].",
      difficulty: "intermediate",
      checks: [
        { type: "route-exists", node: "r-1", dest: "192.168.30.0", desc: "R-1 выучил сеть 192.168.30.0/24 по OSPF" },
        { type: "route-exists", node: "r-3", dest: "192.168.10.0", desc: "R-3 выучил сеть 192.168.10.0/24 по OSPF" },
        { type: "route-exists", node: "r-1", dest: "10.0.23.0", desc: "R-1 знает и транзитную сеть 10.0.23.0/30" },
      ],
      hints: [
        "Сходимость занимает несколько секунд виртуального времени — ускорьте часы кнопкой 5x.",
        "show ip ospf neighbor на R-2 показывает состояние соседств.",
        "show ip ospf database — содержимое LSDB: кто какие связи анонсирует.",
        "Если маршрута нет — проверьте, что network-стейтменты покрывают адреса интерфейсов.",
      ],
      solution: "проверка: show ip route (коды O), show ip ospf neighbor, show ip ospf database",
    },
    {
      id: "m3",
      title: "Шаг 3. Сквозная связность",
      description:
        "PC-L1 должен пинговать PC-L3 (192.168.30.10) — путь через R-1 → R-2 → R-3. Также выполните traceroute 192.168.30.10 с R-1 и посмотрите, как пакет идёт по hop-ам.",
      difficulty: "intermediate",
      checks: [
        { type: "ping", from: "pc-l1", to: "192.168.30.10", desc: "PC-L1 → PC-L3: сквозной ping через три роутера" },
        { type: "ospf-neighbor-count", node: "r-1", min: 1, desc: "Смежность R-1↔R-2 в состоянии FULL" },
      ],
      hints: [
        "ping -c 4 192.168.30.10 с PC-L1.",
        "traceroute выполняется на роутере: traceroute 192.168.30.10.",
        "Каждый hop — виртуальный TTL-экспирация на транзитном роутере.",
      ],
      solution: "ping -c 4 192.168.30.10 (с PC-L1)",
    },
  ],
};

/* ---------- Лаборатория 8: VLAN + L3-коммутатор ---------- */

export const LAB_VLAN_L3: LabDoc = {
  version: "1.2",
  meta: {
    id: "lab-vlan-l3sw",
    title: "Меж-VLAN маршрутизация на L3-коммутаторе",
    author: "SA Labs",
    description:
      "Коммутатор L3 с двумя VLAN и SVI-интерфейсами. Настройте VLAN, создайте interface vlan 10/20, включите ip routing — и хосты двух VLAN начнут общаться без роутера-на-палочке.",
    difficulty: "intermediate",
    tags: ["vlan", "svi", "l3-switch", "ccna"],
    examMinutes: 15,
  },
  simulation: { seed: 88, timeScale: 1 },
  nodes: [
    {
      id: "pc-m10", type: "pc", os: "linux", label: "PC-M10 (VLAN 10)",
      position: { x: 130, y: 170 },
      config: { hostname: "pc-m10", interfaces: [{ name: "eth0", ip: "192.168.10.20", prefix: 24, gateway: "192.168.10.1", mac: "AA.BB.CC.00.00.41", up: true }] },
    },
    {
      id: "pc-m20", type: "pc", os: "linux", label: "PC-M20 (VLAN 20)",
      position: { x: 130, y: 320 },
      config: { hostname: "pc-m20", interfaces: [{ name: "eth0", ip: "192.168.20.20", prefix: 24, gateway: "192.168.20.1", mac: "AA.BB.CC.00.00.42", up: true }] },
    },
    {
      id: "sw-l3", type: "switch-l3", os: "cisco-ios-15", label: "SW-L3",
      position: { x: 480, y: 240 },
      config: {
        hostname: "SW-L3",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true },
        ],
        ipRouting: false,
      },
    },
    {
      id: "pc-l2", type: "pc", os: "linux", label: "PC-L2 (VLAN 1)",
      position: { x: 830, y: 240 },
      config: { hostname: "pc-l2", interfaces: [{ name: "eth0", ip: "192.168.1.20", prefix: 24, mac: "AA.BB.CC.00.00.43", up: true }] },
    },
  ],
  links: [
    { id: "l1", from: "pc-m10:eth0", to: "sw-l3:Gi0/1", type: "copper", length: 3 },
    { id: "l2", from: "pc-m20:eth0", to: "sw-l3:Gi0/2", type: "copper", length: 3 },
  ],
  missions: [
    {
      id: "m1",
      title: "Шаг 1. Разведите порты по VLAN",
      description:
        "Создайте VLAN 10 (MAN) и VLAN 20 (SALES) на SW-L3 и переведите Gi0/1 в access VLAN 10, Gi0/2 — в access VLAN 20. После этого хосты окажутся в разных доменах L2.",
      difficulty: "intermediate",
      checks: [
        { type: "vlan-access", node: "sw-l3", iface: "Gi0/1", vlan: 10, desc: "Gi0/1 — access VLAN 10" },
        { type: "vlan-access", node: "sw-l3", iface: "Gi0/2", vlan: 20, desc: "Gi0/2 — access VLAN 20" },
      ],
      hints: [
        "vlan 10 → name MAN создаёт VLAN и имя.",
        "interface gi0/1 → switchport mode access → switchport access vlan 10.",
        "show vlan brief покажет распределение портов по VLAN.",
      ],
      solution: "conf t → vlan 10 → name MAN → vlan 20 → name SALES → interface gi0/1 → switchport mode access → switchport access vlan 10 → interface gi0/2 → switchport access vlan 20",
    },
    {
      id: "m2",
      title: "Шаг 2. SVI и ip routing",
      description:
        "Создайте SVI: interface vlan 10 с адресом 192.168.10.1/24 и interface vlan 20 с адресом 192.168.20.1/24. Затем включите маршрутизацию командой ip routing. SVI поднимется, когда в VLAN появится активный порт.",
      difficulty: "intermediate",
      checks: [
        { type: "ip-routing-enabled", node: "sw-l3", desc: "На SW-L3 включена ip routing" },
        { type: "ip-in-subnet", node: "sw-l3", subnet: "192.168.10.0", prefix: 24, desc: "SVI VLAN 10 имеет адрес 192.168.10.1/24" },
        { type: "ip-in-subnet", node: "sw-l3", subnet: "192.168.20.0", prefix: 24, desc: "SVI VLAN 20 имеет адрес 192.168.20.1/24" },
        { type: "ping", from: "sw-l3", to: "192.168.10.20", desc: "SW-L3 пингует хост VLAN 10 через SVI" },
      ],
      hints: [
        "interface vlan 10 → ip address 192.168.10.1 255.255.255.0.",
        "SVI поднимется, только если в VLAN есть порт в состоянии forwarding.",
        "ip routing — глобальная команда конфигурации, только для L3-коммутаторов.",
        "show ip route на коммутаторе покажет connected-сети через Vlan10 и Vlan20.",
      ],
      solution: "conf t → interface vlan 10 → ip address 192.168.10.1 255.255.255.0 → interface vlan 20 → ip address 192.168.20.1 255.255.255.0 → ip routing",
    },
    {
      id: "m3",
      title: "Шаг 3. Меж-VLAN ping",
      description:
        "PC-M10 теперь может пинговать PC-M20 (192.168.20.20): трафик пойдёт через SVI VLAN 10, маршрутизацию внутри коммутатора и SVI VLAN 20. Проверьте также, что PC-L2 без шлюза недостижим из VLAN 10.",
      difficulty: "intermediate",
      checks: [
        { type: "ping", from: "pc-m10", to: "192.168.20.20", desc: "PC-M10 → PC-M20 через SVI (меж-VLAN)" },
        { type: "ip-in-subnet", node: "pc-m10", subnet: "192.168.10.0", prefix: 24, desc: "PC-M10 остаётся в VLAN 10" },
      ],
      hints: [
        "ping -c 4 192.168.20.20 с PC-M10.",
        "Путь пакета смотрите в инспекторе: ARP к SVI, ICMP через коммутатор.",
        "Аналог этой схемы на L2-коммутаторе — «роутер на палочке» с саб-интерфейсами.",
      ],
      solution: "ping -c 4 192.168.20.20 (с PC-M10)",
    },
  ],
};

/* ---------- Лаборатория 9: ДЦ spine-leaf с OSPF ---------- */

export const LAB_DC_SPINE_LEAF: LabDoc = {
  version: "1.2",
  meta: {
    id: "lab-dc-spine-leaf",
    title: "Дата-центр: spine-leaf и OSPF",
    author: "SA Labs",
    description:
      "Фабрика leaf-spine: два spine, два leaf, серверная ферма. OSPF настроен на трёх узлах из четырёх — настройте LF-2, дождитесь полной сходимости и добейтесь связности серверов между стойками.",
    difficulty: "advanced",
    tags: ["datacenter", "spine-leaf", "ospf", "ecmp"],
    examMinutes: 20,
  },
  simulation: { seed: 99, timeScale: 1 },
  nodes: [
    {
      id: "sp-1", type: "router", os: "cisco-ios-15", label: "SP-1 (spine)",
      position: { x: 480, y: 90 },
      config: {
        hostname: "SP-1",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.11.1", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.0.21.1", prefix: 30, up: true },
        ],
        routes: [],
        ospf: { pid: 1, routerId: "11.11.11.11", networks: [
          { net: "10.0.11.0", prefix: 30, area: 0 },
          { net: "10.0.21.0", prefix: 30, area: 0 },
        ] },
      },
    },
    {
      id: "sp-2", type: "router", os: "cisco-ios-15", label: "SP-2 (spine)",
      position: { x: 760, y: 90 },
      config: {
        hostname: "SP-2",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.12.1", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.0.22.1", prefix: 30, up: true },
        ],
        routes: [],
        ospf: { pid: 1, routerId: "22.22.22.22", networks: [
          { net: "10.0.12.0", prefix: 30, area: 0 },
          { net: "10.0.22.0", prefix: 30, area: 0 },
        ] },
      },
    },
    {
      id: "lf-1", type: "router", os: "cisco-ios-15", label: "LF-1 (leaf)",
      position: { x: 330, y: 250 },
      config: {
        hostname: "LF-1",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.11.2", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.0.12.2", prefix: 30, up: true },
          { name: "Gi0/3", ip: "172.16.11.1", prefix: 24, up: true },
        ],
        routes: [],
        ospf: { pid: 1, routerId: "1.1.1.1", networks: [
          { net: "10.0.11.0", prefix: 30, area: 0 },
          { net: "10.0.12.0", prefix: 30, area: 0 },
          { net: "172.16.11.0", prefix: 24, area: 0 },
        ] },
      },
    },
    {
      id: "lf-2", type: "router", os: "cisco-ios-15", label: "LF-2 (leaf, OSPF не настроен)",
      position: { x: 910, y: 250 },
      config: {
        hostname: "LF-2",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.21.2", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.0.22.2", prefix: 30, up: true },
          { name: "Gi0/3", ip: "172.16.22.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "srv-w1", type: "server", os: "linux", label: "srv-w1 (web)",
      position: { x: 130, y: 400 },
      config: {
        hostname: "srv-w1",
        interfaces: [{ name: "eth0", ip: "172.16.11.10", prefix: 24, gateway: "172.16.11.1", mac: "AA.BB.CC.00.00.51", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>srv-w1</title></head>\n  <body>\n    <h1>Web rack A</h1>\n    <p>Сервер первой стойки фабрики leaf-spine.</p>\n  </body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
    {
      id: "srv-w2", type: "server", os: "linux", label: "srv-w2 (web)",
      position: { x: 1090, y: 400 },
      config: {
        hostname: "srv-w2",
        interfaces: [{ name: "eth0", ip: "172.16.22.10", prefix: 24, gateway: "172.16.22.1", mac: "AA.BB.CC.00.00.52", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>srv-w2</title></head>\n  <body>\n    <h1>Web rack B</h1>\n    <p>Сервер второй стойки фабрики leaf-spine.</p>\n  </body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "l1", from: "lf-1:Gi0/0", to: "sp-1:Gi0/0", type: "copper", length: 30 },
    { id: "l2", from: "lf-1:Gi0/1", to: "sp-2:Gi0/0", type: "copper", length: 30 },
    { id: "l3", from: "lf-2:Gi0/0", to: "sp-1:Gi0/1", type: "copper", length: 30 },
    { id: "l4", from: "lf-2:Gi0/1", to: "sp-2:Gi0/1", type: "copper", length: 30 },
    { id: "l5", from: "lf-1:Gi0/3", to: "srv-w1:eth0", type: "copper", length: 3 },
    { id: "l6", from: "lf-2:Gi0/3", to: "srv-w2:eth0", type: "copper", length: 3 },
  ],
  missions: [
    {
      id: "m1",
      title: "Шаг 1. Подключите LF-2 к фабрике OSPF",
      description:
        "На LF-2 нет OSPF-процесса. Запустите router ospf 1 с router-id 2.2.2.2 и анонсируйте все три сети: оба транзита /30 к спайнам (10.0.21.0/30 и 10.0.22.0/30) и серверную VLAN 172.16.22.0/24 — всё в area 0.",
      difficulty: "advanced",
      checks: [
        { type: "ospf-neighbor-count", node: "lf-2", min: 2, desc: "LF-2 имеет смежность с обоими спайнами (FULL)" },
        { type: "ospf-neighbor-count", node: "sp-1", min: 2, desc: "SP-1 видит оба leaf в FULL" },
      ],
      hints: [
        "router ospf 1 → router-id 2.2.2.2.",
        "network 10.0.21.0 0.0.0.3 area 0 — линк к SP-1 (сеть /30).",
        "network 10.0.22.0 0.0.0.3 area 0 — линк к SP-2.",
        "network 172.16.22.0 0.0.0.255 area 0 — серверная сеть.",
      ],
      solution: "conf t → router ospf 1 → router-id 2.2.2.2 → network 10.0.21.0 0.0.0.3 area 0 → network 10.0.22.0 0.0.0.3 area 0 → network 172.16.22.0 0.0.0.255 area 0",
    },
    {
      id: "m2",
      title: "Шаг 2. Полная сходимость фабрики",
      description:
        "Дождитесь, когда каждый leaf выучит серверную сеть соседа по OSPF: на LF-1 появится O 172.16.22.0/24, на LF-2 — 172.16.11.0/24. Обратите внимание на метрику: через оба спайна пути равной стоимости — OSPF выберет детерминированно.",
      difficulty: "advanced",
      checks: [
        { type: "route-exists", node: "lf-1", dest: "172.16.22.0", desc: "LF-1 выучил серверную сеть стойки B" },
        { type: "route-exists", node: "lf-2", dest: "172.16.11.0", desc: "LF-2 выучил серверную сеть стойки A" },
        { type: "ospf-neighbor-count", node: "sp-2", min: 2, desc: "SP-2 тоже видит оба leaf в FULL" },
      ],
      hints: [
        "show ip route на LF-1: ищите строку O 172.16.22.0/24 [110/…].",
        "show ip ospf database покажет Router-LSA всех четырёх узлов.",
        "В equal-cost фабрике первый шаг SPF определяется порядком соседей — это нормально.",
      ],
      solution: "проверка: show ip route (LF-1 и LF-2), show ip ospf neighbor (SP-1, SP-2)",
    },
    {
      id: "m3",
      title: "Шаг 3. Связность стоек и HTTP",
      description:
        "srv-w1 должен пинговать srv-w2 (172.16.22.10) и забрать страницу curl http://172.16.22.10 — трафик пройдёт leaf → spine → leaf. Загляните в инспектор: путь в фабрике всегда три hop-а.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "srv-w1", to: "172.16.22.10", desc: "srv-w1 → srv-w2: ping между стойками" },
        { type: "http-ok", from: "srv-w1", host: "172.16.22.10", desc: "curl http://172.16.22.10 возвращает HTTP 200" },
      ],
      hints: [
        "ping -c 4 172.16.22.10 и curl http://172.16.22.10 — с srv-w1.",
        "Если ping идёт, а curl нет — проверьте, что nginx running на srv-w2 (systemctl status nginx).",
        "traceroute с LF-1 до 172.16.22.10 покажет спайн-хоп.",
      ],
      solution: "ping -c 4 172.16.22.10 && curl http://172.16.22.10 (с srv-w1)",
    },
  ],
};


/* ---------- Лаборатория 10: Офис на Proxmox VE ---------- */

export const LAB_PROXMOX_OFFICE: LabDoc = {
  version: "1.3",
  meta: {
    id: "lab-proxmox-office",
    title: "Офис на Proxmox: гипервизор, ВМ и контейнер",
    author: "SA Labs",
    description:
      "Полноценная среда: на сервере установлен Proxmox VE, внутри него — ВМ с nginx и LXC-контейнер. Гости подключены к бриджу vmbr0 и живут в общей сети офиса. Установите ОС на офисный ПК, запустите гостей и проверьте связь с ними.",
    difficulty: "intermediate",
    tags: ["proxmox", "pve", "vm", "lxc", "bridge", "office"],
    examMinutes: 15,
  },
  simulation: { seed: 77, timeScale: 1 },
  nodes: [
    {
      id: "pve-1", type: "proxmox", os: "proxmox", label: "PVE-1 (гипервизор)",
      position: { x: 480, y: 120 },
      config: {
        hostname: "pve-1",
        interfaces: [{ name: "eno1", up: true }],
        os: { kind: "proxmox", state: "ready", distro: "Proxmox VE 8.2", user: "root" },
        mgmt: { ip: "10.10.0.5", prefix: 24, gateway: "10.10.0.1", dns: ["10.10.10.30"] },
        guests: [
          {
            vmid: 100, kind: "vm", name: "web-app",
            osKind: "linux", distro: "Debian 12",
            cores: 2, ramMiB: 2048, diskGiB: 16,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "nginx"],
            ipCfg: { ip: "10.10.10.20", prefix: 24, gateway: "10.10.10.1" },
          },
          {
            vmid: 101, kind: "ct", name: "db-ct",
            osKind: "linux", distro: "Debian 12",
            cores: 1, ramMiB: 1024, diskGiB: 8,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd"],
            ipCfg: { ip: "10.10.10.30", prefix: 24, gateway: "10.10.10.1" },
          },
        ],
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 480, y: 300 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз)",
      position: { x: 760, y: 300 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "10.10.10.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "10.10.0.1", prefix: 24, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "pc-office", type: "pc", os: "none", label: "PC-офис (без ОС)",
      position: { x: 200, y: 300 },
      config: {
        hostname: "pc-office",
        interfaces: [{ name: "eth0", up: true }],
        os: { kind: "linux", state: "none", distro: "—" },
      },
    },
  ],
  links: [
    { id: "lp1", from: "pve-1:eno1", to: "sw-1:Gi0/1", type: "copper", cable: "utp-cat6a", length: 4 },
    { id: "lp2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", cable: "utp-cat5e", length: 3 },
    { id: "lp3", from: "sw-1:Gi0/3", to: "r-1:Gi0/1", type: "copper", cable: "utp-cat5e", length: 3 },
    { id: "lp4", from: "pc-office:eth0", to: "sw-1:Gi0/4", type: "copper", cable: "utp-cat5e", length: 12 },
  ],
  missions: [
    {
      id: "pm1",
      title: "Шаг 1. ОС на офисном ПК",
      description:
        "Офисный ПК — «голая железяка». Откройте панель управления (двойной клик по устройству), вкладка «Система» и установите ОС. Затем настройте сеть: адрес 10.10.10.50/24 и шлюз 10.10.10.1.",
      difficulty: "beginner",
      checks: [
        { type: "os-installed", node: "pc-office", desc: "На pc-office установлена операционная система" },
        { type: "ip-in-subnet", node: "pc-office", subnet: "10.10.10.0", prefix: 24, desc: "На ПК адрес из сети 10.10.10.0/24" },
        { type: "ping", from: "pc-office", to: "10.10.10.1", desc: "Шлюз R-1 (10.10.10.1) отвечает" },
      ],
      hints: [
        "Двойной клик по ПК → «Система» → «Установить Debian 12». Установка видна в терминале.",
        "ip addr add 10.10.10.50/24 dev eth0 и ip route add default via 10.10.10.1.",
        "ping 10.10.10.1 проверит шлюз.",
      ],
      solution: "установить ОС → ip addr add 10.10.10.50/24 dev eth0 → ip route add default via 10.10.10.1 → ping 10.10.10.1",
    },
    {
      id: "pm2",
      title: "Шаг 2. Запуск гостей гипервизора",
      description:
        "На PVE-1 уже установлены Proxmox VE и два гостя: ВМ 100 (web-app) и контейнер 101 (db-ct). Запустите их через панель управления (вкладка «Proxmox») или CLI: qm start 100, pct start 101. Загляните в qm list и на хранилища pvesm status.",
      difficulty: "intermediate",
      checks: [
        { type: "vm-running", node: "pve-1", vmid: 100, desc: "ВМ 100 (web-app) запущена" },
        { type: "vm-running", node: "pve-1", vmid: 101, desc: "Контейнер 101 (db-ct) запущен" },
      ],
      hints: [
        "Панель управления PVE-1: вкладка «Proxmox» → кнопка «Запуск» у каждого гостя.",
        "Через терминал PVE: qm start 100 && pct start 101.",
        "qm list покажет таблицу гостей со статусом running.",
      ],
      solution: "qm start 100 && pct start 101 (в терминале pve-1)",
    },
    {
      id: "pm3",
      title: "Шаг 3. Офисный ПК → ВМ с nginx",
      description:
        "ВМ 100 (web-app, 10.10.10.20) подключена к бриджу vmbr0 и видна в сети как обычный узел. Проверьте с офисного ПК: ping 10.10.10.20 и curl http://10.10.10.20 — страница должна прийти от nginx внутри ВМ.",
      difficulty: "intermediate",
      checks: [
        { type: "ping", from: "pc-office", to: "10.10.10.20", desc: "ping до web-app (10.10.10.20) проходит через бридж vmbr0" },
        { type: "http-ok", from: "pc-office", host: "10.10.10.20", desc: "curl http://10.10.10.20 возвращает страницу nginx из ВМ" },
        { type: "ping", from: "pc-office", to: "10.10.10.30", desc: "ping до контейнера db-ct (10.10.10.30)" },
      ],
      hints: [
        "Трафик идёт: eth0 ВМ → tap100i0 → vmbr0 → eno1 PVE-1 → SW-1 → ПК.",
        "Кадры ВМ тегируются? Нет: VLAN tag 1 — без тега, бридж пропускает их как есть.",
        "Если curl не отвечает — убедитесь, что nginx running внутри ВМ (консоль гостя: кнопка «Консоль» у ВМ 100).",
      ],
      solution: "ping -c 4 10.10.10.20 && curl http://10.10.10.20 && ping -c 4 10.10.10.30 (с pc-office)",
    },
  ],
};


/* Лаборатория: беспроводной офис с выходом в интернет через провайдера */
export const LAB_WIFI_OFFICE: LabDoc = {
  version: "1.3",
  meta: {
    id: "lab-wifi-office",
    title: "Wi-Fi офис с интернетом: AP, принтер, провайдер",
    author: "SA Labs",
    description:
      "Современный офис: точка доступа Wi-Fi, сетевой принтер и ноутбук/телефон без проводов. Роутер получает адрес от облака провайдера по DHCP, NAT выводит офис в интернет: ping 8.8.8.8, dig и http://example.net работают как в жизни.",
    difficulty: "intermediate",
    tags: ["wifi", "ap", "nat", "dhcp", "isp", "printer"],
    examMinutes: 15,
  },
  simulation: { seed: 121, timeScale: 1 },
  nodes: [
    {
      id: "isp-1", type: "cloud", os: "cisco-ios-15", label: "ISP-Cloud (провайдер)",
      position: { x: 900, y: 110 },
      config: {
        hostname: "ISP-Cloud",
        interfaces: [
          { name: "Gi0/0", up: true, ip: "100.64.0.1", prefix: 10 },
          { name: "Gi0/1", up: false },
          { name: "Gi0/2", up: false },
          { name: "Gi0/3", up: false },
        ],
        routes: [],
        dhcpPools: [{
          id: "subscriber", network: "100.64.0.0", mask: "255.192.0.0",
          defaultRouter: "100.64.0.1", dnsServer: "8.8.8.8",
          start: "100.64.10.10", end: "100.64.10.200", leaseMin: 60,
        }],
      },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз офиса)",
      position: { x: 640, y: 110 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.30.1", prefix: 24, up: true },
          { name: "Gi0/1", up: false },
          { name: "Gi0/2", up: false },
          { name: "Gi0/3", up: false },
        ],
        routes: [],
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 400, y: 110 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "ap-1", type: "ap", os: "cisco-ios-15", label: "AP-1 (Wi-Fi)",
      position: { x: 400, y: 300 },
      config: {
        hostname: "AP-1",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "Office-WiFi", wpa2: "office2024", channel: 6, clients: [] },
      },
    },
    {
      id: "prn-1", type: "printer", os: "linux", label: "PRN-1 (принтер)",
      position: { x: 200, y: 110 },
      config: {
        hostname: "PRN-1",
        interfaces: [{ name: "eth0", ip: "192.168.30.200", prefix: 24, up: true }],
      },
    },
    {
      id: "lt-1", type: "laptop", os: "none", label: "LT-1 (ноутбук, без ОС)",
      position: { x: 240, y: 330 },
      config: {
        hostname: "lt-1",
        interfaces: [{ name: "eth0", up: true }],
        os: { kind: "linux", state: "none", distro: "—" },
      },
    },
    {
      id: "ph-1", type: "phone", os: "none", label: "PH-1 (телефон, без ОС)",
      position: { x: 560, y: 340 },
      config: {
        hostname: "ph-1",
        interfaces: [{ name: "usb0", up: true }],
        os: { kind: "android", state: "none", distro: "—" },
      },
    },
  ],
  links: [
    { id: "lw1", from: "r-1:Gi0/3", to: "isp-1:Gi0/0", type: "copper", cable: "utp-cat6a", length: 30 },
    { id: "lw2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", cable: "utp-cat5e", length: 3 },
    { id: "lw3", from: "sw-1:Gi0/3", to: "ap-1:Gi0/1", type: "copper", cable: "utp-cat5e", length: 8 },
    { id: "lw4", from: "sw-1:Gi0/4", to: "prn-1:eth0", type: "copper", cable: "utp-cat5e", length: 10 },
  ],
  missions: [
    {
      id: "wm1",
      title: "Шаг 1. ОС на ноутбуке и подключение к Wi-Fi",
      description:
        "Ноутбук LT-1 — без ОС. Установите Debian 12 (двойной клик → Система), затем подключитесь к сети Office-WiFi: правый клик по ноутбуку → Wi-Fi → Office-WiFi (пароль office2024) или nmcli dev wifi connect Office-WiFi password office2024. Адрес придёт по DHCP — но DHCP-сервера ещё нет.",
      difficulty: "beginner",
      checks: [
        { type: "os-installed", node: "lt-1", desc: "На lt-1 установлена ОС" },
        { type: "iface-up", node: "lt-1", iface: "wlan0", desc: "wlan0 поднят (ассоциация с AP-1)" },
      ],
      hints: [
        "Двойной клик по LT-1 → «Система» → «Установить Debian 12».",
        "Правый клик по ноутбуку → секция «Wi-Fi» → сеть Office-WiFi → введите пароль office2024.",
        "Или в терминале: nmcli dev wifi list, затем nmcli dev wifi connect Office-WiFi password office2024.",
      ],
      solution: "установить ОС → nmcli dev wifi connect Office-WiFi password office2024",
    },
    {
      id: "wm2",
      title: "Шаг 2. DHCP для офисной сети",
      description:
        "Настройте на R-1 DHCP-сервер для сети 192.168.30.0/24 (пул 192.168.30.40–60, шлюз 192.168.30.1, DNS 8.8.8.8). После этого ноутбук и телефон получат адреса по воздуху: dhcpClient стартует сам при ассоциации.",
      difficulty: "intermediate",
      checks: [
        { type: "dhcp-lease", node: "lt-1", subnet: "192.168.30.0", prefix: 24, desc: "Ноутбук получил адрес из пула по Wi-Fi" },
        { type: "ping", from: "lt-1", to: "192.168.30.1", desc: "Шлюз R-1 доступен с ноутбука" },
      ],
      hints: [
        "enable → configure terminal → ip dhcp pool office → network 192.168.30.0 255.255.255.0 → default-router 192.168.30.1 → dns-server 8.8.8.8.",
        "Не забудьте диапазон: start не нужен — IOS SA Labs берёт адреса из сети пула автоматически.",
        "Если аренда не пришла: nmcli dev disconnect и подключитесь заново — DORA повторится.",
      ],
      solution: "conf t → ip dhcp pool office → network 192.168.30.0 255.255.255.0 → default-router 192.168.30.1 → dns-server 8.8.8.8 → end",
    },
    {
      id: "wm3",
      title: "Шаг 3. Интернет через провайдера",
      description:
        "R-1 уже подключен к ISP-Cloud (Gi0/3). Получите адрес на WAN (interface Gi0/3 → no shutdown → ip address dhcp), включите NAT (access-list + overload), направьте трафик: ip route 0.0.0.0 0.0.0.0 100.64.0.1. Проверьте с ноутбука: ping 8.8.8.8 и dig example.net — облако провайдера отвечает как настоящий интернет.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "lt-1", to: "8.8.8.8", desc: "ping 8.8.8.8 с ноутбука через NAT провайдера" },
        { type: "dns-resolves", node: "lt-1", name: "example.net", expect: "203.0.113.10", desc: "DNS провайдера резолвит example.net" },
      ],
      hints: [
        "interface Gi0/3 → no shutdown → ip address dhcp — адрес придёт из пула 100.64.10.0.",
        "access-list 7 permit 192.168.30.0 0.0.0.255 → ip nat inside source list 7 interface Gi0/3 overload → ip nat inside на Gi0/0, ip nat outside на Gi0/3.",
        "ip route 0.0.0.0 0.0.0.0 100.64.0.1 — маршрут по умолчанию на провайдера.",
      ],
      solution: "interface Gi0/3: no shut + ip address dhcp → acl 7 + nat overload → ip route 0.0.0.0 0.0.0.0 100.64.0.1 → ping 8.8.8.8 с lt-1",
    },
    {
      id: "wm4",
      title: "Шаг 4. Принтер и веб-интерфейсы",
      description:
        "Принтер PRN-1 (192.168.30.200) уже настроен. Проверьте ping с ноутбука, затем откройте веб-интерфейсы: правый клик по PRN-1 → «Веб-интерфейс» — страница JetDirect. Так же посмотрите страницу управления роутера: http://192.168.30.1.",
      difficulty: "beginner",
      checks: [
        { type: "ping", from: "lt-1", to: "192.168.30.200", desc: "Ноутбук видит принтер по сети" },
        { type: "http-ok", from: "lt-1", host: "192.168.30.200", desc: "Страница JetDirect принтера отвечает" },
      ],
      hints: [
        "ping 192.168.30.200 с lt-1.",
        "Правый клик по PRN-1 → «Веб-интерфейс (браузер)». Адрес можно вводить и руками: http://192.168.30.200.",
        "curl http://192.168.30.200 из терминала тоже должен вернуть страницу.",
      ],
      solution: "ping 192.168.30.200 → curl http://192.168.30.200 → браузер: http://192.168.30.200",
    },
  ],
};

/* ---------- Лаборатория 12: Видеонаблюдение + Raspberry Pi ---------- */

export const LAB_CAM_PI: LabDoc = {
  version: "1.2",
  meta: {
    id: "lab-cam-pi",
    title: "Видеонаблюдение и мини-сервер на Raspberry Pi",
    author: "SA Labs",
    description:
      "Классика сисадмина: IP-камера и Raspberry Pi в одной сети. Камера приходит с прошивкой из коробки (HTTP 80, RTSP 554, ONVIF 8899), а Pi — чистая плата: установите Raspberry Pi OS, назначьте адрес, поднимите веб-сервер и проверьте каналы iperf3.",
    difficulty: "intermediate",
    tags: ["intermediate", "camera", "rtsp", "onvif", "pi", "linux", "iperf3", "nginx"],
    examMinutes: 25,
  },
  simulation: { seed: 421, timeScale: 1 },
  nodes: [
    {
      id: "pc-ops", type: "pc", os: "linux", label: "PC-оператор",
      position: { x: 110, y: 210 },
      config: {
        hostname: "pc-ops",
        interfaces: [{ name: "eth0", ip: "192.168.40.100", prefix: 24, gateway: "192.168.40.1", mac: "AA.BB.CC.40.00.10", up: true }],
        dnsServers: [],
      },
    },
    {
      id: "sw-1", type: "switch-l2", os: "cisco-ios-15", label: "SW-1",
      position: { x: 370, y: 210 },
      config: { hostname: "SW-1", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-1", type: "router", os: "cisco-ios-15", label: "R-1 (шлюз IoT)",
      position: { x: 630, y: 210 },
      config: {
        hostname: "R-1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.40.1", prefix: 24, up: true },
          { name: "Gi0/1", ip: "10.9.9.2", prefix: 30, up: true },
        ],
        routes: [],
      },
    },
    {
      id: "cam-1", type: "camera", os: "linux", label: "CAM-1 (ворота)",
      position: { x: 370, y: 400 },
      config: {
        hostname: "cam-gate",
        interfaces: [{ name: "eth0", ip: "192.168.40.71", prefix: 24, mac: "AA.BB.CC.40.00.71", up: true }],
      },
    },
    {
      id: "pi-1", type: "pi", os: "linux", label: "PI-1 (мини-сервер)",
      position: { x: 640, y: 400 },
      config: {
        hostname: "pi-lab",
        os: { kind: "linux", state: "none", distro: "—" },
        interfaces: [{ name: "eth0", mac: "AA.BB.CC.40.00.05", up: true }],
      },
    },
    {
      id: "srv-uplink", type: "server", os: "linux", label: "srv-core (10.9.9.1)",
      position: { x: 890, y: 210 },
      config: {
        hostname: "srv-core",
        interfaces: [{ name: "eth0", ip: "10.9.9.1", prefix: 30, gateway: "10.9.9.2", mac: "AA.BB.CC.40.00.99", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: false, index: "<!doctype html>\n<html><body><h1>srv-core</h1></body></html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
  ],
  links: [
    { id: "lc1", from: "pc-ops:eth0", to: "sw-1:Gi0/1", type: "copper", length: 4 },
    { id: "lc2", from: "sw-1:Gi0/2", to: "r-1:Gi0/0", type: "copper", length: 3 },
    { id: "lc3", from: "sw-1:Gi0/3", to: "cam-1:eth0", type: "copper", length: 55 },
    { id: "lc4", from: "sw-1:Gi0/4", to: "pi-1:eth0", type: "copper", length: 2 },
    { id: "lc5", from: "r-1:Gi0/1", to: "srv-core:eth0", type: "copper", length: 12 },
  ],
  missions: [
    {
      id: "cp1",
      title: "Шаг 1. Установите Raspberry Pi OS и назначьте адрес",
      description:
        "PI-1 — чистая плата без ОС. Двойной клик по PI-1 → «Система» → установите Raspberry Pi OS 12. Затем в терминале Pi назначьте адрес 192.168.40.5/24 (ip addr add 192.168.40.5/24 dev eth0) и убедитесь, что шлюз 192.168.40.1 пингуется. Проверьте себя: hostnamectl покажет ОС, а ss — слушающие порты.",
      difficulty: "beginner",
      checks: [
        { type: "os-installed", node: "pi-1", os: "Raspberry Pi OS 12", desc: "На PI-1 установлена Raspberry Pi OS 12" },
        { type: "ip-in-subnet", node: "pi-1", subnet: "192.168.40.0", prefix: 24, desc: "На eth0 Pi назначен адрес из сети 192.168.40.0/24" },
        { type: "ping", from: "pi-1", to: "192.168.40.1", desc: "Шлюз R-1 (192.168.40.1) отвечает Pi" },
      ],
      hints: [
        "ОС ставится в панели устройства: двойной клик → Система → выбрать Raspberry Pi OS 12 → «Установить».",
        "ip addr add 192.168.40.5/24 dev eth0 — статический адрес.",
        "ping 192.168.40.1 проверит шлюз.",
        "hostnamectl | grep Operating — убедиться, что ОС на месте.",
      ],
      solution: "двойной клик PI-1 → Система → Raspberry Pi OS 12 → установить → ip addr add 192.168.40.5/24 dev eth0 → ping 192.168.40.1",
    },
    {
      id: "cp2",
      title: "Шаг 2. Поднимите веб-сервер на Pi",
      description:
        "Теперь Pi — мини-сервер. Запустите nginx (systemctl start nginx) и откройте страницу с PC-оператора: curl http://192.168.40.5. Попробуйте и SSH: ssh admin@192.168.40.5 (сервис sshd на Pi включён по умолчанию).",
      difficulty: "beginner",
      checks: [
        { type: "service-state", node: "pi-1", service: "nginx", state: "running", desc: "nginx на PI-1 запущен" },
        { type: "http-ok", from: "pc-ops", host: "192.168.40.5", desc: "PC-оператор получает страницу с Pi (HTTP 200)" },
      ],
      hints: [
        "Терминал PI-1 → systemctl start nginx.",
        "Проверка: curl http://192.168.40.5 с PC-оператора (адрес PC уже настроен).",
        "Правый клик по PI-1 → «Веб-интерфейс (браузер)» — увидите страницу nginx визуально.",
      ],
      solution: "systemctl start nginx на pi-1 → curl http://192.168.40.5 с pc-ops",
    },
    {
      id: "cp3",
      title: "Шаг 3. Камера на связи: HTTP и RTSP",
      description:
        "CAM-1 уже получила адрес 192.168.40.71 из прошивки. Проверьте ping с PC, откройте веб-морду (правый клик по CAM-1 → «Веб-интерфейс») и попробуйте curl http://192.168.40.71 — прошивка отвечает собственной страницей. В CLI камеры команда rtsp покажет URL потока для VLC/NVR.",
      difficulty: "beginner",
      checks: [
        { type: "ping", from: "pc-ops", to: "192.168.40.71", desc: "PC-оператор видит камеру" },
        { type: "http-ok", from: "pc-ops", host: "192.168.40.71", desc: "Веб-морда камеры отвечает HTTP 200" },
      ],
      hints: [
        "ping 192.168.40.71 — камера должна ответить с первого раза (прошивка готова).",
        "curl http://192.168.40.71 — страница IPCAM-HTTPD.",
        "В терминале камеры: rtsp — URL вида rtsp://192.168.40.71/stream1.",
      ],
      solution: "ping 192.168.40.71 → curl http://192.168.40.71 → браузер: http://192.168.40.71 → rtsp в CLI камеры",
    },
    {
      id: "cp4",
      title: "Шаг 4. Проверьте каналы iperf3",
      description:
        "Убедитесь, что канал до Pi честный: на PI-1 запустите iperf3 -s, затем с PC-оператора iperf3 -c 192.168.40.5 — утилита покажет пропускную способность реального пути (гигабит на меди). Отметьте: если в пути окажется Cat5 или Wi-Fi, iperf3 это покажет.",
      difficulty: "intermediate",
      checks: [
        { type: "service-state", node: "pi-1", service: "sshd", state: "running", desc: "SSH на Pi работает (для удалённого управления)" },
        { type: "ping", from: "pc-ops", to: "192.168.40.5", desc: "Канал PC ↔ Pi жив" },
      ],
      hints: [
        "Терминал PI-1 → iperf3 -s (сервер слушает 5201).",
        "Терминал PC-оператора → iperf3 -c 192.168.40.5.",
        "Затем то же с камерой: в CLI камеры iperf3 недоступен — прошивка лёгкая; проверьте ss на Pi: порт 5201 будет LISTEN.",
      ],
      solution: "iperf3 -s на pi-1 → iperf3 -c 192.168.40.5 на pc-ops → ~940 Мбит/с по гигабитной меди",
    },
  ],
};

/* Лаборатория: карта сети провайдера — от транзита до квартиры.
   Физическая иерархия: провайдер → дата-центр → узел агрегации → город → дом → квартиры.
   Режим «К» (карта сети) показывает площадки, режим «Ф» — провис кабелей. */
export const LAB_PROVIDER_MAP: LabDoc = {
  version: "1.5",
  meta: {
    id: "lab-provider-map",
    title: "Сеть провайдера: транзит → ЦОД → узлы → дома",
    author: "SA Labs",
    description:
      "Полный операторский каскад: облако транзитного оператора, дата-центр с Proxmox (ВМ nginx + контейнер DNS), узел агрегации на L3-коммутаторе, городская площадка, домовой коммутатор и две квартиры с домашними роутерами. Включите режим «К» — карта сети с площадками; режим «Ф» — физика кабелей: провис, вилки, натяжение.",
    difficulty: "advanced",
    tags: ["provider", "geo-map", "sites", "isp", "dc", "pop", "fttb", "proxmox"],
    examMinutes: 25,
  },
  simulation: { seed: 1234, timeScale: 1 },
  sites: [
    { id: "site-isp", name: "Транзитный оператор NEON-BB", kind: "isp", x: 120, y: 40, address: "точка присутствия транзита" },
    { id: "site-dc", name: "Дата-центр NEON-DC", kind: "dc", x: 640, y: 40, parent: "site-isp", address: "стойки 12–14, зал Б" },
    { id: "site-pop", name: "Узел агрегации «Север»", kind: "pop", x: 120, y: 500, parent: "site-dc", address: "Чернышевского, 8 — цоколь" },
    { id: "site-city", name: "Город Верхнегорск", kind: "city", x: 640, y: 500, parent: "site-pop", address: "городская площадка оператора" },
    { id: "site-house", name: "Дом: ул. Гагарина, 12", kind: "house", x: 120, y: 940, parent: "site-city", address: "подъезд 1–3, межэтажные ШКАС" },
    { id: "site-flat1", name: "Кв. 24 — Смирновы", kind: "flat", x: 560, y: 940, parent: "site-house", address: "3-й этаж" },
    { id: "site-flat2", name: "Кв. 51 — Кузнецовы", kind: "flat", x: 900, y: 940, parent: "site-house", address: "5-й этаж" },
  ],
  nodes: [
    {
      id: "isp-core", type: "cloud", os: "cisco-ios-15", label: "NEON-BB (транзит)",
      position: { x: 148, y: 104 },
      config: {
        site: "site-isp",
        hostname: "neon-bb",
        interfaces: [{ name: "Gi0/0", ip: "100.64.0.1", prefix: 30, up: true }],
        routes: [],
      },
    },
    {
      id: "dc-gw", type: "router", os: "cisco-ios-15", label: "DC-GW (бордер)",
      position: { x: 668, y: 104 },
      config: {
        site: "site-dc",
        hostname: "dc-gw",
        interfaces: [
          { name: "Gi0/0", ip: "100.64.0.2", prefix: 30, up: true },
          { name: "Gi0/1", ip: "10.10.0.1", prefix: 30, up: true },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "100.64.0.1" },
          { dest: "10.20.0.0", mask: "255.255.0.0", nextHop: "10.10.0.2" },
          { dest: "10.0.0.0", mask: "255.0.0.0", nextHop: "10.10.0.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "10.10.0.2" },
        ],
      },
    },
    {
      id: "dc-fw", type: "firewall", os: "cisco-ios-15", label: "DC-FW",
      position: { x: 796, y: 104 },
      config: {
        site: "site-dc",
        hostname: "dc-fw",
        interfaces: [
          { name: "Gi0/0", ip: "10.10.0.2", prefix: 30, up: true, description: "WAN: от бордера" },
          { name: "Gi0/1", ip: "10.20.0.1", prefix: 24, up: true, description: "LAN: серверный VLAN" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.10.0.1" },
          { dest: "10.0.0.0", mask: "255.0.0.0", nextHop: "10.20.0.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
        ],
      },
    },
    {
      id: "dc-sw", type: "switch-l2", os: "cisco-ios-15", label: "DC-SW",
      position: { x: 668, y: 228 },
      config: {
        site: "site-dc",
        hostname: "dc-sw",
        vlans: [{ id: 1, name: "srv-mgmt" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "DC-FW LAN" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PVE-1" },
          { name: "Gi0/9", mode: "access", vlan: 1, up: true, description: "аплинк на POP" },
        ],
      },
    },
    {
      id: "pve-1", type: "proxmox", os: "proxmox", label: "PVE-1 (гипервизор)",
      position: { x: 796, y: 228 },
      config: {
        site: "site-dc",
        hostname: "pve-1",
        interfaces: [{ name: "eno1", up: true }],
        os: { kind: "proxmox", state: "ready", distro: "Proxmox VE 8.2", user: "root" },
        mgmt: { ip: "10.20.0.10", prefix: 24, gateway: "10.20.0.1", dns: ["10.20.0.22"] },
        guests: [
          {
            vmid: 100, kind: "vm", name: "web-app",
            osKind: "linux", distro: "Debian 12",
            cores: 2, ramMiB: 2048, diskGiB: 16,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "nginx"],
            ipCfg: { ip: "10.20.0.21", prefix: 24, gateway: "10.20.0.1" },
          },
          {
            vmid: 101, kind: "ct", name: "dns-ct",
            osKind: "linux", distro: "Debian 12",
            cores: 1, ramMiB: 512, diskGiB: 8,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "named"],
            ipCfg: { ip: "10.20.0.22", prefix: 24, gateway: "10.20.0.1" },
          },
        ],
      },
    },
    {
      id: "pop-sw", type: "switch-l3", os: "cisco-ios-15", label: "POP-SW (агрегация)",
      position: { x: 148, y: 564 },
      config: {
        site: "site-pop",
        hostname: "pop-sw",
        vlans: [{ id: 1, name: "mgmt" }, { id: 100, name: "city-uplink" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "от ДЦ" },
          { name: "Gi0/2", mode: "access", vlan: 100, up: true, description: "к городу" },
          { name: "Vl1", ip: "10.20.0.2", prefix: 24, up: true },
          { name: "Vl100", ip: "10.30.0.1", prefix: 24, up: true },
        ],
        ipRouting: true,
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.20.0.1" },
          { dest: "10.40.0.0", mask: "255.255.255.0", nextHop: "10.30.0.2" },
          { dest: "192.168.10.0", mask: "255.255.255.0", nextHop: "10.30.0.2" },
          { dest: "192.168.20.0", mask: "255.255.255.0", nextHop: "10.30.0.2" },
        ],
      },
    },
    {
      id: "city-r", type: "router", os: "cisco-ios-15", label: "CITY-R (город)",
      position: { x: 668, y: 564 },
      config: {
        site: "site-city",
        hostname: "city-r",
        interfaces: [
          { name: "Gi0/0", ip: "10.30.0.2", prefix: 24, up: true },
          { name: "Gi0/1", ip: "10.40.0.1", prefix: 24, up: true },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.30.0.1" },
          { dest: "192.168.10.0", mask: "255.255.255.0", nextHop: "10.40.0.10" },
          { dest: "192.168.20.0", mask: "255.255.255.0", nextHop: "10.40.0.11" },
        ],
      },
    },
    {
      id: "house-sw", type: "switch-l2", os: "cisco-ios-15", label: "HOUSE-SW (ШКАС)",
      position: { x: 148, y: 1004 },
      config: {
        site: "site-house",
        hostname: "house-sw",
        vlans: [{ id: 1, name: "subscribers" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "аплинк от города" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "кв. 24" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "кв. 51" },
        ],
      },
    },
    {
      id: "flat-1-r", type: "router", os: "cisco-ios-15", label: "FLAT-1-R",
      position: { x: 588, y: 1004 },
      config: {
        site: "site-flat1",
        hostname: "flat-1-r",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.0.10", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.10.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.0.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.10.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
      },
    },
    {
      id: "flat-1-pc", type: "pc", os: "linux", label: "PC-1 (кв. 24)",
      position: { x: 716, y: 1004 },
      config: {
        site: "site-flat1",
        hostname: "pc-1",
        interfaces: [{ name: "eth0", ip: "192.168.10.20", prefix: 24, gateway: "192.168.10.1", up: true }],
        dnsServers: ["10.20.0.22"],
      },
    },
    {
      id: "flat-2-r", type: "router", os: "cisco-ios-15", label: "FLAT-2-R",
      position: { x: 928, y: 1004 },
      config: {
        site: "site-flat2",
        hostname: "flat-2-r",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.0.11", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.20.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.0.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.20.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
      },
    },
    {
      id: "flat-2-lt", type: "laptop", os: "windows", label: "LT-2 (кв. 51)",
      position: { x: 1056, y: 1004 },
      config: {
        site: "site-flat2",
        hostname: "lt-2",
        interfaces: [{ name: "eth0", ip: "192.168.20.20", prefix: 24, gateway: "192.168.20.1", up: true }],
        dnsServers: ["10.20.0.22"],
      },
    },
  ],
  links: [
    { id: "lp0", from: "isp-core:Gi0/0", to: "dc-gw:Gi0/0", type: "fiber", cable: "smf-lc", length: 43 },
    { id: "lp1", from: "dc-gw:Gi0/1", to: "dc-fw:Gi0/0", type: "copper", cable: "utp-cat6a", length: 11 },
    { id: "lp2", from: "dc-fw:Gi0/1", to: "dc-sw:Gi0/1", type: "copper", cable: "utp-cat6a", length: 13 },
    { id: "lp3", from: "dc-sw:Gi0/2", to: "pve-1:eno1", type: "copper", cable: "utp-cat6a", length: 11 },
    { id: "lp4", from: "dc-sw:Gi0/9", to: "pop-sw:Gi0/9", type: "fiber", cable: "smf-lc", length: 53 },
    { id: "lp5", from: "pop-sw:Gi0/2", to: "city-r:Gi0/0", type: "fiber", cable: "smf-lc", length: 43 },
    { id: "lp6", from: "city-r:Gi0/1", to: "house-sw:Gi0/1", type: "fiber", cable: "smf-lc", length: 55 },
    { id: "lp7", from: "house-sw:Gi0/2", to: "flat-1-r:Gi0/0", type: "copper", cable: "utp-cat6", length: 37 },
    { id: "lp8", from: "flat-1-r:Gi0/1", to: "flat-1-pc:eth0", type: "copper", cable: "utp-cat5e", length: 11 },
    { id: "lp9", from: "house-sw:Gi0/3", to: "flat-2-r:Gi0/0", type: "copper", cable: "utp-cat6", length: 65 },
    { id: "lp10", from: "flat-2-r:Gi0/1", to: "flat-2-lt:eth0", type: "copper", cable: "utp-cat5e", length: 11 },
  ],
  missions: [
    {
      id: "g1",
      title: "Шаг 1. Поднимите сервисы в дата-центре",
      description:
        "В ЦОД на PVE-1 установлены Proxmox VE и два гостя: ВМ 100 (web-app, nginx) и контейнер 101 (dns-ct, bind9). Запустите их — панель управления PVE (двойной клик) или терминал: qm start 100, pct start 101.",
      difficulty: "intermediate",
      checks: [
        { type: "vm-running", node: "pve-1", vmid: 100, desc: "ВМ 100 (web-app) запущена" },
        { type: "vm-running", node: "pve-1", vmid: 101, desc: "Контейнер 101 (dns-ct) запущен" },
      ],
      hints: [
        "Двойной клик по PVE-1 → вкладка «Proxmox» → «Запуск» у каждого гостя.",
        "Или терминал PVE-1: qm start 100 && pct start 101.",
        "qm list покажет статусы гостей.",
      ],
      solution: "qm start 100 && pct start 101 (терминал pve-1)",
    },
    {
      id: "g2",
      title: "Шаг 2. Квартира → дата-центр: полный путь",
      description:
        "С ПК абонента (pc-1, 192.168.10.20) проверьте ping до ВМ web-app (10.20.0.21). Пакет пройдёт: домашний роутер (NAT) → домовой ШКАС → городская площадка → узел агрегации → ДЦ → файрвол → коммутатор → гипервизор → ВМ. В режиме «М» можно увидеть путь хоп за хопом.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "flat-1-pc", to: "10.20.0.21", desc: "ping pc-1 → web-app (10.20.0.21) через весь каскад" },
        { type: "nat-translation", node: "flat-1-r", insideIp: "192.168.10.20", desc: "NAT на flat-1-r транслирует адрес абонента" },
      ],
      hints: [
        "Терминал pc-1: ping -c 4 10.20.0.21.",
        "Все статические маршруты уже настроены: провайдер → город → дом и обратно.",
        "Режим «М» на канвасе: введите 10.20.0.21 и нажмите «Путь» — увидите каждый хоп.",
      ],
      solution: "ping -c 4 10.20.0.21 (терминал pc-1)",
    },
    {
      id: "g3",
      title: "Шаг 3. Сервисы: HTTP и DNS из квартир",
      description:
        "Проверьте прикладной уровень: curl до nginx в ВМ 100 с pc-1 и запрос DNS-имени web.corp.local с ноутбука lt-2 — контейнер 101 работает как DNS-сервер сети (10.20.0.22).",
      difficulty: "advanced",
      checks: [
        { type: "http-ok", from: "flat-1-pc", host: "10.20.0.21", desc: "curl http://10.20.0.21 — страница nginx из ВМ" },
        { type: "dns-resolves", node: "flat-2-lt", name: "web.corp.local", expect: "10.20.0.21", desc: "DNS lt-2 → контейнер dns-ct: web.corp.local = 10.20.0.21" },
      ],
      hints: [
        "curl http://10.20.0.21 с pc-1.",
        "nslookup web.corp.local 10.20.0.22 с lt-2 (Windows: nslookup имя сервер).",
        "Записи зоны уже заведены в named контейнера 101.",
      ],
      solution: "curl http://10.20.0.21 (pc-1); nslookup web.corp.local 10.20.0.22 (lt-2)",
    },
  ],
};

export const DEMO_LABS: LabDoc[] = [LAB_HOME, LAB_STATIC, LAB_TROUBLE, LAB_DHCP_DNS, LAB_NAT, LAB_ACL, LAB_OSPF, LAB_VLAN_L3, LAB_DC_SPINE_LEAF, LAB_PROXMOX_OFFICE, LAB_WIFI_OFFICE, LAB_CAM_PI, LAB_PROVIDER_MAP];
