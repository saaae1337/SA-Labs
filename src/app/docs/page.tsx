import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Документация — SA Labs",
  description:
    "Руководство пользователя SA Labs: быстрый старт, CLI-справочник Cisco IOS и Linux, службы, DHCP/DNS/NAT/ACL, миссии и экзамены, формат лабораторий, горячие клавиши.",
};

export default function Docs() {
  return (
    <div className="docs-shell">
    <div className="docs">
      <Link href="/" className="back">← на главную</Link>
      <h1>Документация SA Labs</h1>
      <p className="doc-meta">СИМУЛЯТОР СЕТЕЙ · РЕВИЗИЯ 2.0 · ФОРМАТ ЛАБОРАТОРИИ JSON v1.1</p>

      <div className="toc">
        <a href="#start"><span className="toc-no">1</span>Быстрый старт</a>
        <a href="#devices"><span className="toc-no">2</span>Каталог устройств</a>
        <a href="#cli-ios"><span className="toc-no">3</span>CLI Cisco IOS</a>
        <a href="#cli-linux"><span className="toc-no">4</span>CLI Linux (ПК и сервер)</a>
        <a href="#services"><span className="toc-no">5</span>Службы сервера</a>
        <a href="#dhcp"><span className="toc-no">6</span>DHCP: клиент и сервер</a>
        <a href="#dns"><span className="toc-no">7</span>DNS: имена в сети</a>
        <a href="#nat"><span className="toc-no">8</span>NAT и PAT</a>
        <a href="#acl"><span className="toc-no">9</span>ACL: списки доступа</a>
        <a href="#diagnostics"><span className="toc-no">10</span>Диагностика</a>
        <a href="#missions"><span className="toc-no">11</span>Миссии и экзамены</a>
        <a href="#editor"><span className="toc-no">12</span>Редактор топологии</a>
        <a href="#format"><span className="toc-no">13</span>Формат лаборатории</a>
        <a href="#hotkeys"><span className="toc-no">14</span>Горячие клавиши</a>
        <a href="#how"><span className="toc-no">15</span>Как это работает (DES)</a>
      </div>

      <h2 id="start"><span className="no">1</span>Быстрый старт</h2>
      <ol>
        <li>Откройте <Link href="/app">симулятор</Link> — загрузится последняя лаборатория.</li>
        <li>Выберите лабораторию в левой панели (шесть демо-лабораторий с миссиями).</li>
        <li>Дважды кликните по устройству — откроется терминал внизу.</li>
        <li>Настройте сеть через CLI, наблюдайте пакеты во вкладке «Пакеты».</li>
        <li>Нажмите «Проверить миссии» — автогрейдер прогонит ping/DNS/HTTP-проверки в виртуальном времени.</li>
      </ol>
      <div className="note"><b>Совет.</b> <span className="kbd">Ctrl+K</span> — командная палитра: устройства, добавление узлов, лаборатории и диагностика без мыши.</div>

      <h2 id="devices"><span className="no">2</span>Каталог устройств</h2>
      <table>
        <thead><tr><th>Устройство</th><th>CLI</th><th>Ключевые функции</th></tr></thead>
        <tbody>
          <tr><td>ПК (Linux)</td><td>iproute2-стиль</td><td>ip, ping, dhclient, dig, curl, traceroute, ssh, resolv, cat</td></tr>
          <tr><td>Сервер (Linux)</td><td>iproute2 + systemctl</td><td>всё как у ПК + службы: sshd, nginx, bind9 (named), dhcpd</td></tr>
          <tr><td>Коммутатор L2 (Cisco IOS)</td><td>IOS</td><td>VLAN 802.1Q, access/trunk, STP, MAC-таблица, portfast</td></tr>
          <tr><td>Роутер (Cisco IOS)</td><td>IOS</td><td>интерфейсы, статика, DHCP-пулы, NAT/PAT, ACL, traceroute</td></tr>
        </tbody>
      </table>

      <h2 id="cli-ios"><span className="no">3</span>CLI Cisco IOS</h2>
      <p>
        Поддерживаются режимы <code>user exec → privileged → global config → interface / vlan / dhcp-pool</code>,
        префиксные сокращения (<code>conf t</code>, <code>sh ip int br</code>), автодополнение по <span className="kbd">Tab</span>,
        контекстная справка по <code>?</code>, история по стрелкам, сохранение конфигурации и откат через reload.
      </p>
      <div className="code-block">{`enable                        ! войти в privileged
configure terminal            ! глобальная конфигурация
hostname R-1
interface gi0/0
  ip address 192.168.1.1 255.255.255.0
  ip nat inside               ! роль интерфейса в NAT
  ip address dhcp             ! получить адрес по DHCP
  ip access-group 100 in      ! применить ACL
  no shutdown
exit
ip route 10.9.0.0 255.255.0.0 10.0.0.2
ip dhcp pool LAN
  network 192.168.10.0 255.255.255.0
  default-router 192.168.10.1
  dns-server 192.168.10.50
  range 192.168.10.100 192.168.10.149
  lease 60
exit
access-list 1 permit 192.168.1.0 0.0.0.255
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit ip any any
ip nat inside source list 1 interface gi0/1 overload
ip nat inside source static 192.168.1.10 203.0.113.20
end
write memory`}</div>
      <h3>show-команды</h3>
      <div className="code-block">{`show ip route              show running-config
show ip interface brief    show startup-config
show interfaces [gi0/0]    show arp
show mac address-table     show vlan brief          (коммутатор)
show spanning-tree         show access-lists
show ip nat translations   show ip nat statistics
show ip dhcp binding       show ip dhcp pool
show version               show clock
traceroute <цель>          clear ip nat translation *
clear arp                  clear ip dhcp binding *`}</div>

      <h2 id="cli-linux"><span className="no">4</span>CLI Linux (ПК и сервер)</h2>
      <div className="code-block">{`ip addr show                          ip addr add 192.168.1.10/24 dev eth0
ip link set eth0 up|down              ip route add default via 192.168.1.1
ip neigh show|flush                   arp -a
ping <ip|имя> [-c N]                  dhclient eth0   /   dhclient -r
dig <имя> [@сервер]                   nslookup <имя>
resolv add <dns-сервер>               cat /etc/resolv.conf | /etc/hosts
curl http://web.lab/index.html        traceroute <ip|имя>
ssh [user@]<ip>                       telnet <ip>
hostname <имя>`}</div>
      <div className="note"><b>SSH.</b> Сессия открывается, если до цели есть L3-маршрут и служба sshd запущена. Внутри сессии вы работаете в CLI удалённого устройства; <code>exit</code> возвращает на исходный узел.</div>

      <h2 id="services"><span className="no">5</span>Службы сервера</h2>
      <p>Сервер управляется через systemd-подобный интерфейс. Остановка службы сразу меняет поведение сети: DNS перестаёт отвечать, nginx отвергает TCP-соединения (RST), dhcpd молчит.</p>
      <div className="code-block">{`systemctl list-units
systemctl status nginx
systemctl stop nginx                  systemctl start named
nginx page <текст/HTML>               ! содержимое index.html
named record add web.lab 192.168.10.50
named record del web.lab              named record list
dhcpd range 192.168.10.100 192.168.10.149
dhcpd gateway 192.168.10.1            dhcpd dns 192.168.10.50
dhcpd prefix 24                       dhcpd interface eth0
dhcpd leases`}</div>

      <h2 id="dhcp"><span className="no">6</span>DHCP: клиент и сервер</h2>
      <p>
        Реализована полная последовательность DORA: Discover → Offer → Request → Ack — каждый кадр виден в инспекторе.
        Клиент умеет <code>dhclient eth0</code> (и <code>dhclient -r</code> для освобождения), сервер отвечает из пула,
        выдаёт адрес, маску, шлюз и DNS, ведёт таблицу аренд, продлевает их на середине срока и отзывает по истечении.
      </p>
      <ul>
        <li><b>Сервер-роутер (IOS):</b> <code>ip dhcp pool LAN</code> → network / default-router / dns-server / range / lease; <code>show ip dhcp binding</code>.</li>
        <li><b>Сервер-Linux:</b> <code>dhcpd range/gateway/dns/prefix/interface</code> + <code>dhcpd leases</code>.</li>
        <li><b>Клиент-роутер (WAN):</b> <code>interface gi0/1 → ip address dhcp</code>.</li>
      </ul>

      <h2 id="dns"><span className="no">7</span>DNS: имена в сети</h2>
      <ul>
        <li>Клиент хранит <code>/etc/resolv.conf</code> (<code>resolv add 8.8.8.8</code>) и кеш; сервер DHCP может прилетать с DNS автоматически.</li>
        <li><code>dig</code>/<code>nslookup</code> шлют UDP-запрос на порт 53; ответ содержит A-запись или NXDOMAIN.</li>
        <li><code>ping web.lab</code> и <code>curl http://web.lab</code> разрешают имя через DNS перед отправкой.</li>
        <li>Записи зоны: <code>named record add web.lab 192.168.10.50</code> на сервере.</li>
      </ul>

      <h2 id="nat"><span className="no">8</span>NAT и PAT</h2>
      <ol>
        <li>Разметьте роли интерфейсов: <code>ip nat inside</code> / <code>ip nat outside</code>.</li>
        <li><b>PAT (overload):</b> <code>access-list 1 permit 192.168.1.0 0.0.0.255</code> → <code>ip nat inside source list 1 interface gi0/1 overload</code>. Каждый поток получает запись в таблице трансляций с таймером.</li>
        <li><b>Статический NAT:</b> <code>ip nat inside source static 192.168.1.10 203.0.113.20</code> — адрес публикуется, роутер отвечает proxy-ARP за него во внешней сети.</li>
        <li>Наблюдение: <code>show ip nat translations</code>, <code>show ip nat statistics</code>, таблица NAT во вкладке «Таблицы».</li>
      </ol>
      <div className="note"><b>Реализм.</b> Провайдер не маршрутизирует частные сети: без трансляции обратный трафик не вернётся — это видно в инспекторе как «нет маршрута» на внешнем роутере.</div>

      <h2 id="acl"><span className="no">9</span>ACL: списки доступа</h2>
      <div className="code-block">{`! standard (1-99): только источник
access-list 1 permit 192.168.1.0 0.0.0.255
! extended (100-199): протокол, источник, назначение, порт
access-list 100 deny ip any host 192.168.7.50
access-list 100 permit tcp any host 192.168.7.50 eq 80
access-list 100 permit ip any any
! применение
interface gi0/1
  ip access-group 100 in        ! или out`}</div>
      <p>
        Правила проверяются по порядку, в конце каждого списка — неявный <code>deny any</code>.
        Отброшенные пакеты видны в инспекторе (фильтр «Только отброшенные») с указанием номера ACL и интерфейса.
        ACL также используется как фильтр для PAT-правила.
      </p>

      <h2 id="diagnostics"><span className="no">10</span>Диагностика</h2>
      <ul>
        <li><b>ping</b> — по IP и по имени; <code>-c N</code> на Linux; Ctrl+C прерывает.</li>
        <li><b>traceroute</b> — на Linux и в IOS; видны промежуточные хопы по TTL и время отклика.</li>
        <li><b>Инспектор пакетов</b> — разбор всех заголовков, причины дропов: link down, interface down, VLAN mismatch, STP-состояние, TTL exceeded, no route, ACL deny, NAT no translation.</li>
        <li><b>Таблицы</b> — интерфейсы (с ролями NAT и ACL), ARP, MAC, маршруты, VLAN, DHCP-аренды, NAT-трансляции, списки ACL, службы.</li>
        <li><b>Генератор неисправностей</b> — кнопка «Сломать сеть»: шлюз, интерфейс, VLAN, маршрут, служба или ACL. Найдите и устраните.</li>
      </ul>

      <h2 id="missions"><span className="no">11</span>Миссии и экзамены</h2>
      <p>
        Миссии проверяют <b>конечное состояние сети</b>, а не последовательность команд: ping-проверки (в т.ч. отрицательные — «гость не должен пинговать сервер»), DHCP-аренды, DNS-разрешение, HTTP 200, состояние служб, наличие ACL/маршрута, NAT-трансляции.
      </p>
      <div className="note ok"><b>Экзамен.</b> Кнопка «Начать экзамен» включает таймер лаборатории и прячет подсказки и эталонные решения. По истечении времени выполняется автопроверка с отчётом.</div>

      <h2 id="editor"><span className="no">12</span>Редактор топологии</h2>
      <ul>
        <li>Добавление устройств из палитры, перетаскивание по канвасу.</li>
        <li>Кабель: кнопка «Проложить кабель» или палитра → клик по двум устройствам; свободные порты выбираются автоматически, занятые — валидируются.</li>
        <li>Зум колесом, панорама фоном, «вписать в экран».</li>
        <li>Клик по кабелю выделяет его; <span className="kbd">Delete</span> удаляет выделенное.</li>
        <li>Петли L2 обнаруживаются автоматически — STP блокирует избыточный порт.</li>
      </ul>

      <h2 id="format"><span className="no">13</span>Формат лаборатории (JSON v1.1)</h2>
      <div className="code-block">{`{
  "version": "1.1",
  "meta": { "id": "lab-nat-inet", "title": "…", "difficulty": "advanced",
            "tags": ["nat"], "examMinutes": 20 },
  "simulation": { "seed": 2026 },
  "nodes": [
    { "id": "r-nat", "type": "router", "position": { "x": 540, "y": 170 },
      "config": {
        "hostname": "R-NAT",
        "interfaces": [
          { "name": "Gi0/0", "ip": "192.168.1.1", "prefix": 24, "nat": "inside" },
          { "name": "Gi0/1", "ip": "203.0.113.2", "prefix": 24, "nat": "outside" }
        ],
        "routes": [{ "dest": "0.0.0.0", "mask": "0.0.0.0", "nextHop": "203.0.113.1" }],
        "acls": { "1": [{ "action": "permit", "proto": "ip",
                          "src": "192.168.1.0", "srcWc": "0.0.0.255",
                          "dst": "0.0.0.0", "dstWc": "255.255.255.255" }] },
        "natOverload": { "acl": 1, "outsideIf": "Gi0/1" },
        "natStatic": [{ "local": "192.168.1.10", "global": "203.0.113.20" }],
        "dhcpPools": [{ "id": "LAN", "network": "192.168.10.0", "mask": "255.255.255.0",
                        "defaultRouter": "192.168.10.1", "dnsServer": "192.168.10.50" }]
      }
    },
    { "id": "srv-1", "type": "server",
      "config": { "services": {
        "sshd": { "running": true },
        "nginx": { "running": true, "index": "<h1>It works</h1>" },
        "named": { "running": true, "records": { "web.lab": "192.168.10.50" } },
        "dhcpd": { "running": true, "interface": "eth0", "start": "…", "end": "…",
                   "prefix": 24, "gateway": "…", "dns": "…" } } } }
  ],
  "links": [{ "id": "l1", "from": "pc-1:eth0", "to": "sw-1:Gi0/1", "length": 5 }],
  "missions": [{ "id": "m1", "title": "…", "checks": [{ "type": "ping", "from": "pc-1", "to": "8.8.8.8" }], "hints": ["…"] }]
}`}</div>
      <p>Типы проверок миссий: <code>ping</code> (с <code>expect: "fail"</code>), <code>iface-up</code>, <code>ip-in-subnet</code>, <code>route-exists</code>, <code>vlan-access</code>, <code>vlan-trunk-allows</code>, <code>dhcp-lease</code>, <code>dns-resolves</code>, <code>http-ok</code>, <code>service-state</code>, <code>acl-present</code>, <code>nat-translation</code>.</p>

      <h2 id="hotkeys"><span className="no">14</span>Горячие клавиши</h2>
      <table>
        <thead><tr><th>Клавиши</th><th>Действие</th></tr></thead>
        <tbody>
          <tr><td><span className="kbd">Ctrl+K</span></td><td>командная палитра</td></tr>
          <tr><td><span className="kbd">Ctrl+S</span></td><td>сохранить лабораторию</td></tr>
          <tr><td><span className="kbd">Пробел</span></td><td>пауза / пуск симуляции</td></tr>
          <tr><td><span className="kbd">Delete</span></td><td>удалить выбранное устройство/кабель</td></tr>
          <tr><td><span className="kbd">Esc</span></td><td>отмена режима кабеля / закрыть палитру</td></tr>
          <tr><td><span className="kbd">Tab</span>, <code>?</code></td><td>автодополнение и справка в терминале</td></tr>
          <tr><td><span className="kbd">↑ ↓</span></td><td>история команд</td></tr>
          <tr><td><span className="kbd">Ctrl+C</span></td><td>прервать ping в терминале</td></tr>
        </tbody>
      </table>

      <h2 id="how"><span className="no">15</span>Как это работает (DES)</h2>
      <p>
        Ядро — дискретно-событийная симуляция: события («пакет прибыл на порт», «истёк таймер STP», «истекла аренда DHCP»)
        лежат в min-heap по виртуальному времени; между событиями время «прыгает». Каждое устройство — конечный автомат
        с таблицами состояния (MAC, ARP, маршруты, NAT, аренды, STP). Случайность (задержки обработки, выбор порта) —
        из детерминированного PRNG с сидом лаборатории: один seed и одни действия дают один результат.
      </p>
      <ul>
        <li>Пакет: формирование → propagation (длина кабеля) → сериализация → обработка получателем.</li>
        <li>Транзит через роутер: TTL → ACL in → маршрут → NAT → ACL out → ARP → отправка.</li>
        <li>STP: пересчёт Дейкстрой от корневого моста, порты проходят listening → learning → forwarding.</li>
        <li>DES живёт в Web Worker и не блокирует интерфейс; обмен — сообщениями.</li>
      </ul>
    </div>
    </div>
  );
}
