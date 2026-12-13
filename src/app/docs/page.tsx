import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description: "Руководство пользователя SA Labs: быстрый старт, CLI-справочник Cisco IOS и Linux, формат лабораторий, горячие клавиши.",
};

export default function Docs() {
  return (
    <div className="docs">
      <Link href="/" style={{ fontSize: 13 }}>← На главную</Link>
      <h1>Документация SA Labs</h1>
      <p className="muted">Веб-симулятор сетей · MVP v0.1 · формат лаборатории JSON v1.0</p>

      <div className="toc">
        <a href="#start">1. Быстрый старт</a>
        <a href="#devices">2. Каталог устройств</a>
        <a href="#cli-ios">3. CLI Cisco IOS (роутер и коммутатор)</a>
        <a href="#cli-linux">4. CLI Linux (ПК и сервер)</a>
        <a href="#editor">5. Редактор топологии</a>
        <a href="#inspector">6. Инспектор и диагностика</a>
        <a href="#missions">7. Миссии и автопроверка</a>
        <a href="#format">8. Формат лаборатории (JSON)</a>
        <a href="#hotkeys">9. Горячие клавиши</a>
        <a href="#how">10. Как это работает (DES)</a>
      </div>

      <h2 id="start">1. Быстрый старт</h2>
      <ol>
        <li>Откройте <Link href="/app">симулятор</Link> — загрузится демо-лаборатория «Домашняя сеть».</li>
        <li>Нажмите <b>▶ Пуск</b> на верхней панели — виртуальное время пойдёт (по умолчанию скорость 5x).</li>
        <li>Кликните по устройству → <b>Терминал</b> (или двойной клик по устройству).</li>
        <li>В терминале ПК назначьте адрес: <code>ip addr add 192.168.1.10/24 dev eth0</code>, затем маршрут: <code>ip route add default via 192.168.1.1</code>.</li>
        <li>Проверьте связность: <code>ping -c 4 8.8.8.8</code>. Пакеты и ARP-обмен видно на канвасе и во вкладке «Пакеты».</li>
        <li>Нажмите <b>Проверить</b> на вкладке «Миссии» — движок прогонит ping-проверки и покажет отчёт.</li>
      </ol>
      <p>
        Симуляция — <b>пауза по умолчанию</b>, чтобы вы успели осмотреться. Таймеры STP и ping идут в
        виртуальном времени: при скорости 10x ping из 5 пакетов занимает около секунды реального времени.
      </p>

      <h2 id="devices">2. Каталог устройств</h2>
      <table>
        <thead><tr><th>Устройство</th><th>OS / CLI</th><th>Порты</th><th>Ключевые функции</th></tr></thead>
        <tbody>
          <tr><td>ПК (Linux)</td><td>iproute2-стиль</td><td>eth0</td><td>ip addr/link/route/neigh, ping, arp</td></tr>
          <tr><td>Сервер (Linux)</td><td>iproute2-стиль</td><td>eth0</td><td>то же, роль «сервис» в топологии</td></tr>
          <tr><td>Коммутатор L2</td><td>Cisco IOS 15</td><td>Gi0/1…Gi0/8</td><td>MAC-таблица, VLAN 802.1Q, access/trunk, STP, portfast</td></tr>
          <tr><td>Роутер</td><td>Cisco IOS 15</td><td>Gi0/0…Gi0/3</td><td>IP-интерфейсы, статическая маршрутизация, ARP, ICMP</td></tr>
        </tbody>
      </table>
      <p>Кабель — медный (гигабит). Соединение прокладывается в режиме «Проложить кабель»: клик по первому и второму устройству, порты выбираются автоматически. Валидация не даёт занять порт дважды и соединить устройство с самим собой.</p>

      <h2 id="cli-ios">3. CLI Cisco IOS (роутер и коммутатор)</h2>
      <p>
        Поддерживаются режимы: <code>&gt;</code> (user exec) → <code>enable</code> → <code>#</code> (privileged) →
        <code>configure terminal</code> → <code>(config)</code> → <code>interface Gi0/0</code> → <code>(config-if)</code> и
        <code>vlan 10</code> → <code>(config-vlan)</code>. Работают префиксные сокращения как в настоящем IOS:
        <code>conf t</code>, <code>sh ip int br</code>, <code>copy run start</code>. Неизвестная команда выдаёт
        <code>% Invalid input detected at &apos;^&apos; marker.</code> с кареткой под ошибочным токеном.
      </p>

      <h3>Команды privileged exec</h3>
      <table>
        <thead><tr><th>Команда</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><code>show running-config</code> / <code>show run</code></td><td>текущая конфигурация</td></tr>
          <tr><td><code>show startup-config</code></td><td>сохранённая конфигурация (NVRAM)</td></tr>
          <tr><td><code>show ip route</code></td><td>таблица маршрутизации (C/L/S)</td></tr>
          <tr><td><code>show ip interface brief</code></td><td>состояние интерфейсов</td></tr>
          <tr><td><code>show interfaces [Gi0/x]</code></td><td>подробности интерфейса</td></tr>
          <tr><td><code>show arp</code></td><td>ARP-таблица (роутер)</td></tr>
          <tr><td><code>show mac address-table</code></td><td>MAC-таблица (коммутатор)</td></tr>
          <tr><td><code>show vlan brief</code></td><td>VLAN и порты (коммутатор)</td></tr>
          <tr><td><code>show spanning-tree</code></td><td>роли и состояния портов STP</td></tr>
          <tr><td><code>show version</code> / <code>show clock</code></td><td>версия IOS / виртуальное время</td></tr>
          <tr><td><code>copy running-config startup-config</code>, <code>write memory</code></td><td>сохранить конфиг</td></tr>
          <tr><td><code>erase startup-config</code></td><td>стереть NVRAM</td></tr>
          <tr><td><code>reload</code></td><td>перезагрузка к startup-config</td></tr>
          <tr><td><code>clear arp</code> / <code>clear mac address-table</code></td><td>очистка таблиц</td></tr>
          <tr><td><code>ping A.B.C.D</code></td><td>ICMP-проверка (5 пакетов, ! = ответ, . = таймаут, U = unreachable)</td></tr>
        </tbody>
      </table>

      <h3>Глобальная конфигурация</h3>
      <table>
        <thead><tr><th>Команда</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><code>hostname ИМЯ</code></td><td>имя устройства (и prompt)</td></tr>
          <tr><td><code>ip route СЕТЬ МАСКА NEXT-HOP [dist]</code></td><td>статический маршрут</td></tr>
          <tr><td><code>no ip route СЕТЬ МАСКА NEXT-HOP</code></td><td>удалить маршрут</td></tr>
          <tr><td><code>vlan ID</code> → <code>name ИМЯ</code></td><td>создать VLAN (коммутатор)</td></tr>
          <tr><td><code>no vlan ID</code></td><td>удалить VLAN</td></tr>
          <tr><td><code>do КОМАНДА</code></td><td>exec-команда из режима конфигурации</td></tr>
        </tbody>
      </table>

      <h3>Интерфейс роутера</h3>
      <table>
        <thead><tr><th>Команда</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><code>ip address A.B.C.D МАСКА</code></td><td>назначить IPv4</td></tr>
          <tr><td><code>no ip address</code></td><td>убрать адрес</td></tr>
          <tr><td><code>no shutdown</code> / <code>shutdown</code></td><td>включить/выключить интерфейс</td></tr>
          <tr><td><code>description ТЕКСТ</code></td><td>описание</td></tr>
        </tbody>
      </table>

      <h3>Порт коммутатора</h3>
      <table>
        <thead><tr><th>Команда</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><code>switchport mode access|trunk</code></td><td>режим порта</td></tr>
          <tr><td><code>switchport access vlan ID</code></td><td>access VLAN</td></tr>
          <tr><td><code>switchport trunk allowed vlan СПИСОК|all</code></td><td>разрешённые VLAN транка (например <code>10,20</code>)</td></tr>
          <tr><td><code>spanning-tree portfast</code></td><td>edge-порт: сразу forwarding</td></tr>
        </tbody>
      </table>
      <p className="muted">
        В MVP роутер не выполняет транзит между VLAN одного коммутатора через подынтерфейсы — соединяйте VLANы отдельными физическими интерфейсами, как в реальной сети с «роутер-на-стик» до настройки.
      </p>

      <h2 id="cli-linux">4. CLI Linux (ПК и сервер)</h2>
      <table>
        <thead><tr><th>Команда</th><th>Пример</th></tr></thead>
        <tbody>
          <tr><td><code>ip addr show</code> / <code>ip a</code></td><td><code>ip addr add 192.168.1.10/24 dev eth0</code></td></tr>
          <tr><td><code>ip link</code></td><td><code>ip link set eth0 down</code></td></tr>
          <tr><td><code>ip route show</code></td><td><code>ip route add default via 192.168.1.1</code>, <code>ip route add 10.0.0.0/8 via 192.168.1.2</code></td></tr>
          <tr><td><code>ip neigh show</code></td><td><code>ip neigh flush all</code></td></tr>
          <tr><td><code>ping</code></td><td><code>ping 8.8.8.8</code> (до Ctrl+C), <code>ping -c 4 8.8.8.8</code></td></tr>
          <tr><td><code>arp -a</code></td><td>ARP-таблица в старом синтаксисе</td></tr>
          <tr><td><code>hostname</code></td><td><code>hostname pc-new</code></td></tr>
        </tbody>
      </table>

      <h2 id="editor">5. Редактор топологии</h2>
      <ul>
        <li><b>Добавление</b>: кнопка в палитре слева — устройство появится на канвасе.</li>
        <li><b>Перемещение</b>: перетаскивание мышью. <b>Выбор</b>: клик. <b>Удаление</b>: кнопка ✕ или <span className="kbd">Delete</span>.</li>
        <li><b>Кабель</b>: режим «Проложить кабель» (или Esc для отмены), затем два клика по устройствам.</li>
        <li><b>Зум</b>: колесо мыши, <b>панорама</b>: перетаскивание фона, <b>вписать</b>: кнопка ⤢.</li>
        <li>Зелёные точки на концах кабеля — порт поднят; красные — линк или интерфейс в состоянии down.</li>
        <li>Звёздочка <code>*</code> на устройстве — running-config отличается от startup-config.</li>
        <li>При создании петли коммутаторов STP заблокирует избыточный порт (оранжевый бейдж в таблицах, в «Логе» появится предупреждение).</li>
      </ul>

      <h2 id="inspector">6. Инспектор и диагностика</h2>
      <ul>
        <li><b>Пакеты</b>: каждый кадр между устройствами — время, отправитель → получатель, протокол, длина, краткое описание. Клик по строке — разбор заголовков Ethernet / 802.1Q / IPv4 / ICMP / ARP. Фильтры: ARP, ICMP, STP, «только отброшенные», текстовый поиск.</li>
        <li><b>Таблицы</b>: интерфейсы (IP, MAC, статус, режим, счётчики), ARP-таблица, MAC-таблица, маршруты, VLAN, роли STP. Обновляются каждые 1.5 с.</li>
        <li><b>Лог</b>: системные события — <code>%LINK-3-UPDOWN</code>, предупреждения STP, сбросы и т.п.</li>
      </ul>

      <h2 id="missions">7. Миссии и автопроверка</h2>
      <p>
        Миссия — это набор проверок конечного состояния сети, а не последовательности команд: студент волен
        решать любым способом. Типы проверок MVP: <code>ping</code> (реальный прогон ICMP в виртуальном времени),
        <code>iface-up</code>, <code>ip-in-subnet</code>, <code>route-exists</code>, <code>vlan-access</code>,
        <code>vlan-trunk-allows</code>. Подсказки выдаются по одной с индикатором; после прохождения показывается
        эталонное решение.
      </p>

      <h2 id="format">8. Формат лаборатории (JSON)</h2>
      <p>Лаборатория — открытый JSON (раздел 13 плана). Сохраняйте через «Экспорт JSON», импортируйте кнопкой «Импорт JSON».</p>
      <div className="code-block">{`{
  "version": "1.0",
  "meta": {
    "id": "lab-001",
    "title": "Домашняя сеть",
    "difficulty": "beginner",
    "tags": ["home", "nat"]
  },
  "simulation": { "seed": 42, "timeScale": 1 },
  "nodes": [
    {
      "id": "pc-1", "type": "pc", "label": "PC-Вася",
      "position": { "x": 120, "y": 190 },
      "config": {
        "hostname": "pc-vasya",
        "interfaces": [
          { "name": "eth0", "ip": "192.168.1.10", "prefix": 24, "gateway": "192.168.1.1" }
        ]
      }
    },
    {
      "id": "sw-1", "type": "switch-l2",
      "position": { "x": 360, "y": 190 },
      "config": { "hostname": "SW-1", "vlans": [{ "id": 1, "name": "default" }] }
    }
  ],
  "links": [
    { "id": "l1", "from": "pc-1:eth0", "to": "sw-1:Gi0/1", "type": "copper", "length": 5 }
  ],
  "missions": [
    {
      "id": "m1", "title": "Первый ping",
      "description": "Добейтесь ping до 8.8.8.8",
      "checks": [ { "type": "ping", "from": "pc-1", "to": "8.8.8.8", "desc": "dns.google отвечает" } ],
      "hints": ["Проверьте шлюз: ip route show"]
    }
  ]
}`}</div>
      <p className="muted">
        <b>seed</b> делает симуляцию воспроизводимой: одинаковый JSON и одинаковые действия дают одинаковый результат — это основа автопроверки и отладки.
      </p>

      <h2 id="hotkeys">9. Горячие клавиши</h2>
      <table>
        <thead><tr><th>Клавиши</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><span className="kbd">Tab</span></td><td>автодополнение команды (в терминале)</td></tr>
          <tr><td><span className="kbd">?</span></td><td>контекстная справка по командам (в терминале)</td></tr>
          <tr><td><span className="kbd">↑</span> / <span className="kbd">↓</span></td><td>история команд</td></tr>
          <tr><td><span className="kbd">Ctrl+C</span></td><td>прервать ping / отменить ввод</td></tr>
          <tr><td><span className="kbd">Space</span></td><td>пауза/пуск симуляции</td></tr>
          <tr><td><span className="kbd">Delete</span></td><td>удалить выбранное устройство или кабель</td></tr>
          <tr><td><span className="kbd">Esc</span></td><td>отменить прокладку кабеля</td></tr>
        </tbody>
      </table>

      <h2 id="how">10. Как это работает (DES)</h2>
      <p>
        Ядро — дискретно-событийная симуляция: виртуальное время движется от события к событию
        («кадр прибыл в порт», «истёк таймер ARP», «ping-таймаут»), между событиями время перескакивает.
        Очередь событий — min-heap с O(log n) на операцию. Всё ядро живёт в <b>Web Worker</b>: UI не блокируется,
        обмен — через postMessage (батч каждые 40 мс). Случайность (джиттер обработки) привязана к seed лаборатории.
      </p>
      <ul>
        <li><b>Ethernet/ARP</b>: изучение MAC-адресов с таймаутом 300 с, широковещательные запросы, flooding неизвестных unicast.</li>
        <li><b>IPv4/ICMP</b>: longest-prefix match, AD/metric, TTL и ICMP Time Exceeded, ICMP Net/Host Unreachable.</li>
        <li><b>STP (802.1D)</b>: выбор корневого моста по bridge ID, корневые/designated/alternate порты, таймеры переходов listening → learning → forwarding, порт fast для edge.</li>
        <li><b>VLAN 802.1Q</b>: тегирование на транках, native VLAN 1, фильтрация разрешённых VLAN.</li>
      </ul>

      <p style={{ marginTop: 40 }}>
        <Link href="/app" className="btn primary">Перейти в симулятор →</Link>
      </p>
    </div>
  );
}
