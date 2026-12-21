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

/* ---------- Лаборатория 8: VRRP — резервный шлюз ---------- */

export const LAB_VRRP: LabDoc = {
  version: "1.1",
  meta: {
    id: "lab-vrrp",
    title: "Резервный шлюз: VRRP",
    author: "SA Labs",
    description:
      "Два роутера делят виртуальный шлюз 192.168.40.254 (VRRP-группа 10). Настройте группу на обоих, сделайте R-V1 мастером (priority 120), убедитесь, что ПК ходит в интернет через виртуальный IP, затем выключите R-V1 и посмотрите, как R-V2 перехватывает роль без смены шлюза на ПК.",
    difficulty: "intermediate",
    tags: ["vrrp", "fhrp", "ha", "cisco", "ccna"],
    examMinutes: 14,
  },
  simulation: { seed: 4242, timeScale: 1 },
  nodes: [
    {
      id: "pc-v", type: "pc", os: "linux", label: "PC-V",
      position: { x: 110, y: 210 },
      config: {
        hostname: "pc-v",
        interfaces: [{ name: "eth0", ip: "192.168.40.10", prefix: 24, gateway: "192.168.40.254", mac: "AA.BB.CC.00.40.10", up: true }],
      },
    },
    {
      id: "sw-v", type: "switch-l2", os: "cisco-ios-15", label: "SW-V",
      position: { x: 330, y: 210 },
      config: { hostname: "SW-V", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-v1", type: "router", os: "cisco-ios-15", label: "R-V1 (мастер)",
      position: { x: 560, y: 130 },
      config: {
        hostname: "R-V1",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.40.1", prefix: 24, up: true, nat: "inside" },
          { name: "Gi0/1", ip: "203.0.113.17", prefix: 24, up: true, nat: "outside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "203.0.113.1", distance: 1 }],
        acls: { 1: [{ action: "permit", proto: "ip", src: "192.168.40.0", srcWc: "0.0.0.255", dst: "any", dstWc: "any" }] },
        natOverload: { acl: 1, outsideIf: "Gi0/1", insideIf: "Gi0/0" },
      },
    },
    {
      id: "r-v2", type: "router", os: "cisco-ios-15", label: "R-V2 (резерв)",
      position: { x: 560, y: 300 },
      config: {
        hostname: "R-V2",
        interfaces: [
          { name: "Gi0/0", ip: "192.168.40.2", prefix: 24, up: true, nat: "inside" },
          { name: "Gi0/1", ip: "203.0.113.18", prefix: 24, up: true, nat: "outside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "203.0.113.1", distance: 1 }],
        acls: { 1: [{ action: "permit", proto: "ip", src: "192.168.40.0", srcWc: "0.0.0.255", dst: "any", dstWc: "any" }] },
        natOverload: { acl: 1, outsideIf: "Gi0/1", insideIf: "Gi0/0" },
      },
    },
    {
      id: "sw-isp", type: "switch-l2", os: "cisco-ios-15", label: "SW-ISP",
      position: { x: 760, y: 210 },
      config: { hostname: "SW-ISP", vlans: [{ id: 1, name: "default" }], interfaces: [] },
    },
    {
      id: "r-isp", type: "router", os: "cisco-ios-15", label: "R-ISP (провайдер)",
      position: { x: 900, y: 210 },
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
      id: "web-v", type: "server", os: "linux-debian", label: "WEB 8.8.8.8",
      position: { x: 1120, y: 210 },
      config: {
        hostname: "web-v",
        interfaces: [{ name: "eth0", ip: "8.8.8.8", prefix: 24, gateway: "8.8.8.1", mac: "AA.BB.CC.08.08.08", up: true }],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>8.8.8.8</title></head>\n  <body>\n    <h1>dns.google</h1>\n    <p>Публичный узел лаборатории VRRP: страница отдаётся через резервный шлюз.</p>\n  </body>\n</html>" },
        },
      },
    },
  ],
  links: [
    { id: "gv1", from: "pc-v:eth0", to: "sw-v:Gi0/1", type: "copper", length: 5 },
    { id: "gv2", from: "sw-v:Gi0/2", to: "r-v1:Gi0/0", type: "copper", length: 3 },
    { id: "gv3", from: "sw-v:Gi0/3", to: "r-v2:Gi0/0", type: "copper", length: 3 },
    { id: "gv4", from: "r-v1:Gi0/1", to: "sw-isp:Gi0/1", type: "fiber", length: 400 },
    { id: "gv5", from: "r-v2:Gi0/1", to: "sw-isp:Gi0/2", type: "fiber", length: 400 },
    { id: "gv6", from: "sw-isp:Gi0/3", to: "r-isp:Gi0/0", type: "fiber", length: 40 },
    { id: "gv7", from: "r-isp:Gi0/1", to: "web-v:eth0", type: "fiber", length: 800 },
  ],
  missions: [
    {
      id: "vm1",
      title: "Шаг 1. VRRP-группа на обоих роутерах",
      description:
        "На R-V1 и R-V2 (Gi0/0) настройте VRRP-группу 10 с виртуальным IP 192.168.40.254: vrrp 10 ip 192.168.40.254. Дождитесь выборов: приоритеты пока равны (100), мастером станет роутер с бо́льшим физическим IP — R-V2 (192.168.40.2).",
      difficulty: "intermediate",
      checks: [
        { type: "vrrp-state", node: "r-v1", vip: "192.168.40.254", state: "master", desc: "R-V1 — мастер группы 10 (после шага 2)" },
        { type: "vrrp-state", node: "r-v2", vip: "192.168.40.254", state: "backup", desc: "R-V2 — backup группы 10" },
      ],
      hints: [
        "enable → conf t → interface Gi0/0 → vrrp 10 ip 192.168.40.254.",
        "VIP должен быть в подсети интерфейса, но не равен его физическому адресу.",
        "Состояние смотрите через show vrrp (или show vrrp brief).",
        "Выборы занимают ~3 секунды виртуального времени — ускорьте часы кнопкой 5x.",
      ],
      solution: "на обоих: conf t → interface Gi0/0 → vrrp 10 ip 192.168.40.254 → end",
    },
    {
      id: "vm2",
      title: "Шаг 2. Управляемый выбор: приоритет 120 на R-V1",
      description:
        "Сделайте R-V1 мастером: vrrp 10 priority 120 на R-V1 (диапазон 1–254, дефолт 100; больше — сильнее). Preemption включён по умолчанию, поэтому R-V1 вытеснит R-V2 без перезагрузок. Проверьте ping 192.168.40.254 с PC-V — VIP должен отвечать.",
      difficulty: "intermediate",
      checks: [
        { type: "vrrp-state", node: "r-v1", vip: "192.168.40.254", state: "master", desc: "R-V1 — мастер (priority 120)" },
        { type: "vrrp-state", node: "r-v2", vip: "192.168.40.254", state: "backup", desc: "R-V2 отошёл в backup" },
        { type: "ping", from: "pc-v", to: "192.168.40.254", desc: "Виртуальный IP отвечает на ping с PC-V" },
      ],
      hints: [
        "interface Gi0/0 → vrrp 10 priority 120.",
        "В show vrrp видны приоритет и виртуальный MAC 0000.5E00.010A.",
        "ARP-кэш ПК: ip neigh show — VIP резолвится в виртуальный MAC, а не в MAC роутера.",
      ],
      solution: "на R-V1: conf t → interface Gi0/0 → vrrp 10 priority 120 → end → write memory",
    },
    {
      id: "vm3",
      title: "Шаг 3. Сквозной трафик через виртуальный шлюз",
      description:
        "PC-V шлюзом имеет 192.168.40.254 (уже задано). Добейтесь успешного curl http://8.8.8.8 с PC-V: пакет должен уйти через мастера VRRP (R-V1), его маршрут по умолчанию и канал провайдера.",
      difficulty: "intermediate",
      checks: [
        { type: "ping", from: "pc-v", to: "8.8.8.8", desc: "PC-V → 8.8.8.8: сквозной ping через VRRP-мастера" },
        { type: "http-ok", from: "pc-v", host: "8.8.8.8", desc: "curl http://8.8.8.8 возвращает HTTP 200" },
      ],
      hints: [
        "Проверьте ip route show на PC-V: default via 192.168.40.254.",
        "На R-V1 должен быть маршрут по умолчанию (уже настроен: show ip route, код S).",
        "В режиме «Пакеты» видно, как кадр на виртуальный MAC приходит к мастеру.",
      ],
      solution: "ping -c 4 8.8.8.8 и curl http://8.8.8.8 (с PC-V)",
    },
    {
      id: "vm4",
      title: "Шаг 4. Отказ мастера: непрерывность сервиса",
      description:
        "Главный эффект VRRP: выключите питание R-V1 (ПКМ → «Выключить питание»). За ~3 секунды R-V2 (backup) перехватывает VIP: шлёт advertisement с виртуальным MAC, коммутатор переучивает адрес, трафик ПК не меняет шлюз. Для проверки отказа перед выключением R-V1 выполните на нём write memory — иначе после возврата питания конфигурация VRRP пропадёт.",
      difficulty: "advanced",
      checks: [
        { type: "vrrp-state", node: "r-v2", vip: "192.168.40.254", state: "master", desc: "После отказа R-V1: R-V2 — мастер группы 10" },
        { type: "ping", from: "pc-v", to: "8.8.8.8", desc: "Трафик ПК идёт через нового мастера" },
      ],
      hints: [
        "Журнал (лог событий) покажет %VRRP-5-STATECHANGE: ... Backup -> Master.",
        "Пока master-down-таймер не истёк (3×интервал + skew), backup молчит — это нормально.",
        "Запустите длинный ping -c 20 8.8.8.8 с PC-V и выключите R-V1 прямо во время него: потери ограничатся парой пакетов.",
        "Перед выключением сделайте write memory на R-V1 — проверка возврата в шаге 5 требует сохранённого конфига.",
      ],
      solution: "R-V1: write memory → ПКМ → выключить питание → наблюдать failover в журнале",
    },
    {
      id: "vm5",
      title: "Шаг 5. Возврат мастера: preemption",
      description:
        "Включите питание R-V1 (ПКМ → «Включить питание», затем в CLI: enable). Сохранённая конфигурация загрузится из startup-config, priority 120 и включённый preemption вернут R-V1 роль мастера — R-V2 отойдёт в backup. Это конечное состояние отказоустойчивой сети: шлюз всегда жив.",
      difficulty: "advanced",
      checks: [
        { type: "vrrp-state", node: "r-v1", vip: "192.168.40.254", state: "master", desc: "R-V1 снова мастер (preemption по priority 120)" },
        { type: "vrrp-state", node: "r-v2", vip: "192.168.40.254", state: "backup", desc: "R-V2 отошёл в backup" },
      ],
      hints: [
        "ПКМ по R-V1 → «Включить питание»; в терминале сначала enable — после загрузки CLI снова в user-mode.",
        "show vrrp на R-V1: State is Master через ~3–4 секунды виртуального времени.",
        "Если роль не вернулась — проверьте priority (vrrp 10 priority 120) и что preempt включён.",
        "Финальная проверка: ping 8.8.8.8 с PC-V — шлюз один и тот же, путь уже через R-V1.",
      ],
      solution: "ПКМ R-V1 → включить питание → enable → show vrrp → R-V2 отошёл в backup",
    },
  ],
};

/* ---------- Лаборатория 9: VLAN + L3-коммутатор ---------- */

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
  version: "1.6",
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
            records: { "web.corp.local": "10.20.0.21", "dns.corp.local": "10.20.0.22" },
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

/* Лаборатория: полномасштабная сеть целого города.
   Два провайдера → дата-центр (2×Proxmox, ИБП+PDU, NAS, админ-ноутбук, камера зала) →
   узел агрегации (с камерой периметра) → городская магистраль (2 роутера) →
   два офиса (VLAN/L3, Wi-Fi, Windows Server, принтеры, NAS, камеры) и три жилых дома
   с квартирами (NAT, MikroTik, камеры, Raspberry Pi, Wi-Fi, телефоны). ~74 устройства.
   Раскладка: аккуратные слоты сетки внутри площадок, длины кабелей считаются из геометрии
   (tidyCityLab ниже). Режим «К» — карта площадок города. */
const LAB_CITY_RAW: LabDoc = {
  version: "1.7",
  meta: {
    id: "lab-city",
    title: "Сеть целого города: провайдеры, ДЦ, офисы, дома",
    author: "SA Labs",
    description:
      "Живой город на одном холсте: два провайдера (НЕОН-BB и ОРБИТА-НЕТ), дата-центр с двумя гипервизорами Proxmox, ИБП с PDU и NAS, админ-ноутбук и камера зала, узел агрегации с камерой периметра, магистральные роутеры, бизнес-центр с VLAN и Windows Server, офис поменьше с MikroTik-стилем DHCP и три жилых дома с шестью квартирами (Cisco и MikroTik, Wi-Fi, камеры, Raspberry Pi, Android-телефоны). Практически всё работает сразу: квартиры в интернете, офис в интернете, ДЦ ждёт запуска ВМ. Режим «К» показывает площадки города.",
    difficulty: "advanced",
    tags: ["city", "isp", "dc", "proxmox", "offices", "houses", "fttb", "wifi", "nat", "vlan", "ups", "geo-map"],
    examMinutes: 45,
  },
  simulation: { seed: 20250, timeScale: 1 },
  /* Карта города: три вертикальные колонки (оператор / магистраль / доступ),
     площадки не пересекаются, устройства встают в слоты сетки 122×124
     (см. tidyCityLab ниже и siteGeom в TopologyCanvas). */
  sites: [
    { id: "site-isp1", name: "Провайдер НЕОН-BB", kind: "isp", x: 60, y: 20, address: "точка присутствия транзита" },
    { id: "site-isp2", name: "Провайдер ОРБИТА-НЕТ", kind: "isp", x: 560, y: 20, address: "резервный транзит" },
    { id: "site-pop", name: "Узел агрегации «Север»", kind: "pop", x: 60, y: 266, parent: "site-dc", address: "Чернышевского, 8 — цоколь" },
    { id: "site-city", name: "Городская магистраль", kind: "city", x: 560, y: 266, parent: "site-pop", address: "кольцо Верхнегорска" },
    { id: "site-dc", name: "Дата-центр ВЕРХНЕГОРСК-ДЦ", kind: "dc", x: 1060, y: 20, parent: "site-isp1", address: "зал Б, стойки 12–14" },
    { id: "site-office1", name: "БЦ «Гидрострой»", kind: "office", x: 60, y: 512, parent: "site-city", address: "этажи 3–5, VLAN-сегменты" },
    { id: "site-office2", name: "Офис «Медиа-Сервис»", kind: "office", x: 560, y: 512, parent: "site-city", address: "Мира, 3 — 2-й этаж" },
    { id: "site-house1", name: "ул. Гагарина, 12", kind: "house", x: 1060, y: 796, parent: "site-city", address: "ШКАС в подвале, 3 квартиры" },
    { id: "site-house2", name: "пр. Мира, 3", kind: "house", x: 1512, y: 796, parent: "site-city", address: "ШКАС, 2 квартиры" },
    { id: "site-house3", name: "ул. Ленина, 8", kind: "house", x: 1964, y: 796, parent: "site-city", address: "ШКАС, 2 квартиры" },
    { id: "site-flat12a", name: "кв. 24 — Смирновы", kind: "flat", x: 1060, y: 1042, parent: "site-house1", address: "3-й этаж" },
    { id: "site-flat12b", name: "кв. 51 — Кузнецовы", kind: "flat", x: 1060, y: 1446, parent: "site-house1", address: "5-й этаж" },
    { id: "site-flat12c", name: "кв. 88 — Новиковы", kind: "flat", x: 1512, y: 1042, parent: "site-house1", address: "8-й этаж" },
    { id: "site-flat21", name: "кв. 7 — Орловы", kind: "flat", x: 1512, y: 1446, parent: "site-house2", address: "2-й этаж" },
    { id: "site-flat22", name: "кв. 13 — Волковы", kind: "flat", x: 1964, y: 1042, parent: "site-house2", address: "4-й этаж" },
    { id: "site-flat31", name: "кв. 2 — Зайцевы", kind: "flat", x: 1964, y: 1446, parent: "site-house3", address: "1-й этаж" },
    { id: "site-flat32", name: "кв. 9 — Никитины", kind: "flat", x: 1964, y: 1850, parent: "site-house3", address: "3-й этаж" },
  ],
  nodes: [
    /* ===== ПРОВАЙДЕРЫ ===== */
    {
      id: "isp-neon", type: "cloud", os: "cisco-ios-15", label: "НЕОН-BB (транзит)",
      position: { x: 200, y: 130 },
      config: {
        site: "site-isp1",
        hostname: "neon-bb",
        interfaces: [{ name: "Gi0/0", ip: "100.64.0.1", prefix: 30, up: true }, { name: "Gi0/1", up: false }, { name: "Gi0/2", up: false }, { name: "Gi0/3", up: false }],
        /* транзитный оператор маршрутизирует клиентские сети города обратно в ДЦ */
        routes: [
          { dest: "10.0.0.0", mask: "255.0.0.0", nextHop: "100.64.0.2" },
          { dest: "172.16.0.0", mask: "255.240.0.0", nextHop: "100.64.0.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "100.64.0.2" },
        ],
      },
    },
    {
      id: "isp-orbita", type: "cloud", os: "cisco-ios-15", label: "ОРБИТА-НЕТ (резерв)",
      position: { x: 700, y: 130 },
      config: {
        site: "site-isp2",
        hostname: "orbita-net",
        interfaces: [{ name: "Gi0/0", ip: "100.64.1.1", prefix: 30, up: true }, { name: "Gi0/1", up: false }, { name: "Gi0/2", up: false }, { name: "Gi0/3", up: false }],
        routes: [
          { dest: "10.0.0.0", mask: "255.0.0.0", nextHop: "100.64.1.2" },
          { dest: "172.16.0.0", mask: "255.240.0.0", nextHop: "100.64.1.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "100.64.1.2" },
        ],
      },
    },

    /* ===== ДАТА-ЦЕНТР ===== */
    {
      id: "dc-gw1", type: "router", os: "cisco-ios-15", label: "DC-GW1 (бордер НЕОН)",
      position: { x: 1060, y: 210 },
      config: {
        site: "site-dc",
        hostname: "dc-gw1",
        interfaces: [
          { name: "Gi0/0", ip: "100.64.0.2", prefix: 30, up: true, description: "НЕОН-BB" },
          { name: "Gi0/1", ip: "10.0.0.2", prefix: 29, up: true, description: "edge LAN" },
          { name: "Gi0/2", ip: "10.20.0.1", prefix: 30, up: true, description: "к узлу «Север»" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "100.64.0.1" },
          { dest: "10.10.0.0", mask: "255.255.255.0", nextHop: "10.0.0.1" },
          { dest: "10.50.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
          { dest: "10.40.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
          { dest: "10.30.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
          { dest: "172.16.0.0", mask: "255.255.0.0", nextHop: "10.20.0.2" },
        ],
      },
    },
    {
      id: "dc-gw2", type: "router", os: "cisco-ios-15", label: "DC-GW2 (бордер ОРБИТА)",
      position: { x: 1280, y: 210 },
      config: {
        site: "site-dc",
        hostname: "dc-gw2",
        interfaces: [
          { name: "Gi0/0", ip: "100.64.1.2", prefix: 30, up: true, description: "ОРБИТА-НЕТ" },
          { name: "Gi0/1", ip: "10.0.0.3", prefix: 29, up: true, description: "edge LAN" },
          { name: "Gi0/2", ip: "10.20.0.5", prefix: 30, up: true, description: "к узлу «Север» (резерв)" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "100.64.1.1" },
          { dest: "10.10.0.0", mask: "255.255.255.0", nextHop: "10.0.0.1" },
          { dest: "10.50.0.0", mask: "255.255.0.0", nextHop: "10.20.0.6" },
          { dest: "10.40.0.0", mask: "255.255.0.0", nextHop: "10.20.0.6" },
          { dest: "10.30.0.0", mask: "255.255.0.0", nextHop: "10.20.0.6" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "10.20.0.6" },
          { dest: "172.16.0.0", mask: "255.255.0.0", nextHop: "10.20.0.6" },
        ],
      },
    },
    {
      id: "dc-sw-edge", type: "switch-l2", os: "cisco-ios-15", label: "DC-SW-EDGE",
      position: { x: 1060, y: 320 },
      config: {
        site: "site-dc",
        hostname: "dc-sw-edge",
        vlans: [{ id: 1, name: "edge" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "DC-GW1" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "DC-GW2" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "DC-FW WAN" },
        ],
      },
    },
    {
      id: "dc-fw", type: "firewall", os: "cisco-ios-15", label: "DC-FW",
      position: { x: 1280, y: 320 },
      config: {
        site: "site-dc",
        hostname: "dc-fw",
        interfaces: [
          { name: "Gi0/0", ip: "10.0.0.1", prefix: 29, up: true, description: "WAN: от бордеров" },
          { name: "Gi0/1", ip: "10.10.0.1", prefix: 24, up: true, description: "LAN: серверный сегмент" },
          { name: "Gi0/2", up: false, description: "DMZ: резерв" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.0.0.2" },
          { dest: "10.40.0.0", mask: "255.255.0.0", nextHop: "10.0.0.2" },
          { dest: "10.30.0.0", mask: "255.255.0.0", nextHop: "10.0.0.2" },
          { dest: "10.50.0.0", mask: "255.255.0.0", nextHop: "10.0.0.2" },
          { dest: "192.168.0.0", mask: "255.255.0.0", nextHop: "10.0.0.2" },
          { dest: "172.16.0.0", mask: "255.255.0.0", nextHop: "10.0.0.2" },
        ],
      },
    },
    {
      id: "dc-sw-srv", type: "switch-l2", os: "cisco-ios-15", label: "DC-SW-SRV",
      position: { x: 1060, y: 430 },
      config: {
        site: "site-dc",
        hostname: "dc-sw-srv",
        vlans: [{ id: 1, name: "srv" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "DC-FW LAN" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PVE-1" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "PVE-2" },
          { name: "Gi0/4", mode: "access", vlan: 1, up: true, description: "NAS" },
          { name: "Gi0/5", mode: "access", vlan: 1, up: true, description: "UPS-1 (mgmt)" },
          { name: "Gi0/6", mode: "access", vlan: 1, up: true, description: "LT-DC (админ)" },
          { name: "Gi0/7", mode: "access", vlan: 1, up: true, description: "CAM-DC (зал Б)" },
        ],
      },
    },
    {
      id: "pve-1", type: "proxmox", os: "proxmox", label: "PVE-1 (гипервизор)",
      position: { x: 1280, y: 430 },
      config: {
        site: "site-dc",
        hostname: "pve-1",
        interfaces: [{ name: "eno1", up: true }],
        os: { kind: "proxmox", state: "ready", distro: "Proxmox VE 8.2", user: "root" },
        mgmt: { ip: "10.10.0.11", prefix: 24, gateway: "10.10.0.1", dns: ["10.10.0.22"] },
        guests: [
          {
            vmid: 100, kind: "vm", name: "web-city",
            osKind: "linux", distro: "Debian 12",
            cores: 2, ramMiB: 2048, diskGiB: 16,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "nginx"],
            ipCfg: { ip: "10.10.0.21", prefix: 24, gateway: "10.10.0.1" },
          },
          {
            vmid: 101, kind: "ct", name: "dns-city",
            osKind: "linux", distro: "Debian 12",
            cores: 1, ramMiB: 512, diskGiB: 8,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "named"],
            records: {
              "gorod.verhnegorsk.ru": "10.10.0.21",
              "dns.verhnegorsk.ru": "10.10.0.22",
              "nvr.verhnegorsk.ru": "10.10.0.23",
            },
            ipCfg: { ip: "10.10.0.22", prefix: 24, gateway: "10.10.0.1" },
          },
        ],
      },
    },
    {
      id: "pve-2", type: "proxmox", os: "proxmox", label: "PVE-2 (гипервизор)",
      position: { x: 1430, y: 430 },
      config: {
        site: "site-dc",
        hostname: "pve-2",
        interfaces: [{ name: "eno1", up: true }],
        os: { kind: "proxmox", state: "ready", distro: "Proxmox VE 8.2", user: "root" },
        mgmt: { ip: "10.10.0.12", prefix: 24, gateway: "10.10.0.1", dns: ["10.10.0.22"] },
        guests: [
          {
            vmid: 200, kind: "vm", name: "nvr-video",
            osKind: "linux", distro: "Ubuntu 24.04",
            cores: 4, ramMiB: 4096, diskGiB: 64,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd", "nginx"],
            ipCfg: { ip: "10.10.0.23", prefix: 24, gateway: "10.10.0.1" },
          },
          {
            vmid: 201, kind: "ct", name: "backup",
            osKind: "linux", distro: "Debian 12",
            cores: 1, ramMiB: 512, diskGiB: 32,
            bridge: "vmbr0", vlan: 1, state: "stopped",
            services: ["sshd"],
            ipCfg: { ip: "10.10.0.24", prefix: 24, gateway: "10.10.0.1" },
          },
        ],
      },
    },
    {
      id: "nas-dc", type: "nas", os: "linux", label: "NAS-DC (бэкапы)",
      position: { x: 1060, y: 540 },
      config: {
        site: "site-dc",
        hostname: "nas-dc",
        interfaces: [{ name: "eth0", ip: "10.10.0.20", prefix: 24, gateway: "10.10.0.1", up: true }],
      },
    },
    {
      id: "ups-1", type: "ups", os: "linux", label: "UPS-1 (Smart-UPS)",
      position: { x: 1430, y: 540 },
      config: {
        site: "site-dc",
        hostname: "ups-1",
        interfaces: [{ name: "eth0", ip: "10.10.0.30", prefix: 24, gateway: "10.10.0.1", up: true }],
      },
    },
    {
      id: "pdu-1", type: "pdu", os: "linux", label: "PDU-1 (стойка A)",
      position: { x: 1560, y: 430 },
      config: { site: "site-dc", hostname: "pdu-1", interfaces: [] },
    },
    {
      id: "pdu-2", type: "pdu", os: "linux", label: "PDU-2 (стойка B)",
      position: { x: 1560, y: 540 },
      config: { site: "site-dc", hostname: "pdu-2", interfaces: [] },
    },
    {
      id: "lt-dc", type: "laptop", os: "linux", label: "LT-DC (админ ДЦ)",
      position: { x: 1200, y: 540 },
      config: {
        site: "site-dc",
        hostname: "lt-dc",
        interfaces: [{ name: "eth0", ip: "10.10.0.40", prefix: 24, gateway: "10.10.0.1", mac: "AA.BB.CC.07.00.40", up: true }],
        dnsServers: ["10.10.0.22"],
      },
    },
    {
      id: "cam-dc", type: "camera", os: "linux", label: "CAM-DC (зал Б)",
      position: { x: 1420, y: 640 },
      config: {
        site: "site-dc",
        hostname: "cam-dc",
        interfaces: [{ name: "eth0", ip: "10.10.0.50", prefix: 24, gateway: "10.10.0.1", mac: "AA.BB.CC.07.00.50", up: true }],
      },
    },

    /* ===== УЗЕЛ АГРЕГАЦИИ И МАГИСТРАЛЬ ===== */
    {
      id: "pop-sw", type: "switch-l3", os: "cisco-ios-15", label: "POP-SW (агрегация)",
      position: { x: 200, y: 580 },
      config: {
        site: "site-pop",
        hostname: "pop-sw",
        vlans: [
          { id: 20, name: "dc-uplink-1" },
          { id: 21, name: "dc-uplink-2" },
          { id: 30, name: "city-agg" },
        ],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 30, up: true, description: "city-north" },
          { name: "Gi0/2", mode: "access", vlan: 30, up: true, description: "city-south" },
          { name: "Gi0/3", mode: "access", vlan: 30, up: true, description: "камера периметра" },
          { name: "Gi0/9", mode: "access", vlan: 20, up: true, description: "от DC-GW1" },
          { name: "Gi0/10", mode: "access", vlan: 21, up: true, description: "от DC-GW2 (резерв)" },
          { name: "Vl20", ip: "10.20.0.2", prefix: 30, up: true },
          { name: "Vl21", ip: "10.20.0.6", prefix: 30, up: true },
          { name: "Vl30", ip: "10.30.0.1", prefix: 24, up: true },
        ],
        ipRouting: true,
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.20.0.1" },
          { dest: "10.40.1.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "10.40.2.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "10.40.3.0", mask: "255.255.255.0", nextHop: "10.30.0.11" },
          { dest: "10.50.1.0", mask: "255.255.255.252", nextHop: "10.30.0.10" },
          { dest: "10.50.2.0", mask: "255.255.255.252", nextHop: "10.30.0.11" },
          { dest: "192.168.11.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "192.168.12.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "192.168.13.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "192.168.21.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "192.168.22.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "192.168.31.0", mask: "255.255.255.0", nextHop: "10.30.0.11" },
          { dest: "192.168.32.0", mask: "255.255.255.0", nextHop: "10.30.0.11" },
          { dest: "172.16.10.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "172.16.20.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "172.16.30.0", mask: "255.255.255.0", nextHop: "10.30.0.10" },
          { dest: "172.16.40.0", mask: "255.255.255.0", nextHop: "10.30.0.11" },
        ],
      },
    },
    {
      id: "cam-pop", type: "camera", os: "linux", label: "CAM-POP (периметр)",
      position: { x: 200, y: 580 },
      config: {
        site: "site-pop",
        hostname: "cam-pop",
        interfaces: [{ name: "eth0", ip: "10.30.0.60", prefix: 24, gateway: "10.30.0.1", mac: "AA.BB.CC.06.00.60", up: true }],
      },
    },
    {
      id: "city-north", type: "router", os: "cisco-ios-15", label: "CITY-NORTH",
      position: { x: 600, y: 580 },
      config: {
        site: "site-city",
        hostname: "city-north",
        interfaces: [
          { name: "Gi0/0", ip: "10.30.0.10", prefix: 24, up: true, description: "агрегация от POP" },
          { name: "Gi0/1", ip: "10.40.1.1", prefix: 24, up: true, description: "ул. Гагарина, 12" },
          { name: "Gi0/2", ip: "10.40.2.1", prefix: 24, up: true, description: "пр. Мира, 3" },
          { name: "Gi0/3", ip: "10.50.1.5", prefix: 30, up: true, description: "БЦ «Гидрострой»" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.30.0.1" },
          { dest: "172.16.10.0", mask: "255.255.255.0", nextHop: "10.50.1.6" },
          { dest: "172.16.20.0", mask: "255.255.255.0", nextHop: "10.50.1.6" },
          { dest: "172.16.30.0", mask: "255.255.255.0", nextHop: "10.50.1.6" },
          { dest: "192.168.11.0", mask: "255.255.255.0", nextHop: "10.40.1.10" },
          { dest: "192.168.12.0", mask: "255.255.255.0", nextHop: "10.40.1.11" },
          { dest: "192.168.13.0", mask: "255.255.255.0", nextHop: "10.40.1.12" },
          { dest: "192.168.21.0", mask: "255.255.255.0", nextHop: "10.40.2.10" },
          { dest: "192.168.22.0", mask: "255.255.255.0", nextHop: "10.40.2.11" },
        ],
      },
    },
    {
      id: "city-south", type: "router", os: "cisco-ios-15", label: "CITY-SOUTH",
      position: { x: 820, y: 580 },
      config: {
        site: "site-city",
        hostname: "city-south",
        interfaces: [
          { name: "Gi0/0", ip: "10.30.0.11", prefix: 24, up: true, description: "агрегация от POP" },
          { name: "Gi0/1", ip: "10.40.3.1", prefix: 24, up: true, description: "ул. Ленина, 8" },
          { name: "Gi0/2", ip: "10.50.2.5", prefix: 30, up: true, description: "офис «Медиа-Сервис»" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.30.0.1" },
          { dest: "192.168.31.0", mask: "255.255.255.0", nextHop: "10.40.3.10" },
          { dest: "192.168.32.0", mask: "255.255.255.0", nextHop: "10.40.3.11" },
          { dest: "172.16.40.0", mask: "255.255.255.0", nextHop: "10.50.2.6" },
        ],
      },
    },

    /* ===== ОФИС 1: БЦ «ГИДРОСТРОЙ» ===== */
    {
      id: "o1-r", type: "router", os: "cisco-ios-15", label: "O1-R (шлюз БЦ)",
      position: { x: 130, y: 990 },
      config: {
        site: "site-office1",
        hostname: "o1-r",
        interfaces: [
          { name: "Gi0/0", ip: "10.50.1.6", prefix: 30, up: true, description: "WAN: город" },
          { name: "Gi0/1", ip: "10.50.10.1", prefix: 30, up: true, description: "к L3-коммутатору" },
          { name: "Gi0/2", ip: "172.16.20.1", prefix: 24, up: true, description: "Wi-Fi VLAN + DHCP" },
        ],
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.50.1.5" },
          { dest: "172.16.10.0", mask: "255.255.255.0", nextHop: "10.50.10.2" },
          { dest: "172.16.30.0", mask: "255.255.255.0", nextHop: "10.50.10.2" },
        ],
        dhcpPools: [{
          id: "o1-wifi", network: "172.16.20.0", mask: "255.255.255.0",
          defaultRouter: "172.16.20.1", dnsServer: "172.16.10.5",
          start: "172.16.20.50", end: "172.16.20.80", leaseMin: 120,
        }],
      },
    },
    {
      id: "o1-sw", type: "switch-l3", os: "cisco-ios-15", label: "O1-SW (L3-ядро)",
      position: { x: 270, y: 990 },
      config: {
        site: "site-office1",
        hostname: "o1-sw",
        vlans: [
          { id: 10, name: "admin" },
          { id: 30, name: "print-nas" },
          { id: 99, name: "wan" },
        ],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 99, up: true, description: "O1-R" },
          { name: "Gi0/2", mode: "access", vlan: 10, up: true, description: "SRV-O1 (Win Server)" },
          { name: "Gi0/3", mode: "access", vlan: 10, up: true, description: "PC-1" },
          { name: "Gi0/4", mode: "access", vlan: 10, up: true, description: "PC-2" },
          { name: "Gi0/5", mode: "access", vlan: 10, up: true, description: "PC-3" },
          { name: "Gi0/6", mode: "access", vlan: 30, up: true, description: "принтер" },
          { name: "Gi0/7", mode: "access", vlan: 30, up: true, description: "NAS" },
          { name: "Gi0/8", mode: "access", vlan: 10, up: true, description: "PC-4 (юристы)" },
          { name: "Vl99", ip: "10.50.10.2", prefix: 30, up: true },
          { name: "Vl10", ip: "172.16.10.1", prefix: 24, up: true },
          { name: "Vl30", ip: "172.16.30.1", prefix: 24, up: true },
        ],
        ipRouting: true,
        routes: [
          { dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.50.10.1" },
          { dest: "172.16.20.0", mask: "255.255.255.0", nextHop: "10.50.10.1" },
        ],
      },
    },
    {
      id: "o1-srv", type: "server", os: "windows", label: "SRV-O1 (Win Server 2022)",
      position: { x: 380, y: 920 },
      config: {
        site: "site-office1",
        hostname: "srv-o1",
        interfaces: [{ name: "eno1", ip: "172.16.10.5", prefix: 24, gateway: "172.16.10.1", up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows Server 2022" },
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "pc-o1-1", type: "pc", os: "windows", label: "PC-O1-1 (бухгалтерия)",
      position: { x: 130, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "pc-o1-1",
        interfaces: [{ name: "eth0", ip: "172.16.10.11", prefix: 24, gateway: "172.16.10.1", up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "pc-o1-2", type: "pc", os: "windows", label: "PC-O1-2 (проектный)",
      position: { x: 230, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "pc-o1-2",
        interfaces: [{ name: "eth0", ip: "172.16.10.12", prefix: 24, gateway: "172.16.10.1", up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "pc-o1-3", type: "pc", os: "linux", label: "PC-O1-3 (разработка)",
      position: { x: 330, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "pc-o1-3",
        interfaces: [{ name: "eth0", ip: "172.16.10.13", prefix: 24, gateway: "172.16.10.1", up: true }],
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "pc-o1-4", type: "pc", os: "windows", label: "PC-O1-4 (юристы)",
      position: { x: 430, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "pc-o1-4",
        interfaces: [{ name: "eth0", ip: "172.16.10.14", prefix: 24, gateway: "172.16.10.1", up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "ap-o1", type: "ap", os: "cisco-ios-15", label: "AP-O1 (Wi-Fi БЦ)",
      position: { x: 440, y: 990 },
      config: {
        site: "site-office1",
        hostname: "ap-o1",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "Gidrostroy-WiFi", wpa2: "office2024", channel: 6, clients: [] },
      },
    },
    {
      id: "lt-o1-1", type: "laptop", os: "windows", label: "LT-O1-1 (Win 11)",
      position: { x: 440, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "lt-o1-1",
        interfaces: [{ name: "eth0", up: false }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "lt-o1-2", type: "laptop", os: "linux", label: "LT-O1-2 (Ubuntu)",
      position: { x: 530, y: 1100 },
      config: {
        site: "site-office1",
        hostname: "lt-o1-2",
        interfaces: [{ name: "eth0", up: false }],
        dnsServers: ["172.16.10.5"],
      },
    },
    {
      id: "prn-o1", type: "printer", os: "linux", label: "PRN-O1 (МФУ)",
      position: { x: 130, y: 1200 },
      config: {
        site: "site-office1",
        hostname: "prn-o1",
        interfaces: [{ name: "eth0", ip: "172.16.30.20", prefix: 24, gateway: "172.16.30.1", up: true }],
      },
    },
    {
      id: "nas-o1", type: "nas", os: "linux", label: "NAS-O1 (общие диски)",
      position: { x: 240, y: 1200 },
      config: {
        site: "site-office1",
        hostname: "nas-o1",
        interfaces: [{ name: "eth0", ip: "172.16.30.30", prefix: 24, gateway: "172.16.30.1", up: true }],
      },
    },

    /* ===== ОФИС 2: «МЕДИА-СЕРВИС» ===== */
    {
      id: "o2-r", type: "router", os: "cisco-ios-15", label: "O2-R (шлюз + DHCP)",
      position: { x: 640, y: 990 },
      config: {
        site: "site-office2",
        hostname: "o2-r",
        interfaces: [
          { name: "Gi0/0", ip: "10.50.2.6", prefix: 30, up: true, description: "WAN: город" },
          { name: "Gi0/1", ip: "172.16.40.1", prefix: 24, up: true, description: "LAN офиса" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.50.2.5" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "172.16.40.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "o2-lan", network: "172.16.40.0", mask: "255.255.255.0",
          defaultRouter: "172.16.40.1", dnsServer: "10.10.0.22",
          start: "172.16.40.10", end: "172.16.40.60", leaseMin: 120,
        }],
      },
    },
    {
      id: "o2-sw", type: "switch-l2", os: "cisco-ios-15", label: "O2-SW",
      position: { x: 780, y: 990 },
      config: {
        site: "site-office2",
        hostname: "o2-sw",
        vlans: [{ id: 1, name: "office" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "O2-R" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC-1" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "PC-2" },
          { name: "Gi0/4", mode: "access", vlan: 1, up: true, description: "принтер" },
          { name: "Gi0/5", mode: "access", vlan: 1, up: true, description: "камера" },
          { name: "Gi0/6", mode: "access", vlan: 1, up: true, description: "AP" },
          { name: "Gi0/7", mode: "access", vlan: 1, up: true, description: "NAS проектов" },
        ],
      },
    },
    {
      id: "pc-o2-1", type: "pc", os: "windows", label: "PC-O2-1 (монтаж)",
      position: { x: 640, y: 1100 },
      config: {
        site: "site-office2",
        hostname: "pc-o2-1",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "pc-o2-2", type: "pc", os: "linux", label: "PC-O2-2 (титры)",
      position: { x: 740, y: 1100 },
      config: {
        site: "site-office2",
        hostname: "pc-o2-2",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
      },
    },
    {
      id: "prn-o2", type: "printer", os: "linux", label: "PRN-O2",
      position: { x: 840, y: 1100 },
      config: {
        site: "site-office2",
        hostname: "prn-o2",
        interfaces: [{ name: "eth0", ip: "172.16.40.20", prefix: 24, gateway: "172.16.40.1", up: true }],
      },
    },
    {
      id: "cam-o2", type: "camera", os: "linux", label: "CAM-O2 (вход)",
      position: { x: 920, y: 990 },
      config: {
        site: "site-office2",
        hostname: "cam-o2",
        interfaces: [{ name: "eth0", ip: "172.16.40.30", prefix: 24, gateway: "172.16.40.1", up: true }],
      },
    },
    {
      id: "nas-o2", type: "nas", os: "linux", label: "NAS-O2 (проекты)",
      position: { x: 960, y: 990 },
      config: {
        site: "site-office2",
        hostname: "nas-o2",
        interfaces: [{ name: "eth0", ip: "172.16.40.40", prefix: 24, gateway: "172.16.40.1", up: true }],
        dnsServers: ["10.10.0.22"],
      },
    },
    {
      id: "ap-o2", type: "ap", os: "cisco-ios-15", label: "AP-O2 (Wi-Fi)",
      position: { x: 920, y: 1100 },
      config: {
        site: "site-office2",
        hostname: "ap-o2",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "MediaNet", wpa2: "media2024", channel: 11, clients: [] },
      },
    },
    {
      id: "lt-o2-1", type: "laptop", os: "windows", label: "LT-O2-1 (Win 11)",
      position: { x: 920, y: 1200 },
      config: {
        site: "site-office2",
        hostname: "lt-o2-1",
        interfaces: [{ name: "eth0", up: false }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "lt-o2-2", type: "laptop", os: "linux", label: "LT-O2-2 (Ubuntu, Wi-Fi)",
      position: { x: 1020, y: 1200 },
      config: {
        site: "site-office2",
        hostname: "lt-o2-2",
        interfaces: [{ name: "eth0", up: false }],
        dnsServers: ["10.10.0.22"],
      },
    },

    /* ===== ДОМ 1: ул. ГАГАРИНА, 12 ===== */
    {
      id: "h1-sw", type: "switch-l2", os: "cisco-ios-15", label: "H1-SW (ШКАС)",
      position: { x: 1150, y: 990 },
      config: {
        site: "site-house1",
        hostname: "h1-sw",
        vlans: [{ id: 1, name: "subscribers" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "аплинк города" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "кв. 24" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "кв. 51" },
          { name: "Gi0/4", mode: "access", vlan: 1, up: true, description: "кв. 88" },
        ],
      },
    },
    {
      id: "r-12a", type: "router", os: "cisco-ios-15", label: "R-12A (кв. 24)",
      position: { x: 1080, y: 1250 },
      config: {
        site: "site-flat12a",
        hostname: "r-12a",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.1.10", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.11.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.1.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.11.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat11", network: "192.168.11.0", mask: "255.255.255.0",
          defaultRouter: "192.168.11.1", dnsServer: "10.10.0.22",
          start: "192.168.11.10", end: "192.168.11.50", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-12a", type: "switch-l2", os: "cisco-ios-15", label: "SW-12A",
      position: { x: 1200, y: 1250 },
      config: {
        site: "site-flat12a",
        hostname: "sw-12a",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-12A" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "AP" },
        ],
      },
    },
    {
      id: "pc-12a", type: "pc", os: "windows", label: "PC-12A (Win 11)",
      position: { x: 1080, y: 1350 },
      config: {
        site: "site-flat12a",
        hostname: "pc-12a",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "ap-12a", type: "ap", os: "cisco-ios-15", label: "AP-12A",
      position: { x: 1290, y: 1250 },
      config: {
        site: "site-flat12a",
        hostname: "ap-12a",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "Dom-12", wpa2: "dom12345", channel: 1, clients: [] },
      },
    },
    {
      id: "lt-12a", type: "laptop", os: "windows", label: "LT-12A (Win 11)",
      position: { x: 1290, y: 1350 },
      config: {
        site: "site-flat12a",
        hostname: "lt-12a",
        interfaces: [{ name: "eth0", up: false }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "r-12b", type: "mikrotik", os: "none", label: "R-12B (MikroTik, кв. 51)",
      position: { x: 1400, y: 1250 },
      config: {
        site: "site-flat12b",
        hostname: "r-12b",
        interfaces: [
          { name: "ether1", ip: "10.40.1.11", prefix: 24, up: true },
          { name: "ether2", ip: "192.168.88.1", prefix: 24, up: true, description: "LAN-мост квартирной сети" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.1.1" }],
      },
    },
    {
      id: "pc-12b", type: "pc", os: "linux", label: "PC-12B (Debian)",
      position: { x: 1400, y: 1350 },
      config: {
        site: "site-flat12b",
        hostname: "pc-12b",
        interfaces: [{ name: "eth0", ip: "192.168.88.10", prefix: 24, gateway: "192.168.88.1", up: true }],
        dnsServers: ["10.10.0.22"],
      },
    },
    {
      id: "cam-12b", type: "camera", os: "linux", label: "CAM-12B (двор)",
      position: { x: 1500, y: 1250 },
      config: {
        site: "site-flat12b",
        hostname: "cam-12b",
        interfaces: [{ name: "eth0", ip: "192.168.88.20", prefix: 24, gateway: "192.168.88.1", up: true }],
      },
    },
    /* кв. 88 — Новиковы (третья квартира дома 1) */
    {
      id: "r-12c", type: "router", os: "cisco-ios-15", label: "R-12C (кв. 88)",
      position: { x: 1540, y: 1250 },
      config: {
        site: "site-flat12c",
        hostname: "r-12c",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.1.12", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.13.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.1.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.13.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat12c", network: "192.168.13.0", mask: "255.255.255.0",
          defaultRouter: "192.168.13.1", dnsServer: "10.10.0.22",
          start: "192.168.13.10", end: "192.168.13.40", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-12c", type: "switch-l2", os: "cisco-ios-15", label: "SW-12C",
      position: { x: 1640, y: 1250 },
      config: {
        site: "site-flat12c",
        hostname: "sw-12c",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-12C" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "телефон" },
        ],
      },
    },
    {
      id: "pc-12c", type: "pc", os: "windows", label: "PC-12C (Win 11)",
      position: { x: 1540, y: 1350 },
      config: {
        site: "site-flat12c",
        hostname: "pc-12c",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "ph-12c", type: "phone", os: "android", label: "PH-12C (Android)",
      position: { x: 1640, y: 1350 },
      config: {
        site: "site-flat12c",
        hostname: "ph-12c",
        interfaces: [{ name: "usb0", dhcp: true, up: true }],
        os: { kind: "android", state: "ready", distro: "Android 15" },
      },
    },

    /* ===== ДОМ 2: пр. МИРА, 3 ===== */
    {
      id: "h2-sw", type: "switch-l2", os: "cisco-ios-15", label: "H2-SW (ШКАС)",
      position: { x: 1460, y: 990 },
      config: {
        site: "site-house2",
        hostname: "h2-sw",
        vlans: [{ id: 1, name: "subscribers" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "аплинк города" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "кв. 7" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "кв. 13" },
        ],
      },
    },
    {
      id: "r-21", type: "router", os: "cisco-ios-15", label: "R-21 (кв. 7)",
      position: { x: 1360, y: 1230 },
      config: {
        site: "site-flat21",
        hostname: "r-21",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.2.10", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.21.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.2.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.21.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat21", network: "192.168.21.0", mask: "255.255.255.0",
          defaultRouter: "192.168.21.1", dnsServer: "10.10.0.22",
          start: "192.168.21.10", end: "192.168.21.60", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-21", type: "switch-l2", os: "cisco-ios-15", label: "SW-21",
      position: { x: 1470, y: 1230 },
      config: {
        site: "site-flat21",
        hostname: "sw-21",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-21" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "телефон" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "AP" },
        ],
      },
    },
    {
      id: "ph-21", type: "phone", os: "android", label: "PH-21 (Android)",
      position: { x: 1360, y: 1330 },
      config: {
        site: "site-flat21",
        hostname: "ph-21",
        interfaces: [{ name: "usb0", dhcp: true, up: true }],
        os: { kind: "android", state: "ready", distro: "Android 15" },
      },
    },
    {
      id: "ap-21", type: "ap", os: "cisco-ios-15", label: "AP-21",
      position: { x: 1560, y: 1230 },
      config: {
        site: "site-flat21",
        hostname: "ap-21",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "Mira-3", wpa2: "mira12345", channel: 6, clients: [] },
      },
    },
    {
      id: "lt-21", type: "laptop", os: "windows", label: "LT-21 (Win 11)",
      position: { x: 1560, y: 1330 },
      config: {
        site: "site-flat21",
        hostname: "lt-21",
        interfaces: [{ name: "eth0", up: false }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "r-22", type: "router", os: "cisco-ios-15", label: "R-22 (кв. 13)",
      position: { x: 1660, y: 990 },
      config: {
        site: "site-flat22",
        hostname: "r-22",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.2.11", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.22.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.2.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.22.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat22", network: "192.168.22.0", mask: "255.255.255.0",
          defaultRouter: "192.168.22.1", dnsServer: "10.10.0.22",
          start: "192.168.22.10", end: "192.168.22.50", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-22", type: "switch-l2", os: "cisco-ios-15", label: "SW-22",
      position: { x: 1760, y: 990 },
      config: {
        site: "site-flat22",
        hostname: "sw-22",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-22" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "AP" },
        ],
      },
    },
    {
      id: "pc-22", type: "pc", os: "windows", label: "PC-22 (Win 11)",
      position: { x: 1660, y: 1100 },
      config: {
        site: "site-flat22",
        hostname: "pc-22",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "ap-22", type: "ap", os: "cisco-ios-15", label: "AP-22 (Wi-Fi)",
      position: { x: 1760, y: 1100 },
      config: {
        site: "site-flat22",
        hostname: "ap-22",
        vlans: [{ id: 1, name: "default" }],
        interfaces: [],
        wlan: { ssid: "Volkov-Net", wpa2: "volkov2024", channel: 11, clients: [] },
      },
    },
    {
      id: "lt-22", type: "laptop", os: "windows", label: "LT-22 (Win 11, Wi-Fi)",
      position: { x: 1760, y: 1200 },
      config: {
        site: "site-flat22",
        hostname: "lt-22",
        interfaces: [{ name: "eth0", up: false }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },

    /* ===== ДОМ 3: ул. ЛЕНИНА, 8 ===== */
    {
      id: "h3-sw", type: "switch-l2", os: "cisco-ios-15", label: "H3-SW (ШКАС)",
      position: { x: 1150, y: 1400 },
      config: {
        site: "site-house3",
        hostname: "h3-sw",
        vlans: [{ id: 1, name: "subscribers" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "аплинк города" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "кв. 2" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "кв. 9" },
        ],
      },
    },
    {
      id: "r-31", type: "router", os: "cisco-ios-15", label: "R-31 (кв. 2)",
      position: { x: 1080, y: 1620 },
      config: {
        site: "site-flat31",
        hostname: "r-31",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.3.10", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.31.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.3.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.31.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat31", network: "192.168.31.0", mask: "255.255.255.0",
          defaultRouter: "192.168.31.1", dnsServer: "10.10.0.22",
          start: "192.168.31.10", end: "192.168.31.50", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-31", type: "switch-l2", os: "cisco-ios-15", label: "SW-31",
      position: { x: 1200, y: 1620 },
      config: {
        site: "site-flat31",
        hostname: "sw-31",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-31" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "Raspberry Pi" },
        ],
      },
    },
    {
      id: "pc-31", type: "pc", os: "windows", label: "PC-31 (Win 11)",
      position: { x: 1080, y: 1720 },
      config: {
        site: "site-flat31",
        hostname: "pc-31",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "pi-31", type: "pi", os: "linux", label: "PI-31 (умный дом)",
      position: { x: 1300, y: 1620 },
      config: {
        site: "site-flat31",
        hostname: "pi-31",
        interfaces: [{ name: "eth0", ip: "192.168.31.20", prefix: 24, gateway: "192.168.31.1", up: true }],
        dnsServers: ["10.10.0.22"],
        services: {
          sshd: { running: true },
          nginx: { running: true, index: "<!doctype html>\n<html>\n  <head><title>Умный дом — кв. 2</title></head>\n  <body>\n    <h1>Домашняя автоматизация Raspberry Pi</h1>\n    <p>Датчики, реле и камера подъезда. Страница домашнего сервера (Raspberry Pi 5, Debian 12).</p>\n  </body>\n</html>" },
          named: { running: false, records: {} },
          dhcpd: { running: false, interface: "eth0", start: "", end: "", prefix: 24, gateway: "" },
        },
      },
    },
    {
      id: "cam-31", type: "camera", os: "linux", label: "CAM-31 (двор)",
      position: { x: 1300, y: 1740 },
      config: {
        site: "site-flat31",
        hostname: "cam-31",
        interfaces: [{ name: "eth0", ip: "192.168.31.30", prefix: 24, gateway: "192.168.31.1", up: true }],
      },
    },
    {
      id: "r-32", type: "router", os: "cisco-ios-15", label: "R-32 (кв. 9)",
      position: { x: 1400, y: 1620 },
      config: {
        site: "site-flat32",
        hostname: "r-32",
        interfaces: [
          { name: "Gi0/0", ip: "10.40.3.11", prefix: 24, up: true, nat: "outside" },
          { name: "Gi0/1", ip: "192.168.32.1", prefix: 24, up: true, nat: "inside" },
        ],
        routes: [{ dest: "0.0.0.0", mask: "0.0.0.0", nextHop: "10.40.3.1" }],
        acls: {
          "1": [{ action: "permit", proto: "ip", src: "192.168.32.0", srcWc: "0.0.0.255", dst: "0.0.0.0", dstWc: "255.255.255.255" }],
        },
        natOverload: { acl: 1, outsideIf: "Gi0/0", insideIf: "Gi0/1" },
        dhcpPools: [{
          id: "flat32", network: "192.168.32.0", mask: "255.255.255.0",
          defaultRouter: "192.168.32.1", dnsServer: "10.10.0.22",
          start: "192.168.32.10", end: "192.168.32.50", leaseMin: 120,
        }],
      },
    },
    {
      id: "sw-32", type: "switch-l2", os: "cisco-ios-15", label: "SW-32",
      position: { x: 1400, y: 1620 },
      config: {
        site: "site-flat32",
        hostname: "sw-32",
        vlans: [{ id: 1, name: "lan" }],
        interfaces: [
          { name: "Gi0/1", mode: "access", vlan: 1, up: true, description: "R-32" },
          { name: "Gi0/2", mode: "access", vlan: 1, up: true, description: "PC" },
          { name: "Gi0/3", mode: "access", vlan: 1, up: true, description: "камера" },
        ],
      },
    },
    {
      id: "pc-32", type: "pc", os: "windows", label: "PC-32 (Win 11)",
      position: { x: 1400, y: 1720 },
      config: {
        site: "site-flat32",
        hostname: "pc-32",
        interfaces: [{ name: "eth0", dhcp: true, up: true }],
        os: { kind: "windows", state: "ready", distro: "Windows 11" },
      },
    },
    {
      id: "cam-32", type: "camera", os: "linux", label: "CAM-32 (подъезд)",
      position: { x: 1500, y: 1720 },
      config: {
        site: "site-flat32",
        hostname: "cam-32",
        interfaces: [{ name: "eth0", ip: "192.168.32.20", prefix: 24, gateway: "192.168.32.1", up: true }],
      },
    },
  ],
  links: [
    /* провайдеры → бордеры ДЦ */
    { id: "lc0", from: "isp-neon:Gi0/0", to: "dc-gw1:Gi0/0", type: "fiber", cable: "smf-lc", length: 38 },
    { id: "lc1", from: "isp-orbita:Gi0/0", to: "dc-gw2:Gi0/0", type: "fiber", cable: "smf-lc", length: 41 },
    /* ДЦ: edge → файрвол → серверный сегмент */
    { id: "lc2", from: "dc-gw1:Gi0/1", to: "dc-sw-edge:Gi0/1", type: "copper", cable: "utp-cat6a", length: 2 },
    { id: "lc3", from: "dc-gw2:Gi0/1", to: "dc-sw-edge:Gi0/2", type: "copper", cable: "utp-cat6a", length: 2 },
    { id: "lc4", from: "dc-sw-edge:Gi0/3", to: "dc-fw:Gi0/0", type: "copper", cable: "utp-cat6a", length: 3 },
    { id: "lc5", from: "dc-fw:Gi0/1", to: "dc-sw-srv:Gi0/1", type: "copper", cable: "utp-cat6a", length: 4 },
    { id: "lc6", from: "dc-sw-srv:Gi0/2", to: "pve-1:eno1", type: "copper", cable: "utp-cat6a", length: 2 },
    { id: "lc7", from: "dc-sw-srv:Gi0/3", to: "pve-2:eno1", type: "copper", cable: "utp-cat6a", length: 3 },
    { id: "lc8", from: "dc-sw-srv:Gi0/4", to: "nas-dc:eth0", type: "copper", cable: "utp-cat6a", length: 3 },
    { id: "lc9", from: "dc-sw-srv:Gi0/5", to: "ups-1:eth0", type: "copper", cable: "utp-cat6a", length: 4 },
    /* питание ДЦ: ИБП → PDU → оборудование */
    { id: "lpw0", from: "ups-1:out1", to: "pdu-1:in0", type: "copper", cable: "power", length: 2 },
    { id: "lpw1", from: "ups-1:out2", to: "pdu-2:in0", type: "copper", cable: "power", length: 2 },
    { id: "lpw2", from: "pdu-1:out1", to: "pve-1:PS1", type: "copper", cable: "power", length: 1 },
    { id: "lpw3", from: "pdu-1:out2", to: "pve-2:PS1", type: "copper", cable: "power", length: 1 },
    { id: "lpw4", from: "pdu-1:out3", to: "nas-dc:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lpw5", from: "pdu-2:out1", to: "dc-gw1:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lpw6", from: "pdu-2:out2", to: "dc-gw2:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lpw7", from: "pdu-2:out3", to: "dc-fw:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lpw8", from: "pdu-2:out4", to: "dc-sw-edge:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lpw9", from: "pdu-2:out5", to: "dc-sw-srv:PS1", type: "copper", cable: "power", length: 2 },
    { id: "lc52", from: "dc-sw-srv:Gi0/6", to: "lt-dc:eth0", type: "copper", cable: "utp-cat6a", length: 3 },
    { id: "lc53", from: "dc-sw-srv:Gi0/7", to: "cam-dc:eth0", type: "copper", cable: "utp-cat6a", length: 4 },
    /* бордеры → узел агрегации (два пути) */
    { id: "lc10", from: "dc-gw1:Gi0/2", to: "pop-sw:Gi0/9", type: "fiber", cable: "smf-lc", length: 47 },
    { id: "lc11", from: "dc-gw2:Gi0/2", to: "pop-sw:Gi0/10", type: "fiber", cable: "smf-lc", length: 49 },
    /* узел → магистраль города */
    { id: "lc12", from: "pop-sw:Gi0/1", to: "city-north:Gi0/0", type: "fiber", cable: "smf-lc", length: 52 },
    { id: "lc13", from: "pop-sw:Gi0/2", to: "city-south:Gi0/0", type: "fiber", cable: "smf-lc", length: 56 },
    { id: "lc54", from: "pop-sw:Gi0/3", to: "cam-pop:eth0", type: "copper", cable: "utp-cat6", length: 12 },
    /* магистраль → офис 1 (БЦ «Гидрострой») */
    { id: "lc14", from: "city-north:Gi0/3", to: "o1-r:Gi0/0", type: "fiber", cable: "smf-lc", length: 34 },
    { id: "lc15", from: "o1-r:Gi0/1", to: "o1-sw:Gi0/1", type: "copper", cable: "utp-cat6a", length: 6 },
    { id: "lc16", from: "o1-r:Gi0/2", to: "ap-o1:Gi0/1", type: "copper", cable: "utp-cat6", length: 12 },
    { id: "lc17", from: "o1-sw:Gi0/2", to: "o1-srv:eno1", type: "copper", cable: "utp-cat6", length: 5 },
    { id: "lc18", from: "o1-sw:Gi0/3", to: "pc-o1-1:eth0", type: "copper", cable: "utp-cat5e", length: 8 },
    { id: "lc19", from: "o1-sw:Gi0/4", to: "pc-o1-2:eth0", type: "copper", cable: "utp-cat5e", length: 9 },
    { id: "lc20", from: "o1-sw:Gi0/5", to: "pc-o1-3:eth0", type: "copper", cable: "utp-cat5e", length: 10 },
    { id: "lc55", from: "o1-sw:Gi0/8", to: "pc-o1-4:eth0", type: "copper", cable: "utp-cat5e", length: 10 },
    { id: "lc21", from: "o1-sw:Gi0/6", to: "prn-o1:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    { id: "lc22", from: "o1-sw:Gi0/7", to: "nas-o1:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    /* магистраль → офис 2 («Медиа-Сервис») */
    { id: "lc23", from: "city-south:Gi0/2", to: "o2-r:Gi0/0", type: "fiber", cable: "smf-lc", length: 29 },
    { id: "lc24", from: "o2-r:Gi0/1", to: "o2-sw:Gi0/1", type: "copper", cable: "utp-cat6", length: 5 },
    { id: "lc25", from: "o2-sw:Gi0/2", to: "pc-o2-1:eth0", type: "copper", cable: "utp-cat5e", length: 6 },
    { id: "lc26", from: "o2-sw:Gi0/3", to: "pc-o2-2:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    { id: "lc27", from: "o2-sw:Gi0/4", to: "prn-o2:eth0", type: "copper", cable: "utp-cat5e", length: 6 },
    { id: "lc28", from: "o2-sw:Gi0/5", to: "cam-o2:eth0", type: "copper", cable: "utp-cat5e", length: 11 },
    { id: "lc29", from: "o2-sw:Gi0/6", to: "ap-o2:Gi0/1", type: "copper", cable: "utp-cat5e", length: 8 },
    { id: "lc56", from: "o2-sw:Gi0/7", to: "nas-o2:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    /* магистраль → дом 1 */
    { id: "lc30", from: "city-north:Gi0/1", to: "h1-sw:Gi0/1", type: "fiber", cable: "smf-lc", length: 44 },
    { id: "lc31", from: "h1-sw:Gi0/2", to: "r-12a:Gi0/0", type: "copper", cable: "utp-cat6", length: 33 },
    { id: "lc32", from: "h1-sw:Gi0/3", to: "r-12b:ether1", type: "copper", cable: "utp-cat6", length: 38 },
    { id: "lc57", from: "h1-sw:Gi0/4", to: "r-12c:Gi0/0", type: "copper", cable: "utp-cat6", length: 36 },
    { id: "lc33", from: "r-12a:Gi0/1", to: "sw-12a:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc34", from: "sw-12a:Gi0/2", to: "pc-12a:eth0", type: "copper", cable: "utp-cat5e", length: 9 },
    { id: "lc35", from: "sw-12a:Gi0/3", to: "ap-12a:Gi0/1", type: "copper", cable: "utp-cat5e", length: 6 },
    { id: "lc36", from: "r-12b:ether2", to: "pc-12b:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    { id: "lc37", from: "r-12b:ether3", to: "cam-12b:eth0", type: "copper", cable: "utp-cat5e", length: 12 },
    { id: "lc58", from: "r-12c:Gi0/1", to: "sw-12c:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc59", from: "sw-12c:Gi0/2", to: "pc-12c:eth0", type: "copper", cable: "utp-cat5e", length: 6 },
    { id: "lc65", from: "sw-12c:Gi0/3", to: "ph-12c:usb0", type: "copper", cable: "usb-eth-c", length: 2 },
    /* магистраль → дом 2 */
    { id: "lc38", from: "city-north:Gi0/2", to: "h2-sw:Gi0/1", type: "fiber", cable: "smf-lc", length: 39 },
    { id: "lc39", from: "h2-sw:Gi0/2", to: "r-21:Gi0/0", type: "copper", cable: "utp-cat6", length: 29 },
    { id: "lc40", from: "h2-sw:Gi0/3", to: "r-22:Gi0/0", type: "copper", cable: "utp-cat6", length: 31 },
    { id: "lc41", from: "r-21:Gi0/1", to: "sw-21:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc42", from: "sw-21:Gi0/2", to: "ph-21:usb0", type: "copper", cable: "usb-eth-c", length: 1 },
    { id: "lc43", from: "sw-21:Gi0/3", to: "ap-21:Gi0/1", type: "copper", cable: "utp-cat5e", length: 5 },
    { id: "lc50", from: "r-22:Gi0/1", to: "sw-22:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc66", from: "sw-22:Gi0/2", to: "pc-22:eth0", type: "copper", cable: "utp-cat5e", length: 6 },
    { id: "lc60", from: "sw-22:Gi0/3", to: "ap-22:Gi0/1", type: "copper", cable: "utp-cat5e", length: 5 },
    /* магистраль → дом 3 */
    { id: "lc44", from: "city-south:Gi0/1", to: "h3-sw:Gi0/1", type: "fiber", cable: "smf-lc", length: 61 },
    { id: "lc45", from: "h3-sw:Gi0/2", to: "r-31:Gi0/0", type: "copper", cable: "utp-cat6", length: 27 },
    { id: "lc46", from: "h3-sw:Gi0/3", to: "r-32:Gi0/0", type: "copper", cable: "utp-cat6", length: 30 },
    { id: "lc47", from: "r-31:Gi0/1", to: "sw-31:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc48", from: "sw-31:Gi0/2", to: "pc-31:eth0", type: "copper", cable: "utp-cat5e", length: 8 },
    { id: "lc49", from: "sw-31:Gi0/3", to: "pi-31:eth0", type: "copper", cable: "utp-cat5e", length: 5 },
    { id: "lc61", from: "sw-31:Gi0/4", to: "cam-31:eth0", type: "copper", cable: "utp-cat5e", length: 9 },
    { id: "lc62", from: "r-32:Gi0/1", to: "sw-32:Gi0/1", type: "copper", cable: "utp-cat5e", length: 4 },
    { id: "lc63", from: "sw-32:Gi0/2", to: "pc-32:eth0", type: "copper", cable: "utp-cat5e", length: 7 },
    { id: "lc64", from: "sw-32:Gi0/3", to: "cam-32:eth0", type: "copper", cable: "utp-cat5e", length: 8 },
  ],
  missions: [
    {
      id: "c1",
      title: "Шаг 1. Запустите городской дата-центр",
      description:
        "В ДЦ два гипервизора: PVE-1 (ВМ 100 web-city — городской портал, CT 101 dns-city — городской DNS) и PVE-2 (ВМ 200 nvr-video — видеонаблюдение, CT 201 backup). Запустите гостей: панель Proxmox (двойной клик по PVE) или терминал: qm start 100 && pct start 101, затем qm start 200 && pct start 201 на PVE-2. Питание стоек уже заведено через ИБП и PDU.",
      difficulty: "intermediate",
      checks: [
        { type: "vm-running", node: "pve-1", vmid: 100, desc: "ВМ 100 (web-city) запущена" },
        { type: "vm-running", node: "pve-1", vmid: 101, desc: "CT 101 (dns-city) запущен" },
        { type: "vm-running", node: "pve-2", vmid: 200, desc: "ВМ 200 (nvr-video) запущена" },
      ],
      hints: [
        "Двойной клик по PVE-1 → вкладка «Proxmox» → «Запуск».",
        "Терминал PVE-1: qm start 100 && pct start 101.",
        "Терминал PVE-2: qm start 200 && pct start 201.",
        "qm list покажет статусы и лимиты ОЗУ узла.",
      ],
      solution: "qm start 100 && pct start 101 (pve-1); qm start 200 && pct start 201 (pve-2)",
    },
    {
      id: "c2",
      title: "Шаг 2. Квартира → городской портал",
      description:
        "С ПК абонента из кв. 24 (pc-12a, Windows 11) откройте городской портал: ping и HTTP до 10.10.0.21. Путь пакета: домашний NAT r-12a → ШКАС → CITY-NORTH → POP-SW → DC-GW1 → DC-FW → серверный сегмент → PVE-1 → ВМ web-city. Затем проверьте городской DNS с pc-22 (кв. 13): имя gorod.verhnegorsk.ru должно резолвиться через 10.10.0.22.",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "pc-12a", to: "10.10.0.21", desc: "ping pc-12a → городской портал (10.10.0.21) через весь город" },
        { type: "http-ok", from: "pc-12a", host: "10.10.0.21", desc: "HTTP-страница портала открывается с pc-12a" },
        { type: "dns-resolves", node: "pc-22", name: "gorod.verhnegorsk.ru", expect: "10.10.0.21", desc: "Городской DNS отвечает: gorod.verhnegorsk.ru = 10.10.0.21" },
      ],
      hints: [
        "Терминал pc-12a (Windows): ping 10.10.0.21, затем curl http://10.10.0.21 или браузер (правый клик → Веб-интерфейс).",
        "nslookup gorod.verhnegorsk.ru 10.10.0.22 — с pc-22.",
        "Путь пакета можно подсмотреть в режиме «М» (маршруты): введите 10.10.0.21.",
        "Если DNS молчит — не запущен CT 101 на PVE-1 (шаг 1).",
      ],
      solution: "ping 10.10.0.21 и curl http://10.10.0.21 (pc-12a); nslookup gorod.verhnegorsk.ru 10.10.0.22 (pc-22)",
    },
    {
      id: "c3",
      title: "Шаг 3. Интернет: квартира → провайдер",
      description:
        "Ноутбук lt-21 (кв. 7, пр. Мира 3) подключите к домашнему Wi-Fi «Mira-3» (пароль mira12345) и выйдите в интернет: ping 8.8.8.8. Пакет пройдёт двойной NAT (r-21 → город → транзит НЕОН-BB) — traceroute 8.8.8.8 покажет все хопы города. Wi-Fi подключение: правый клик по ноутбуку → Wi-Fi, или nmcli (если Ubuntu).",
      difficulty: "intermediate",
      checks: [
        { type: "iface-up", node: "lt-21", iface: "wlan0", desc: "lt-21 подключён к Wi-Fi (wlan0 поднят)" },
        { type: "ping", from: "lt-21", to: "8.8.8.8", desc: "ping 8.8.8.8 с lt-21 через два NAT и транзит" },
      ],
      hints: [
        "Правый клик по lt-21 → Wi-Fi → «Mira-3» → пароль mira12345.",
        "Адрес придёт по DHCP от r-21 (192.168.21.0/24).",
        "ping 8.8.8.8 — облако НЕОН отвечает с транзитного адреса.",
        "traceroute 8.8.8.8 покажет: шлюз квартиры → CITY-NORTH → POP-SW → DC-GW1 → НЕОН-BB.",
      ],
      solution: "Wi-Fi → Mira-3 (mira12345); ping 8.8.8.8 (lt-21)",
    },
    {
      id: "c4",
      title: "Шаг 4. Офис: сервер, меж-VLAN и Wi-Fi",
      description:
        "В БЦ «Гидрострой» проверьте корпоративные сервисы: с pc-o1-1 (бухгалтерия) ping до сервера srv-o1 (172.16.10.5, Windows Server 2022 с IIS) и до МФУ prn-o1 (172.16.30.20) — пакет пройдёт меж-VLAN маршрутизацию на o1-sw. Затем подключите ноутбук lt-o1-1 к Wi-Fi «Gidrostroy-WiFi» (office2024) и убедитесь, что он получил адрес по DHCP от o1-r (сеть 172.16.20.0/24).",
      difficulty: "advanced",
      checks: [
        { type: "ping", from: "pc-o1-1", to: "172.16.10.5", desc: "srv-o1 (Windows Server) доступен с бухгалтерского ПК" },
        { type: "ping", from: "pc-o1-1", to: "172.16.30.20", desc: "МФУ в VLAN 30 доступен через меж-VLAN маршрутизацию o1-sw" },
        { type: "iface-up", node: "lt-o1-1", iface: "wlan0", desc: "lt-o1-1 в Wi-Fi БЦ (wlan0 поднят)" },
        { type: "dhcp-lease", node: "lt-o1-1", subnet: "172.16.20.0", prefix: 24, desc: "Ноутбук получил адрес из пула Wi-Fi VLAN" },
      ],
      hints: [
        "ping 172.16.10.5 и ping 172.16.30.20 — терминал pc-o1-1 (Windows: ping).",
        "show ip route на o1-sw покажет connected-сети VLAN 10/30/99.",
        "Wi-Fi: правый клик по lt-o1-1 → «Gidrostroy-WiFi» → office2024.",
        "ipconfig /all на lt-o1-1 — адрес из 172.16.20.50–80.",
      ],
      solution: "ping 172.16.10.5, ping 172.16.30.20 (pc-o1-1); Wi-Fi Gidrostroy-WiFi (lt-o1-1)",
    },
    {
      id: "c5",
      title: "Шаг 5. Умный дом и видеонаблюдение",
      description:
        "Жилой сектор: с pc-31 (кв. 2, ул. Ленина 8) откройте домашний сервер Raspberry Pi (HTTP 192.168.31.20 — страница «Умный дом»). В кв. 51 (Гагарина 12) проверьте камеру во дворе: ping 192.168.88.20 с pc-12b (Debian за MikroTik r-12b). После шага 1 камеру видно и с NVR: ping 192.168.88.20 с ВМ nvr-video — правда, без проброса портов на квартирном NAT наружу камера видна только внутри сети дома (попробуйте и убедитесь, почему).",
      difficulty: "advanced",
      checks: [
        { type: "http-ok", from: "pc-31", host: "192.168.31.20", desc: "Страница «Умный дом» на Raspberry Pi открывается" },
        { type: "ping", from: "pc-12b", to: "192.168.88.20", desc: "Камера двора доступна с pc-12b внутри сети квартиры" },
        { type: "ping", from: "pc-31", to: "192.168.31.30", desc: "Камера двора CAM-31 (192.168.31.30) доступна с pc-31" },
        { type: "nat-translation", node: "r-31", insideIp: "192.168.31.20", desc: "NAT r-31 транслирует трафик квартирной сети" },
      ],
      hints: [
        "curl http://192.168.31.20 с pc-31 или браузер (правый клик → Веб-интерфейс).",
        "ping 192.168.88.20 — терминал pc-12b (Debian).",
        "HTTP с nvr-video (10.10.0.23) на камеру 192.168.88.20 не пройдёт: NAT r-12b прячет квартиру. ping изнутри — проходит.",
        "Проверьте NAT: show ip nat translations на r-31 после ping с pc-31 в интернет.",
      ],
      solution: "curl http://192.168.31.20 (pc-31); ping 192.168.88.20 (pc-12b)",
    },
  ],
};

/* ---------- аккуратная раскладка городской лабы ----------
   Устройства встают в слоты сетки 122×124 внутри своей площадки — ровно те же
   константы, что в siteGeom() канваса, поэтому зоны не «наползают» на устройства.
   Длины кабелей пересчитываются из реальной геометрии (12 px = 1 м, запас 18%),
   чтобы ни один провод не оказался «натянут» после расстановки. */
const GRID_COL_W = 122, GRID_ROW_H = 124, GRID_PAD_X = 36, GRID_PAD_Y = 56;

/* порядок устройств внутри каждой площадки: строки по 3 колонки */
const CITY_SITE_ORDER: Record<string, string[]> = {
  "site-isp1": ["isp-neon"],
  "site-isp2": ["isp-orbita"],
  "site-pop": ["pop-sw", "cam-pop"],
  "site-city": ["city-north", "city-south"],
  "site-dc": [
    "dc-gw1", "dc-gw2", "dc-sw-edge",
    "dc-fw", "dc-sw-srv", "lt-dc",
    "pve-1", "pve-2", "nas-dc",
    "ups-1", "pdu-1", "pdu-2",
    "cam-dc",
  ],
  "site-office1": [
    "o1-r", "o1-sw", "o1-srv",
    "ap-o1", "pc-o1-1", "pc-o1-2",
    "pc-o1-3", "pc-o1-4", "prn-o1",
    "nas-o1", "lt-o1-1", "lt-o1-2",
  ],
  "site-office2": [
    "o2-r", "o2-sw", "ap-o2",
    "pc-o2-1", "pc-o2-2", "prn-o2",
    "nas-o2", "cam-o2", "lt-o2-1",
    "lt-o2-2",
  ],
  "site-house1": ["h1-sw"],
  "site-house2": ["h2-sw"],
  "site-house3": ["h3-sw"],
  "site-flat12a": ["r-12a", "sw-12a", "pc-12a", "ap-12a", "lt-12a"],
  "site-flat12b": ["r-12b", "pc-12b", "cam-12b"],
  "site-flat12c": ["r-12c", "sw-12c", "pc-12c", "ph-12c"],
  "site-flat21": ["r-21", "sw-21", "ph-21", "ap-21", "lt-21"],
  "site-flat22": ["r-22", "sw-22", "pc-22", "ap-22", "lt-22"],
  "site-flat31": ["r-31", "sw-31", "pc-31", "pi-31", "cam-31"],
  "site-flat32": ["r-32", "sw-32", "pc-32", "cam-32"],
};

function tidyCityLab(lab: LabDoc): LabDoc {
  const byId = new Map(lab.nodes.map((n) => [n.id, n]));
  for (const [siteId, ids] of Object.entries(CITY_SITE_ORDER)) {
    const site = lab.sites?.find((s) => s.id === siteId);
    if (!site) continue;
    ids.forEach((id, i) => {
      const n = byId.get(id);
      if (!n) return;
      n.position = {
        x: site.x + GRID_PAD_X + (i % 3) * GRID_COL_W,
        y: site.y + GRID_PAD_Y + Math.floor(i / 3) * GRID_ROW_H,
      };
    });
  }
  /* длины кабелей — из фактической геометрии слотов: без «⚠ натянут» */
  for (const l of lab.links) {
    const a = byId.get(l.from.split(":")[0])?.position;
    const b = byId.get(l.to.split(":")[0])?.position;
    if (!a || !b) continue;
    const distM = Math.hypot(b.x - a.x, b.y - a.y) / 12;
    l.length = Math.max(1, Math.ceil(distM * 1.18) + 1);
  }
  return lab;
}

export const LAB_CITY: LabDoc = tidyCityLab(LAB_CITY_RAW);

export const DEMO_LABS: LabDoc[] = [LAB_HOME, LAB_STATIC, LAB_TROUBLE, LAB_DHCP_DNS, LAB_NAT, LAB_ACL, LAB_OSPF, LAB_VRRP, LAB_VLAN_L3, LAB_DC_SPINE_LEAF, LAB_PROXMOX_OFFICE, LAB_WIFI_OFFICE, LAB_CAM_PI, LAB_PROVIDER_MAP, LAB_CITY];
