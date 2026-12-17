# SA Labs

<p align="center">
  <b>Открытый веб-симулятор компьютерных сетей</b><br>
  От первого кабеля в домашней сети до гипервизора Proxmox с ВМ и контейнерами —<br>
  в одном браузере, без установки.
</p>

<p align="center">
  <a href="#-быстрый-старт"><img alt="version" src="https://img.shields.io/badge/version-0.1713-E9AC62?style=flat-square"></a>
  <a href="LICENSE"><img alt="license MIT" src="https://img.shields.io/badge/license-MIT-8FAF7E?style=flat-square"></a>
  <a href="https://github.com/saaae1337/SA-Labs/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/badge/CI-typecheck%20%C2%B7%20tests%20%C2%B7%20build-8FAF7E?style=flat-square"></a>
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15.5-2A2318?style=flat-square">
  <img alt="React 19" src="https://img.shields.io/badge/React-19.1-2A2318?style=flat-square">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.6-2A2318?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-268%20pass-8FAF7E?style=flat-square">
</p>

---

## Скриншоты

| Симулятор: канвас, инспектор пакетов, палитра | Proxmox VE: веб-интерфейс узла |
| --- | --- |
| ![Симулятор](docs/screenshots/simulator.png) | ![Proxmox VE](docs/screenshots/proxmox-ui.png) |

| Вход в PVE 8006 (root@pam) | Лендинг «техпаспорт» |
| --- | --- |
| ![Вход в PVE](docs/screenshots/proxmox-login.png) | ![Лендинг](docs/screenshots/landing.png) |

**SA Labs** — симулятор сетей с реалистичным CLI (Cisco IOS, MikroTik RouterOS 7, OpenWrt/uci,
Linux, Windows cmd/PowerShell, Proxmox `qm`/`pct`), дискретно-событийным ядром (DES) в
Web Worker, физической топологией с этажами/стойками 42U и автоматической проверкой
лабораторных миссий. Проект реализован по плану
[«SA Labs — полный план разработки»](docs/idea.html) (единственный источник требований).

## Возможности

- **Физический мир** — города → здания → помещения → стойки 42U → передние панели устройств:
  клик по стойке открывает чертёж с юнитами и LED портов, клик по порту показывает, куда
  воткнут кабель и где дальний конец.
- **Кабельный цех** — каталог из 20 позиций (UTP Cat5…Cat8.1, кроссовер, SMF/MMF LC, DAC 10/25/40G, AOC,
  консольные RJ45→USB, USB-C→Ethernet, шнур IEC C13→C14 к PDU, Wi-Fi-радиоканал). Разъём не встанет в чужой
  порт, длина проверяется по среде, скорость согласуется по слабейшему звену.
- **Голое железо** — устройства приходят без ОС (UEFI «нет загрузочного устройства»);
  установка 12 дистрибутивов (Debian/Ubuntu, Windows 11/Server 2019/2022, Proxmox VE,
  Android, DSM, OMV, Raspberry Pi OS, OpenWrt и др.) идёт прямо в терминале.
- **Аутентичный CLI** — Cisco IOS (`show run`, VLAN, ACL, OSPF, CDP), MikroTik RouterOS 7
  (дерево меню, `key=value`, masquerade через NAT-ядро), OpenWrt `uci show/set/commit`,
  Windows `ipconfig`/`netsh`/`reg add`/`mstsc`, Linux `ip -br a`, `ethtool`, `ss`.
- **Proxmox VE** — установка на сервер превращает его в гипервизор: VLAN-aware бридж vmbr0,
  ВМ (`qm`) и LXC-контейнеры (`pct`) — полноценные узлы сети со своим терминалом и службами;
  веб-интерфейс PVE в браузере оператора, noVNC-консоли гостей, RDP-сессии.
- **Веб-интерфейсы устройств** — PVE :8006, RouterOS WebFig, OpenWrt LuCI, HTTP-серверы
  гостей — всё открывается в браузере оператора внутри симулятора.
- **DES-ядро в Web Worker** — честные L2/L3: ARP, MAC-таблицы, STP, VLAN, OSPFv2, DHCP, DNS,
  NAT/PAT, ACL, HTTP поверх TCP; пошаговая трассировка пакетов с разбором заголовков.
- **Лаборатории** — 34 миссии в 13 лабораториях с автопроверкой конечного состояния сети,
  режим экзамена с таймером, генератор неисправностей, журнал команд, снимки состояния
  с диффом и откатом. Формат лабораторий — открытый JSON (см. [документацию](#-документация)).

## Быстрый старт

Требуется Node.js **20+**.

```bash
git clone https://github.com/saaae1337/SA-Labs.git
cd SA-Labs
npm install
npm run dev        # http://localhost:3000
```

Другие команды:

```bash
npm run test:sim   # интеграционные тесты ядра (268 проверок)
npm run typecheck  # tsc --noEmit
npm run build      # production-сборка
npm start          # запуск собранной версии на :3000
```

## Архитектура

```
src/
├── app/                  # Next.js App Router: лендинг, /app (симулятор), /docs
├── components/sim/       # канвас топологии, терминалы (xterm), окна, PVE UI, Windows-десктоп
├── lib/
│   ├── sim/core.ts       # ядро DES: узлы, каналы, очередь событий
│   ├── sim/engine.ts     # интеграция ядра со store, пинги/трассировка
│   ├── sim/devices/      # 17 типов устройств (IOS, RouterOS, Proxmox, хосты, файрвол…)
│   ├── sim/cli/ios.ts    # парсер Cisco IOS
│   ├── sim/protocols/    # OSPF
│   ├── sim/labs.ts       # лаборатории и проверка миссий
│   ├── store.ts          # Zustand-состояние симулятора
│   └── db.ts             # Dexie (IndexedDB) — сохранение топологий
└── workers/              # Web Worker с DES-ядром
```

Ключевые решения: расчёт сети вынесен в Web Worker (UI не блокируется), терминалы —
xterm.js с динамической загрузкой, состояние — Zustand, персистенция — Dexie/IndexedDB,
PWA с офлайн-режимом.

## Документация

- Внутренняя документация приложения: страница `/docs` (формат лабораторий JSON v1.2,
  каталог устройств, CLI-матрица).
- [docs/idea.html](docs/idea.html) — полный план разработки (спецификация проекта).

## Дорожная карта

- [ ] EIGRP / BGP, VXLAN/EVPN
- [ ] Windows Server: Active Directory (сейчас — базовые роли и CLI)
- [ ] 100+ устройств, шардинг DES-ядра
- [ ] Мультиплеер
- [ ] LMS-интеграция

## Ограничения модели (заявлены честно)

- OSPF: каналы point-to-point (без DR/BDR), фазы соседства свёрнуты, LSDB — упрощённый DBD.
- Proxmox: веб-интерфейс 8006, WebFig и LuCI эмулируются страницами браузера оператора
  (без настоящего HTTP-сервера); диски гостей — учёт ёмкости без блочного IO.
- Wi-Fi, IPv6 — по дорожной карте.

## Участие в проекте

См. [CONTRIBUTING.md](CONTRIBUTING.md). История изменений — [CHANGELOG.md](CHANGELOG.md).

## Лицензия

[MIT](LICENSE) — код проекта. Формат лабораторий — открытый JSON.
