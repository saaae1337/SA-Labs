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

export const DEMO_LABS: LabDoc[] = [LAB_HOME, LAB_STATIC, LAB_TROUBLE, LAB_DHCP_DNS, LAB_NAT, LAB_ACL];
